import { z } from 'zod';

const target = z.object({ restaurant_id: z.uuid() }).strict();
export const removalRequest = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('removal_list') }).strict(),
  z
    .object({
      operation: z.literal('removal_history'),
      payload: z.object({ offset: z.number().int().min(0).max(100000) }).strict(),
    })
    .strict(),
  z.object({ operation: z.literal('removal_confirm_dns'), payload: target }).strict(),
  z.object({ operation: z.literal('removal_preview'), payload: target }).strict(),
  z
    .object({
      operation: z.literal('removal_start'),
      payload: target.extend({
        confirmation: z.string().min(1).max(120),
        digest: z.hash('sha256'),
      }),
    })
    .strict(),
  z.object({ operation: z.literal('removal_resume'), payload: target }).strict(),
  z.object({ operation: z.literal('removal_verify_sanity'), payload: target }).strict(),
]);

export const removalPlan = z
  .object({
    restaurant_id: z.uuid(),
    slug: z.string(),
    name: z.string(),
    blocked: z.enum(['protected', 'shared', 'unproven']).nullable(),
    project_id: z
      .string()
      .regex(/^[a-z0-9]{5,32}$/)
      .nullable(),
    dataset: z.string().nullable(),
    repository: z
      .string()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
      .nullable(),
    repository_id: z
      .string()
      .regex(/^[1-9][0-9]+$/)
      .nullable(),
    domain: z.string().nullable(),
    memberships: z.number().int().nonnegative(),
    invitations: z.number().int().nonnegative(),
  })
  .strict();

export const removalJob = z
  .object({
    plan: removalPlan,
    stage: z.enum(['github', 'sanity', 'database', 'completed']),
    attempts: z.number().int().nonnegative(),
    available_at: z.string(),
    updated_at: z.string(),
    created_at: z.string().optional(),
    technical_completed_at: z.string().nullable().optional(),
    dns_confirmed_at: z.string().nullable().optional(),
    busy: z.boolean(),
    error_code: z
      .enum([
        'configuration',
        'permissions',
        'temporary',
        'ownership',
        'unverified',
        'provider',
        'database',
      ])
      .nullable(),
  })
  .strict();

export const removalPreview = z.union([
  z.object({ plan: removalPlan, digest: z.hash('sha256') }).strict(),
  z.object({ job: removalJob }).strict(),
]);
export type RemovalRequest = z.infer<typeof removalRequest>;
export type RemovalJob = z.infer<typeof removalJob>;
export type RemovalPlan = z.infer<typeof removalPlan>;
export type RemovalError = NonNullable<RemovalJob['error_code']>;

export function removalDnsPending(job: RemovalJob) {
  return job.stage === 'completed' && !!job.plan.domain && !job.dns_confirmed_at;
}

export function removalClosed(job: RemovalJob) {
  return job.stage === 'completed' && !removalDnsPending(job);
}
