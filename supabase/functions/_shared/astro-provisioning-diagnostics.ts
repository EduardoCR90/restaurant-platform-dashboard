import type {
  AstroProvisioningFailureObservation,
  AstroRepositoryValidationObservation,
} from './astro-provisioning-service.ts';

export type AstroRepositoryValidationLog = Readonly<{
  event: 'astro-provisioning.repository-validation';
  component: 'astro-provisioning';
  request_id: string;
}> &
  AstroRepositoryValidationObservation;

// Campos cerrados: no admite excepciones, respuestas, nombres, IDs de proveedor
// ni valores de configuración o credenciales.
export function logAstroRepositoryValidation(entry: AstroRepositoryValidationLog) {
  console.error(JSON.stringify(entry));
}

export function logAstroProvisioningFailure(
  requestId: string,
  entry: AstroProvisioningFailureObservation,
) {
  console.error(
    JSON.stringify({
      event: 'astro-provisioning.failure',
      component: 'astro-provisioning',
      request_id: requestId,
      phase: entry.phase,
      code: entry.code,
      provider_status: entry.providerStatus,
      retryable: entry.retryable,
      manual_review: entry.manualReview,
    }),
  );
}
