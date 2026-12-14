import { protectedPageSlugs } from '../../../shared/page-availability';
import type { Kind, Block } from '../../../shared/content';
import { compositionField, editorialField, compositionSections } from './editorial-fields';
export type Field = {
  name: string;
  label: string;
  type:
    | 'visual'
    | 'text'
    | 'textarea'
    | 'number'
    | 'boolean'
    | 'select'
    | 'image'
    | 'link'
    | 'references'
    | 'reference'
    | 'strings'
    | 'array'
    | 'richtext'
    | 'object';
  options?: readonly string[];
  allowInherit?: boolean;
  optionLabels?: Record<string, string>;
  fields?: Field[];
  initial?: Record<string, unknown>;
  target?: 'category' | 'dish';
  required?: boolean;
  resettable?: boolean;
  placeholder?: string;
  itemLabel?: string;
};
const title: Field = { name: 'title', label: 'Título', type: 'textarea', required: true };
const picture: Field = { name: 'image', label: 'Imagen', type: 'image' };
const cta: Field = { name: 'cta', label: 'Enlace de acción', type: 'link' };
const seo: Field = {
  name: 'seo',
  label: 'SEO',
  type: 'object',
  fields: [
    { name: 'title', label: 'Título SEO', type: 'text', required: true },
    {
      name: 'description',
      label: 'Descripción (máximo 180 caracteres)',
      type: 'textarea',
      required: true,
    },
    { ...picture, label: 'Imagen para compartir' },
  ],
};
const order: Field = { name: 'order', label: 'Orden', type: 'number', required: true };
const visible: Field = { name: 'visible', label: 'Visible en la web', type: 'boolean' };
export const kindLabels: Record<Kind, string> = {
  page: 'Páginas',
  post: 'Blog',
  category: 'Categorías',
  dish: 'Platos',
  settings: 'Datos y horarios',
  story: 'Historia',
  gallery: 'Galería',
  legal: 'Legal y privacidad',
};
export const fields: Record<Kind, Field[]> = {
  page: [
    title,
    {
      name: 'slug',
      label: 'Ruta',
      type: 'object',
      fields: [
        {
          name: 'current',
          label: 'Identificador de la URL (minúsculas y guiones)',
          type: 'text',
          required: true,
        },
      ],
    },
    { name: 'eyebrow', label: 'Antetítulo', type: 'text' },
    { name: 'intro', label: 'Introducción', type: 'textarea' },
    {
      name: 'status',
      label: 'Visibilidad pública',
      type: 'select',
      options: ['published', 'hidden'],
      optionLabels: { published: 'Visible', hidden: 'Oculta' },
    },
    { name: 'showInNavigation', label: 'Mostrar en navegación', type: 'boolean' },
    { name: 'navigationLabel', label: 'Nombre en navegación', type: 'text' },
    { name: 'navigationOrder', label: 'Orden en navegación', type: 'number' },
    picture,
    seo,
    { name: 'noindex', label: 'Excluir de buscadores', type: 'boolean' },
    compositionField,
  ],
  post: [
    title,
    {
      name: 'slug',
      label: 'Ruta de la entrada',
      type: 'object',
      fields: [
        {
          name: 'current',
          label: 'Identificador de la URL (minúsculas y guiones)',
          type: 'text',
          required: true,
        },
      ],
    },
    { ...picture, required: true },
    {
      name: 'excerpt',
      label: 'Extracto (máximo 350 caracteres)',
      type: 'textarea',
      required: true,
    },
    {
      name: 'publishedAt',
      label: 'Fecha de publicación (AAAA-MM-DD)',
      type: 'text',
      required: true,
    },
    { name: 'body', label: 'Contenido de la entrada', type: 'richtext', required: true },
    seo,
    { name: 'noindex', label: 'Excluir de buscadores', type: 'boolean' },
  ],
  category: [
    { name: 'name', label: 'Nombre', type: 'text', required: true },
    { name: 'note', label: 'Nota editorial', type: 'text' },
    order,
    visible,
  ],
  dish: [
    { name: 'name', label: 'Nombre', type: 'text', required: true },
    { name: 'description', label: 'Descripción', type: 'textarea', required: true },
    { name: 'price', label: 'Precio (€)', type: 'number', required: true },
    {
      name: 'category',
      label: 'Categoría publicada',
      type: 'reference',
      target: 'category',
      required: true,
    },
    { name: 'allergens', label: 'Detalle adicional de alérgenos (uno por línea)', type: 'strings' },
    { name: 'tags', label: 'Etiquetas (una por línea)', type: 'strings' },
    picture,
    order,
    visible,
    { name: 'available', label: 'Disponible', type: 'boolean' },
    { name: 'featured', label: 'Destacado', type: 'boolean' },
  ],
  settings: [
    { name: 'name', label: 'Nombre', type: 'text', required: true },
    { name: 'tagline', label: 'Firma', type: 'text', required: true },
    {
      name: 'translationProtectedTerms',
      label: 'Marcas y nombres que deben conservarse al traducir (uno por línea)',
      type: 'strings',
    },
    { name: 'concept', label: 'Concepto', type: 'textarea', required: true },
    { name: 'address', label: 'Dirección', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'text', required: true },
    { name: 'phone', label: 'Teléfono', type: 'text', required: true },
    { name: 'isFictional', label: 'Restaurante ficticio / demostración', type: 'boolean' },
    { name: 'reservationUrl', label: 'Proveedor real de reservas (HTTPS)', type: 'text' },
    {
      name: 'hours',
      label: 'Horarios',
      type: 'array',
      initial: { _type: 'openingHours', days: '', time: '' },
      itemLabel: 'horario',
      fields: [
        {
          name: 'days',
          label: 'Días',
          type: 'text',
          required: true,
          placeholder: 'Lunes a viernes',
        },
        {
          name: 'time',
          label: 'Horario',
          type: 'text',
          required: true,
          placeholder: '12:00–23:00',
        },
      ],
    },
    { name: 'logo', label: 'Logo', type: 'image' },
    { name: 'theme', label: 'Identidad visual', type: 'visual' },
    { name: 'socialImage', label: 'Imagen social predeterminada', type: 'image' },
    editorialField,
  ],
  legal: [
    { name: 'ownerName', label: 'Nombre o razón social del titular', type: 'text' },
    { name: 'taxId', label: 'NIF/CIF', type: 'text' },
    { name: 'fiscalAddress', label: 'Domicilio fiscal', type: 'textarea' },
    { name: 'email', label: 'Correo de contacto legal', type: 'text' },
    { name: 'registration', label: 'Datos registrales, si proceden', type: 'textarea' },
    { name: 'controller', label: 'Responsable del tratamiento', type: 'text' },
    { name: 'notice', label: 'Aviso legal', type: 'textarea' },
    { name: 'privacy', label: 'Política de privacidad', type: 'textarea' },
    { name: 'cookies', label: 'Política de cookies', type: 'textarea' },
    {
      name: 'services',
      label: 'Servicios de terceros',
      type: 'array',
      initial: { provider: '', purpose: '' },
      itemLabel: 'herramienta',
      fields: [
        { name: 'provider', label: 'Proveedor', type: 'text', required: true },
        { name: 'purpose', label: 'Finalidad', type: 'text', required: true },
        { name: 'storage', label: 'Tecnología y almacenamiento', type: 'text' },
        { name: 'duration', label: 'Duración', type: 'text' },
        { name: 'privacyUrl', label: 'Información del proveedor (HTTPS)', type: 'text' },
      ],
    },
    {
      name: 'reviewed',
      label: 'Confirmo la revisión de los datos y textos antes de publicarlos',
      type: 'boolean',
    },
  ],
  story: [
    title,
    { name: 'body', label: 'Historia', type: 'textarea', required: true },
    { name: 'philosophy', label: 'Filosofía', type: 'textarea', required: true },
    { name: 'chefName', label: 'Chef', type: 'text', required: true },
    { name: 'chefBio', label: 'Biografía', type: 'textarea', required: true },
    picture,
  ],
  gallery: [
    {
      name: 'images',
      label: 'Fotografías',
      type: 'array',
      initial: { _type: 'editorialImage', alt: '' },
      itemLabel: 'foto',
      fields: [{ name: 'self', label: 'Imagen', type: 'image', required: true }],
    },
  ],
};
export const blockFields: Record<Block['_type'], Field[]> = {
  hero: [title, { name: 'subtitle', label: 'Subtítulo', type: 'text' }, picture, cta],
  richText: [
    { ...title, required: false },
    { name: 'body', label: 'Texto enriquecido', type: 'richtext', required: true },
    { name: 'width', label: 'Anchura', type: 'select', options: ['reading', 'wide'] },
  ],
  imageText: [
    { ...title, required: false },
    { ...picture, required: true },
    { name: 'body', label: 'Texto', type: 'textarea', required: true },
    {
      name: 'position',
      label: 'Posición de la imagen',
      type: 'select',
      options: ['left', 'right'],
      optionLabels: { left: 'Izquierda', right: 'Derecha' },
    },
    cta,
  ],
  galleryBlock: [
    { ...title, required: false },
    {
      name: 'images',
      label: 'Imágenes',
      required: true,
      type: 'array',
      initial: { _type: 'editorialImage', alt: '' },
      itemLabel: 'foto',
      fields: [{ name: 'self', label: 'Imagen', type: 'image', required: true }],
    },
  ],
  menuSection: [
    { ...title, required: false },
    { name: 'featuredOnly', label: 'Solo platos destacados disponibles', type: 'boolean' },
    {
      name: 'categories',
      label: 'Categorías (vacío: todas)',
      type: 'references',
      target: 'category',
    },
    { name: 'dishes', label: 'Platos (vacío: todos)', type: 'references', target: 'dish' },
  ],
  cards: [
    { ...title, required: false },
    {
      name: 'items',
      label: 'Tarjetas',
      required: true,
      type: 'array',
      initial: { _type: 'editorialCard', title: '', description: '' },
      fields: [
        title,
        { name: 'description', label: 'Descripción', type: 'textarea' },
        picture,
        { ...cta, name: 'link' },
      ],
    },
  ],
  cta: [
    title,
    { name: 'description', label: 'Descripción', type: 'textarea' },
    { ...cta, required: true },
    picture,
  ],
  faq: [
    { ...title, required: false },
    {
      name: 'items',
      label: 'Preguntas',
      required: true,
      type: 'array',
      initial: { _type: 'questionAnswer', question: '', answer: '' },
      fields: [
        { name: 'question', label: 'Pregunta', type: 'text', required: true },
        { name: 'answer', label: 'Respuesta', type: 'textarea', required: true },
      ],
    },
  ],
  divider: [
    { ...title, required: false },
    { name: 'spacing', label: 'Espacio', type: 'select', options: ['small', 'medium', 'large'] },
    { name: 'line', label: 'Mostrar línea', type: 'boolean' },
  ],
  notice: [
    { ...title, required: false },
    { name: 'text', label: 'Aviso', type: 'textarea', required: true },
    cta,
    { name: 'startsAt', label: 'Desde (ISO 8601, opcional)', type: 'text' },
    { name: 'endsAt', label: 'Hasta (ISO 8601, opcional)', type: 'text' },
  ],
};
export function initialDocument(kind: Kind): Record<string, unknown> {
  if (kind === 'page')
    return {
      title: '',
      slug: { _type: 'slug', current: '' },
      eyebrow: '',
      intro: '',
      status: 'published',
      showInNavigation: true,
      navigationOrder: 4,
      noindex: false,
      blocks: [],
      seo: { _type: 'seo', title: '', description: '' },
    };
  if (kind === 'post')
    return {
      title: '',
      slug: { _type: 'slug', current: '' },
      excerpt: '',
      publishedAt: new Date().toISOString().slice(0, 10),
      body: [],
      seo: { _type: 'seo', title: '', description: '' },
      visible: true,
      noindex: false,
    };
  if (kind === 'category') return { name: '', note: '', order: 0, visible: true };
  if (kind === 'dish')
    return {
      name: '',
      description: '',
      price: 0,
      category: { _type: 'reference', _ref: '' },
      allergens: [],
      tags: [],
      order: 0,
      visible: true,
      available: true,
      featured: false,
    };
  if (kind === 'settings') return { isFictional: false, hours: [] };
  if (kind === 'gallery') return { images: [] };
  return {};
}

export function normalizeDocument(
  kind: Kind,
  value: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...(kind === 'page'
      ? { status: 'published', showInNavigation: true, navigationOrder: 4, noindex: false }
      : kind === 'dish' || kind === 'category'
        ? { visible: true }
        : {}),
    ...value,
  };
}

export function contentFields(
  kind: Kind,
  document: Record<string, unknown>,
  visualEnabled = true,
  manageDesign = false,
): Field[] {
  if (kind !== 'page')
    return fields[kind].filter(
      (field) =>
        ((visualEnabled && manageDesign) || field.type !== 'visual') &&
        (manageDesign || field.name !== 'logo'),
    );
  const slug = (document.slug as { current?: unknown } | undefined)?.current;
  const sections = compositionSections(slug);
  const hasBlocks = Array.isArray(document.blocks) && document.blocks.length > 0;
  return fields.page.flatMap((field) =>
    field.name === 'status' && typeof slug === 'string' && protectedPageSlugs.has(slug)
      ? []
      : field.name !== 'composition'
        ? [field]
        : hasBlocks || !sections.length
          ? []
          : [
              {
                ...field,
                fields: field.fields?.filter((section) => sections.includes(section.name)),
              },
            ],
  );
}
