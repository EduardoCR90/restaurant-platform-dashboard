import { z } from 'zod';
import { hostnameSchema, templateReleaseSchema } from './platform-contract.ts';
export const publicationState = z.enum([
  'publishing_sanity',
  'awaiting_deployment',
  'deploying',
  'updated',
  'sanity_error',
  'deployment_error',
]);
export const publicationSchema = z.object({
  id: z.uuid(),
  restaurant_id: z.uuid(),
  actor_id: z.uuid(),
  document_id: z.string(),
  action: z.enum(['publish', 'withdraw', 'restore']),
  state: publicationState,
  error_code: z.string().nullable(),
  created_at: z.string(),
  accepted_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  run_id: z.string().nullable(),
  run_attempt: z.number().nullable(),
});
export type Publication = z.infer<typeof publicationSchema>;
export const publicationLabels: Record<Publication['state'], string> = {
  publishing_sanity: 'Guardando publicación',
  awaiting_deployment: 'Publicación guardada. Web pendiente de actualización',
  deploying: 'Actualizando la web',
  updated: 'Web actualizada',
  sanity_error: 'No se pudo confirmar la publicación',
  deployment_error: 'No se pudo actualizar la web',
};
export const publicationErrors: Record<string, string> = {
  not_configured: 'El seguimiento de esta web necesita configuración del administrador.',
  run_not_found:
    'No se ha podido confirmar que la web incluya este cambio. Contacta con soporte para revisarlo.',
  dispatch_failed:
    'La web no pudo empezar a actualizarse. Tu publicación se conserva. Contacta con soporte.',
  deployment_failed:
    'La web no pudo actualizarse. Tu publicación se conserva. Contacta con soporte.',
  deployment_expired: 'La web todavía no ha confirmado el cambio. Puedes seguir editando.',
  sanity_rejected:
    'No se pudo confirmar la operación. Recarga el documento y revisa su estado antes de intentarlo otra vez.',
  sanity_confirmation_missing:
    'No se pudo confirmar la operación. Recarga el documento y revisa su estado antes de intentarlo otra vez.',
};
export async function revisionFingerprint(
  project: string,
  dataset: string,
  id: string,
  revision: string,
) {
  const bytes = new TextEncoder().encode(JSON.stringify([project, dataset, id, revision]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
}
const numeric = z.string().regex(/^[1-9][0-9]{0,19}$/);
export const deploymentReportSchema = z
  .object({
    action: z.literal('deployment_report'),
    template: templateReleaseSchema.optional(),
    phase: z.enum(['building', 'ready', 'succeeded', 'failed']),
    siteUrl: z
      .url()
      .max(270)
      .refine((value) => {
        if (!URL.canParse(value)) return false;
        const url = new URL(value);
        return (
          value === `https://${url.hostname}/` && hostnameSchema.safeParse(url.hostname).success
        );
      })
      .optional(),
    fingerprints: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .max(10000)
      .default([]),
  })
  .strict();
export const githubClaimsSchema = z.object({
  iss: z.literal('https://token.actions.githubusercontent.com'),
  aud: z.string().min(1).max(200),
  exp: z.number(),
  iat: z.number(),
  nbf: z.number().optional(),
  repository: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  repository_id: numeric,
  ref: z.literal('refs/heads/main'),
  workflow_ref: z.string(),
  sha: z.string().regex(/^[a-f0-9]{40}$/),
  run_id: numeric,
  run_attempt: numeric,
});
export type GithubClaims = z.infer<typeof githubClaimsSchema>;
