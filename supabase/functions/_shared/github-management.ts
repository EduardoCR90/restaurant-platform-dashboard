import { z } from 'zod';
import type { AstroProvisioningErrorCode } from '../../../shared/astro-provisioning.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import {
  provisioningBackoff,
  retryAfterMs,
  type ProvisioningSleep,
} from './provisioning-backoff.ts';
import type { EnvironmentReader } from './environment.ts';

const repositoryName = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
const numeric = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]+$/)]);
const repositorySchema = z
  .object({
    id: numeric,
    full_name: repositoryName,
    private: z.boolean(),
    default_branch: z.string().min(1),
    owner: z.object({ login: z.string().min(1) }).passthrough(),
    is_template: z.boolean().optional(),
    template_repository: z
      .object({ id: numeric, full_name: repositoryName })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const commitSchema = z.object({
  sha,
  commit: z.object({ tree: z.object({ sha }) }),
  parents: z.array(z.object({ sha })),
});
const blobId = z.object({ sha });
const gitTreeSchema = z.object({
  truncated: z.literal(false),
  tree: z.array(
    z.object({
      path: z.string().min(1),
      mode: z.string(),
      type: z.enum(['blob', 'tree', 'commit']),
      sha,
    }),
  ),
});
const gitBlobSchema = z.object({ encoding: z.literal('base64'), content: z.string() });
type GithubRevision = z.infer<typeof commitSchema>;
const contentSchema = z
  .object({
    type: z.literal('file'),
    encoding: z.literal('base64'),
    content: z.string(),
    size: z.number().int().nonnegative().max(100000),
  })
  .passthrough();
const pagesSchema = z
  .object({
    html_url: z.url(),
    build_type: z.literal('workflow'),
    cname: z.string().nullable().optional(),
    https_enforced: z.boolean().optional(),
    https_certificate: z.object({ state: z.string() }).nullable().optional(),
  })
  .passthrough();

export type GithubRepository = {
  id: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  owner: string;
  isTemplate: boolean;
  templateRepositoryId: string | null;
};

export type GithubManagement = {
  owner: string;
  visibility: 'private' | 'public';
  templateRepository: string;
  templateRepositoryId: string;
  workflow: string;
  getRepository(repository: string): Promise<GithubRepository | null>;
  getRevision(repository: string, ref: string): Promise<GithubRevision | null>;
  pinSource(repository: string, approved: GithubRevision): Promise<void>;
  generateRepository(name: string, description: string): Promise<GithubRepository>;
  dispatch(repository: string, inputs: Record<string, string>): Promise<void>;
  readFile(repository: string, path: string, ref: string): Promise<Uint8Array>;
  enablePages(repository: string): Promise<{ url: string }>;
};

export class GithubManagementError extends Error {
  constructor(
    readonly code: AstroProvisioningErrorCode,
    readonly retryable: boolean,
    readonly ambiguous = false,
    readonly status?: number,
    readonly delay = 0,
  ) {
    super(code);
  }
}

function required(env: EnvironmentReader, name: string) {
  const value = env(name)?.trim();
  if (!value) throw new HttpError(503, `Configuración backend pendiente: ${name}`);
  return value;
}

export function githubProvisioningConfiguration(env: EnvironmentReader) {
  const token = required(env, 'GITHUB_PROVISIONER_TOKEN');
  if (token.length < 20) throw new HttpError(503, 'Credencial GitHub de backend inválida');
  const owner = z
    .string()
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/)
    .parse(required(env, 'GITHUB_REPOSITORY_OWNER'));
  const templateRepository = repositoryName.parse(required(env, 'GITHUB_TEMPLATE_REPOSITORY'));
  const templateRepositoryId = z
    .string()
    .regex(/^[1-9][0-9]+$/)
    .parse(required(env, 'GITHUB_TEMPLATE_REPOSITORY_ID'));
  const workflow = z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\.yml$/)
    .parse(env('GITHUB_INSTANCE_BOOTSTRAP_WORKFLOW')?.trim() || 'bootstrap-instance.yml');
  const visibility = z
    .enum(['private', 'public'])
    .parse(env('GITHUB_INSTANCE_VISIBILITY')?.trim() || 'private');
  return { token, owner, templateRepository, templateRepositoryId, workflow, visibility };
}

