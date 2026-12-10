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

type Operation =
  'list' | 'preview' | 'start' | 'claim' | 'advance' | 'fail' | 'confirm_sanity' | 'record_github';
type Args = {
  target?: string;
  confirmation?: string;
  digest?: string;
  lease?: string;
  outcome?: string;
  expected_stage?: 'github' | 'sanity' | 'database';
};

type ProviderStep =
  | 'github_repository'
  | 'github_delete'
  | 'sanity_project'
  | 'sanity_permissions'
  | 'sanity_datasets'
  | 'sanity_organization'
  | 'sanity_inventory'
  | 'sanity_content';

export class RemovalFailure extends Error {
  constructor(
    readonly code: RemovalError,
    readonly delay: number | null = null,
    readonly step?: ProviderStep,
    readonly status?: number,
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

  async function request(
    url: string,
    token: string,
    method: 'GET' | 'DELETE',
    step: ProviderStep,
    expectedAbsence = false,
  ) {
    const github = step.startsWith('github_');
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
          throw new RemovalFailure(
            method === 'GET' ? 'temporary' : 'unverified',
            method === 'GET' ? 0 : null,
            step,
          );
        }
        if (response.status === 404) {
          if (expectedAbsence) return response;
          throw new RemovalFailure('unverified', null, step, response.status);
        }
        if (
          response.status === 429 ||
          (github && response.status === 403 && response.headers.has('retry-after'))
        )
          throw new RemovalFailure(
            'temporary',
            retryAfterMs(response.headers.get('retry-after')),
            step,
            response.status,
          );
        if (response.status === 401 || response.status === 403)
          throw new RemovalFailure('permissions', null, step, response.status);
        if (response.status >= 500 || response.status === 408)
          throw new RemovalFailure(
            method === 'GET' ? 'temporary' : 'unverified',
            method === 'GET' ? 0 : null,
            step,
            response.status,
          );
        if (!response.ok) throw new RemovalFailure('provider', null, step, response.status);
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
    const response = await request(url, token, 'GET', 'github_repository');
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
      throw new RemovalFailure('permissions', null, 'github_repository');
    if (remove && (await request(url, token, 'DELETE', 'github_delete')).status !== 204)
      throw new RemovalFailure('unverified');
  }

  function sanityTarget(plan: RemovalPlan) {
    const { project_id: project, dataset } = plan;
    const organization = required('SANITY_PROVISIONING_ORGANIZATION_ID');
    if (
      !project ||
      !dataset ||
      !/^[a-z0-9_-]{1,64}$/.test(dataset) ||
      ['hfa8zkyw', 'lr4la5n6'].includes(project)
    )
      throw new RemovalFailure('ownership');
    if (
      project === 'lvtvr3ef' &&
      !(
        plan.restaurant_id === '00ba7e95-9bd0-4df4-bd53-f76855c5e91f' &&
        plan.slug === 'abretucorazon' &&
        dataset === 'production' &&
        plan.repository === 'EduardoCR90/abretucorazon-restaurant' &&
        plan.repository_id === '1444959693'
      )
    )
      throw new RemovalFailure('ownership');
    const token = required('SANITY_PROVISIONER_TOKEN');
    const url = 'https://api.sanity.io/v2021-06-07/projects/' + encodeURIComponent(project);
    const content = `https://${project}.api.sanity.io/v2021-06-07/data/query/${encodeURIComponent(dataset)}?query=1`;
    return { project, dataset, organization, token, url, content };
  }

  async function organizationInventory(target: ReturnType<typeof sanityTarget>) {
    const { organization, token } = target;
    const account = await request(
      'https://api.sanity.io/v2025-05-14/organizations/' +
        encodeURIComponent(organization) +
        '?includeMembers=false&includeFeatures=false',
      token,
      'GET',
      'sanity_organization',
    );
    const org = z.object({ id: z.string() }).safeParse(await readJson(account));
    if (!org.success || org.data.id !== organization)
      throw new RemovalFailure('unverified', null, 'sanity_organization');
    const filter = new URLSearchParams({
      organizationId: organization,
      includeMembers: 'false',
      includeFeatures: 'false',
    });
    const response = await request(
      'https://api.sanity.io/v2025-09-22/projects?' + filter,
      token,
      'GET',
      'sanity_inventory',
    );
    const inventory = z
      .array(z.object({ id: z.string(), organizationId: z.string() }))
      .safeParse(await readJson(response));
    if (
      !inventory.success ||
      response.headers.has('link') ||
      inventory.data.some((item) => item.organizationId !== organization)
    )
      throw new RemovalFailure('unverified', null, 'sanity_inventory');
    return inventory.data;
  }

  async function sanityProject(plan: RemovalPlan) {
    const target = sanityTarget(plan);
    const { url, token, project, organization, dataset, content } = target;
    const parsed = z
      .object({ id: z.string(), organizationId: z.string() })
      .safeParse(
        await readJson(
          await request(url + '?includeMembers=false', token, 'GET', 'sanity_project'),
        ),
      );
    if (
      !parsed.success ||
      parsed.data.id !== project ||
      parsed.data.organizationId !== organization
    )
      throw new RemovalFailure('ownership');
    const permissions = z
      .array(z.string())
      .safeParse(
        await readJson(await request(url + '/permissions', token, 'GET', 'sanity_permissions')),
      );
    if (!permissions.success || !permissions.data.includes('manageProject'))
      throw new RemovalFailure('permissions', null, 'sanity_permissions');
    const datasets = z
      .array(z.object({ name: z.string() }))
      .safeParse(await readJson(await request(url + '/datasets', token, 'GET', 'sanity_datasets')));
    if (!datasets.success || datasets.data.length !== 1 || datasets.data[0].name !== dataset)
      throw new RemovalFailure('ownership');
    if (!(await organizationInventory(target)).some((item) => item.id === project))
      throw new RemovalFailure('unverified', null, 'sanity_inventory');
    const baseline = z
      .object({ result: z.literal(1) })
      .safeParse(await readJson(await request(content, token, 'GET', 'sanity_content')));
    if (!baseline.success) throw new RemovalFailure('unverified', null, 'sanity_content');
  }

