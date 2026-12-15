import { analyticsRange } from '../../../shared/analytics-range.ts';
import { credentialKeyring, encryptIntegrationCredential } from './integration-credentials.ts';
import { adminSupabaseConfiguration } from './environment.ts';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  analyticsReport,
  type AnalyticsPeriod,
  type AnalyticsResponse,
} from '../../../shared/analytics.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import { legalId, legalPublicationReady, legalSchema } from '../../../shared/legal.ts';
import { revisionFingerprint } from '../../../shared/publications.ts';
import { AnalyticsProviderError, googleAnalytics } from './google-analytics.ts';
import { githubManagement, githubProvisioningConfiguration } from './github-management.ts';
import { managedEditorialStore } from './managed-editorial-store.ts';

const configId = 'restaurant-analytics';
const integration = z.object({
  property_name: z.string().nullable(),
  stream_name: z.string().nullable(),
  measurement_id: z.string().nullable(),
  timezone: z.string(),
  fingerprint: z.string().nullable(),
  provider_uri: z.string().nullable(),
  enabled_at: z.string().nullable(),
  checkpoint: z.string(),
  updated_at: z.string(),
  transport_secret: z
    .object({ ciphertext: z.string(), iv: z.string(), key_version: z.string() })
    .nullable()
    .optional(),
  transport_creating: z.boolean().optional(),
});
const contextSchema = z.object({
  state: z.enum([
    'pending',
    'preparing',
    'deploying',
    'ready',
    'review',
    'temporary_error',
    'suspended',
    'trashed',
  ]),
  integration: integration.nullable().optional(),
  cache: z
    .object({ report: analyticsReport.nullable(), fetched_at: z.string().nullable() })
    .nullable()
    .optional(),
  fresh: z.boolean().optional(),
  can_retry: z.boolean().optional(),
});
const label = (id: string) => 'CodeCanario · ' + id;
const deploymentIsStale = (updated: string) => Date.now() - Date.parse(updated) > 10 * 60_000;
const env = (name: string) => Deno.env.get(name);
type Context = z.infer<typeof contextSchema>;

