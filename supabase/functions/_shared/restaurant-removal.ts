import { z } from 'zod';
import {
  removalJob,
  removalPreview,
  removalRequest,
  type RemovalError,
  type RemovalPlan,
} from '../../../shared/restaurant-removal.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import type { EnvironmentReader } from './environment.ts';
import {
  provisioningBackoff,
  retryAfterMs,
  type ProvisioningSleep,
} from './provisioning-backoff.ts';

type Operation = 'list' | 'preview' | 'start' | 'claim' | 'advance' | 'fail';
type Args = {
  target?: string;
  confirmation?: string;
  digest?: string;
  lease?: string;
  outcome?: string;
};

export class RemovalFailure extends Error {
  constructor(
    readonly code: RemovalError,
    readonly delay: number | null = null,
  ) {
    super(code);
  }
}

export function restaurantRemovalProviders(
  env: EnvironmentReader,
  fetcher: typeof fetch = fetch,
  wait?: ProvisioningSleep,
) {
  function required(name: string) {
    const value = env(name)?.trim();
    if (!value) throw new RemovalFailure('configuration');
    return value;
  }

  async function request(url: string, token: string, method: 'GET' | 'DELETE', github = false) {
    return provisioningBackoff(
      async () => {
        let response: Response;
        try {
          response = await fetcher(url, {
            method,
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
            headers: {
              Authorization: 'Bearer ' + token,
              Accept: github ? 'application/vnd.github+json' : 'application/json',
              ...(github ? { 'X-GitHub-Api-Version': '2022-11-28' } : {}),
            },
          });
        } catch {
          throw new RemovalFailure('temporary', method === 'GET' ? 0 : null);
        }
        if (response.status === 404) throw new RemovalFailure('unverified');
        if (
          response.status === 429 ||
          (github && response.status === 403 && response.headers.has('retry-after'))
        )
          throw new RemovalFailure('temporary', retryAfterMs(response.headers.get('retry-after')));
        if (response.status === 401 || response.status === 403)
          throw new RemovalFailure('permissions');
        if (response.status >= 500 || response.status === 408)
          throw new RemovalFailure('temporary', method === 'GET' ? 0 : null);
        if (!response.ok) throw new RemovalFailure('provider');
        return response;
      },
      (error) => (error instanceof RemovalFailure ? error.delay : null),
      wait,
    );
  }

  async function readJson(response: Response) {
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new RemovalFailure('provider');
    }
  }

  async function githubRepository(plan: RemovalPlan, remove: boolean) {
    const { repository, repository_id: expectedId } = plan;
    const owner = required('GITHUB_REPOSITORY_OWNER');
    const templateId = required('GITHUB_TEMPLATE_REPOSITORY_ID');
    if (
      !repository ||
      !expectedId ||
      expectedId === templateId ||
      repository.split('/')[0].toLowerCase() !== owner.toLowerCase()
    )
      throw new RemovalFailure('ownership');
    const token = required('GITHUB_PROVISIONER_TOKEN');
    const url =
      'https://api.github.com/repos/' + repository.split('/').map(encodeURIComponent).join('/');
    const response = await request(url, token, 'GET', true);
    const parsed = z
      .object({
        id: z.union([z.number().int().positive(), z.string()]),
        full_name: z.string(),
        is_template: z.boolean().optional(),
      })
      .safeParse(await readJson(response));
    if (
      !parsed.success ||
      String(parsed.data.id) !== expectedId ||
      parsed.data.full_name.toLowerCase() !== repository.toLowerCase() ||
      parsed.data.is_template
    )
      throw new RemovalFailure('ownership');
    const scopes = response.headers.get('x-oauth-scopes');
    if (
      scopes !== null &&
      scopes.trim() &&
      !scopes.split(',').some((scope) => scope.trim() === 'delete_repo')
    )
      throw new RemovalFailure('permissions');
    if (remove && (await request(url, token, 'DELETE', true)).status !== 204)
      throw new RemovalFailure('unverified');
  }

  async function sanityProject(plan: RemovalPlan, remove: boolean) {
    const { project_id: projectId } = plan;
    const organization = required('SANITY_PROVISIONING_ORGANIZATION_ID');
    const token = required('SANITY_PROVISIONER_TOKEN');
    if (!projectId || ['hfa8zkyw', 'lr4la5n6', 'lvtvr3ef'].includes(projectId))
      throw new RemovalFailure('ownership');
    const url = 'https://api.sanity.io/v2021-06-07/projects/' + encodeURIComponent(projectId);
    const parsed = z
      .object({ id: z.string(), organizationId: z.string() })
      .safeParse(await readJson(await request(url + '?includeMembers=false', token, 'GET')));
    if (
      !parsed.success ||
      parsed.data.id !== projectId ||
      parsed.data.organizationId !== organization
    )
      throw new RemovalFailure('ownership');
    const permissions = z
      .array(z.string())
      .safeParse(await readJson(await request(url + '/permissions', token, 'GET')));
    if (!permissions.success || !permissions.data.includes('manageProject'))
      throw new RemovalFailure('permissions');
    const datasets = z
      .array(z.object({ name: z.string() }))
      .safeParse(await readJson(await request(url + '/datasets', token, 'GET')));
    if (!datasets.success || datasets.data.length !== 1 || datasets.data[0].name !== plan.dataset)
      throw new RemovalFailure('ownership');
    if (remove) {
      const result = await readJson(await request(url, token, 'DELETE'));
      if (!z.object({ deleted: z.literal(true) }).safeParse(result).success)
        throw new RemovalFailure('unverified');
    }
  }

  return { githubRepository, sanityProject };
}

