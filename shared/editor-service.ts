import { z, ZodError } from 'zod';
import { closureSettings, formattedHours, hoursConflict, hoursGroup } from './scheduling.ts';
import { validateRestaurantLogo } from './restaurant-logo.ts';
import { protectedPageSlugs } from './page-availability.ts';
import { legalPublicationReady, legalRoutes, type LegalSettings } from './legal.ts';
import { managedVisualKeys } from './visual.ts';
import { canonical, designChanged } from './editorial-permissions.ts';
import { isWithdrawn, canWithdraw } from './editorial-state.ts';
import {
  appearanceFields,
  appearanceSchema,
  blockSchema,
  contentRequest,
  reference,
  originalCompositionSlugs,
  documentSchemas,
  documentId,
  singletonIds,
  validateContent,
  type ContentRequest,
  type Kind,
  type JsonRecord,
  type Snapshot,
  type ContentItem,
} from './content.ts';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export type SanityDocument = JsonRecord & { _id: string; _type: string; _rev: string };
export interface ContentStore {
  query<T>(query: string, params: Record<string, unknown>): Promise<T>;
  mutate(
    mutations: JsonRecord[],
  ): Promise<{ results: { id: string; document?: SanityDocument }[] }>;
  readQrLogo?(reference: string): Promise<string>;
  upload(bytes: Uint8Array, mime: string): Promise<{ _id: string; url: string }>;
}
export interface ContentDependencies {
  authorize(restaurantId: string): Promise<ContentStore>;
  supportsSchedules?(restaurantId: string): Promise<boolean>;
  canManageDesign?(restaurantId: string): Promise<boolean>;
  preparePublication?(
    kind: Kind,
    document: JsonRecord,
    previous: SanityDocument | undefined,
    touchedFields?: readonly string[],
  ): Promise<JsonRecord>;
}
function clean(doc: JsonRecord): JsonRecord {
  return Object.fromEntries(
    Object.entries(doc).filter(
      ([k]) => !['_id', '_type', '_rev', '_createdAt', '_updatedAt'].includes(k),
    ),
  );
}
function checkId(kind: Kind, id: string) {
  documentId.parse(id);
  const singleton = singletonIds[kind];
  if (singleton && singleton !== id) throw new HttpError(400, 'ID singleton incorrecto');
}
async function versions(store: ContentStore, kind: Kind, id: string) {
  checkId(kind, id);
  const docs = await store.query<SanityDocument[]>('*[_id in [$id,$draft]]', {
    id,
    draft: `drafts.${id}`,
  });
  if (docs.some((doc) => doc._type !== kind))
    throw new HttpError(400, 'El documento no corresponde al tipo solicitado');
  return {
    published: docs.find((d) => d._id === id),
    draft: docs.find((d) => d._id === `drafts.${id}`),
  };
}
function ensureRevisions(
  current: Awaited<ReturnType<typeof versions>>,
  expected: { publishedRev: string | null; draftRev: string | null },
) {
  if (
    (current.published?._rev ?? null) !== expected.publishedRev ||
    (current.draft?._rev ?? null) !== expected.draftRev
  )
    throw new HttpError(409, 'El contenido cambió en otra sesión. Recarga antes de continuar.');
}
function publishedLogoRef(settings: SanityDocument | undefined) {
  const logo = settings?.logo as { asset?: unknown } | null | undefined;
  return reference.safeParse(logo?.asset).data?._ref;
}