function mappedStatus(response: Response, operation: 'read' | 'write') {
  const { status, headers } = response;
  const delay = retryAfterMs(headers.get('retry-after'));
  if (
    status === 429 ||
    (status === 403 && (headers.has('retry-after') || headers.get('x-ratelimit-remaining') === '0'))
  ) {
    const reset =
      headers.get('x-ratelimit-remaining') === '0'
        ? retryAfterMs(new Date(Number(headers.get('x-ratelimit-reset')) * 1000).toUTCString())
        : 0;
    return new GithubManagementError('connection', true, false, status, Math.max(delay, reset));
  }
  if (status === 401) return new GithubManagementError('credentials', false, false, status);
  if (status === 403) return new GithubManagementError('permissions', false, false, status);
  if (status === 409 || status === 422)
    return new GithubManagementError('repository_conflict', false, false, status);
  if (status === 408 || status >= 500)
    return new GithubManagementError('connection', true, operation === 'write', status, delay);
  return new GithubManagementError('provider_response', false, false, status);
}

function asRepository(input: unknown): GithubRepository {
  const parsed = repositorySchema.safeParse(input);
  if (!parsed.success) throw new GithubManagementError('provider_response', false, true);
  const value = parsed.data;
  return {
    id: String(value.id),
    fullName: value.full_name,
    private: value.private,
    defaultBranch: value.default_branch,
    owner: value.owner.login,
    isTemplate: value.is_template === true,
    templateRepositoryId: value.template_repository ? String(value.template_repository.id) : null,
  };
}

