import { provisioningBackoff } from './provisioning-backoff.ts';
import { z } from 'zod';
import {
  astroProvisioningJob,
  type AstroProvisioningErrorCode,
  type AstroProvisioningJob,
  type AstroProvisioningStage,
} from '../../../shared/astro-provisioning.ts';
import type { GithubManagement, GithubRepository } from './github-management.ts';
import { GithubManagementError } from './github-management.ts';
import { encodedSpecification, instanceSpec, sha256 } from './astro-provisioning-request.ts';

export type AstroProvisioningClaim = Readonly<{
  execute: boolean;
  leaseToken: string | null;
  job: AstroProvisioningJob;
}>;

export type AstroProvisioningStore = {
  checkpoint(
    stage: AstroProvisioningStage,
    evidence?: { repositoryId?: string; specificationHash?: string },
  ): Promise<AstroProvisioningJob>;
  awaitCallback(): Promise<AstroProvisioningJob>;
  complete(input: { pagesUrl: string }): Promise<AstroProvisioningJob>;
  fail(input: {
    code: AstroProvisioningErrorCode;
    retryable: boolean;
    manualReview: boolean;
  }): Promise<AstroProvisioningJob>;
};

export class AstroProvisioningDatabaseError extends Error {
  constructor(readonly retryable = true) {
    super('Astro provisioning state unavailable');
  }
}

export type AstroRepositoryValidationSource = 'existing' | 'generated' | 'ambiguous_write_recovery';

export type AstroRepositoryValidationIssue =
  'repository_name' | 'repository_owner' | 'default_branch' | 'visibility' | 'template_provenance';

export type AstroRepositoryValidationObservation = Readonly<{
  source: AstroRepositoryValidationSource;
  outcome: 'accepted' | 'rejected';
  issues: readonly AstroRepositoryValidationIssue[];
  provenance: 'matched' | 'generation_response' | 'missing' | 'mismatched';
}>;

export type AstroProvisioningFailureObservation = Readonly<{
  phase:
    | 'specification'
    | 'repository_identity'
    | 'repository_source'
    | 'checkpoint'
    | 'bootstrap'
    | 'pages';
  code: AstroProvisioningErrorCode;
  providerStatus?: number;
  retryable: boolean;
  manualReview: boolean;
}>;

function validateTemplate(repository: GithubRepository, github: GithubManagement) {
  if (
    repository.id !== github.templateRepositoryId ||
    repository.fullName.toLowerCase() !== github.templateRepository.toLowerCase() ||
    repository.defaultBranch !== 'main' ||
    !repository.isTemplate
  )
    throw new GithubManagementError('template_mismatch', false);
}

function validateTarget(
  repository: GithubRepository,
  job: AstroProvisioningJob,
  github: GithubManagement,
  source: AstroRepositoryValidationSource,
  observe?: (observation: AstroRepositoryValidationObservation) => void,
) {
  const issues: AstroRepositoryValidationIssue[] = [];
  if (repository.fullName.toLowerCase() !== job.repository.toLowerCase())
    issues.push('repository_name');
  if (repository.owner.toLowerCase() !== github.owner.toLowerCase())
    issues.push('repository_owner');
  if (repository.defaultBranch !== 'main') issues.push('default_branch');
  if (repository.private !== (github.visibility === 'private')) issues.push('visibility');

  const exactProvenance = repository.templateRepositoryId === github.templateRepositoryId;
  const generationProvenance = source === 'generated' && repository.templateRepositoryId === null;
  if (!exactProvenance && !generationProvenance) issues.push('template_provenance');
  const provenance = exactProvenance
    ? 'matched'
    : generationProvenance
      ? 'generation_response'
      : repository.templateRepositoryId === null
        ? 'missing'
        : 'mismatched';
  observe?.({
    source,
    outcome: issues.length === 0 ? 'accepted' : 'rejected',
    issues: Object.freeze([...issues]),
    provenance,
  });
  if (issues.length > 0) throw new GithubManagementError('repository_conflict', false, true);
}

async function ensureRepository(
  job: AstroProvisioningJob,
  github: GithubManagement,
  observe?: (observation: AstroRepositoryValidationObservation) => void,
) {
  const template = await github.getRepository(github.templateRepository);
  if (!template) throw new GithubManagementError('template_mismatch', false);
  validateTemplate(template, github);
  const approved = await github.getRevision(template.fullName, job.template.source_commit);
  if (!approved || approved.sha !== job.template.source_commit)
    throw new GithubManagementError('template_mismatch', false);

  let source: AstroRepositoryValidationSource = 'existing';
  let repository = await github.getRepository(job.repository);
  if (!repository) {
    try {
      repository = await github.generateRepository(
        job.repository.split('/')[1],
        `Web Astro de ${job.name}, gestionada por Restaurant Platform`,
      );
      source = 'generated';
    } catch (error) {
      if (
        !(error instanceof GithubManagementError) ||
        (!error.ambiguous && error.code !== 'repository_conflict')
      )
        throw error;
      repository = await provisioningBackoff(
        async () => {
          const existing = await github.getRepository(job.repository);
          if (!existing) throw error;
          return existing;
        },
        (failure) => (failure === error && error.ambiguous ? 0 : null),
      );
      source = 'ambiguous_write_recovery';
    }
  }
  validateTarget(repository, job, github, source, observe);
  return { repository, approved };
}