export function restaurantAnalytics(db: SupabaseClient, restaurantId: string, actor: string) {
  async function rpc(operation: string, days = 0, token?: string, payload = {}) {
    const { data, error } = await db.rpc('restaurant_analytics_operation', {
      target: restaurantId,
      actor,
      operation,
      days,
      token,
      payload,
    });
    if (error)
      throw new HttpError(
        error.code === '42501' ? 403 : 503,
        'No se pudo consultar o actualizar la analítica.',
      );
    return data as unknown;
  }
  async function website() {
    const [target, site] = await Promise.all([
      db
        .from('website_deployments')
        .select('id,repository,project_id,dataset,site_url')
        .eq('restaurant_id', restaurantId)
        .eq('enabled', true)
        .maybeSingle(),
      db
        .from('restaurant_websites')
        .select('installed_version')
        .eq('restaurant_id', restaurantId)
        .maybeSingle(),
    ]);
    if (target.error || site.error || !target.data || !site.data?.installed_version) return null;
    const version = String(site.data.installed_version).split('.').map(Number);
    if (!(version[0] > 0 || version[1] > 8 || (version[1] === 8 && version[2] >= 1))) return null;
    const url = new URL(target.data.site_url);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
      return null;
    return target.data;
  }
  function release(days: number, lock: string) {
    return rpc('release', days, lock).catch(() => undefined);
  }

  async function configure(timezone = 'Atlantic/Canary'): Promise<AnalyticsResponse> {
    const site = await website();
    if (!site) return { state: 'pending' };
    const token = z
      .uuid()
      .nullable()
      .parse(await rpc('prepare', 0, undefined, { timezone }));
    if (!token) return { state: 'preparing' };
    const save = (payload: Record<string, unknown>) => rpc('integration_save', 0, token, payload);
    let checkingMeasurementCredential = false;
    try {
      const current = contextSchema.parse(await rpc('admin_context'));
      const row = current.integration!;
      if (current.state === 'ready' && row.transport_secret && row.provider_uri === site.site_url)
        return { state: 'collecting' };
      if (
        current.state === 'deploying' &&
        row.transport_secret &&
        row.provider_uri === site.site_url
      ) {
        const deployment = await checkEvidence(row.fingerprint);
        if (deployment === 'confirmed') return { state: 'collecting' };
        if (deployment !== 'failed' && !deploymentIsStale(row.updated_at))
          return { state: 'deploying' };
      }
      const store = await managedEditorialStore(db, restaurantId);
      const legal = legalSchema.safeParse(
        await store.query<unknown>('*[_id==$id && _type=="legal"][0]', { id: legalId }),
      );
      if (!legal.success || !legalPublicationReady(legal.data)) {
        await save({ state: 'review' });
        return { state: 'review', setup: 'legal' };
      }

      const provider = googleAnalytics(env);
      const streamOrigin = new URL(site.site_url).origin;
      const displayName = label(restaurantId);
      const properties = row.property_name
        ? [await provider.getProperty(row.property_name)]
        : await provider.findProperties(displayName);
      if (
        properties.length > 1 ||
        properties.some((p) => p.parent !== provider.account || p.displayName !== displayName)
      )
        throw new AnalyticsProviderError(409);
      let property = properties[0];
      if (!property) {
        // A previous POST with uncertain outcome may surface later. Only adopt the exact reserved name.
        if (row.checkpoint === 'creating_property') throw new AnalyticsProviderError(409);
        await save({ checkpoint: 'creating_property' });
        try {
          property = await provider.createProperty(displayName, row.timezone);
        } catch (error) {
          if (error instanceof AnalyticsProviderError && !error.modificationUncertain)
            await save({ checkpoint: 'planned' });
          throw error;
        }
      }
      if (property.parent !== provider.account || property.displayName !== displayName)
        throw new AnalyticsProviderError(409);
      if (!row.property_name) await save({ checkpoint: 'property', property_name: property.name });
      const streams = await provider.findStreams(property.name, displayName);
      if (
        streams.length > 1 ||
        streams.some((s) => !s.name.startsWith(property.name + '/dataStreams/'))
      )
        throw new AnalyticsProviderError(409);
      let stream = streams[0];
      if (!stream) {
        if (row.checkpoint === 'creating_stream' || row.stream_name)
          throw new AnalyticsProviderError(409);
        await save({ checkpoint: 'creating_stream' });
        try {
          stream = await provider.createStream(property.name, displayName, streamOrigin);
        } catch (error) {
          if (error instanceof AnalyticsProviderError && !error.modificationUncertain)
            await save({ checkpoint: 'property' });
          throw error;
        }
      }
      if (
        !stream.name.startsWith(property.name + '/dataStreams/') ||
        (row.stream_name &&
          (row.stream_name !== stream.name ||
            row.measurement_id !== stream.webStreamData.measurementId))
      )
        throw new AnalyticsProviderError(409);
      if (!row.stream_name)
        await save({
          checkpoint: 'stream',
          stream_name: stream.name,
          measurement_id: stream.webStreamData.measurementId,
        });
      if (stream.webStreamData.defaultUri.replace(/\/$/, '') !== streamOrigin)
        await provider.updateStream(stream.name, streamOrigin);
      await provider.configurePrivacy(property.name, stream.name);
      await provider.ensureDimensions(property.name);
      if (!row.transport_secret) {
        checkingMeasurementCredential = true;
        const register = async (action: string, credential?: unknown) => {
          const result = await db.rpc('restaurant_analytics_transport', {
            action,
            target: restaurantId,
            actor,
            lease_id: token,
            credential,
          });
          if (result.error)
            throw new HttpError(503, 'No se pudo registrar la credencial de medición.');
        };
        let secret = await provider.findTransportSecret(stream.name);
        if (!secret) {
          if (row.transport_creating) throw new AnalyticsProviderError(409);
          await register('prepare');
          secret = await provider.createTransportSecret(stream.name);
        }
        await register(
          'save',
          await encryptIntegrationCredential(
            secret,
            restaurantId,
            credentialKeyring(env),
            'analytics',
          ),
        );
        checkingMeasurementCredential = false;
      }
      const endpoint = new URL(
        '/functions/v1/analytics-collect',
        adminSupabaseConfiguration(env).url,
      ).href;
      const previous = await store.query<{
        _rev: string;
        enabled: boolean;
        measurementId: string;
        endpoint?: string;
      } | null>('*[_id==$id][0]{_rev,enabled,measurementId,endpoint}', { id: configId });
      if (
        previous?.enabled !== true ||
        previous?.measurementId !== stream.webStreamData.measurementId ||
        previous.endpoint !== endpoint
      ) {
        await store.mutate([
          { createIfNotExists: { _id: configId, _type: 'restaurantAnalytics', enabled: false } },
          {
            patch: {
              id: configId,
              ...(previous ? { ifRevisionID: previous._rev } : {}),
              set: { enabled: true, measurementId: stream.webStreamData.measurementId, endpoint },
            },
          },
        ]);
      }
      const marker = await store.query<{ _rev: string } | null>('*[_id==$id][0]{_rev}', {
        id: configId,
      });
      if (!marker?._rev) throw new Error('Missing analytics snapshot');
      const fingerprint = await revisionFingerprint(
        site.project_id,
        site.dataset,
        configId,
        marker._rev,
      );
      await save({
        state: 'deploying',
        checkpoint: 'configured',
        provider_uri: site.site_url,
        fingerprint,
      });
      if ((await checkEvidence(fingerprint)) === 'confirmed') {
        await save({ state: 'ready' });
        return { state: 'collecting' };
      }
      const github = githubManagement({
        ...githubProvisioningConfiguration(env),
        workflow: 'deploy.yml',
      });
      await github.dispatch(site.repository, {});
      return { state: 'deploying' };
    } catch (error) {
      const state =
        checkingMeasurementCredential ||
        (error instanceof AnalyticsProviderError && [401, 403, 409, 412].includes(error.status))
          ? 'review'
          : 'temporary_error';
      await save({ state }).catch(() => undefined);
      return { state, ...(checkingMeasurementCredential ? { setup: 'measurement_protocol' } : {}) };
    } finally {
      await release(0, token);
    }
  }

  async function checkEvidence(fingerprint: string | null) {
    if (!fingerprint) return 'waiting';
    const target = await db
      .from('website_deployments')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .eq('enabled', true)
      .maybeSingle();
    if (target.error || !target.data) return 'waiting';
    const result = await db
      .from('website_deployment_runs')
      .select('state')
      .eq('deployment_id', target.data.id)
      .contains('fingerprints', [fingerprint])
      .in('state', ['succeeded', 'failed'])
      .order('started_at', { ascending: false })
      .limit(15);
    if (result.data?.some((row) => row.state === 'succeeded')) return 'confirmed';
    if (result.data?.some((row) => row.state === 'failed')) return 'failed';
    return 'waiting';
  }

  function response(c: Context, days: AnalyticsPeriod, stale = false): AnalyticsResponse {
    if (
      ['review', 'temporary_error'].includes(c.state) &&
      c.integration?.transport_creating &&
      !c.integration.transport_secret
    ) {
      return { state: 'review', setup: 'measurement_protocol' };
    }
    const report = c.cache?.report;
    if (!report)
      return {
        state: c.state === 'ready' ? 'collecting' : c.state === 'trashed' ? 'suspended' : c.state,
      };
    const collecting =
      c.integration?.enabled_at && Date.now() - Date.parse(c.integration.enabled_at) < 48 * 3600000;
    return {
      state: Object.values(report.current).some((value) => value > 0)
        ? 'available'
        : collecting
          ? 'collecting'
          : 'empty',
      report,
      updatedAt: c.cache?.fetched_at,
      ...(c.cache?.fetched_at && c.integration?.timezone
        ? {
            range: analyticsRange(days, c.integration.timezone, c.cache.fetched_at),
          }
        : {}),
      stale,
    };
  }
  async function report(days: AnalyticsPeriod): Promise<AnalyticsResponse> {
    let c = contextSchema.parse(await rpc('report_context', days));
    if (c.state === 'deploying') {
      // Only a privileged actor can update technical state. Readers can use confirmed evidence.
      const evidence = await checkEvidence(c.integration?.fingerprint ?? null);
      if (evidence === 'failed' || (c.integration && deploymentIsStale(c.integration.updated_at)))
        return { state: 'temporary_error' };
      if (evidence === 'confirmed') return { state: 'collecting' };
    }
    if (c.state !== 'ready' || !c.integration?.property_name) return response(c, days);
    if (c.fresh) return response(c, days);
    if (!c.can_retry)
      return c.cache?.report ? response(c, days, true) : { state: 'temporary_error' };
    const lock = z
      .uuid()
      .nullable()
      .parse(await rpc('report_lock', days));
    if (!lock) return c.cache?.report ? response(c, days, true) : { state: 'collecting' };
    try {
      const report = await googleAnalytics(env).getReport(c.integration.property_name, days);
      await rpc('report_save', days, lock, report);
      c = contextSchema.parse(await rpc('report_context', days));
      return response(c, days);
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) throw error;
      if (c.cache?.report) return response(c, days, true);
      return {
        state:
          error instanceof AnalyticsProviderError && [401, 403, 412].includes(error.status)
            ? 'review'
            : 'temporary_error',
      };
    } finally {
      await release(days, lock);
    }
  }

  async function technicalState() {
    const current = contextSchema.parse(await rpc('admin_context'));
    return current.state === 'ready' && !current.integration?.transport_secret
      ? 'pending'
      : current.state;
  }

  async function suspend() {
    const current = contextSchema.parse(await rpc('admin_context'));
    if (!current.integration?.measurement_id || current.state === 'trashed') return;
    const site = await website();
    if (!site) return;
    const lock = z
      .uuid()
      .nullable()
      .parse(await rpc('lifecycle_lock'));
    if (!lock) return;
    try {
      const store = await managedEditorialStore(db, restaurantId);
      const marker = await store.query<{
        _rev: string;
        enabled: boolean;
        measurementId: string;
        endpoint?: string;
      } | null>('*[_id==$id][0]{_rev,enabled,measurementId}', { id: configId });
      if (marker && marker.measurementId !== current.integration.measurement_id)
        throw new AnalyticsProviderError(409);
      if (marker?.enabled)
        await store.mutate([
          { patch: { id: configId, ifRevisionID: marker._rev, set: { enabled: false } } },
        ]);
      if (marker) {
        const github = githubManagement({
          ...githubProvisioningConfiguration(env),
          workflow: 'deploy.yml',
        });
        await github.dispatch(site.repository, {});
      }
      await rpc('lifecycle_save', 0, lock, { state: 'suspended' });
    } finally {
      await release(0, lock);
    }
  }

  async function retire(removalLease: string) {
    const defined = integration.nullable().parse(await rpc('retire_context', 0, removalLease));
    if (!defined) return;
    if (!defined.property_name && defined.checkpoint === 'planned') return;
    const lock = z
      .uuid()
      .nullable()
      .parse(await rpc('lifecycle_lock'));
    if (!lock) throw new AnalyticsProviderError(409);
    try {
      const status = contextSchema.parse(await rpc('admin_context')).state;
      if (status === 'trashed') return;
      const provider = googleAnalytics(env);
      const matches = await provider.findProperties(label(restaurantId), true);
      if (
        matches.length !== 1 ||
        matches[0].parent !== provider.account ||
        (defined.property_name && matches[0].name !== defined.property_name)
      )
        throw new AnalyticsProviderError(409);
      if (!matches[0].deleteTime) await provider.deleteProperty(matches[0].name);
      await rpc('lifecycle_save', 0, lock, { state: 'trashed' });
    } finally {
      await release(0, lock);
    }
  }
  return { configure, report, technicalState, suspend, retire };
}