function snapshot(
  kind: Kind,
  id: string,
  v: Awaited<ReturnType<typeof versions>>,
  manageDesign = false,
): Snapshot {
  const doc = v.draft || v.published;
  if (!doc && singletonIds[kind] !== id) throw new HttpError(404, 'Documento no encontrado');
  const { _type, ...fields } = doc ? clean(doc) : {};
  void _type;
  const logoRef = kind === 'settings' ? publishedLogoRef(v.published) : undefined;
  return {
    id,
    kind,
    ...(logoRef ? { publishedLogoRef: logoRef } : {}),
    visualContractVersion: 2,
    permissions: {
      contractVersion: 1,
      manageDesign,
      ...(kind === 'page' ? { editPageBlocks: true } : {}),
      designDraft: !!v.draft && designChanged(kind, v.published, v.draft),
    },
    draftRev: v.draft?._rev ?? null,
    publishedRev: v.published?._rev ?? null,
    withdrawn: isWithdrawn(kind, v.published),
    document: Object.fromEntries(
      Object.entries(fields).filter(([key]) =>
        Object.keys(documentSchemas[kind].shape).includes(key),
      ),
    ),
  };
}
function mergeFields(original: JsonRecord, kind: Kind, fields: JsonRecord): JsonRecord {
  const merged = { ...clean(original), ...fields };
  for (const key of Object.keys(documentSchemas[kind].shape))
    if (!(key in fields)) delete merged[key];
  return merged;
}
function retainPageComposition(
  kind: Kind,
  fields: JsonRecord,
  original: JsonRecord | undefined,
  published?: JsonRecord,
) {
  if (kind !== 'page' || !original) return;
  const previous = Array.isArray(original.blocks) ? original.blocks : [];
  const blocks = Array.isArray(fields.blocks) ? fields.blocks : [];
  if (
    (blocks.length || previous.length) &&
    fields.composition == null &&
    (original.composition ?? published?.composition) != null &&
    originalCompositionSlugs.has(String((original.slug as JsonRecord | undefined)?.current))
  )
    fields.composition = structuredClone(original.composition ?? published?.composition);

  const byKey = new Map(previous.map((block: JsonRecord) => [block._key, block]));
  const publishedByKey = new Map(
    (Array.isArray(published?.blocks) ? published.blocks : []).map((block: JsonRecord) => [
      block._key,
      block._type,
    ]),
  );
  if (!Array.isArray(fields.blocks)) return;
  fields.blocks = (blocks as JsonRecord[]).map((block) => {
    const old = byKey.get(block._key);
    const oldType = publishedByKey.get(block._key);
    if ((old && old._type !== block._type) || (oldType && oldType !== block._type))
      throw new HttpError(422, 'Para cambiar el tipo de un bloque, quítalo y añade otro.');
    if (!old) return block;
    const schema = blockSchema.options.find((item) => item.shape._type.value === block._type);
    if (!schema) return block;
    const metadata = Object.fromEntries(
      Object.entries(old).filter(([key]) => !Object.hasOwn(schema.shape, key)),
    );
    return { ...metadata, ...block };
  });
}
function requiresVisualClient(kind: Kind, original: JsonRecord | undefined): boolean {
  if (!original) return false;
  if (kind === 'settings' && original.theme && typeof original.theme === 'object') {
    const legacy = ['_type', 'name', 'paper', 'ink', 'accent', 'font', 'button', 'cards'];
    return Object.keys(original.theme).some(
      (key) => managedVisualKeys.includes(key) && !legacy.includes(key),
    );
  }
  if (kind === 'page') {
    if ((original.composition as JsonRecord | undefined)?.sections) return true;
    return (
      Array.isArray(original.blocks) &&
      original.blocks.some(
        (block) =>
          block &&
          typeof block === 'object' &&
          ('enabled' in block ||
            'featuredOnly' in block ||
            ('variant' in block && !['editorial', 'compact', undefined].includes(block.variant))),
      )
    );
  }
  return false;
}
function preserveVisualExtensions(
  kind: Kind,
  fields: JsonRecord,
  original: JsonRecord | undefined,
) {
  if (
    kind !== 'settings' ||
    !fields.theme ||
    typeof fields.theme !== 'object' ||
    !original?.theme ||
    typeof original.theme !== 'object'
  )
    return;
  const unmanaged = Object.fromEntries(
    Object.entries(original.theme as JsonRecord).filter(
      ([key]) => !managedVisualKeys.includes(key) && key !== '_type',
    ),
  );
  fields.theme = { ...unmanaged, ...(fields.theme as JsonRecord) };
}
function unsetFields(kind: Kind, fields: JsonRecord) {
  return Object.keys(documentSchemas[kind].shape).filter((key) => !(key in fields));
}
async function validateReferences(store: ContentStore, kind: Kind, doc: JsonRecord, id?: string) {
  const expected = new Map<string, Set<string>>();
  function walk(value: unknown, field = '') {
    if (Array.isArray(value)) {
      value.forEach((x) => walk(x, field));
      return;
    }
    if (!value || typeof value !== 'object') return;
    const record = value as JsonRecord;
    if (record._type === 'reference' && typeof record._ref === 'string') {
      const target =
        field === 'asset'
          ? 'sanity.imageAsset'
          : ['category', 'categories'].includes(field)
            ? 'category'
            : field === 'dishes'
              ? 'dish'
              : 'invalid';
      const targets = expected.get(record._ref) || new Set<string>();
      targets.add(target);
      expected.set(record._ref, targets);
    }
    for (const [name, v] of Object.entries(record)) walk(v, name);
  }
  walk(doc);
  if (expected.size) {
    const docs = await store.query<{ _id: string; _type: string }[]>('*[_id in $ids]{_id,_type}', {
      ids: [...expected.keys()],
    });
    for (const [ref, types] of expected)
      if (![...types].every((type) => docs.some((d) => d._id === ref && d._type === type)))
        throw new HttpError(
          422,
          'Referencia no publicada, inexistente o de tipo incorrecto. Publica primero las categorías referenciadas.',
        );
  }
  if (kind === 'page' || kind === 'post') {
    const slug = (doc.slug as { current?: string } | undefined)?.current;
    if (!slug) return;
    const found = await store.query<{ _id: string }[]>(
      '*[_type == $kind && slug.current == $slug && !(_id in [$id,$draft])][0...1]{_id}',
      { kind, slug, id: id ?? '', draft: id ? `drafts.${id}` : '' },
    );
    if (found.length) throw new HttpError(409, 'Ya existe una página con esa ruta.');
  }
}