export function githubManagement(
  configuration: ReturnType<typeof githubProvisioningConfiguration>,
  fetcher: typeof fetch = fetch,
  wait?: ProvisioningSleep,
): GithubManagement & {
  getPages(repository: string): Promise<z.infer<typeof pagesSchema> | null>;
} {
  const callOnce = async (
    path: string,
    options: RequestInit = {},
    allowed: number[] = [200],
    operation: 'read' | 'write' = 'read',
  ) => {
    let response: Response;
    try {
      response = await fetcher(`https://api.github.com${path}`, {
        ...options,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${configuration.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(operation === 'read' ? 5000 : 15000),
        redirect: 'error',
      });
    } catch {
      throw new GithubManagementError('connection', true, operation === 'write');
    }
    if (!allowed.includes(response.status)) throw mappedStatus(response, operation);
    if (response.status === 404) return null;
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw new GithubManagementError('provider_response', false, operation === 'write');
    }
  };
  const transient = (error: unknown) =>
    error instanceof GithubManagementError && error.retryable && !error.ambiguous
      ? error.delay
      : null;
  const call = (
    path: string,
    options: RequestInit = {},
    allowed = [200],
    operation: 'read' | 'write' = 'read',
  ) =>
    provisioningBackoff(
      () => callOnce(path, options, allowed, operation),
      (error) =>
        operation === 'read' ||
        (error instanceof GithubManagementError && (error.status === 429 || error.status === 403))
          ? transient(error)
          : null,
      wait,
    );
  const repoPath = (repository: string) => `/repos/${repositoryName.parse(repository)}`;
  const getRepository = async (repository: string) => {
    const result = await call(repoPath(repository), {}, [200, 404]);
    return result ? asRepository(result) : null;
  };
  const pages = async (repository: string) => {
    const result = await call(`${repoPath(repository)}/pages`, {}, [200, 404]);
    if (!result) return null;
    const parsed = pagesSchema.safeParse(result);
    if (!parsed.success) throw new GithubManagementError('pages', false, true);
    return parsed.data;
  };
  async function getRevision(repository: string, ref: string) {
    const result = await call(
      `${repoPath(repository)}/commits/${encodeURIComponent(ref)}`,
      {},
      [200, 404],
    );
    return result ? commitSchema.parse(result) : null;
  }
  async function pinSource(repository: string, approved: GithubRevision) {
    const target = repoPath(repository);
    const upstream = repoPath(configuration.templateRepository);
    const current = await provisioningBackoff(
      async () => {
        try {
          const head = await getRevision(repository, 'main');
          if (head) return head;
          throw new GithubManagementError('connection', true, false, 404);
        } catch (error) {
          // A verified template-generated repository can be temporarily empty while GitHub
          // indexes its first commit. A conflict on any write still fails closed.
          if (error instanceof GithubManagementError && error.status === 409)
            throw new GithubManagementError('connection', true, false, error.status);
          throw error;
        }
      },
      transient,
      wait,
    );
    const expectedTree = approved.commit.tree.sha;
    if (current.commit.tree.sha === expectedTree) return;
    // A GitHub-generated repository starts with one snapshot. Never replace later work.
    if (current.parents.length !== 0)
      throw new GithubManagementError('repository_conflict', false, true);

    async function tree(path: string, id: string) {
      const value = gitTreeSchema.safeParse(await call(`${path}/git/trees/${id}?recursive=1`));
      if (!value.success || value.data.tree.some((entry) => entry.type === 'commit'))
        throw new GithubManagementError('template_mismatch', false, true);
      return value.data.tree.filter((entry) => entry.type === 'blob');
    }
    const [existing, desired] = await Promise.all([
      tree(target, current.commit.tree.sha),
      tree(upstream, expectedTree),
    ]);
    const present = new Set(existing.map((entry) => entry.sha));
    const missing = [...new Set(desired.map((entry) => entry.sha))].filter(
      (id) => !present.has(id),
    );
    const write = (location: string, body: unknown, method = 'POST', status = 201) =>
      call(
        `${target}${location}`,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        [status],
        'write',
      );

    const writeObject = async (location: string, body: unknown) => {
      try {
        return blobId.parse(await write(location, body));
      } catch (error) {
        // An interrupted object write cannot publish or change the repository.
        if (error instanceof GithubManagementError && error.ambiguous && error.retryable)
          throw new GithubManagementError(error.code, true);
        throw error;
      }
    };
    for (let offset = 0; offset < missing.length; offset += 6) {
      await Promise.all(
        missing.slice(offset, offset + 6).map(async (id) => {
          const blob = gitBlobSchema.parse(await call(`${upstream}/git/blobs/${id}`));
          // Uploading immutable objects is safe to repeat and does not change any branch.
          const uploaded = await writeObject('/git/blobs', blob);
          if (uploaded.sha !== id)
            throw new GithubManagementError('template_mismatch', false, true);
        }),
      );
    }
    const createdTree = await writeObject('/git/trees', { tree: desired });
    if (createdTree.sha !== expectedTree)
      throw new GithubManagementError('template_mismatch', false, true);
    const commit = await writeObject('/git/commits', {
      message: `Pin restaurant template ${approved.sha}`,
      tree: expectedTree,
      parents: [current.sha],
    });
    try {
      await write('/git/refs/heads/main', { sha: commit.sha, force: false }, 'PATCH', 200);
    } catch (error) {
      if (!(error instanceof GithubManagementError) || !error.ambiguous) throw error;
      const settled = await getRevision(repository, 'main');
      if (settled?.sha === commit.sha) return;
      if (settled?.sha === current.sha && error.retryable)
        throw new GithubManagementError(error.code, true);
      throw new GithubManagementError('repository_conflict', false, true);
    }
  }
  return {
    getPages: pages,
    owner: configuration.owner,
    visibility: configuration.visibility,
    templateRepository: configuration.templateRepository,
    templateRepositoryId: configuration.templateRepositoryId,
    workflow: configuration.workflow,
    getRepository,
    getRevision,
    pinSource,
    async generateRepository(name, description) {
      const result = await call(
        `${repoPath(configuration.templateRepository)}/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: configuration.owner,
            name,
            description,
            private: configuration.visibility === 'private',
            include_all_branches: false,
          }),
        },
        [201],
        'write',
      );
      return asRepository(result);
    },
    async dispatch(repository, inputs) {
      const bootstrap = typeof inputs.request_id === 'string';
      const repo = repoPath(repository);
      const workflow = encodeURIComponent(configuration.workflow);
      const path = `${repo}/actions/workflows/${workflow}/dispatches`;
      const send = () =>
        callOnce(
          path,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ref: 'main', inputs }),
          },
          [204],
          'write',
        );
      try {
        if (bootstrap) {
          await provisioningBackoff(
            send,
            (error) =>
              error instanceof GithubManagementError && error.status === 404 ? 0 : transient(error),
            wait,
            [1000, 3000, 7000, 14000],
            30_000,
          );
        } else {
          await send();
        }
      } catch (error) {
        if (!(error instanceof GithubManagementError) || !bootstrap) throw error;
        if (error.status === 404) {
          const file = await call(
            `${repo}/contents/.github/workflows/${workflow}?ref=main`,
            {},
            [200, 404],
          );
          throw new GithubManagementError('dispatch', file !== null);
        }
        if (error.status === 422) throw new GithubManagementError('dispatch', false);
        // Timeout or 5xx may mean the workflow was accepted. Let its signed callback settle the job.
        throw error;
      }
    },
    async readFile(repository, path, ref) {
      const result = contentSchema.parse(
        await call(
          `${repoPath(repository)}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`,
        ),
      );
      const binary = atob(result.content.replaceAll('\n', ''));
      return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    },
    async enablePages(repository) {
      let current = await pages(repository);
      if (!current) {
        try {
          await call(
            `${repoPath(repository)}/pages`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ build_type: 'workflow' }),
            },
            [201],
            'write',
          );
        } catch (error) {
          if (
            !(error instanceof GithubManagementError) ||
            (!error.ambiguous && error.code !== 'repository_conflict')
          )
            throw error;
        }
        current = await provisioningBackoff(
          async () => {
            const registered = await pages(repository);
            if (!registered) throw new GithubManagementError('pages', true);
            return registered;
          },
          transient,
          wait,
        );
      }
      return { url: current.html_url };
    },
  };
}