export function runAnalyticsInBackground(operation: Promise<unknown>) {
  const task = operation.catch(() =>
    console.warn('Analytics: technical integration needs attention'),
  );
  const runtime = (
    globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(task: Promise<unknown>): void } }
  ).EdgeRuntime;
  if (runtime) runtime.waitUntil(task);
  return task;
}

export async function syncAnalyticsDomain(
  db: SupabaseClient,
  restaurantId: string,
  deploymentId: string,
) {
  const request = (operation: string) =>
    db.rpc('restaurant_analytics_operation', {
      operation,
      target: restaurantId,
      token: deploymentId,
      actor: null,
    });
  const result = await request('domain_context');
  if (result.error || !result.data) return;
  const setting = z.object({ site_url: z.url(), integration }).parse(result.data);
  const row = setting.integration;
  if (!row.property_name || !row.stream_name || row.provider_uri === setting.site_url) return;
  try {
    const provider = googleAnalytics(env);
    const property = await provider.getProperty(row.property_name);
    if (property.parent !== provider.account || property.displayName !== label(restaurantId))
      throw new AnalyticsProviderError(409);
    const streams = await provider.findStreams(property.name, label(restaurantId));
    if (
      streams.length !== 1 ||
      streams[0].name !== row.stream_name ||
      streams[0].webStreamData.measurementId !== row.measurement_id
    )
      throw new AnalyticsProviderError(409);
    await provider.updateStream(row.stream_name, new URL(setting.site_url).origin);
    await request('domain_saved');
  } catch {
    await request('domain_error');
  }
}

// Called only after the registered repository has reported an approved deployment via OIDC.
export async function startAnalyticsForApprovedWebsite(
  db: SupabaseClient,
  restaurantId: string,
  repository: string,
) {
  const provision = await db
    .from('restaurant_provisioning_jobs')
    .select('created_by')
    .eq('restaurant_id', restaurantId)
    .eq('repository', repository)
    .eq('status', 'succeeded')
    .eq('stage', 'completed')
    .maybeSingle();
  if (provision.error || !provision.data) return;
  const service = restaurantAnalytics(db, restaurantId, provision.data.created_by);
  if ((await service.technicalState()) === 'pending') await service.configure();
}
