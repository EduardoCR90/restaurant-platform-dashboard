import {
  compareTemplateVersions,
  supportsExtendedPresets,
} from '../../../shared/stable-template.ts';
import { pageAvailabilityRequest } from '../../../shared/page-availability.ts';
import { executePageAvailability } from '../_shared/page-availability.ts';
import {
  executeContent,
  HttpError,
  type ContentDependencies,
} from '../../../shared/editor-service.ts';
import { authenticate } from '../_shared/auth.ts';
import { resolveContentIntegration } from '../_shared/content-authorization.ts';
import { handler, limitedJson } from '../_shared/http.ts';
import { presetNames, legacyPresetNames } from '../../../shared/visual.ts';
import { contentRequest } from '../../../shared/content.ts';
import { observePublication } from '../../../shared/publication-mutation.ts';
import { publicationAdmin, publicationJournal } from '../_shared/publications.ts';
import { sanityStore } from '../_shared/sanity.ts';
import { resolveIntegrationCredential } from '../_shared/integration-credentials.ts';
import { translationSession, restaurantProtectedTerms } from '../_shared/translation-runner.ts';
import { documentTranslations } from '../../../shared/localization.ts';
import { translateDocument } from '../../../shared/translation-service.ts';
import { TranslationError } from '../../../shared/azure-translator.ts';
import { githubManagement, githubProvisioningConfiguration } from '../_shared/github-management.ts';
Deno.serve(
  handler(async (request) => {
    const { client, user } = await authenticate(request);
    const raw = await limitedJson(request);
    const availability = pageAvailabilityRequest.safeParse(raw);
    const input = availability.success ? availability.data : contentRequest.parse(raw);
    async function dispatch(repository: string) {
      const configuration = githubProvisioningConfiguration((name) => Deno.env.get(name));
      await githubManagement({ ...configuration, workflow: 'deploy.yml' }).dispatch(repository, {});
    }
    let designPermission: boolean | undefined;
    let publicationId: string | undefined;
    const admin = publicationAdmin();
    const dependencies: ContentDependencies = {
      supportsSchedules: async (restaurantId) => {
        const { data, error } = await admin
          .from('restaurant_websites')
          .select('installed_version')
          .eq('restaurant_id', restaurantId)
          .maybeSingle();
        if (error) throw new HttpError(503, 'No se pudo comprobar la versión instalada de la web.');
        const version = data?.installed_version;
        return (
          typeof version === 'string' &&
          /^\d+\.\d+\.\d+$/.test(version) &&
          compareTemplateVersions(version, '0.13.0') >= 0
        );
      },
      canManageDesign: async () => {
        if (designPermission !== undefined) return designPermission;
        const { data, error } = await client.rpc('is_platform_admin');
        if (error) throw new HttpError(503, 'No se pudieron comprobar los permisos visuales');
        return (designPermission = data === true);
      },
      authorize: async (restaurantId) => {
        const integration = await resolveContentIntegration(restaurantId, {
          authorize: async (id) => {
            const rpc =
              'kind' in input && input.kind === 'legal'
                ? 'authorize_legal'
                : 'kind' in input && input.kind === 'post'
                  ? 'authorize_blog'
                  : 'authorize_content';
            const { data, error } = await client.rpc(rpc, { restaurant: id });
            if (error)
              throw new HttpError(
                403,
                rpc === 'authorize_legal'
                  ? 'Necesitas permisos de propietario o responsable y una integración editorial activa.'
                  : 'Sin autorización editorial, módulo no contratado/desactivado o integración pendiente',
              );
            return data;
          },
          readIntegration: async (id, restaurant) => {
            const { data, error } = await client
              .from('restaurant_integrations')
              .select('id,restaurant_id,provider,external_project_id,external_dataset')
              .eq('id', id)
              .eq('restaurant_id', restaurant)
              .single();
            if (error)
              throw new HttpError(403, 'Integración editorial no disponible para este restaurante');
            return data;
          },
        });
        const credential = await resolveIntegrationCredential(
          integration.integrationId,
          (name) => Deno.env.get(name),
          async (id) => {
            const { data, error } = await admin
              .from('integration_credentials')
              .select('ciphertext,iv,key_version')
              .eq('integration_id', id)
              .maybeSingle();
            if (error && !['42P01', 'PGRST205'].includes(error.code))
              throw new HttpError(503, 'Credencial de integración no disponible');
            return data;
          },
        );
        const store = sanityStore(integration.projectId, integration.dataset, credential.token, {
          restaurantId: integration.restaurantId,
          integrationId: integration.integrationId,
          productionTarget: Deno.env.get('SALITRE_PRODUCTION_WRITE_TARGET'),
          ...(credential.managedKeyVersion
            ? {
                managedProduction: {
                  restaurantId: integration.restaurantId,
                  integrationId: integration.integrationId,
                  projectId: integration.projectId,
                  dataset: integration.dataset,
                  keyVersion: credential.managedKeyVersion,
                },
              }
            : {}),
        });
        if (
          'kind' in input &&
          input.kind === 'settings' &&
          input.action === 'save' &&
          (await dependencies.canManageDesign?.(restaurantId))
        ) {
          const preset = (input.document.theme as { preset?: unknown } | undefined)?.preset;
          if (
            presetNames.some((name) => name === preset) &&
            !legacyPresetNames.some((name) => name === preset)
          ) {
            const website = await admin
              .from('restaurant_websites')
              .select('installed_version')
              .eq('restaurant_id', restaurantId)
              .maybeSingle();
            if (website.error)
              throw new HttpError(503, 'No se pudo comprobar la versión instalada de la web.');
            if (!supportsExtendedPresets(website.data?.installed_version))
              throw new HttpError(
                409,
                'Instala y verifica el template v0.11.0 o posterior en esta web antes de usar este diseño.',
              );
          }
        }
        if (input.action === 'delete_post') {
          const latest = await admin
            .from('publication_operations')
            .select('state,action')
            .eq('restaurant_id', restaurantId)
            .eq('integration_id', integration.integrationId)
            .eq('document_id', input.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (latest.error)
            throw new HttpError(503, 'No se pudo verificar el estado del despliegue.');
          if (
            latest.data &&
            (['publishing_sanity', 'awaiting_deployment', 'deploying'].includes(
              latest.data.state,
            ) ||
              (latest.data.action === 'withdraw' && latest.data.state !== 'updated'))
          )
            throw new HttpError(409, 'Espera a que la retirada se vea reflejada en la web.');
        }
        if (
          input.action === 'publish' ||
          input.action === 'withdraw' ||
          input.action === 'restore'
        ) {
          publicationId = input.operationId || crypto.randomUUID();
          const journal = await publicationJournal(
            admin,
            {
              ...integration,
              operationId: publicationId,
              actorId: user.id,
              documentId: input.id,
              action: input.action,
              previousRev: input.publishedRev,
            },
            dispatch,
          );
          return observePublication(store, { ...integration, documentId: input.id }, journal);
        }
        return store;
      },
    };
    if (
      input.action === 'menu_qr_logo' &&
      !(await dependencies.canManageDesign?.(input.restaurantId))
    ) {
      const { data: membership, error } = await client
        .from('restaurant_memberships')
        .select('role')
        .eq('restaurant_id', input.restaurantId)
        .eq('user_id', user.id)
        .eq('status', 'active')
        .maybeSingle();
      if (error || membership?.role !== 'restaurant_owner')
        throw new HttpError(403, 'El código QR está disponible para el propietario y Super Admin.');
    }
    if (
      input.action === 'page_availability' ||
      input.action === 'set_page_availability' ||
      input.action === 'retry_page_availability'
    ) {
      return executePageAvailability(
        admin,
        user.id,
        input,
        await dependencies.authorize(input.restaurantId),
        dispatch,
      );
    }
    let result: unknown;
    if (
      (input.action === 'publish' && (!input.scope || input.scope === 'schedule')) ||
      input.action === 'restore'
    ) {
      const store = await dependencies.authorize(input.restaurantId);
      const session = translationSession(admin, input.restaurantId, user.id);
      result = await session.locked(async (lease) => {
        const marker = await store.query<{ enabledLanguages?: string[] } | null>(
          '*[_id=="restaurant-localization"][0]{enabledLanguages}',
          {},
        );
        const active = (await session.list()).filter(
          (row) => row.enabled && marker?.enabledLanguages?.includes(row.language),
        );
        const preparePublication: ContentDependencies['preparePublication'] = async (
          kind,
          document,
          previous,
          touchedFields,
        ) => {
          if (
            kind === 'page' &&
            active.some(
              (row) =>
                row.language === (document.slug as { current?: string } | undefined)?.current,
            )
          )
            throw new HttpError(409, 'El slug coincide con el prefijo de un idioma habilitado.');
          const existing = new Map(
            documentTranslations(previous?.translations).map((item) => [item.language, item]),
          );
          for (const draft of documentTranslations(document.translations)) {
            const published = existing.get(draft.language);
            if (!published) {
              existing.set(draft.language, draft);
              continue;
            }
            const fields = new Map(published.fields.map((field) => [field.path, field]));
            for (const field of draft.fields) {
              if (field.origin === 'manual' || !fields.has(field.path))
                fields.set(field.path, field);
            }
            existing.set(draft.language, { ...published, fields: [...fields.values()] });
          }
          let translations = [...existing.values()];
          if (!active.length) return translations.length ? { translations } : {};
          try {
            const terms = await restaurantProtectedTerms(store);
            for (const row of active)
              translations = await translateDocument(
                { ...document, translations },
                kind,
                row.language,
                session.engine(lease),
                terms,
                touchedFields
                  ? (path) => touchedFields.some((field) => path.startsWith(`["${field}",`))
                  : undefined,
              );
            return { translations };
          } catch (error) {
            throw new HttpError(
              503,
              error instanceof TranslationError && error.category === 'limit'
                ? 'Se alcanzó el límite mensual de traducción. El borrador y la web anterior siguen disponibles.'
                : 'No se pudo completar la traducción. El borrador y la web anterior siguen disponibles.',
            );
          }
        };
        return executeContent(input, {
          ...dependencies,
          authorize: () => Promise.resolve(store),
          preparePublication,
        });
      });
    } else result = await executeContent(input, dependencies);
    if (
      'kind' in input &&
      input.kind === 'settings' &&
      ['get', 'save', 'publish', 'discard'].includes(input.action) &&
      (await dependencies.canManageDesign?.(input.restaurantId))
    ) {
      const row = await admin
        .from('restaurant_provisioning_jobs')
        .select('visual')
        .eq('restaurant_id', input.restaurantId)
        .eq('status', 'succeeded')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const preset = row.data?.visual?.preset;
      const meta = {
        semanticPalette: true,
        ...(presetNames.some((name) => name === preset) ? { provisionedPreset: preset } : {}),
      };
      const document = result as Record<string, unknown>;
      result =
        input.action === 'discard'
          ? {
              ...document,
              snapshot: document.snapshot ? { ...Object(document.snapshot), ...meta } : null,
            }
          : { ...document, ...meta };
    }
    return publicationId ? { ...(result as Record<string, unknown>), publicationId } : result;
  }),
);