function guardField(kind: Kind) {
  if (kind === 'legal') return 'ownerName';
  return kind === 'gallery'
    ? 'images'
    : ['page', 'story', 'post'].includes(kind)
      ? 'title'
      : 'name';
}
function revisionGuard(kind: Kind, doc: SanityDocument, rev: string | null): JsonRecord {
  const field = guardField(kind);
  return {
    patch: {
      id: doc._id,
      ifRevisionID: rev,
      set: { [field]: doc[field] ?? (kind === 'gallery' ? [] : '') },
    },
  };
}
function internalSlug(href: unknown): string | undefined {
  if (
    typeof href !== 'string' ||
    !(href.startsWith('/') || href.startsWith('https://')) ||
    href.startsWith('//')
  )
    return;
  try {
    return (
      decodeURIComponent(new URL(href, 'https://internal.invalid').pathname)
        .split('/')
        .filter(Boolean)
        .at(-1) || 'inicio'
    );
  } catch {
    return;
  }
}
function linkSlugs(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => linkSlugs(item, found));
    return found;
  }
  if (!value || typeof value !== 'object' || ('enabled' in value && value.enabled === false))
    return found;
  for (const [key, item] of Object.entries(value)) {
    const slug = key === 'href' ? internalSlug(item) : undefined;
    if (slug) found.add(slug);
    else if (key !== 'href') linkSlugs(item, found);
  }
  return found;
}
function protectCorePageIdentity(published: SanityDocument | undefined, fields: JsonRecord) {
  const old = (published?.slug as { current?: string } | undefined)?.current;
  if (
    old &&
    originalCompositionSlugs.has(old) &&
    (fields.slug as { current?: string } | undefined)?.current !== old
  )
    throw new HttpError(
      422,
      'Las páginas principales deben conservar su ruta; puedes editar sus textos y navegación',
    );
  const target = (fields.slug as { current?: string } | undefined)?.current;
  if (
    fields.status === 'hidden' &&
    (protectedPageSlugs.has(old ?? '') || protectedPageSlugs.has(target ?? ''))
  )
    throw new HttpError(422, 'Esta página debe permanecer publicada');
}
async function preventLinkedPageWithdrawal(store: ContentStore, doc: SanityDocument) {
  const slug = (doc.slug as { current?: string } | undefined)?.current;
  if (!slug) return;
  const sources = await store.query<JsonRecord[]>(
    '*[_type in $linkTypes && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && _id != $id][0...1001]{_id,blocks,composition,editorial}',
    { linkTypes: ['page', 'settings'], id: doc._id },
  );
  if (sources.length > 1000)
    throw new HttpError(
      422,
      'Hay demasiados documentos para comprobar los enlaces de forma segura',
    );
  if (sources.some((source) => linkSlugs(source).has(slug)))
    throw new HttpError(
      422,
      'Otras páginas o enlaces apuntan a esta página. Actualiza esos enlaces antes de retirarla.',
    );
}
async function preventLinksToWithdrawnPages(
  store: ContentStore,
  kind: Kind,
  fields: JsonRecord,
  id: string,
) {
  if (!['page', 'settings'].includes(kind) || (kind === 'page' && fields.status === 'hidden'))
    return;
  const slugs = [...linkSlugs(fields)];
  if (!slugs.length) return;
  const hidden = await store.query<{ _id: string }[]>(
    '*[_type == "page" && status == "hidden" && slug.current in $linkSlugs && _id != $id && !(_id in path("drafts.**"))][0...1]{_id}',
    { linkSlugs: slugs, id },
  );
  if (hidden.length)
    throw new HttpError(
      422,
      'Hay enlaces a páginas retiradas. Recupera la página o actualiza sus enlaces antes de publicar.',
    );
}
export function validateUpload(data: string, mime: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data))
    throw new HttpError(422, 'Imagen codificada incorrectamente');
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  if (bytes.length === 0 || bytes.length > 8 * 1024 * 1024)
    throw new HttpError(413, 'Máximo 8 MiB por imagen');
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  const webp =
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP';
  if (!(
    (mime === 'image/jpeg' && jpg) ||
    (mime === 'image/png' && png) ||
    (mime === 'image/webp' && webp)
  ))
    throw new HttpError(422, 'El archivo no coincide con su tipo de imagen');
  return bytes;
}
type ScopedSettingsRequest = Extract<
  ContentRequest,
  { action: 'get' | 'save' | 'publish' | 'discard' }
