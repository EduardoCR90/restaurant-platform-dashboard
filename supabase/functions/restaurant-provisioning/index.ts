import { provisionRestaurantLogo } from '../../../shared/provisioning-logo.ts';
import { validateRestaurantLogo } from '../../../shared/restaurant-logo.ts';
import { legacyPresetNames } from '../../../shared/visual.ts';
import { restaurantAnalytics, runAnalyticsInBackground } from '../_shared/restaurant-analytics.ts';
import {
  latestStableTemplate,
  compareTemplateVersions,
  supportsSemanticPalette,
  supportsExtendedPresets,
} from '../../../shared/stable-template.ts';
import { initializeEditorialContent } from '../../../shared/editorial-seed.ts';
import { managedEditorialStore } from '../_shared/managed-editorial-store.ts';
import { seedImages } from '../_shared/editorial-seed-images.ts';
import { describeDomain } from '../../../shared/pages-readiness.ts';
import { githubManagement, githubProvisioningConfiguration } from '../_shared/github-management.ts';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  restaurantProvisioningJob,
  restaurantProvisioningList,
  provisioningProgress,
  restaurantProvisioningRequest,
  type RestaurantProvisioningErrorCode,
  type RestaurantProvisioningStage,
} from '../../../shared/restaurant-provisioning.ts';
import { astroProvisioningJob } from '../../../shared/astro-provisioning.ts';
import { sanityProvisioningJob } from '../../../shared/sanity-provisioning.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import { authenticate } from '../_shared/auth.ts';
import { adminSupabaseConfiguration } from '../_shared/environment.ts';
import {
  isTemporaryProvisioningDatabaseError,
  provisioningBackoff,
} from '../_shared/provisioning-backoff.ts';
import { handler, limitedJson } from '../_shared/http.ts';
import { restaurantProvisioningIdentity } from '../_shared/restaurant-provisioning-request.ts';
import {
  restaurantProvisioningClaim,
  RestaurantProvisioningStepError,
  runRestaurantProvisioning,
  type RestaurantProvisioningStore,
} from '../_shared/restaurant-provisioning-service.ts';
import {
  logProvisioningDiagnostic,
  sanityProvisioningDiagnostics,
} from '../_shared/provisioning-diagnostics.ts';

function databaseFailure(): never {
  throw new HttpError(503, 'No se pudo registrar el estado del alta');
}

function configurationReady(env: (name: string) => string | undefined) {
  const all = (...names: string[]) => names.every((name) => Boolean(env(name)?.trim()));
  const sanity = sanityProvisioningDiagnostics(env);
  return {
    sanity,
    astro: all(
      'GITHUB_PROVISIONER_TOKEN',
      'GITHUB_REPOSITORY_OWNER',
      'GITHUB_TEMPLATE_REPOSITORY',
      'GITHUB_TEMPLATE_REPOSITORY_ID',
      'GITHUB_INSTANCE_BOOTSTRAP_WORKFLOW',
      'GITHUB_INSTANCE_VISIBILITY',
    ),
    invitations: Boolean(env('INVITE_REDIRECT_URL')?.startsWith('https://')),
  };
}

function store(
  admin: SupabaseClient,
  actor: string,
  requestId: string,
  lease: string,
): RestaurantProvisioningStore {
  const call = async (name: string, payload: Record<string, unknown>) => {
    const { data, error, status } = await admin.rpc(name, payload);
    if (error || !data)
      throw new HttpError(
        isTemporaryProvisioningDatabaseError(error, status) ? 503 : 409,
        'No se pudo confirmar el checkpoint del alta',
      );
    return restaurantProvisioningJob.parse(data);
  };
  return {
    checkpoint(stage: RestaurantProvisioningStage, evidence = {}) {
      return call('admin_checkpoint_restaurant_provisioning', {
        actor,
        request: requestId,
        lease,
        next_stage: stage,
        evidence: {
          restaurant_id: evidence.restaurantId,
          integration_id: evidence.integrationId,
          repository: evidence.repository,
          site_url: evidence.siteUrl,
        },
      });
    },
    wait() {
      return call('admin_wait_restaurant_provisioning', { actor, request: requestId, lease });
    },
    prepareInvitation() {
      return call('admin_prepare_restaurant_invitation', {
        actor,
        request: requestId,
        lease,
      });
    },
    complete(userId: string) {
      return call('admin_complete_restaurant_provisioning', {
        actor,
        request: requestId,
        lease,
        client: userId,
      });
    },
    fail(input: {
      code: RestaurantProvisioningErrorCode;
      retryable: boolean;
      manualReview: boolean;
    }) {
      return call('admin_fail_restaurant_provisioning', {
        actor,
        request: requestId,
        lease,
        code: input.code,
        can_retry: input.retryable,
        needs_review: input.manualReview,
      });
    },
  };
}