export async function executeRestaurantRemoval(
  raw: unknown,
  dependencies: {
    rpc(operation: Operation, args?: Args): Promise<unknown>;
    providers: ReturnType<typeof restaurantRemovalProviders>;
    wait?: ProvisioningSleep;
  },
) {
  const request = removalRequest.parse(raw);
  const { rpc, providers } = dependencies;
  if (request.operation === 'removal_list') return z.array(removalJob).parse(await rpc('list'));
  const target = request.payload.restaurant_id;
  if (request.operation === 'removal_preview')
    return removalPreview.parse(await rpc('preview', { target }));
  if (request.operation === 'removal_start') {
    const { confirmation, digest } = request.payload;
    const preview = removalPreview.parse(await rpc('preview', { target }));
    if ('job' in preview) return preview;
    if (preview.plan.blocked || preview.digest !== digest || preview.plan.slug !== confirmation)
      throw new HttpError(
        409,
        'Revisa el resumen actualizado y escribe el identificador exacto del restaurante.',
      );
    try {
      if (preview.plan.repository) await providers.githubRepository(preview.plan, false);
      if (preview.plan.project_id) await providers.sanityProject(preview.plan, false);
    } catch (error) {
      const code = error instanceof RemovalFailure ? error.code : 'provider';
      throw new HttpError(
        409,
        `No se pudo verificar el recurso (${code}). El restaurante sigue sin cambios.`,
      );
    }
    return removalPreview.parse(await rpc('start', { target, confirmation, digest }));
  }

  const claim = z
    .object({ job: removalJob, lease: z.uuid().nullable() })
    .parse(await rpc('claim', { target }));
  let { job } = claim;
  const { lease } = claim;
  if (!lease) return job;
  const advance = (outcome: string) =>
    provisioningBackoff(
      async () => removalJob.parse(await rpc('advance', { target, lease, outcome })),
      (error) =>
        error instanceof RemovalFailure && error.code === 'database' ? error.delay : null,
      dependencies.wait,
    );
  try {
    if (job.stage === 'github') {
      await providers.sanityProject(job.plan, false);
      await providers.githubRepository(job.plan, true);
      job = await advance('github');
    }
    if (job.stage === 'sanity') {
      await providers.sanityProject(job.plan, true);
      job = await advance('sanity');
    }
    if (job.stage === 'database') job = await advance('database');
    return job;
  } catch (error) {
    const outcome = error instanceof RemovalFailure ? error.code : 'database';
    return removalJob.parse(await rpc('fail', { target, lease, outcome }));
  }
}