  async function sanityAbsent(plan: RemovalPlan) {
    const target = sanityTarget(plan);
    const { url, token, project, dataset, content } = target;
    if ((await organizationInventory(target)).some((item) => item.id === project))
      throw new RemovalFailure('provider', null, 'sanity_inventory');
    const projectResponse = await request(
      url + '?includeMembers=false',
      token,
      'GET',
      'sanity_project',
      true,
    );
    if (projectResponse.status !== 404)
      throw new RemovalFailure('provider', null, 'sanity_project', projectResponse.status);
    const projectError = z
      .object({
        message: z.string().optional(),
        error: z.union([z.string(), z.object({ message: z.string() })]).optional(),
      })
      .safeParse(await readJson(projectResponse).catch(() => null));
    const exactAbsence = [
      `Project with ID "${project}" not found`,
      `Project "${project}" not found`,
    ];
    if (
      !projectError.success ||
      ![
        projectError.data.message,
        typeof projectError.data.error === 'string'
          ? projectError.data.error
          : projectError.data.error?.message,
      ].some((message) => message && exactAbsence.includes(message.replace(/\.$/, '')))
    )
      throw new RemovalFailure('unverified', null, 'sanity_project', 404);
    const contentResponse = await request(content, token, 'GET', 'sanity_content', true);
    if (contentResponse.status !== 404)
      throw new RemovalFailure('provider', null, 'sanity_content', contentResponse.status);
    const contentError = z
      .object({ error: z.literal('Dataset not found'), message: z.string() })
      .safeParse(await readJson(contentResponse));
    if (
      !contentError.success ||
      contentError.data.message.replace(/\.$/, '') !==
        `Dataset "${dataset}" not found for project ID "${project}"`
    )
      throw new RemovalFailure('unverified', null, 'sanity_content', 404);
  }

  return { githubRepository, sanityProject, sanityAbsent };
}

function reportRemovalFailure(target: string, stage: string, error: unknown) {
  const failure = error instanceof RemovalFailure ? error : null;
  console.warn(
    JSON.stringify({
      event: 'restaurant_removal_failure',
      restaurantId: target,
      stage,
      code: failure?.code ?? 'provider',
      operation: failure?.step ?? null,
      httpStatus: failure?.status ?? null,
    }),
  );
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
      if (preview.plan.project_id) await providers.sanityProject(preview.plan);
    } catch (error) {
      reportRemovalFailure(target, 'verification', error);
      const code = error instanceof RemovalFailure ? error.code : 'provider';
      throw new HttpError(
        409,
        `No se pudo verificar el recurso (${code}). El restaurante sigue sin cambios.`,
      );
    }
    return removalPreview.parse(await rpc('start', { target, confirmation, digest }));
  }

  const verifyingSanity = request.operation === 'removal_verify_sanity';
  const existing = removalPreview.parse(await rpc('preview', { target }));
  if (!('job' in existing))
    throw new HttpError(409, 'Inicia primero la eliminación del restaurante.');
  if (existing.job.stage === 'completed') return existing.job;
  if (!verifyingSanity && existing.job.stage === 'sanity') return existing.job;
  if (verifyingSanity && existing.job.stage === 'github')
    throw new HttpError(409, 'Completa primero el paso de GitHub.');
  const claim = z
    .object({ job: removalJob, lease: z.uuid().nullable() })
    .parse(await rpc('claim', { target, expected_stage: existing.job.stage }));
  let { job } = claim;
  const { lease } = claim;
  if (!lease) return job;
  const advance = (outcome: string) =>
    provisioningBackoff(
      async () =>
        removalJob.parse(
          await rpc(
            outcome === 'sanity'
              ? 'confirm_sanity'
              : outcome === 'github'
                ? 'record_github'
                : 'advance',
            {
              target,
              lease,
              ...(outcome === 'sanity' || outcome === 'github'
                ? { expected_stage: outcome }
                : { outcome }),
            },
          ),
        ),
      (error) =>
        error instanceof RemovalFailure && error.code === 'database' ? error.delay : null,
      dependencies.wait,
    );
  try {
    if (job.stage === 'github') {
      await providers.sanityProject(job.plan);
      await providers.githubRepository(job.plan, true);
      job = await advance('github');
    }
    if (job.stage === 'sanity' && verifyingSanity) {
      await providers.sanityAbsent(job.plan);
      job = await advance('sanity');
    }
    if (job.stage === 'database') job = await advance('database');
    return job;
  } catch (error) {
    const outcome = error instanceof RemovalFailure ? error.code : 'database';
    reportRemovalFailure(target, job.stage, error);
    const failed = removalJob.parse(await rpc('fail', { target, lease, outcome }));
    if (verifyingSanity && job.stage === 'sanity') {
      if (
        outcome === 'provider' &&
        error instanceof RemovalFailure &&
        error.step &&
        (error.status === undefined || error.status === 200) &&
        ['sanity_inventory', 'sanity_project', 'sanity_content'].includes(error.step)
      )
        throw new HttpError(
          409,
          'Sanity todavía devuelve el proyecto o su contenido. Comprueba el proyecto en Sanity Manage.',
        );
      if (outcome === 'unverified')
        throw new HttpError(
          409,
          'Sanity no devolvió evidencia suficiente de la baja. El expediente se conserva.',
        );
    }
    return failed;
  }
}
