import { z } from 'zod';
import {
  additionalLanguages,
  documentTranslations,
  localizableFields,
  localizedHash,
} from '../../../shared/localization.ts';
import {
  azureFreeCharacterQuota,
  translationMonthlyLimit,
  translationUsageTotals,
} from '../../../shared/translation-usage.ts';
import { documentId, kindSchema, singletonIds } from '../../../shared/content.ts';
import { HttpError, type SanityDocument } from '../../../shared/editor-service.ts';
import { authenticate } from '../_shared/auth.ts';
import { handler, limitedJson } from '../_shared/http.ts';
import { managedEditorialStore } from '../_shared/managed-editorial-store.ts';
import { publicationAdmin } from '../_shared/publications.ts';
import { translationSession } from '../_shared/translation-runner.ts';

const scope = { restaurantId: z.uuid() };
const selection = { ...scope, language: z.enum(additionalLanguages) };
const documents = { ...selection, kind: kindSchema, documentId };
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), ...scope }).strict(),
  z.object({ action: z.literal('usage'), ...scope }).strict(),
  z.object({ action: z.literal('configure'), ...selection, enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('editor'), ...documents }).strict(),
  z
    .object({
      action: z.literal('edit'),
      ...documents,
      revision: z.string().min(1).max(128),
      path: z.string().max(2048),
      sourceHash: z.hash('sha256'),
      text: z.string().trim().min(1).max(30000),
    })
    .strict(),
]);

Deno.serve(
  handler(async (request) => {
    const { client, user } = await authenticate(request);
    const input = requestSchema.parse(await limitedJson(request));
    const admin = publicationAdmin();
    if (input.action === 'usage') {
      const { data: authorized, error: authorizationError } = await client.rpc('is_platform_admin');
      if (authorizationError || authorized !== true)
        throw new HttpError(403, 'Solo Super Admin puede consultar el consumo de traducción.');
      const budget = translationMonthlyLimit(Deno.env.get('AZURE_TRANSLATOR_MONTHLY_LIMIT'));
      if (!budget.success) throw new HttpError(503, 'El límite de traducción no está disponible.');
      const { data, error } = await admin.rpc('admin_editorial_translation_usage', {
        target: input.restaurantId,
        actor: user.id,
      });
      if (error?.code === '42501')
        throw new HttpError(403, 'Solo Super Admin puede consultar el consumo de traducción.');
      if (error?.code === 'P0002') throw new HttpError(404, 'Restaurante no disponible.');
      if (error) throw new HttpError(503, 'No se pudo consultar el consumo de traducción.');
      return {
        ...translationUsageTotals.parse(data),
        azureQuota: azureFreeCharacterQuota,
        preventiveLimit: budget.data,
      };
    }
    const session = translationSession(admin, input.restaurantId, user.id);
    if (input.action === 'configure') {
      const { data, error } = await client.rpc('is_platform_admin');
      if (error || data !== true)
        throw new HttpError(403, 'Solo Super Admin puede configurar idiomas.');
      const store = await managedEditorialStore(admin, input.restaurantId);
      return session.configure(store, input.language, input.enabled);
    }
    if (input.action === 'status') {
      const { error } = await client.rpc('authorize_content', { restaurant: input.restaurantId });
      const platform = await client.rpc('is_platform_admin');
      if (error && platform.data !== true)
        throw new HttpError(403, 'Sin permisos para consultar este restaurante.');
      return session.reconcile();
    }
    const authorization =
      input.kind === 'legal'
        ? 'authorize_legal'
        : input.kind === 'post'
          ? 'authorize_blog'
          : 'authorize_content';
    const { error } = await client.rpc(authorization, { restaurant: input.restaurantId });
    if (error) throw new HttpError(403, 'Sin permisos para editar este contenido.');
    if (!(await session.list()).some((row) => row.language === input.language && row.enabled))
      throw new HttpError(409, 'Este idioma aún no está habilitado.');
    const id = input.documentId;
    if (singletonIds[input.kind] && singletonIds[input.kind] !== id)
      throw new HttpError(404, 'Contenido no disponible.');
    const store = await managedEditorialStore(admin, input.restaurantId);
    const { kind, language: locale } = input;
    async function snapshot() {
      const docs = await store.query<SanityDocument[]>('*[_id in [$id,$draft] && _type==$kind]', {
        id,
        draft: 'drafts.' + id,
        kind: kind,
      });
      const draft = docs.find((doc) => doc._id.startsWith('drafts.'));
      const published = docs.find((doc) => doc._id === id);
      const doc = draft ?? published;
      if (!doc) throw new HttpError(404, 'Contenido no disponible.');
      const previous = documentTranslations(published?.translations).find(
        (entry) => entry.language === locale,
      );
      const current = documentTranslations(doc.translations).find(
        (entry) => entry.language === locale,
      );
      const translations = new Map(previous?.fields.map((field) => [field.path, field]));
      for (const field of current?.fields ?? []) {
        if (field.origin === 'manual' || !translations.has(field.path))
          translations.set(field.path, field);
      }
      const fields = await Promise.all(
        localizableFields(doc, kind).map(async (item) => {
          const hash = await localizedHash(item.source),
            translated = translations.get(item.path);
          return {
            ...item,
            sourceHash: hash,
            text: translated?.text ?? '',
            origin: translated?.origin ?? null,
            stale: !!translated && translated.sourceHash !== hash,
          };
        }),
      );
      return { doc, draft, fields };
    }
    if (input.action === 'editor') {
      const state = await snapshot();
      return { revision: state.doc._rev, fields: state.fields };
    }
    return session.locked(async () => {
      const { doc, draft, fields } = await snapshot();
      if (input.revision !== doc._rev)
        throw new HttpError(409, 'El documento cambió. Vuelve a abrir sus traducciones.');
      const selected = fields.find(
        (field) => field.path === input.path && field.sourceHash === input.sourceHash,
      );
      if (!selected) throw new HttpError(409, 'El texto original cambió.');
      const all = documentTranslations(doc.translations);
      const language = all.find((value) => value.language === input.language);
      const field = {
        _type: 'editorialTranslationField',
        _key: (await localizedHash(input.path)).slice(0, 32),
        path: input.path,
        sourceHash: selected.sourceHash,
        text: input.text,
        origin: 'manual',
      };
      const translations = [
        ...all.filter((value) => value.language !== input.language),
        {
          _type: 'editorialTranslation',
          _key: input.language,
          language: input.language,
          fields: [...(language?.fields ?? []).filter((value) => value.path !== input.path), field],
        },
      ];
      if (draft)
        await store.mutate([
          { patch: { id: draft._id, ifRevisionID: draft._rev, set: { translations } } },
        ]);
      else {
        const copy = Object.fromEntries(
          Object.entries(doc).filter(
            ([key]) => !['_id', '_rev', '_createdAt', '_updatedAt'].includes(key),
          ),
        );
        await store.mutate([
          { create: { ...copy, _type: doc._type, _id: 'drafts.' + id, translations } },
        ]);
      }
      return { saved: true };
    });
  }),
);
