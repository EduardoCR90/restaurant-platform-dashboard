import { z } from 'zod';

export const legalId = 'restaurant-legal';
export const legalRoutes = {
  'aviso-legal': { field: 'notice', title: 'Aviso legal' },
  privacidad: { field: 'privacy', title: 'Política de privacidad' },
  cookies: { field: 'cookies', title: 'Política de cookies' },
} as const;
export type LegalSlug = keyof typeof legalRoutes;

const optionalText = z.string().trim().max(12000).optional();
export const legalSchema = z.object({
  ownerName: optionalText,
  taxId: optionalText,
  fiscalAddress: optionalText,
  email: z.union([z.literal(''), z.email()]).optional(),
  registration: optionalText,
  controller: optionalText,
  notice: optionalText,
  privacy: optionalText,
  cookies: optionalText,
  services: z
    .array(
      z.object({
        _key: z.string().optional(),
        provider: z.string().trim().min(1).max(200),
        purpose: z.string().trim().min(1).max(500),
        storage: optionalText,
        duration: optionalText,
        privacyUrl: z
          .union([z.literal(''), z.url().refine((value) => value.startsWith('https://'))])
          .optional(),
      }),
    )
    .max(40)
    .optional(),
  reviewed: z.boolean().optional(),
});
export type LegalSettings = z.infer<typeof legalSchema>;

export function legalPublicationReady(value: LegalSettings) {
  return (
    value.reviewed === true &&
    [
      value.ownerName,
      value.taxId,
      value.fiscalAddress,
      value.email,
      value.controller,
      value.notice,
      value.privacy,
      value.cookies,
    ].every((field) => !!field?.trim() && !/\[[^\]\n]+\]/.test(field))
  );
}
