import { closureSettings, hoursGroup } from './scheduling.ts';
import { logoUpload } from './restaurant-logo.ts';
import { legalId, legalRoutes, legalSchema } from './legal.ts';
import { allergenCodes } from './allergens.ts';
import { storedThemeSchema, variantOptions, presetNames, type PresetName } from './visual.ts';
import { z } from 'zod';
import { editorialSchemas } from './editorial.ts';
const text = z.string().trim().min(1).max(20000);
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const documentId = z
  .string()
  .regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/)
  .refine(
    (v) =>
      !v.startsWith('drafts.') &&
      !v.startsWith('versions.') &&
      !v.startsWith('_.') &&
      !v.startsWith('system.'),
    'ID de contenido inválido',
  );
export const reference = z.object({
  _type: z.literal('reference'),
  _ref: documentId,
  _key: key.optional(),
});
export const image = z.object({
  _type: z.literal('editorialImage'),
  asset: reference,
  alt: text.max(500),
  _key: key.optional(),
  crop: z
    .object({
      _type: z.literal('sanity.imageCrop').optional(),
      top: z.number().min(0).max(1),
      bottom: z.number().min(0).max(1),
      left: z.number().min(0).max(1),
      right: z.number().min(0).max(1),
    })
    .optional(),
  hotspot: z
    .object({
      _type: z.literal('sanity.imageHotspot').optional(),
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      width: z.number().min(0).max(1),
      height: z.number().min(0).max(1),
    })
    .optional(),
});
export function validLink(v: string) {
  if (/^\/(?!\/)[a-z0-9/#?=&%._-]*$/i.test(v)) return true;
  try {
    return v.startsWith('https://') && new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
}
export const link = z.object({
  _type: z.literal('contentLink').optional(),
  label: text.max(120),
  href: z.string().max(2000).refine(validLink, 'Usa HTTPS o una ruta interna'),
});
const { composition, editorial } = editorialSchemas(link);
const common = {
  _key: key,
  enabled: z.boolean().optional(),
  title: z.string().max(2000).optional(),
  variant: z.enum(['editorial', 'compact']).optional(),
  alignment: z.enum(['left', 'center']).optional(),
};
const richBody = z
  .array(
    z.object({
      _type: z.literal('block'),
      _key: key,
      style: z.enum(['normal', 'h2', 'h3', 'blockquote']).default('normal'),
      listItem: z.enum(['bullet', 'number']).optional(),
      level: z.number().int().min(1).max(10).optional(),
      markDefs: z
        .array(
          z.object({ _type: z.literal('link'), _key: key, href: z.string().refine(validLink) }),
        )
        .default([]),
      children: z
        .array(
          z.object({
            _type: z.literal('span'),
            _key: key,
            text: z.string().max(20000),
            marks: z.array(z.string()).default([]),
          }),
        )
        .min(1),
    }),
  )
  .min(1)
  .max(200);
export const blockSchema = z.discriminatedUnion('_type', [
  z.object({
    ...common,
    _type: z.literal('hero'),
    variant: z.enum(variantOptions.hero).optional(),
    title: text,
    subtitle: z.string().optional(),
    image: image.nullish(),
    cta: link.nullish(),
  }),
  z.object({
    ...common,
    _type: z.literal('richText'),
    body: richBody,
    width: z.enum(['reading', 'wide']).optional(),
  }),
  z.object({
    ...common,
    _type: z.literal('imageText'),
    image,
    body: text,
    position: z.enum(['left', 'right']).optional(),
    cta: link.nullish(),
  }),
  z.object({
    ...common,
    _type: z.literal('galleryBlock'),
    variant: z.enum(variantOptions.gallery).optional(),
    images: z.array(image).min(1).max(100),
  }),
  z.object({
    ...common,
    _type: z.literal('menuSection'),
    featuredOnly: z.boolean().optional(),
    variant: z.enum(variantOptions.menu).optional(),
    categories: z.array(reference).optional(),
    dishes: z.array(reference).optional(),
  }),
  z.object({
    ...common,
    _type: z.literal('cards'),
    variant: z.enum(variantOptions.featured).optional(),
    items: z
      .array(
        z.object({
          _type: z.literal('editorialCard').optional(),
          _key: key,
          title: text,
          description: z.string().optional(),
          image: image.nullish(),
          link: link.nullish(),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.object({
    ...common,
    _type: z.literal('cta'),
    variant: z.enum(variantOptions.cta).optional(),
    title: text,
    description: z.string().optional(),
    cta: link,
    image: image.nullish(),
  }),
  z.object({
    ...common,
    _type: z.literal('faq'),
    items: z
      .array(
        z.object({
          _type: z.literal('questionAnswer').optional(),
          _key: key,
          question: text,
          answer: text,
        }),
      )
      .min(1)
      .max(100),
  }),
  z.object({
    ...common,
    _type: z.literal('divider'),
    spacing: z.enum(['small', 'medium', 'large']).optional(),
    line: z.boolean().optional(),
  }),
  z.object({
    ...common,
    _type: z.literal('notice'),
    text,
    cta: link.nullish(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    endsAt: z.iso.datetime({ offset: true }).optional(),
  }),
]);
export const originalCompositionSlugs = new Set(['inicio', 'carta', 'restaurante', 'reservas']);

export const blockNames = [
  'hero',
  'richText',
  'imageText',
  'galleryBlock',
  'menuSection',
  'cards',
  'cta',
  'faq',
  'divider',
  'notice',
] as const;
export const slug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine(
    (v) =>
      ![
        'index',
        '404',
        'admin',
        'dashboard',
        'api',
        'assets',
        '_astro',
        'robots',
        'sitemap',
        ...Object.keys(legalRoutes),
      ].includes(v),
    'Ruta reservada',
  );
const strings = z.preprocess(
  (v) =>
    Array.isArray(v)
      ? v.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '')
      : v,
  z
    .array(text.max(80))
    .max(50)
    .refine((v) => new Set(v).size === v.length, 'No repitas valores'),
);
const order = z.number().int().min(0).max(1000000);
const seo = z.object({
  _type: z.literal('seo').optional(),
  title: text.max(200),
  description: text.max(180),
  image: image.nullish(),
});
const theme = storedThemeSchema;
export const documentSchemas = {
  page: z.object({
    composition: composition.nullish(),
    title: text,
    slug: z.object({ _type: z.literal('slug').optional(), current: slug }),
    status: z.enum(['published', 'hidden']).optional(),
    showInNavigation: z.boolean().optional(),
    navigationLabel: z.string().max(120).nullish(),
    navigationOrder: order.optional(),
    eyebrow: z.string().nullish(),
    intro: z.string().nullish(),
    image: image.nullish(),
    blocks: z.array(blockSchema).max(100).optional(),
    seo,
    noindex: z.boolean().optional(),
  }),
  post: z.object({
    title: text.max(200),
    slug: z.object({ _type: z.literal('slug').optional(), current: slug }),
    image,
    excerpt: text.max(350),
    publishedAt: z.iso.date(),
    body: richBody,
    seo,
    visible: z.boolean().optional(),
    noindex: z.boolean().optional(),
  }),
  category: z.object({
    name: text.max(200),
    note: z.string().nullish(),
    order,
    visible: z.boolean().optional(),
  }),
  dish: z.object({
    name: text.max(200),
    description: text,
    price: z
      .number()
      .min(0)
      .max(100000)
      .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 0.00001, 'Máximo dos decimales'),
    category: reference,
    image: image.nullish(),
    allergens: strings,
    allergenCodes: z
      .array(z.enum(allergenCodes))
      .max(14)
      .refine((value) => new Set(value).size === value.length)
      .optional(),
    available: z.boolean(),
    visible: z.boolean().optional(),
    featured: z.boolean(),
    order,
    tags: strings.optional(),
  }),
  settings: z.object({
    editorial: editorial.nullish(),
    socialImage: image.nullish(),
    name: text.max(120),
    tagline: text,
    translationProtectedTerms: strings.optional(),
    concept: text,
    address: text,
    email: z.email(),
    phone: text,
    isFictional: z.boolean(),
    reservationUrl: z
      .url()
      .refine((v) => v.startsWith('https://'))
      .nullish(),
    hours: z.array(hoursGroup).max(50),
    closures: closureSettings.nullish(),
    categoryOrder: z.array(documentId).max(1000).nullish(),
    logo: image.nullish(),
    theme: theme.nullish(),
  }),
  story: z.object({
    title: text,
    body: text,
    philosophy: text,
    chefName: text,
    chefBio: text,
    image: image.nullish(),
  }),
  gallery: z.object({ images: z.array(image).max(100) }),
  legal: legalSchema,
};
export const kinds = [
  'page',
  'category',
  'dish',
  'settings',
  'story',
  'gallery',
  'legal',
  'post',
] as const;
export const kindSchema = z.enum(kinds);
export type Kind = z.infer<typeof kindSchema>;
export type Block = z.infer<typeof blockSchema>;
export type JsonRecord = Record<string, unknown>;
const draftText = z.string().trim().max(20000).optional();
const draftImageObject = image.extend({
  alt: z.string().trim().max(500).optional(),
  asset: reference.optional(),
});
const draftImage = draftImageObject.nullish();
const draftLinkFields = link.extend({
  label: z.string().trim().max(120).optional(),
  href: z.union([z.literal(''), link.shape.href]).optional(),
});
const draftLink = draftLinkFields.nullish();
const draftCopy = editorialSchemas(draftLinkFields, false);
const draftBlockOptions = blockSchema.options.map((block) => {
  const shape = block.shape;
  const draft = block.extend({});
  switch (shape._type.value) {
    case 'hero':
    case 'imageText':
    case 'cta':
      return draft.extend({
        title: draftText,
        image: draftImage,
        cta: draftLink,
        ...('body' in shape ? { body: draftText } : {}),
      });
    case 'galleryBlock':
      return draft.extend({ images: z.array(draftImageObject).max(100).optional() });
    case 'richText':
      return draft.extend({ body: z.array(richBody.element).max(200).optional() });
    case 'cards':
      return draft.extend({
        items: z
          .array(
            z.object({
              _key: key,
              _type: z.literal('editorialCard').optional(),
              title: draftText,
              description: draftText,
              image: draftImage,
              link: draftLink,
            }),
          )
          .max(50)
          .optional(),
      });
    case 'faq':
      return draft.extend({
        items: z
          .array(
            z.object({
              _key: key,
              _type: z.literal('questionAnswer').optional(),
              question: draftText,
              answer: draftText,
            }),
          )
          .max(100)
          .optional(),
      });
    case 'notice':
      return draft.extend({ text: draftText, cta: draftLink });
    default:
      return draft;
  }
});
const draftBlocks = z.discriminatedUnion('_type', [
  draftBlockOptions[0]!,
  ...draftBlockOptions.slice(1),
]);
const draftSchemas = {
  page: documentSchemas.page.partial().extend({
    composition: draftCopy.composition.nullish(),
    title: draftText,
    slug: documentSchemas.page.shape.slug
      .extend({ current: z.union([z.literal(''), slug]).optional() })
      .optional(),
    seo: seo
      .partial()
      .extend({
        title: z.string().max(200).optional(),
        description: z.string().max(180).optional(),
        image: draftImage,
      })
      .optional(),
    image: draftImage,
    blocks: z.array(draftBlocks).max(100).optional(),
  }),
  post: documentSchemas.post.partial().extend({
    title: draftText,
    slug: documentSchemas.post.shape.slug
      .extend({ current: z.union([z.literal(''), slug]) })
      .optional(),
    image: draftImage,
    excerpt: z.string().max(350).optional(),
    body: z.array(richBody.element).max(200).optional(),
    seo: seo
      .partial()
      .extend({
        title: z.string().max(200).optional(),
        description: z.string().max(180).optional(),
        image: draftImage,
      })
      .optional(),
  }),
  category: documentSchemas.category.partial().extend({ name: z.string().max(200).optional() }),
  dish: documentSchemas.dish.partial().extend({
    name: z.string().max(200).optional(),
    description: draftText,
    image: draftImage,
    category: z.preprocess(
      (value) =>
        value && typeof value === 'object' && '_ref' in value && value._ref === ''
          ? undefined
          : value,
      reference.optional(),
    ),
  }),
  settings: documentSchemas.settings.partial().extend({
    editorial: draftCopy.editorial.nullish(),
    name: z.string().max(120).optional(),
    tagline: draftText,
    concept: draftText,
    address: draftText,
    phone: draftText,
    email: z.union([z.literal(''), z.email()]).optional(),
    logo: draftImage,
    socialImage: draftImage,
    hours: z.array(hoursGroup).max(50).optional(),
  }),
  story: documentSchemas.story.partial().extend({
    title: draftText,
    body: draftText,
    philosophy: draftText,
    chefName: draftText,
    chefBio: draftText,
    image: draftImage,
  }),
  gallery: documentSchemas.gallery
    .partial()
    .extend({ images: z.array(draftImageObject).max(100).optional() }),
  legal: legalSchema.extend({
    services: z
      .array(
        legalSchema.shape.services.unwrap().element.extend({
          provider: z.string().trim().max(200).optional(),
          purpose: z.string().trim().max(500).optional(),
        }),
      )
      .max(40)
      .optional(),
  }),
};
// The renderer skips explicitly disabled blocks before parsing them. Keep their draft fields
// available to editors and validate the shape and security constraints even while disabled.
const publicationBlock = z.unknown().transform((value, ctx) => {
  const hidden =
    value && typeof value === 'object' && 'enabled' in value && value.enabled === false;
  const parsed = (hidden ? draftBlocks : blockSchema).safeParse(value);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
  return z.NEVER;
});
export function postSlug(title: string) {
  return title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
    .replace(/-$/g, '');
}

function postPublicationDefaults(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const post = value as JsonRecord;
  const title = typeof post.title === 'string' ? post.title.trim() : '';
  const excerpt = typeof post.excerpt === 'string' ? post.excerpt.trim() : '';
  const route = post.slug as { current?: unknown } | undefined;
  const meta = post.seo as { title?: string; description?: string } | undefined;
  return {
    ...post,
    slug: !route || route.current === '' ? { _type: 'slug', current: postSlug(title) } : route,
    seo: {
      ...meta,
      title:
        !meta?.title || (typeof meta.title === 'string' && !meta.title.trim()) ? title : meta.title,
      description:
        !meta?.description || (typeof meta.description === 'string' && !meta.description.trim())
          ? excerpt.slice(0, 180)
          : meta.description,
    },
  };
}

const publishSchemas = {
  ...documentSchemas,
  page: documentSchemas.page.extend({ blocks: z.array(publicationBlock).max(100).optional() }),
  post: documentSchemas.post.extend({
    body: richBody.refine(
      (blocks) => blocks.some((block) => block.children.some((span) => span.text.trim())),
      'Escribe el contenido de la entrada.',
    ),
  }),
};
export function validateContent(
  kind: Kind,
  value: unknown,
  stage: 'draft' | 'publish' = 'publish',
): JsonRecord {
  const input = kind === 'post' && stage === 'publish' ? postPublicationDefaults(value) : value;
  const result = (stage === 'draft' ? draftSchemas : publishSchemas)[kind].parse(input);
  if ('blocks' in result && result.blocks) {
    const keys = result.blocks.map((b) => b._key);
    if (new Set(keys).size !== keys.length) throw new Error('Hay bloques con claves duplicadas');
    for (const block of result.blocks)
      if (
        block._type === 'notice' &&
        block.startsAt &&
        block.endsAt &&
        Date.parse(block.endsAt) < Date.parse(block.startsAt)
      )
        throw new Error('Fechas del aviso inválidas');
  }
  if ('services' in result && result.services) {
    return {
      ...result,
      services: result.services.map((service) => ({ ...service, _type: 'legalService' })),
    };
  }
  return result;
}
export const appearanceFields = ['theme', 'logo', 'socialImage'] as const;
export const appearanceSchema = documentSchemas.settings.pick({
  theme: true,
  logo: true,
  socialImage: true,
});

export const singletonIds: Partial<Record<Kind, string>> = {
  settings: 'restaurant-settings',
  story: 'restaurant-story',
  gallery: 'restaurant-gallery',
  legal: legalId,
};
export const revision = z.string().min(1).max(200).nullable();
export const contentRequest = z.discriminatedUnion('action', [
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('delete_post'),
    kind: z.literal('post'),
    id: documentId,
    draftRev: revision,
    publishedRev: revision,
  }),

  z.object({
    restaurantId: z.uuid(),
    action: z.literal('discard'),
    scope: z.enum(['appearance', 'menu-order', 'schedule']).optional(),
    kind: kindSchema,
    id: documentId,
    draftRev: revision,
    publishedRev: revision,
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('withdraw'),
    operationId: z.uuid().optional(),
    kind: kindSchema,
    id: documentId,
    draftRev: revision,
    publishedRev: revision,
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('restore'),
    operationId: z.uuid().optional(),
    kind: kindSchema,
    id: documentId,
    draftRev: revision,
    publishedRev: revision,
  }),
  z.object({ restaurantId: z.uuid(), action: z.literal('list'), kind: kindSchema }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('get'),
    scope: z.enum(['appearance', 'menu-order', 'schedule']).optional(),
    kind: kindSchema,
    id: documentId,
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('create'),
    visualContractVersion: z.literal(2).optional(),
    kind: kindSchema,
    document: z.record(z.string(), z.unknown()),
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('save'),
    scope: z.enum(['appearance', 'menu-order', 'schedule']).optional(),
    visualContractVersion: z.literal(2).optional(),
    paletteContractVersion: z.literal(1).optional(),
    kind: kindSchema,
    id: documentId,
    draftRev: revision,
    publishedRev: revision,
    document: z.record(z.string(), z.unknown()),
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('publish'),
    scope: z.enum(['appearance', 'menu-order', 'schedule']).optional(),
    operationId: z.uuid().optional(),
    kind: kindSchema,
    id: documentId,
    draftRev: z.string().min(1),
    publishedRev: revision,
  }),
  z.object({ restaurantId: z.uuid(), action: z.literal('menu_qr_logo') }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('upload_logo'),
    data: logoUpload,
  }),
  z.object({
    restaurantId: z.uuid(),
    action: z.literal('upload'),
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    data: z.string().max(11200000),
  }),
]);
export type ContentRequest = z.infer<typeof contentRequest>;
export type Snapshot = {
  appearanceDraft?: boolean;
  scopedDraft?: boolean;
  schedulingAvailable?: boolean;
  scopeCategories?: { id: string; title: string; visible: boolean }[];
  permissions?: {
    contractVersion: 1;
    manageDesign: boolean;
    designDraft: boolean;
    editPageBlocks?: true;
  };
  visualContractVersion?: 2;
  semanticPalette?: boolean;
  provisionedPreset?: PresetName;
  publishedLogoRef?: string;
  id: string;
  kind: Kind;
  draftRev: string | null;
  publishedRev: string | null;
  document: JsonRecord;
  withdrawn?: boolean;
  publicationId?: string;
};
export type ContentItem = {
  id: string;
  title: string;
  draft: boolean;
  published: boolean;
  withdrawn?: boolean;
  price?: number;
  categoryId?: string;
  available?: boolean;
};

export const snapshotSchema = z.object({
  appearanceDraft: z.boolean().optional(),
  scopedDraft: z.boolean().optional(),
  schedulingAvailable: z.boolean().optional(),
  scopeCategories: z
    .array(z.object({ id: documentId, title: z.string(), visible: z.boolean() }))
    .optional(),
  permissions: z
    .object({
      contractVersion: z.literal(1),
      manageDesign: z.boolean(),
      designDraft: z.boolean(),
      editPageBlocks: z.literal(true).optional(),
    })
    .optional(),
  visualContractVersion: z.literal(2).optional(),
  semanticPalette: z.boolean().optional(),
  provisionedPreset: z.enum(presetNames).optional(),
  publishedLogoRef: documentId.optional(),
  publicationId: z.uuid().optional(),
  id: documentId,
  kind: kindSchema,
  draftRev: revision,
  publishedRev: revision,
  document: z.record(z.string(), z.unknown()),
  withdrawn: z.boolean().default(false),
});
export const contentItemSchema = z.object({
  id: documentId,
  title: z.string(),
  draft: z.boolean(),
  published: z.boolean(),
  price: z.number().optional(),
  categoryId: documentId.optional(),
  available: z.boolean().optional(),
  withdrawn: z.boolean().default(false),
});
export const discardResultSchema = z.object({
  discarded: z.literal(true),
  id: documentId,
  kind: kindSchema,
  snapshot: snapshotSchema.nullable(),
});