>;
const scopedFields = {
  appearance: appearanceFields,
  'menu-order': ['categoryOrder'],
  schedule: ['hours', 'closures'],
} as const;
const scheduleSchema = z.object({
  hours: z.array(hoursGroup).max(50).optional(),
  closures: closureSettings.nullable().optional(),
});
const menuOrderSchema = z.object({ categoryOrder: z.array(documentId).max(1000).optional() });
const equivalent = (left: unknown, right: unknown) =>
  JSON.stringify(canonical(left ?? null)) === JSON.stringify(canonical(right ?? null));
function hasScopedChanges(
  current: Awaited<ReturnType<typeof versions>>,
  fields: readonly string[],
) {
  return (
    !!current.draft &&
    fields.some((key) => !equivalent(current.published?.[key], current.draft?.[key]))
  );
}

async function executeScopedSettings(
  store: ContentStore,
  req: ScopedSettingsRequest,
  scope: keyof typeof scopedFields,
  preparePublication: ContentDependencies['preparePublication'],
) {
  const keys: readonly string[] = scopedFields[scope];
  if (req.kind !== 'settings' || req.id !== singletonIds.settings)
    throw new HttpError(400, 'La personalización se aplica a la configuración del restaurante.');
  const id = req.id;
  const pick = (document: JsonRecord) =>
    Object.fromEntries(keys.filter((key) => key in document).map((key) => [key, document[key]]));
  const categories =
    scope === 'menu-order'
      ? await store.query<{ id: string; title: string; visible: boolean }[]>(
          '*[_type == "category" && !(_id in path("drafts.**")) && !(_id in path("versions.**"))] | order(coalesce(order, 0) asc, name asc, _id asc)[0...1001]{"id":_id,"title":coalesce(name,_id),"visible":coalesce(visible,true)}',
          {},
        )
      : undefined;
  const parse = (input: JsonRecord): JsonRecord => {
    if (scope === 'appearance') return appearanceSchema.parse(input);
    if (scope === 'menu-order') {
      const value = menuOrderSchema.parse(input);
      if (
        value.categoryOrder &&
        (value.categoryOrder.length !== categories?.length ||
          new Set(value.categoryOrder).size !== value.categoryOrder.length ||
          categories.some(({ id }) => !value.categoryOrder?.includes(id)))
      )
        throw new HttpError(
          409,
          'Cambió la lista de categorías. Recarga y revisa el orden completo.',
        );
      return value;
    }
    const value = scheduleSchema.parse(input);
    if (value.hours) {
      const conflict = hoursConflict(value.hours);
      if (conflict) throw new HttpError(422, conflict);
      value.hours = formattedHours(value.hours);
    }
    return value;
  };
  const view = (current: Awaited<ReturnType<typeof versions>>) => ({
    ...snapshot('settings', id, current, scope === 'appearance'),
    ...(scope === 'appearance'
      ? { appearanceDraft: hasScopedChanges(current, keys) }
      : { scopedDraft: hasScopedChanges(current, keys) }),
    ...(categories ? { scopeCategories: categories } : {}),
    document: pick(current.draft || current.published || {}),
  });
  const current = await versions(store, 'settings', id);
  if (req.action === 'get') return view(current);
  ensureRevisions(current, req);
  const { published, draft } = current;
  if (!published)
    throw new HttpError(
      422,
      scope === 'appearance'
        ? 'Publica primero Datos y horarios para poder actualizar la identidad de la web.'
        : 'Publica primero los datos del restaurante.',
    );
  const original = pick(draft || published);

  if (req.action === 'save') {
    const changed = parse(
      Object.fromEntries(
        keys
          .filter(
            (key) =>
              Object.hasOwn(req.document, key) && !equivalent(req.document[key], original[key]),
          )
          .map((key) => [key, req.document[key] ?? null]),
      ),
    );
    if (scope === 'appearance' && 'theme' in changed)
      preserveVisualExtensions('settings', changed, original);
    if (!Object.keys(changed).length) return view(current);
    await validateReferences(store, 'settings', changed);
    await store.mutate([
      draft
        ? { patch: { id: draft._id, ifRevisionID: req.draftRev, set: changed } }
        : {
            create: {
              ...clean(published),
              ...changed,
              _id: `drafts.${id}`,
              _type: 'settings',
            },
          },
    ]);
    const saved = await versions(store, 'settings', id);
    if ((saved.published?._rev ?? null) !== req.publishedRev)
      throw new HttpError(
        409,
        'Cambió la versión publicada. Recarga para revisar el borrador guardado.',
      );
    return view(saved);
  }

  if (!draft || !hasScopedChanges(current, keys))
    throw new HttpError(409, 'No hay cambios guardados en esta sección.');
  const changedKeys = keys.filter((key) => !equivalent(published[key], draft[key]));
  const editorialValues = (doc: SanityDocument) =>
    Object.fromEntries(Object.entries(clean(doc)).filter(([key]) => !keys.includes(key)));
  const otherChanges = !equivalent(editorialValues(published), editorialValues(draft));
  const mutations: JsonRecord[] = [];
  if (req.action === 'publish') {
    const changed = parse(Object.fromEntries(changedKeys.map((key) => [key, draft[key] ?? null])));
    await validateReferences(store, 'settings', changed);
    const localization =
      scope === 'schedule' && preparePublication
        ? await preparePublication(
            'settings',
            { ...clean(published), ...changed },
            published,
            changedKeys,
          )
        : {};
    mutations.push({
      patch: {
        id,
        ifRevisionID: req.publishedRev,
        set: {
          ...Object.fromEntries(
            changedKeys.filter((key) => changed[key] != null).map((key) => [key, changed[key]]),
          ),
          ...localization,
        },
        unset: changedKeys.filter((key) => changed[key] == null),
      },
    });
  }
  if (otherChanges && req.action === 'discard') {
    mutations.push({
      patch: {
        id: draft._id,
        ifRevisionID: req.draftRev,
        set: Object.fromEntries(
          changedKeys.filter((key) => key in published).map((key) => [key, published[key]]),
        ),
        unset: changedKeys.filter((key) => !(key in published)),
      },
    });
  } else {
    mutations.push(revisionGuard('settings', draft, req.draftRev));
    if (!otherChanges) mutations.push({ delete: { id: draft._id } });
  }
  await store.mutate(mutations);
  const next = view(await versions(store, 'settings', id));
  return req.action === 'discard'
    ? { discarded: true, id, kind: 'settings', snapshot: next }
    : next;
}

