import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { azureTranslator, TranslationError } from '../../../shared/azure-translator.ts';
import { HttpError, type ContentStore } from '../../../shared/editor-service.ts';
import {
  additionalLanguages,
  localizationId,
  type AdditionalLanguage,
} from '../../../shared/localization.ts';
import { translateDocument, type TranslationEngine } from '../../../shared/translation-service.ts';
import { translationMonthlyLimit } from '../../../shared/translation-usage.ts';
import { revisionFingerprint } from '../../../shared/publications.ts';
import { githubManagement, githubProvisioningConfiguration } from './github-management.ts';

export const translationState = z.object({
  language: z.enum(additionalLanguages),
  enabled: z.boolean(),
  state: z.enum(['disabled', 'preparing', 'translating', 'publishing', 'available', 'error']),
  fingerprint: z.string().nullable(),
  error_code: z.string().nullable(),
  updated_at: z.string().optional(),
});
export type TranslationState = z.infer<typeof translationState>;

export function translationSession(admin: SupabaseClient, target: string, actor: string) {
  async function rpc(operation: string, parameters = {}, lease?: string) {
    const { data, error } = await admin.rpc('editorial_translation_operation', {
      target,
      operation,
      actor,
      parameters,
      lease_id: lease,
    });
    if (error)
      throw new HttpError(
        error.code === '42501' ? 403 : 409,
        'No se pudo continuar con el idioma de este restaurante.',
      );
    return data as unknown;
  }
  const list = async () => z.array(translationState).parse(await rpc('list'));
  async function locked<T>(doWork: (lease: string) => Promise<T>) {
    const lease = z
      .uuid()
      .nullable()
      .parse(await rpc('acquire'));
    if (!lease)
      throw new HttpError(409, 'Hay una traducción o publicación en curso. Espera a que termine.');
    try {
      return await doWork(lease);
    } finally {
      await rpc('release', {}, lease).catch(() => undefined);
    }
  }
  const engine = (lease: string): TranslationEngine => ({
    cacheRead: async (language, hashes) =>
      z.record(z.string(), z.string()).parse(await rpc('cache_read', { language, hashes }, lease)),
    cacheSave: async (language, translations) => {
      await rpc('cache_save', { language, translations }, lease);
    },
    reserve: async (language, characters) => {
      const budget = translationMonthlyLimit(Deno.env.get('AZURE_TRANSLATOR_MONTHLY_LIMIT'));
      if (!budget.success) throw new TranslationError('configuration');
      return z
        .boolean()
        .parse(await rpc('reserve', { language, characters, budget: budget.data }, lease));
    },
    translate: (sources, language) =>
      azureTranslator((name) => Deno.env.get(name))(sources, language),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  async function reconcile() {
    const rows = await list();
    if (!rows.some((row) => row.state === 'publishing' && row.fingerprint)) return rows;
    const { data: deployment, error } = await admin
      .from('website_deployments')
      .select('id')
      .eq('restaurant_id', target)
      .eq('enabled', true)
      .maybeSingle();
    if (error || !deployment) return rows;
    const runs = await admin
      .from('website_deployment_runs')
      .select('state,fingerprints')
      .eq('deployment_id', deployment.id)
      .in('state', ['ready', 'succeeded'])
      .order('started_at', { ascending: false })
      .limit(15);
    if (runs.error) return rows;
    return Promise.all(
      rows.map(async (row) => {
        if (row.state !== 'publishing' || !row.fingerprint) return row;
        const matching = runs.data.filter(
          (run) => Array.isArray(run.fingerprints) && run.fingerprints.includes(row.fingerprint),
        );
        if (!matching.some((run) => run.state === 'succeeded'))
          return matching.some((run) => run.state === 'ready') ? { ...row, deploying: true } : row;
        const state = row.enabled ? 'available' : 'disabled';
        const updated = await admin
          .from('restaurant_languages')
          .update({ state, updated_at: new Date().toISOString() })
          .eq('restaurant_id', target)
          .eq('language', row.language)
          .eq('fingerprint', row.fingerprint)
          .eq('state', 'publishing')
          .select()
          .maybeSingle();
        if (updated.error || !updated.data) return row;
        return translationState.parse(updated.data);
      }),
    );
  }
  async function configure(store: ContentStore, language: AdditionalLanguage, enabled: boolean) {
    const [website, deployment] = await Promise.all([
      admin
        .from('restaurant_websites')
        .select('installed_version')
        .eq('restaurant_id', target)
        .maybeSingle(),
      admin
        .from('website_deployments')
        .select('repository,project_id,dataset')
        .eq('restaurant_id', target)
        .eq('enabled', true)
        .maybeSingle(),
    ]);
    const [major, minor, patch] = (website.data?.installed_version ?? '').split('.').map(Number);
    if (
      website.error ||
      deployment.error ||
      !deployment.data ||
      !(major > 0 || (major === 0 && (minor > 7 || (minor === 7 && patch >= 1))))
    )
      throw new HttpError(
        409,
        'La web debe tener instalada la versión 0.7.1 del template o posterior.',
      );
    const config = githubProvisioningConfiguration((name) => Deno.env.get(name));
    const github = githubManagement({ ...config, workflow: 'deploy.yml' });
    return locked(async (lease) => {
      const [current] = (await list()).filter((row) => row.language === language);
      if (current?.enabled === enabled && current.state === (enabled ? 'available' : 'disabled'))
        return list();
      await rpc('configure', { language, enabled }, lease);
      try {
        if (enabled) {
          const ready = await store.query<boolean>(
            'defined(*[_id=="restaurant-settings" && _type=="settings"][0]._id) && defined(*[_id=="restaurant-story" && _type=="story"][0]._id) && defined(*[_type=="page" && slug.current=="inicio" && coalesce(status,"published")=="published" && !(_id in path("drafts.**")) && !(_id in path("versions.**"))][0]._id)',
            {},
          );
          if (!ready) {
            await rpc('state', { language, state: 'error', error: 'base_content' }, lease);
            return list();
          }
          const collision = await store.query<string | null>(
            '*[_type=="page" && slug.current==$language && coalesce(status,"published")=="published" && !(_id in path("drafts.**")) && !(_id in path("versions.**"))][0]._id',
            { language },
          );
          if (collision) {
            await rpc('state', { language, state: 'error', error: 'route_conflict' }, lease);
            return list();
          }
          await rpc('state', { language, state: 'translating' }, lease);
          const terms = await restaurantProtectedTerms(store);
          const work = engine(lease);
          let after = '';
          for (;;) {
            const docs = await store.query<EditorialDocument[]>(
              '*[_type in $kinds && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && _id > $after && coalesce(status,"published")!="hidden" && coalesce(visible,true)] | order(_id asc)[0...30]',
              {
                kinds: [
                  'settings',
                  'page',
                  'dish',
                  'category',
                  'story',
                  'gallery',
                  'post',
                  'legal',
                ],
                after,
              },
            );
            if (!docs.length) break;
            for (const doc of docs) {
              const fields = await translateDocument(doc, doc._type, language, work, terms);
              const current = JSON.stringify(doc.translations ?? []);
              if (current !== JSON.stringify(fields))
                await store.mutate([
                  { patch: { id: doc._id, ifRevisionID: doc._rev, set: { translations: fields } } },
                ]);
            }
            after = docs.at(-1)!._id;
          }
        }
        const rows = await list();
        const active = additionalLanguages.filter((name) =>
          name === language
            ? enabled
            : rows.some(
                (row) =>
                  row.language === name &&
                  row.enabled &&
                  ['publishing', 'available'].includes(row.state),
              ),
        );
        await store.mutate([
          {
            createIfNotExists: {
              _type: 'restaurantLocalization',
              _id: localizationId,
              enabledLanguages: [],
            },
          },
          { patch: { id: localizationId, set: { enabledLanguages: active } } },
        ]);
        const marker = await store.query<{ _rev: string } | null>('*[_id==$id][0]{_rev}', {
          id: localizationId,
        });
        if (!marker?._rev) throw new Error('Localization marker missing');
        const fingerprint = await revisionFingerprint(
          deployment.data!.project_id,
          deployment.data!.dataset,
          localizationId,
          marker._rev,
        );
        for (const row of rows.filter(
          (item) => item.state === 'publishing' && item.language !== language,
        ))
          await rpc('state', { language: row.language, state: 'publishing', fingerprint }, lease);
        await rpc('state', { language, state: 'publishing', fingerprint }, lease);
        await github.dispatch(deployment.data!.repository, {});
        return list();
      } catch (error) {
        const category = error instanceof TranslationError ? error.category : 'provider';
        await rpc('state', { language, state: 'error', error: category }, lease);
        return list();
      }
    });
  }
  return { list, reconcile, locked, engine, configure };
}

type EditorialDocument = Record<string, unknown> & { _id: string; _type: string; _rev: string };
export async function restaurantProtectedTerms(store: ContentStore) {
  const values = await store.query<{
    name: string;
    translationProtectedTerms?: string[];
    legal?: Record<string, string>;
    address?: string;
    chef?: string;
  } | null>(
    '*[_id=="restaurant-settings"][0]{name,address,translationProtectedTerms,"chef":*[_id=="restaurant-story"][0].chefName,"legal":*[_id=="restaurant-legal"][0]{ownerName,taxId,fiscalAddress,controller}}',
    {},
  );
  return [
    ...new Set(
      [
        values?.name,
        values?.address,
        values?.chef,
        ...(values?.translationProtectedTerms ?? []),
        ...Object.values(values?.legal ?? {}),
      ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
    ),
  ];
}
