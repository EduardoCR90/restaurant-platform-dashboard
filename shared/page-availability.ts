import { z } from 'zod';
import { legalRoutes } from './legal.ts';

export const availabilityId = 'restaurant-page-availability';
export const optionalRoutes = ['restaurante', 'reservas', 'galeria'] as const;
export const protectedPageSlugs = new Set(['inicio', 'carta', 'blog', ...Object.keys(legalRoutes)]);
const pageKey = z
  .string()
  .regex(/^(?:route:(?:restaurante|reservas|galeria)|page:[A-Za-z0-9._-]{1,200})$/);
const base = { restaurantId: z.uuid() };
const revision = z.string().min(1).max(200).nullable();
const mutation = { ...base, revision, operationId: z.uuid() };
export const pageAvailabilityRequest = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('page_availability') }).strict(),
  z
    .object({
      ...mutation,
      action: z.literal('set_page_availability'),
      key: pageKey,
      enabled: z.boolean(),
    })
    .strict(),
  z.object({ ...mutation, action: z.literal('retry_page_availability') }).strict(),
]);
export type PageAvailabilityRequest = z.infer<typeof pageAvailabilityRequest>;

export const availabilityMarker = z.object({
  _rev: z.string().min(1),
  disabled: z.array(pageKey).max(1000).default([]),
  galleryEnabled: z.boolean().default(false),
});
export const pageAvailabilityResponse = z.object({
  supported: z.boolean(),
  revision,
  pages: z.array(
    z.object({
      key: pageKey,
      title: z.string(),
      enabled: z.boolean(),
      published: z.boolean(),
    }),
  ),
  publicationId: z.uuid().optional(),
  unchanged: z.boolean().optional(),
});
export type PageAvailability = z.infer<typeof pageAvailabilityResponse>;

export function optionalPageChoices(
  pages: { id: string; slug: string; title: string; status: string }[],
  marker: Pick<z.infer<typeof availabilityMarker>, 'disabled' | 'galleryEnabled'> | null,
) {
  const fallbacks = {
    restaurante: 'Historia y chef',
    reservas: 'Contacto y reservas',
    galeria: 'Galería',
  };
  const enabled = (key: string) => !marker?.disabled.includes(key);
  return [
    ...optionalRoutes.map((slug) => {
      const row = pages.find((page) => page.slug === slug);
      const key = 'route:' + slug;
      return {
        key,
        title: fallbacks[slug],
        published: row ? row.status !== 'hidden' : slug === 'galeria',
        enabled: row
          ? row.status !== 'hidden' && enabled(key)
          : slug === 'galeria' && !!marker?.galleryEnabled && enabled(key),
      };
    }),
    ...pages
      .filter(
        (page) =>
          !protectedPageSlugs.has(page.slug) && !optionalRoutes.some((slug) => slug === page.slug),
      )
      .map((page) => ({
        key: 'page:' + page.id,
        title: page.title,
        published: page.status !== 'hidden',
        enabled: page.status !== 'hidden' && enabled('page:' + page.id),
      })),
  ];
}

export function markerChange(
  marker: Pick<z.infer<typeof availabilityMarker>, 'disabled' | 'galleryEnabled'> | null,
  key: string,
  enabled: boolean,
) {
  const disabled = new Set(marker?.disabled);
  if (enabled) disabled.delete(key);
  else disabled.add(key);
  return {
    disabled: [...disabled].sort(),
    galleryEnabled: (key === 'route:galeria' && enabled) || (marker?.galleryEnabled ?? false),
  };
}