export async function executeContent(input: unknown, deps: ContentDependencies): Promise<unknown> {
  const req: ContentRequest = contentRequest.parse(input);
  // Siempre antes de leer documentos o subir imágenes: JWT, tenant, rol, estado y módulo.
  const store = await deps.authorize(req.restaurantId);
  if (req.action === 'menu_qr_logo') {
    const { published } = await versions(store, 'settings', 'restaurant-settings');
    const ref = publishedLogoRef(published);
    if (!ref) return { png: null };
    if (!store.readQrLogo) throw new HttpError(503, 'No se pudo consultar el logotipo publicado.');
    return { png: await store.readQrLogo(ref) };
  }
  // Resolved by a fresh server-side RPC, never by request fields or Auth metadata.
  const manageDesign = (await deps.canManageDesign?.(req.restaurantId)) === true;
  if ('scope' in req && req.scope) {
    if (req.scope === 'appearance' && !manageDesign)
      throw new HttpError(403, 'Solo Super Admin puede cambiar la identidad de la web.');
    try {
      if (req.scope !== 'appearance' && !(await deps.supportsSchedules?.(req.restaurantId)))
        throw new HttpError(409, 'Esta edición requiere actualizar la versión de la web.');
      return await executeScopedSettings(store, req, req.scope, deps.preparePublication);
    } catch (error) {
      if (!(error instanceof ZodError)) throw error;
      if (req.scope !== 'appearance')
        throw new HttpError(422, error.issues[0]?.message || 'Revisa los datos de esta sección.');
      const fields = { theme: 'Identidad visual', logo: 'Logotipo', socialImage: 'Imagen social' };
      const labels = [
        ...new Set(
          error.issues.map(
            (issue) =>
              fields[String(issue.path[0]) as keyof typeof fields] || 'Identidad de la web',
          ),
        ),
      ];
      throw new HttpError(
        422,
        `Revisa los campos de Personalización visual: ${labels.join(', ')}.`,
      );
    }
  }
  const view = (kind: Kind, id: string, v: Awaited<ReturnType<typeof versions>>) =>
    snapshot(kind, id, v, manageDesign);
  const guardDesign = (kind: Kind, before: unknown, after: unknown) => {
    if (
      after &&
      typeof after === 'object' &&
      'modules' in after &&
      !manageDesign &&
      req.action === 'save' &&
      'document' in req &&
      'modules' in req.document
    )
      throw new HttpError(
        403,
        'Los módulos operativos se gestionan exclusivamente en la plataforma.',
      );
    if (!manageDesign && designChanged(kind, before, after))
      throw new HttpError(
        403,
        'Solo Super Admin puede cambiar el preset o la identidad visual del restaurante.',
      );
  };
  // Hidden controls are still part of the document. Retain protected server
  // values byte-for-byte when Zod normalizes/strips metadata on editorial saves.
  const retainDesign = (kind: Kind, original: JsonRecord | undefined, fields: JsonRecord) => {
    if (manageDesign) return;
    if (kind === 'settings') {
      for (const key of ['theme', 'logo']) {
        if (original && key in original) fields[key] = structuredClone(original[key]);
        else delete fields[key];
      }
    }
    guardDesign(kind, original, fields);
  };
  if (req.action === 'upload_logo') {
    if (!manageDesign) throw new HttpError(403, 'Solo Super Admin puede subir el logotipo.');
    let logo: Uint8Array;
    try {
      logo = await validateRestaurantLogo(req.data);
    } catch {
      throw new HttpError(422, 'Sube un logotipo PNG válido de 64 a 512 px por lado.');
    }
    return store.upload(logo, 'image/png');
  }
  if (req.action === 'upload') return store.upload(validateUpload(req.data, req.mime), req.mime);
  if (req.action === 'list') {
    const docs = await store.query<SanityDocument[]>(
      '*[_type == $kind && !(_id in path("versions.**"))] | order(publishedAt desc, _id asc)[0...1001]{_id,_type,_rev,title,name,visible,status,slug,price,category,available}',
      { kind: req.kind },
    );
    if (docs.length > 1000)
      throw new HttpError(
        422,
        'Colección demasiado grande para esta versión del editor. Solicita paginación de servidor.',
      );
    const result = new Map<string, ContentItem>();
    for (const doc of docs) {
      const id = doc._id.replace(/^drafts\./, '');
      const previous = result.get(id);
      const isDraft = doc._id.startsWith('drafts.');
      const categoryId = (doc.category as { _ref?: unknown } | undefined)?._ref;
      const metadata =
        req.kind !== 'dish'
          ? {}
          : previous?.draft && !isDraft
            ? {
                price: previous.price,
                categoryId: previous.categoryId,
                available: previous.available,
              }
            : {
                ...(typeof doc.price === 'number' && Number.isFinite(doc.price)
                  ? { price: doc.price }
                  : {}),
                ...(typeof categoryId === 'string' && documentId.safeParse(categoryId).success
                  ? { categoryId }
                  : {}),
                ...(typeof doc.available === 'boolean' ? { available: doc.available } : {}),
              };
      result.set(id, {
        ...metadata,
        id,
        title: String(
          (isDraft ? doc.title || doc.name : previous?.title) || doc.title || doc.name || id,
        ),
        draft: isDraft || previous?.draft || false,
        published: !isDraft || previous?.published || false,
        withdrawn: isDraft ? previous?.withdrawn || false : isWithdrawn(req.kind, doc),
      });
    }
    return req.kind === 'post'
      ? [...result.values()]
      : [...result.values()].sort((a, b) => a.title.localeCompare(b.title, 'es'));
  }
  if (req.action === 'create') {
    if (singletonIds[req.kind])
      throw new HttpError(400, 'Los documentos únicos ya existen; edítalos desde su sección.');
    guardDesign(req.kind, undefined, req.document);
    const fields = validateContent(req.kind, req.document, 'draft');
    retainDesign(req.kind, undefined, fields);
    await validateReferences(store, req.kind, fields);
    // El sufijo se genera en Sanity (prefijo terminado en punto), sin IDs derivados de slugs.
    const result = await store.mutate([{ create: { ...fields, _type: req.kind, _id: 'drafts.' } }]);
    const created = result.results[0]?.id;
    if (!created?.startsWith('drafts.'))
      throw new HttpError(502, 'Sanity no devolvió el borrador esperado');
    const id = created.slice(7);
    return view(req.kind, id, await versions(store, req.kind, id));
  }
  const current = await versions(store, req.kind, req.id);
  const supportsSchedules =
    ['category', 'settings'].includes(req.kind) &&
    ['get', 'save', 'discard', 'publish'].includes(req.action) &&
    (await deps.supportsSchedules?.(req.restaurantId)) === true;
  if (req.action === 'get')
    return { ...view(req.kind, req.id, current), schedulingAvailable: supportsSchedules };
  const managed =
    req.kind === 'settings'
      ? [
          ...scopedFields['menu-order'],
          'closures',
          ...(supportsSchedules && current.published ? ['hours'] : []),
        ]
      : [];
  if ((req.action === 'publish' || req.action === 'discard') && hasScopedChanges(current, managed))
    throw new HttpError(
      409,
      'Publica o descarta primero los cambios desde Horarios y cierres u Orden de categorías.',
    );
  ensureRevisions(current, req);
  if (
    !current.published &&
    !current.draft &&
    !(req.action === 'save' && singletonIds[req.kind] === req.id)
  )
    throw new HttpError(404, 'Documento no encontrado');
  if (req.action === 'delete_post') {
    if (current.published && !isWithdrawn('post', current.published))
      throw new HttpError(409, 'Retira la entrada de la web antes de eliminarla.');
    const mutations: JsonRecord[] = [];
    for (const [doc, rev] of [
      [current.draft, req.draftRev],
      [current.published, req.publishedRev],
    ] as const) {
      if (doc) mutations.push(revisionGuard('post', doc, rev), { delete: { id: doc._id } });
    }
    await store.mutate(mutations);
    return { deleted: true };
  }
  if (req.action === 'discard') {
    if (!current.draft) throw new HttpError(409, 'No hay borrador para descartar');
    guardDesign(req.kind, current.published, current.draft);
    await store.mutate([
      revisionGuard(req.kind, current.draft, req.draftRev),
      { delete: { id: current.draft._id } },
    ]);
    const next = await versions(store, req.kind, req.id);
    if (next.draft)
      throw new HttpError(
        409,
        'Se descartó el borrador anterior, pero existe uno nuevo de otra sesión. Recarga para revisar.',
      );
    return {
      discarded: true,
      id: req.id,
      kind: req.kind,
      snapshot:
        next.published || singletonIds[req.kind] === req.id ? view(req.kind, req.id, next) : null,
    };
  }
  if (req.action === 'withdraw' || req.action === 'restore') {
    const published = current.published;
    if (!published) throw new HttpError(409, 'El contenido no tiene versión publicada');
    if (!canWithdraw(req.kind, published))
      throw new HttpError(422, 'La portada y los documentos estructurales no se pueden retirar');
    if (req.action === 'withdraw') {
      if (current.draft)
        throw new HttpError(
          409,
          'Publica o descarta el borrador pendiente antes de retirar el contenido',
        );
      if (isWithdrawn(req.kind, published))
        throw new HttpError(409, 'El contenido ya está retirado');
      if (req.kind === 'page') await preventLinkedPageWithdrawal(store, published);
      await store.mutate([
        {
          patch: {
            id: req.id,
            ifRevisionID: req.publishedRev,
            set: req.kind === 'page' ? { status: 'hidden' } : { visible: false },
          },
        },
      ]);
      return view(req.kind, req.id, await versions(store, req.kind, req.id));
    }
    if (!isWithdrawn(req.kind, published))
      throw new HttpError(409, 'El contenido no está retirado');
    const restored = req.kind === 'page' ? { status: 'published' } : { visible: true };
    guardDesign(req.kind, published, current.draft || published);
    const fields = validateContent(req.kind, { ...clean(current.draft || published), ...restored });
    preserveVisualExtensions(req.kind, fields, current.draft || published);
    retainDesign(req.kind, published, fields);
    retainPageComposition(req.kind, fields, current.draft || published, published);
    if (req.kind === 'page') protectCorePageIdentity(published, fields);
    await validateReferences(store, req.kind, fields, req.id);
    await preventLinksToWithdrawnPages(store, req.kind, fields, req.id);
    const localization = await deps.preparePublication?.(
      req.kind,
      { ...clean(current.draft || published), ...fields },
      published,
    );
    if (current.draft)
      await store.mutate([
        revisionGuard(req.kind, current.draft, req.draftRev),
        {
          patch: {
            id: req.id,
            ifRevisionID: req.publishedRev,
            set: { ...clean(current.draft), ...fields, ...localization },
            unset: unsetFields(req.kind, fields),
          },
        },
        { delete: { id: current.draft._id } },
      ]);
    else
      await store.mutate([
        {
          patch: {
            id: req.id,
            ifRevisionID: req.publishedRev,
            set: { ...restored, ...localization },
          },
        },
      ]);
    return view(req.kind, req.id, await versions(store, req.kind, req.id));
  }
  if (
    req.action === 'save' &&
    req.visualContractVersion !== 2 &&
    requiresVisualClient(req.kind, current.draft || current.published)
  )
    throw new HttpError(
      409,
      'Recarga el dashboard para editar esta configuración visual sin perder campos.',
    );
  if (req.action === 'save') {
    const original = current.draft || current.published;
    const savedTheme = original?.theme as JsonRecord | undefined;
    const requestedTheme = req.document.theme as JsonRecord | null | undefined;
    // Prior clients know the visual v2 fields but strip nested palette overrides.
    // Preserve the server value while allowing edits to other settings.
    const document =
      req.kind === 'settings' &&
      req.paletteContractVersion !== 1 &&
      savedTheme?.colors &&
      typeof savedTheme.colors === 'object' &&
      (!requestedTheme || !Object.hasOwn(requestedTheme, 'colors'))
        ? {
            ...req.document,
            theme: { ...requestedTheme, colors: savedTheme.colors },
          }
        : req.document;
    guardDesign(req.kind, original, document);
    const requested = { ...document };
    for (const key of managed) {
      if (original && key in original) requested[key] = original[key];
      else delete requested[key];
    }
    const fields = validateContent(req.kind, requested, 'draft');
    preserveVisualExtensions(req.kind, fields, original);
    retainDesign(req.kind, original, fields);
    retainPageComposition(req.kind, fields, original, current.published);
    await validateReferences(store, req.kind, fields, req.id);
    if (current.draft) {
      await store.mutate([
        {
          patch: {
            id: current.draft._id,
            ifRevisionID: req.draftRev,
            set: fields,
            unset: unsetFields(req.kind, fields),
          },
        },
      ]);
    } else {
      await store.mutate([
        {
          create: {
            ...mergeFields(current.published ?? {}, req.kind, fields),
            _type: req.kind,
            _id: `drafts.${req.id}`,
          },
        },
      ]);
    }
    const saved = await versions(store, req.kind, req.id);
    if (!saved.draft)
      throw new HttpError(409, 'El borrador ya no está disponible. Recarga para revisar.');
    if ((saved.published?._rev ?? null) !== req.publishedRev)
      throw new HttpError(
        409,
        'Se guardó el borrador, pero cambió la versión publicada. Recarga y revisa antes de publicar.',
      );
    return view(req.kind, req.id, saved);
  }
  const draft = current.draft;
  if (!draft) throw new HttpError(409, 'No hay borrador para publicar');
  guardDesign(req.kind, current.published, draft);
  const fields = validateContent(req.kind, clean(draft));
  if (req.kind === 'legal' && !legalPublicationReady(fields as LegalSettings))
    throw new HttpError(
      422,
      'Completa los datos del titular, los tres textos y su revisión antes de publicar.',
    );
  if (req.kind === 'legal') {
    const collision = await store.query<string | null>(
      '*[_type == "page" && !(_id in path("drafts.**")) && coalesce(status, "published") == "published" && slug.current in $routes][0].slug.current',
      { routes: Object.keys(legalRoutes) },
    );
    if (collision)
      throw new HttpError(
        409,
        'Ya existe una página publicada con una ruta legal. Revisa las páginas antes de publicar.',
      );
  }
  preserveVisualExtensions(req.kind, fields, draft);
  retainDesign(req.kind, current.published, fields);
  retainPageComposition(req.kind, fields, draft, current.published);
  await validateReferences(store, req.kind, fields, req.id);
  const pub = current.published;
  if (req.kind === 'page') protectCorePageIdentity(pub, fields);
  if (req.kind === 'page' && pub && fields.status === 'hidden' && pub.status !== 'hidden')
    await preventLinkedPageWithdrawal(store, pub);
  await preventLinksToWithdrawnPages(store, req.kind, fields, req.id);
  const localization = await deps.preparePublication?.(
    req.kind,
    { ...clean(draft), ...fields },
    pub,
  );
  // Una transacción: guarda de revisión de borrador, publicación condicional y eliminación SOLO del borrador.
  const field = guardField(req.kind);
  await store.mutate([
    {
      patch: {
        id: draft._id,
        ifRevisionID: req.draftRev,
        set: { [field]: draft[field] },
      },
    },
    pub
      ? {
          patch: {
            id: req.id,
            ifRevisionID: req.publishedRev,
            set: { ...clean(draft), ...fields, ...localization },
            unset: unsetFields(req.kind, fields),
          },
        }
      : { create: { ...clean(draft), ...fields, ...localization, _id: req.id, _type: req.kind } },
    { delete: { id: draft._id } },
  ]);
  return view(req.kind, req.id, await versions(store, req.kind, req.id));
}