async function childRequest(
  url: string,
  authorization: string,
  origin: string,
  body: unknown,
  category: 'sanity' | 'astro',
) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: authorization, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new RestaurantProvisioningStepError(category, true);
  }
  if (!response.ok) {
    // The child endpoints retain their detailed safe status. The aggregate exposes only the stage.
    throw new RestaurantProvisioningStepError(
      category,
      response.status >= 500 || response.status === 408 || response.status === 429,
      response.status === 409,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new RestaurantProvisioningStepError(category, false, true);
  }
}

function callChild(
  url: string,
  authorization: string,
  origin: string,
  body: { operation: string },
  category: 'sanity' | 'astro',
) {
  const request = () => childRequest(url, authorization, origin, body, category);
  if (body.operation !== 'status') return request();
  return provisioningBackoff(request, (error) =>
    error instanceof RestaurantProvisioningStepError && error.retryable ? 0 : null,
  );
}

Deno.serve(
  handler(async (request) => {
    const { client, user } = await authenticate(request);
    const { data: allowed, error: authError } = await client.rpc('is_platform_admin');
    if (authError || allowed !== true)
      throw new HttpError(403, 'Requiere administrador global activo');
    const input = restaurantProvisioningRequest.parse(await limitedJson(request));
    const environment = (name: string) => Deno.env.get(name);
    const { url, key } = adminSupabaseConfiguration(environment);
    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (input.operation === 'list') {
      const { data, error } = await admin.rpc('admin_list_restaurant_provisioning', {
        actor: user.id,
        maximum: input.payload.limit,
      });
      if (error || !data) databaseFailure();
      return restaurantProvisioningList.parse(data);
    }

    if (input.operation === 'progress') {
      const { data, error } = await admin.rpc('admin_restaurant_progress', {
        actor: user.id,
        request: input.payload.request_id,
      });
      if (error) databaseFailure();
      if (!data) throw new HttpError(404, 'No se encontró el alta');
      const progress = provisioningProgress.parse(data);
      if (!progress.job.invitation_id || !progress.job.restaurant_id) return progress;
      const analyticsState = await restaurantAnalytics(admin, progress.job.restaurant_id, user.id)
        .technicalState()
        .catch(() => undefined);
      const invitation = await admin
        .from('restaurant_invitations')
        .select('status')
        .eq('id', progress.job.invitation_id)
        .eq('restaurant_id', progress.job.restaurant_id)
        .maybeSingle();
      return provisioningProgress.parse({
        ...progress,
        analyticsState,
        invitationStatus: invitation.error ? null : (invitation.data?.status ?? null),
      });
    }

    if (input.operation === 'preflight') {
      const { slug, hostname } = input.payload;
      const results = await Promise.all([
        admin.from('restaurants').select('id').eq('slug', slug).limit(1),
        admin.from('restaurant_provisioning_jobs').select('request_id').eq('slug', slug).limit(1),
        hostname
          ? admin.from('restaurant_domains').select('hostname').eq('hostname', hostname).limit(1)
          : null,
        hostname
          ? admin
              .from('restaurant_provisioning_jobs')
              .select('request_id')
              .eq('custom_domain', hostname)
              .limit(1)
          : null,
      ]);
      if (results.some((result) => result?.error)) databaseFailure();
      return {
        semanticPalette: true,
        slugTaken: results.slice(0, 2).some((result) => !!result?.data?.length),
        domainTaken: results.slice(2).some((result) => !!result?.data?.length),
      };
    }
    if (input.operation === 'domain_check') {
      const { data, error } = await admin.rpc('admin_restaurant_progress', {
        actor: user.id,
        request: input.payload.request_id,
      });
      if (error) databaseFailure();
      if (!data) throw new HttpError(404, 'No se encontró el alta.');
      const { job } = provisioningProgress.parse(data);
      if (!job.dns || !job.repository)
        throw new HttpError(409, 'El alta todavía no tiene un dominio para verificar.');
      const { hostname, status, records } = job.dns;
      try {
        const gh = githubManagement(githubProvisioningConfiguration(environment));
        const pages = await gh.getPages(job.repository);
        let dns: boolean | null = null;
        if (pages?.cname === hostname && pages.https_certificate?.state !== 'approved') {
          const answers = await Promise.race([
            Promise.allSettled(
              [...new Set(records.map((record) => record.type))].map(async (type) => ({
                type,
                values: await Deno.resolveDns(hostname, type),
              })),
            ),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
          ]);
          if (answers) {
            const values = answers.flatMap((answer) =>
              answer.status === 'fulfilled' ? answer.value.values : [],
            );
            if (values.length)
              dns = records.some((record) =>
                values.some((value) => value.replace(/\.$/, '').toLowerCase() === record.value),
              );
            else if (
              answers.every(
                (answer) => answer.status === 'rejected' && answer.reason?.name === 'NotFound',
              )
            )
              dns = false;
          }
        }
        return describeDomain(hostname, status === 'verified', pages, dns);
      } catch {
        return describeDomain(hostname, status === 'verified', null, null);
      }
    }

    const payload: Record<string, unknown> = { request_id: input.payload.request_id };
    if (input.operation === 'start') {
      const prior = await admin
        .from('restaurant_provisioning_jobs')
        .select('template_key,template_version')
        .eq('request_id', input.payload.request_id)
        .maybeSingle();
      if (prior.error) databaseFailure();
      if (!input.payload.logo && !prior.data)
        throw new HttpError(422, 'Sube el logotipo del restaurante para iniciar el alta.');
      if (input.payload.logo) {
        try {
          await validateRestaurantLogo(input.payload.logo);
        } catch {
          throw new HttpError(422, 'Sube un logotipo PNG válido de 64 a 512 px por lado.');
        }
      }
      let template: { template_key: string; version: string };
      if (prior.data) {
        template = { template_key: prior.data.template_key, version: prior.data.template_version };
      } else {
        const releases = await admin
          .from('template_releases')
          .select(
            'template_key,version,source_commit,distribution_hash,configuration_contract,content_contract,visual_contract',
          )
          .eq('template_key', 'restaurant-editorial');
        if (releases.error) databaseFailure();
        const latest = latestStableTemplate(releases.data ?? []);
        if (!latest)
          throw new HttpError(409, 'El catálogo no contiene una versión estable del template.');
        template = { template_key: latest.template_key, version: latest.version };
      }
      if (!prior.data && compareTemplateVersions(template.version, '0.12.0') < 0)
        throw new HttpError(409, 'El alta con logotipo requiere el template v0.12.0 o posterior.');
      if (
        Object.keys(input.payload.visual.colors ?? {}).length &&
        !supportsSemanticPalette(template.version)
      )
        throw new HttpError(
          409,
          'El template estable disponible aún no admite la personalización de colores.',
        );
      if (
        input.payload.visual.preset &&
        !legacyPresetNames.some((name) => name === input.payload.visual.preset) &&
        !supportsExtendedPresets(template.version)
      )
        throw new HttpError(
          409,
          'El diseño seleccionado requiere el template v0.11.0 o posterior.',
        );
      const normalized = {
        ...input.payload,
        template,
        client_email: input.payload.client_email.toLowerCase(),
      };
      const identity = await restaurantProvisioningIdentity(normalized);
      Object.assign(payload, {
        request_hash: identity.requestHash,
        name: normalized.name,
        slug: normalized.slug,
        client_email: normalized.client_email,
        client_role: normalized.client_role,
        template_key: normalized.template.template_key,
        template_version: normalized.template.version,
        visual: normalized.visual,
        modules: normalized.modules,
        custom_domain: normalized.domain?.hostname || '',
        domain_mode: normalized.domain?.mode || '',
        sanity_request_id: identity.sanityRequestId,
        astro_request_id: identity.astroRequestId,
      });
    }
    const { data, error } =
      input.operation === 'verify_sanity_admin'
        ? await admin.rpc('admin_resume_restaurant_sanity_admin', {
            actor: user.id,
            request: input.payload.request_id,
          })
        : input.operation === 'start' && input.payload.logo
          ? await admin.rpc('admin_start_restaurant_with_logo', {
              actor: user.id,
              payload,
              logo: input.payload.logo,
            })
          : await admin.rpc('admin_claim_restaurant_provisioning', {
              actor: user.id,
              operation: input.operation,
              payload,
            });
    if (error || !data)
      throw new HttpError(409, 'Alta rechazada por conflicto, estado o ejecución concurrente');
    const claim = restaurantProvisioningClaim(data);
    if (!claim.execute) return claim.job;

    const configuration = configurationReady(environment);
    if (claim.job.stage === 'sanity' && !configuration.sanity.ready)
      logProvisioningDiagnostic({
        event: 'provisioning.configuration',
        component: 'restaurant-provisioning',
        request_id: claim.job.request_id,
        operation: input.operation,
        outcome: 'rejected',
        missing: configuration.sanity.missing,
        invalid: configuration.sanity.invalid,
      });

    const authorization = request.headers.get('Authorization');
    const origin = request.headers.get('Origin');
    if (!authorization?.startsWith('Bearer ') || !origin)
      throw new HttpError(401, 'Falta la sesión administrativa');
    const root = new URL(url);
    const child = (name: string) => new URL(`/functions/v1/${name}`, root).href;
    const result = await runRestaurantProvisioning(claim, input.operation, {
      readiness: {
        sanity: configuration.sanity.ready,
        astro: configuration.astro,
        invitations: configuration.invitations,
      },
      children: {
        async sanity(operation, job) {
          const body =
            operation === 'start'
              ? {
                  operation,
                  payload: {
                    request_id: job.sanity_request_id,
                    name: job.name,
                    slug: job.slug,
                    dataset: 'production',
                  },
                }
              : { operation, payload: { request_id: job.sanity_request_id } };
          return sanityProvisioningJob.parse(
            await callChild(child('sanity-provisioning'), authorization, origin, body, 'sanity'),
          );
        },
        async astro(operation, job) {
          const [major, minor] = job.template.version.split('.').map(Number);
          if (
            operation === 'start' &&
            !job.astro &&
            job.restaurant_id &&
            (major > 0 || minor >= 6)
          ) {
            const record = async (outcome: string) => {
              const result = await admin.rpc('admin_record_editorial_seed', {
                actor: user.id,
                request: job.request_id,
                lease: claim.leaseToken,
                outcome,
              });
              if (result.error) databaseFailure();
            };
            await record('running');
            try {
              const store = await managedEditorialStore(admin, job.restaurant_id);
              const outcome = await initializeEditorialContent(
                store,
                job.name,
                async () => {
                  return Promise.all(
                    seedImages.map(async (encoded) => {
                      const asset = await store.upload(
                        Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0)),
                        'image/jpeg',
                      );
                      return {
                        _type: 'editorialImage' as const,
                        asset: { _type: 'reference' as const, _ref: asset._id },
                        alt: 'Imagen gastronómica de ejemplo',
                      };
                    }),
                  );
                },
                job.visual,
              );
              const pendingLogo = (clear: boolean) =>
                admin.rpc('admin_pending_restaurant_logo', {
                  actor: user.id,
                  request: job.request_id,
                  lease: claim.leaseToken,
                  clear,
                });
              const pending = await pendingLogo(false);
              if (pending.error) databaseFailure();
              if (typeof pending.data === 'string') {
                await provisionRestaurantLogo(store, pending.data, job.name);
                const cleared = await pendingLogo(true);
                if (cleared.error) databaseFailure();
              }
              await record(outcome);
            } catch {
              await record('failed');
              throw new RestaurantProvisioningStepError('sanity', true);
            }
          }

          const body =
            operation === 'start'
              ? {
                  operation,
                  payload: {
                    request_id: job.astro_request_id,
                    sanity_request_id: job.sanity_request_id,
                    template: job.template,
                    visual: job.visual,
                    modules: job.modules,
                    ...(job.domain ? { custom_domain: job.domain.hostname } : {}),
                  },
                }
              : { operation, payload: { request_id: job.astro_request_id } };
          return astroProvisioningJob.parse(
            await callChild(child('astro-provisioning'), authorization, origin, body, 'astro'),
          );
        },
      },
      assignment: {
        async ensure(email) {
          const redirect = environment('INVITE_REDIRECT_URL');
          if (!redirect?.startsWith('https://'))
            throw new RestaurantProvisioningStepError('configuration', true);
          const { data: invitation, error: invitationError } =
            await admin.auth.admin.inviteUserByEmail(email, { redirectTo: redirect });
          if (invitationError || !invitation.user) {
            const status = invitationError?.status;
            const canReconcile =
              status === undefined || [408, 409, 422, 429].includes(status) || status >= 500;
            throw new RestaurantProvisioningStepError('invitation', canReconcile);
          }
          return { userId: invitation.user.id };
        },
      },
      store: store(admin, user.id, claim.job.request_id, claim.leaseToken!),
    });
    if (result.status === 'succeeded' && result.restaurant_id)
      void runAnalyticsInBackground(
        restaurantAnalytics(admin, result.restaurant_id, user.id).configure(),
      );
    return result;
  }),
);
