import { sectionFlagsSchema } from './visual.ts';
import { z } from 'zod';
const headingFields = z.object({
  _type: z.literal('editorialHeading').optional(),
  before: z.string().max(20000).nullish(),
  emphasis: z.string().max(20000).nullish(),
  after: z.string().max(20000).nullish(),
});
export const headingSchema = headingFields.refine(
  (v) => !![v.before, v.emphasis, v.after].some((t) => t?.trim()),
  'El titular debe contener texto',
);
export function editorialSchemas(
  link: z.ZodType<{ label?: string; href?: string }>,
  complete = true,
) {
  const linkSchema = link;
  const text = z
    .string()
    .trim()
    .min(complete ? 1 : 0)
    .max(20000)
    .nullish();
  const heading = (complete ? headingSchema : headingFields).nullish();
  const composition = z.object({
    _type: z.literal('pageComposition').optional(),
    sections: sectionFlagsSchema.nullish(),
    hero: z
      .object({
        caption: text,
        coordinates: text,
        sideNote: text,
        link: linkSchema.nullish(),
      })
      .nullish(),
    essence: z
      .object({
        eyebrow: text,
        heading: heading,
        link: linkSchema.nullish(),
      })
      .nullish(),
    featured: z
      .object({
        eyebrow: text,
        heading: heading,
        link: linkSchema.nullish(),
        empty: text,
      })
      .nullish(),
    storyPreview: z
      .object({
        eyebrow: text,
        link: linkSchema.nullish(),
      })
      .nullish(),
    story: z.object({ eyebrow: text }).nullish(),
    chef: z.object({ eyebrow: text }).nullish(),
    gallery: z
      .object({
        eyebrow: text,
        heading: heading,
        empty: text,
      })
      .nullish(),
    contact: z
      .object({
        eyebrow: text,
        heading: heading,
        providerLabel: text,
        hoursTitle: text,
        addressTitle: text,
        unavailable: text,
      })
      .nullish(),
  });
  const editorial = z.object({
    _type: z.literal('siteEditorial').optional(),
    signature: text,
    footer: z
      .object({
        line: text,
        link: linkSchema.nullish(),
        backToTop: text,
      })
      .nullish(),
    reservation: z
      .object({
        eyebrow: text,
        heading: heading,
        link: linkSchema.nullish(),
      })
      .nullish(),
    menu: z
      .object({
        emptyCategory: text,
        emptyMenu: text,
        disclaimer: text,
        noAllergens: text,
        unavailable: text,
      })
      .nullish(),
  });
  return { composition, editorial };
}