export async function runAstroProvisioning(
  claim: AstroProvisioningClaim,
  dependencies: {
    github: GithubManagement;
    store: AstroProvisioningStore;
    endpoints: { publication: string; provisioning: string };
    observeRepositoryValidation?: (observation: AstroRepositoryValidationObservation) => void;
    observeFailure?: (observation: AstroProvisioningFailureObservation) => void;
  },
): Promise<AstroProvisioningJob> {
  if (!claim.execute) return claim.job;
  if (!claim.leaseToken) throw new Error('Missing provisioning lease');
  let job = astroProvisioningJob.parse(claim.job);
  const persist = <T>(write: () => Promise<T>) =>
    provisioningBackoff(write, (error) =>
      error instanceof AstroProvisioningDatabaseError && error.retryable ? 0 : null,
    );
  let phase: AstroProvisioningFailureObservation['phase'] = 'specification';
  try {
    const specification = await encodedSpecification(instanceSpec(job, dependencies.endpoints));
    if (job.specification_hash && job.specification_hash !== specification.hash)
      throw new GithubManagementError('template_mismatch', false, true);
    if (job.stage === 'queued') {
      phase = 'repository_identity';
      const { repository, approved } = await ensureRepository(
        job,
        dependencies.github,
        dependencies.observeRepositoryValidation,
      );
      phase = 'repository_source';
      await dependencies.github.pinSource(repository.fullName, approved);
      phase = 'checkpoint';
      job = await persist(() =>
        dependencies.store.checkpoint('repository_created', {
          repositoryId: repository.id,
          specificationHash: specification.hash,
        }),
      );
    }
    if (job.stage === 'repository_created' || job.stage === 'initialization_dispatched') {
      phase = 'bootstrap';
      try {
        await dependencies.github.dispatch(job.repository, {
          request_id: job.request_id,
          specification_b64: specification.base64url,
          specification_hash: specification.hash,
        });
      } catch (error) {
        if (!(error instanceof GithubManagementError) || !error.ambiguous) throw error;
      }
      return await persist(() => dependencies.store.awaitCallback());
    }
    if (job.stage === 'source_ready') {
      phase = 'pages';
      const pages = await dependencies.github.enablePages(job.repository);
      if (new URL(pages.url).href !== new URL(job.site_url).href)
        throw new GithubManagementError('pages', false, true);
      return await persist(() => dependencies.store.complete({ pagesUrl: pages.url }));
    }
    throw new GithubManagementError('provider_response', false);
  } catch (error) {
    const known =
      error instanceof GithubManagementError
        ? error
        : error instanceof AstroProvisioningDatabaseError
          ? new GithubManagementError('database', error.retryable)
          : new GithubManagementError(
              'provider_response',
              false,
              job.stage === 'repository_created',
            );
    const failure = {
      code: known.code,
      retryable: known.retryable && !known.ambiguous,
      manualReview: known.ambiguous,
    };
    dependencies.observeFailure?.({ phase, providerStatus: known.status, ...failure });
    return dependencies.store.fail(failure);
  }
}

const manifestSchema = z
  .object({
    format: z.literal(1),
    request_id: z.uuid(),
    specification_hash: z.string().regex(/^[a-f0-9]{64}$/),
    configuration_hash: z.string().regex(/^[a-f0-9]{64}$/),
    repository: z.string(),
    template: z.object({
      template_key: z.string(),
      version: z.string(),
      source_commit: z.string(),
      distribution_hash: z.string(),
      configuration_contract: z.number(),
      content_contract: z.string(),
      visual_contract: z.number(),
    }),
    sanity: z.object({ project_id: z.string(), dataset: z.string() }),
    deployment: z.object({ publication_endpoint: z.string(), provisioning_endpoint: z.string() }),
  })
  .strict();

export async function verifyProvisionedSource(
  jobInput: AstroProvisioningJob,
  input: { sourceCommit: string; manifestHash: string },
  github: GithubManagement,
) {
  const job = astroProvisioningJob.parse(jobInput);
  if (
    !['repository_created', 'initialization_dispatched', 'source_ready', 'completed'].includes(
      job.stage,
    )
  )
    throw new GithubManagementError('manifest', false);
  const bytes = await github.readFile(job.repository, 'instance.manifest.json', input.sourceCommit);
  if ((await sha256(bytes)) !== input.manifestHash)
    throw new GithubManagementError('manifest', false, true);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new GithubManagementError('manifest', false, true);
  }
  const parsed = manifestSchema.safeParse(value);
  if (!parsed.success) throw new GithubManagementError('manifest', false, true);
  const manifest = parsed.data;
  if (
    manifest.request_id !== job.request_id ||
    manifest.specification_hash !== job.specification_hash ||
    manifest.repository.toLowerCase() !== job.repository.toLowerCase() ||
    manifest.template.template_key !== job.template.template_key ||
    manifest.template.version !== job.template.version ||
    manifest.template.source_commit !== job.template.source_commit ||
    manifest.template.distribution_hash !== job.template.distribution_hash ||
    manifest.sanity.project_id !== job.project_id ||
    manifest.sanity.dataset !== job.dataset
  )
    throw new GithubManagementError('manifest', false, true);
  return { sourceCommit: input.sourceCommit, manifestHash: input.manifestHash };
}

export function astroProvisioningClaim(input: unknown): AstroProvisioningClaim {
  const value = z
    .object({
      execute: z.boolean(),
      lease_token: z.uuid().nullable(),
      job: astroProvisioningJob,
    })
    .strict()
    .parse(input);
  return { execute: value.execute, leaseToken: value.lease_token, job: value.job };
}
