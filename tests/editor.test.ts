// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  executeContent,
  HttpError,
  validateUpload,
  type ContentStore,
  type SanityDocument,
} from '../shared/editor-service';
import { validateContent, blockNames } from '../shared/content';
const restaurantId = '00000000-0000-4000-8000-000000000001';
const page = {
  title: 'Una página',
  slug: { _type: 'slug', current: 'experiencias' },
  seo: { title: 'Experiencias', description: 'Una descripción' },
  blocks: [],
};
function fakeStore() {
  const docs = new Map<string, SanityDocument>();
  let n = 0;
  const mutate = vi.fn<ContentStore['mutate']>(async (mutations) => {
    const copy = new Map(docs);
    const results: { id: string; document?: SanityDocument }[] = [];
    for (const mutation of mutations) {
      if (mutation.create) {
        const d = mutation.create as Record<string, unknown>;
        const id = d._id === 'drafts.' ? 'drafts.generated-by-sanity' : String(d._id);
        if (copy.has(id)) throw new HttpError(409, 'Colisión');
        const document = {
          ...d,
          _id: id,
          _type: String(d._type),
          _rev: `rev${++n}`,
        } as SanityDocument;
        copy.set(id, document);
        results.push({ id, document });
      }
      if (mutation.patch) {
        const patch = mutation.patch as {
          id: string;
          ifRevisionID: string;
          set: Record<string, unknown>;
          unset?: string[];
        };
        const prev = copy.get(patch.id);
        if (!prev || prev._rev !== patch.ifRevisionID) throw new HttpError(409, 'Conflicto');
        const next: SanityDocument = { ...prev, ...patch.set, _rev: `rev${++n}` };
        patch.unset?.forEach((k) => delete next[k]);
        copy.set(patch.id, next);
        results.push({ id: patch.id });
      }
      if (mutation.delete) {
        const d = mutation.delete as { id: string };
        copy.delete(d.id);
        results.push({ id: d.id });
      }
    }
    docs.clear();
    copy.forEach((v, k) => docs.set(k, v));
    return { results };
  });
  const store: ContentStore = {
    query: async <T>(query: string, params: Record<string, unknown>) => {
      let result: unknown = [];
      if (query.startsWith('*[_id in [$id,$draft]]'))
        result = [...docs.values()].filter((d) => d._id === params.id || d._id === params.draft);
      else if (query.startsWith('*[_type == "category"') && query.includes('"id":_id'))
        result = [...docs.values()]
          .filter(
            (d) =>
              d._type === 'category' &&
              !d._id.startsWith('drafts.') &&
              !d._id.startsWith('versions.'),
          )
          .map((d) => ({ id: d._id, title: d.name, visible: d.visible !== false }));
      else if (params.routes)
        result =
          [...docs.values()].find(
            (d) =>
              d._type === 'page' &&
              !d._id.startsWith('drafts.') &&
              d.status !== 'hidden' &&
              (params.routes as string[]).includes((d.slug as { current: string })?.current),
          )?.slug ?? null;
      else if (params.linkTypes)
        result = [...docs.values()].filter(
          (d) =>
            (params.linkTypes as string[]).includes(d._type) &&
            d._id !== params.id &&
            !d._id.startsWith('drafts.') &&
            !d._id.startsWith('versions.'),
        );
      else if (params.linkSlugs)
        result = [...docs.values()].filter(
          (d) =>
            d._type === 'page' &&
            d.status === 'hidden' &&
            (params.linkSlugs as string[]).includes((d.slug as { current: string })?.current) &&
            d._id !== params.id &&
            !d._id.startsWith('drafts.'),
        );
      else if (query.includes('slug.current'))
        result = [...docs.values()].filter(
          (d) =>
            (d.slug as { current: string })?.current === params.slug &&
            d._id !== params.id &&
            d._id !== params.draft,
        );
      else if (query.includes('_id in $ids'))
        result = [...docs.values()].filter((d) => (params.ids as string[]).includes(d._id));
      else result = [...docs.values()].filter((d) => d._type === params.kind);
      return result as T;
    },
    mutate,
    upload: vi.fn(async () => ({
      _id: 'image-safe-100x100-jpg',
      url: 'https://cdn.sanity.io/images/test/test/safe.jpg',
    })),
  };
  return {
    store,
    docs,
    mutate,
    deps: { authorize: vi.fn(async () => store), canManageDesign: vi.fn(async () => true) },
  };
}
describe('Edición Sanity (API sustituida; nunca producción)', () => {
  it('listado y lectura resuelven borrador/publicado', async () => {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _rev: 'pub', _type: 'page' });
    f.docs.set('drafts.p', {
      ...page,
      title: 'Edición',
      _id: 'drafts.p',
      _rev: 'draft',
      _type: 'page',
    });
    expect(await executeContent({ restaurantId, action: 'list', kind: 'page' }, f.deps)).toEqual([
      { id: 'p', title: 'Edición', draft: true, published: true, withdrawn: false },
    ]);
    const r = await executeContent({ restaurantId, action: 'get', kind: 'page', id: 'p' }, f.deps);
    expect(r).toMatchObject({
      draftRev: 'draft',
      publishedRev: 'pub',
      document: { title: 'Edición' },
    });
  });
  it('creación pide ID a Sanity y no publica', async () => {
    const f = fakeStore();
    const result = await executeContent(
      { restaurantId, action: 'create', kind: 'page', document: page },
      f.deps,
    );
    expect(result).toMatchObject({ id: 'generated-by-sanity', publishedRev: null });
    expect(f.docs.has('generated-by-sanity')).toBe(false);
    expect(f.mutate.mock.calls[0][0][0]).toMatchObject({ create: { _id: 'drafts.' } });
  });
  it('guarda borrador conservando campos ajenos al formulario', async () => {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _type: 'page', _rev: 'pub', legacy: 'preserve' });
    await executeContent(
      {
        restaurantId,
        action: 'save',
        kind: 'page',
        id: 'p',
        publishedRev: 'pub',
        draftRev: null,
        document: { ...page, title: 'Nuevo' },
      },
      f.deps,
    );
    expect(f.docs.get('p')?.title).toBe('Una página');
    expect(f.docs.get('drafts.p')).toMatchObject({ title: 'Nuevo', legacy: 'preserve' });
  });
  it('conserva borrador y publicación si falla la traducción previa', async () => {
    const f = fakeStore();
    const published = { ...page, _id: 'p', _type: 'page', _rev: 'pub' };
    const draft = { ...page, title: 'Nuevo', _id: 'drafts.p', _type: 'page', _rev: 'draft' };
    f.docs.set('p', published);
    f.docs.set('drafts.p', draft);
    await expect(
      executeContent(
        {
          restaurantId,
          action: 'publish',
          kind: 'page',
          id: 'p',
          publishedRev: 'pub',
          draftRev: 'draft',
        },
        {
          ...f.deps,
          preparePublication: async () => {
            throw new HttpError(503, 'Traductor no disponible');
          },
        },
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(f.mutate).not.toHaveBeenCalled();
    expect(f.docs.get('p')).toEqual(published);
    expect(f.docs.get('drafts.p')).toEqual(draft);
  });
  it('publica en transacción con ambas revisiones y solo elimina borrador', async () => {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _type: 'page', _rev: 'pub' });
    f.docs.set('drafts.p', {
      ...page,
      title: 'Nuevo',
      _id: 'drafts.p',
      _type: 'page',
      _rev: 'draft',
    });
    await executeContent(
      {
        restaurantId,
        action: 'publish',
        kind: 'page',
        id: 'p',
        publishedRev: 'pub',
        draftRev: 'draft',
      },
      f.deps,
    );
    expect(f.docs.get('p')?.title).toBe('Nuevo');
    expect(
      f.mutate.mock.calls[0][0].every(
        (m) => !m.patch || !('_type' in (m.patch as { set: Record<string, unknown> }).set),
      ),
    ).toBe(true);
    expect(f.docs.has('drafts.p')).toBe(false);
    expect(f.mutate.mock.calls[0][0]).toMatchObject([
      { patch: { ifRevisionID: 'draft' } },
      { patch: { ifRevisionID: 'pub' } },
      { delete: { id: 'drafts.p' } },
    ]);
  });
  it('revision stale bloquea cambios, sin reintento', async () => {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _type: 'page', _rev: 'new' });
    await expect(
      executeContent(
        {
          restaurantId,
          action: 'save',
          kind: 'page',
          id: 'p',
          publishedRev: 'old',
          draftRev: null,
          document: page,
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('rechaza slug duplicado, precio inválido y referencia categoría ausente', async () => {
    const f = fakeStore();
    f.docs.set('other', { ...page, _id: 'other', _type: 'page', _rev: 'v' });
    await expect(
      executeContent({ restaurantId, action: 'create', kind: 'page', document: page }, f.deps),
    ).rejects.toMatchObject({ status: 409 });
    expect(() => validateContent('dish', { price: -1 })).toThrow();
    await expect(
      executeContent(
        {
          restaurantId,
          action: 'create',
          kind: 'dish',
          document: {
            name: 'Plato',
            description: 'Texto',
            price: 12,
            category: { _type: 'reference', _ref: 'missing' },
            allergens: [],
            available: true,
            featured: false,
            order: 0,
          },
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
  it('categorías y platos válidos se guardan con IDs referenciados reales', async () => {
    const f = fakeStore();
    f.docs.set('cat', { _id: 'cat', _type: 'category', _rev: 'v', name: 'Entrantes' });
    const document = {
      name: 'Plato',
      description: 'Texto',
      price: 12.5,
      category: { _type: 'reference', _ref: 'cat' },
      allergens: [],
      available: true,
      featured: false,
      order: 2,
    };
    await executeContent({ restaurantId, action: 'create', kind: 'dish', document }, f.deps);
    expect(f.docs.get('drafts.generated-by-sanity')?.category).toEqual({
      _type: 'reference',
      _ref: 'cat',
    });
  });
  it('guarda y publica un alérgeno sin cambiar el plato público antes de confirmar', async () => {
    const f = fakeStore();
    f.docs.set('cat', { _id: 'cat', _type: 'category', _rev: 'cat-rev', name: 'Postres' });
    const document = {
      name: 'Postre de ensayo',
      description: 'Texto de ensayo',
      price: 8,
      category: { _type: 'reference', _ref: 'cat' },
      allergens: [],
      allergenCodes: [],
      available: true,
      featured: false,
      order: 0,
    };
    f.docs.set('dish-test', { _id: 'dish-test', _type: 'dish', _rev: 'old', ...document });
    const identity = { restaurantId, kind: 'dish', id: 'dish-test', publishedRev: 'old' };
    const saved = (await executeContent(
      {
        ...identity,
        action: 'save',
        draftRev: null,
        document: { ...document, allergenCodes: ['milk'], allergens: ['Detalle de ensayo'] },
      },
      f.deps,
    )) as { draftRev: string };
    expect(f.docs.get('dish-test')).toMatchObject({ allergenCodes: [], allergens: [] });
    expect(f.docs.get('drafts.dish-test')).toMatchObject({
      allergenCodes: ['milk'],
      allergens: ['Detalle de ensayo'],
    });

    await executeContent({ ...identity, action: 'publish', draftRev: saved.draftRev }, f.deps);

    expect(f.docs.get('dish-test')).toMatchObject({
      name: document.name,
      allergenCodes: ['milk'],
      allergens: ['Detalle de ensayo'],
    });
    expect(f.docs.has('drafts.dish-test')).toBe(false);
  });

  it('autorización del backend precede lectura/escritura/imagen; errores no producen writes', async () => {
    const f = fakeStore();
    const deps = {
      authorize: vi.fn(async () => {
        throw new HttpError(403, 'Forbidden');
      }),
    };
    for (const req of [
      { action: 'list', kind: 'page' },
      { action: 'create', kind: 'page', document: page },
      { action: 'upload', mime: 'image/png', data: 'AAAA' },
    ])
      await expect(executeContent({ restaurantId, ...req }, deps)).rejects.toMatchObject({
        status: 403,
      });
    expect(deps.authorize).toHaveBeenCalledWith(restaurantId);
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('ID solicitado no permite acceso a singleton distinto o documento con otro tipo', async () => {
    const f = fakeStore();
    f.docs.set('p', { _id: 'p', _rev: 'a', _type: 'dish' });
    await expect(
      executeContent({ restaurantId, action: 'get', kind: 'page', id: 'p' }, f.deps),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      executeContent({ restaurantId, action: 'get', kind: 'settings', id: 'other' }, f.deps),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('API caída no se oculta ni se reintenta', async () => {
    const f = fakeStore();
    f.store.query = vi.fn(async () => {
      throw new HttpError(502, 'Unavailable');
    });
    await expect(
      executeContent({ restaurantId, action: 'list', kind: 'page' }, f.deps),
    ).rejects.toMatchObject({ status: 502 });
    expect(f.store.query).toHaveBeenCalledTimes(1);
  });
  it('valida bytes de imágenes y rechaza SVG/MIME falso/tamaño excesivo', () => {
    expect(validateUpload(btoa(String.fromCharCode(255, 216, 255, 0)), 'image/jpeg').length).toBe(
      4,
    );
    expect(() => validateUpload(btoa('<svg/>'), 'image/jpeg')).toThrow();
    expect(() => validateUpload(btoa('<svg/>'), 'image/svg+xml')).toThrow();
    expect(() => validateUpload(btoa('x'.repeat(8 * 1024 * 1024 + 1)), 'image/jpeg')).toThrow(
      /8 MiB/,
    );
  });
  it('conserva los diez tipos de fase 1 y rechaza bloques desconocidos/claves duplicadas', () => {
    expect(blockNames).toHaveLength(10);
    const block = { _type: 'notice', _key: 'a', text: 'Aviso' };
    expect(() => validateContent('page', { ...page, blocks: [block, block] })).toThrow(
      /duplicadas/,
    );
    expect(() =>
      validateContent('page', { ...page, blocks: [{ _type: 'unknown', _key: 'x' }] }),
    ).toThrow();
  });
});

it('los nuevos campos editoriales completan save/publish sin tocar la publicación al guardar', async () => {
  const fixture = JSON.parse(
    await (
      await import('node:fs/promises')
    ).readFile(new URL('./fixtures/editorial-contract.json', import.meta.url), 'utf8'),
  );
  const f = fakeStore();
  f.docs.set('p', {
    ...page,
    _id: 'p',
    _rev: 'published-original',
    _type: 'page',
    unknownExisting: 'preservado',
  });
  const document = { ...page, composition: fixture.page.composition };
  const saved = (await executeContent(
    {
      restaurantId,
      action: 'save',
      kind: 'page',
      id: 'p',
      publishedRev: 'published-original',
      draftRev: null,
      document,
    },
    f.deps,
  )) as { draftRev: string; publishedRev: string };
  expect(f.docs.get('p')?.composition).toBeUndefined();
  expect(f.docs.get('drafts.p')?.composition).toEqual(document.composition);
  expect(f.docs.get('drafts.p')?.unknownExisting).toBe('preservado');
  await executeContent(
    {
      restaurantId,
      action: 'publish',
      kind: 'page',
      id: 'p',
      publishedRev: saved.publishedRev,
      draftRev: saved.draftRev,
    },
    f.deps,
  );
  expect(f.docs.get('p')?.composition).toEqual(document.composition);
  expect(f.docs.get('p')?.unknownExisting).toBe('preservado');
  expect(f.docs.has('drafts.p')).toBe(false);
});

it('SEO social y textos globales pasan por el mismo control de referencias y borradores', async () => {
  const f = fakeStore();
  const asset = 'image-offline-1600x1100-jpg';
  f.docs.set(asset, { _id: asset, _type: 'sanity.imageAsset', _rev: 'image-fixture' });
  const settings = {
    name: 'Restaurante de ensayo',
    tagline: 'Cocina',
    concept: 'Concepto',
    address: 'Dirección de ensayo',
    email: 'test@example.test',
    phone: '+34922000000',
    isFictional: true,
    hours: [{ _key: 'hours1', days: 'Lunes', time: '13:00–16:00' }],
    modules: [{ key: 'reservations', enabled: false }],
  };
  f.docs.set('restaurant-settings', {
    ...settings,
    _id: 'restaurant-settings',
    _type: 'settings',
    _rev: 'settings-original',
  });
  const document = {
    ...settings,
    editorial: { signature: 'Otra firma', footer: { link: null } },
    socialImage: {
      _type: 'editorialImage',
      asset: { _type: 'reference', _ref: asset },
      alt: 'Imagen social del ensayo',
    },
  };
  await executeContent(
    {
      restaurantId,
      action: 'save',
      kind: 'settings',
      id: 'restaurant-settings',
      publishedRev: 'settings-original',
      draftRev: null,
      document,
    },
    f.deps,
  );
  expect(f.docs.get('drafts.restaurant-settings')?.socialImage).toEqual(document.socialImage);
  expect(f.docs.get('drafts.restaurant-settings')?.editorial).toEqual(document.editorial);
  expect(f.docs.get('drafts.restaurant-settings')?.modules).toEqual(settings.modules);
  expect(f.docs.get('restaurant-settings')?.socialImage).toBeUndefined();
});

describe('Iteración 3: acciones editoriales sin borrado de publicaciones', () => {
  const base = {
    restaurantId,
    kind: 'page',
    id: 'p',
    publishedRev: 'pub',
    draftRev: 'draft',
  } as const;
  function publishedDraft() {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _type: 'page', _rev: 'pub' });
    f.docs.set('drafts.p', {
      ...page,
      title: 'Cambio pendiente',
      _id: 'drafts.p',
      _type: 'page',
      _rev: 'draft',
    });
    return f;
  }
  function menu() {
    const f = fakeStore();
    f.docs.set('cat', {
      _id: 'cat',
      _type: 'category',
      _rev: 'category',
      name: 'Categoría',
      order: 0,
      visible: true,
    });
    f.docs.set('image-fixture', {
      _id: 'image-fixture',
      _type: 'sanity.imageAsset',
      _rev: 'asset',
    });
    f.docs.set('dish', {
      _id: 'dish',
      _type: 'dish',
      _rev: 'dish',
      name: 'Plato',
      description: 'Descripción',
      price: 18,
      category: { _type: 'reference', _ref: 'cat' },
      allergens: [],
      available: true,
      featured: false,
      order: 0,
      image: {
        _type: 'editorialImage',
        asset: { _type: 'reference', _ref: 'image-fixture' },
        alt: 'Imagen de ensayo',
      },
    });
    return f;
  }
  it('descarta únicamente el draft y recupera publicación sin modificar su revisión', async () => {
    const f = publishedDraft();
    const result = (await executeContent({ ...base, action: 'discard' }, f.deps)) as {
      discarded: boolean;
      snapshot: { draftRev: null; document: { title: string } };
    };
    expect(result.discarded).toBe(true);
    expect(result.snapshot.draftRev).toBeNull();
    expect(result.snapshot.document.title).toBe(page.title);
    expect(f.docs.get('p')?._rev).toBe('pub');
    expect(f.docs.has('drafts.p')).toBe(false);
    expect(f.mutate.mock.calls[0][0]).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ patch: expect.objectContaining({ id: 'p' }) }),
      ]),
    );
  });
  it('descarta un documento nunca publicado y devuelve snapshot null sin tocar otros documentos', async () => {
    const f = publishedDraft();
    f.docs.delete('p');
    const result = await executeContent({ ...base, action: 'discard', publishedRev: null }, f.deps);
    expect(result).toEqual({ discarded: true, id: 'p', kind: 'page', snapshot: null });
    expect(f.docs.size).toBe(0);
  });
  it.each([{ publishedRev: 'stale' }, { draftRev: 'stale' }])(
    'conflicto de descarte conserva el borrador %j',
    async (change) => {
      const f = publishedDraft();
      await expect(
        executeContent({ ...base, ...change, action: 'discard' }, f.deps),
      ).rejects.toMatchObject({ status: 409 });
      expect(f.mutate).not.toHaveBeenCalled();
      expect(f.docs.has('drafts.p')).toBe(true);
    },
  );
  it('retira y recupera un plato conservando categoría, imagen y contenido', async () => {
    const f = menu();
    const before = structuredClone(f.docs.get('dish')!);
    const result = (await executeContent(
      {
        restaurantId,
        kind: 'dish',
        id: 'dish',
        action: 'withdraw',
        publishedRev: 'dish',
        draftRev: null,
      },
      f.deps,
    )) as { withdrawn: boolean; publishedRev: string };
    expect(result.withdrawn).toBe(true);
    expect(f.docs.get('dish')).toMatchObject({
      ...before,
      _rev: expect.any(String),
      visible: false,
    });
    await executeContent(
      {
        restaurantId,
        kind: 'dish',
        id: 'dish',
        action: 'restore',
        publishedRev: result.publishedRev,
        draftRev: null,
      },
      f.deps,
    );
    expect(f.docs.get('dish')).toMatchObject({
      visible: true,
      category: before.category,
      image: before.image,
    });
    expect(f.docs.get('image-fixture')?._rev).toBe('asset');
    expect(f.docs.size).toBe(3);
  });
  it('categoría retirada conserva platos y referencias; la recuperación no modifica los platos', async () => {
    const f = menu();
    const dish = structuredClone(f.docs.get('dish'));
    const result = (await executeContent(
      {
        restaurantId,
        kind: 'category',
        id: 'cat',
        action: 'withdraw',
        publishedRev: 'category',
        draftRev: null,
      },
      f.deps,
    )) as { publishedRev: string };
    expect(f.docs.get('dish')).toEqual(dish);
    expect(f.docs.get('cat')?.visible).toBe(false);
    await executeContent(
      {
        restaurantId,
        kind: 'category',
        id: 'cat',
        action: 'restore',
        publishedRev: result.publishedRev,
        draftRev: null,
      },
      f.deps,
    );
    expect(f.docs.get('dish')).toEqual(dish);
    expect(f.docs.get('cat')?.visible).toBe(true);
  });
  it('retira y recupera páginas normales con status, sin borrar su ruta del CMS', async () => {
    const f = publishedDraft();
    f.docs.delete('drafts.p');
    const result = (await executeContent(
      { ...base, action: 'withdraw', draftRev: null },
      f.deps,
    )) as { publishedRev: string };
    expect(f.docs.get('p')?.status).toBe('hidden');
    await executeContent(
      { ...base, action: 'restore', draftRev: null, publishedRev: result.publishedRev },
      f.deps,
    );
    expect(f.docs.get('p')?.status).toBe('published');
    expect(f.docs.get('p')?.slug).toEqual(page.slug);
  });
  it.each([
    ['settings', 'restaurant-settings'],
    ['story', 'restaurant-story'],
    ['gallery', 'restaurant-gallery'],
    ['page', 'p'],
  ])('protege documento estructural %s', async (kind, id) => {
    const f = fakeStore();
    f.docs.set(id, { ...page, slug: { current: 'inicio' }, _id: id, _type: kind, _rev: 'pub' });
    await expect(
      executeContent(
        { restaurantId, kind, id, action: 'withdraw', publishedRev: 'pub', draftRev: null },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('no retira una publicación con draft pendiente ni descarta implícitamente ese draft', async () => {
    const f = publishedDraft();
    await expect(executeContent({ ...base, action: 'withdraw' }, f.deps)).rejects.toMatchObject({
      status: 409,
    });
    expect(f.docs.get('drafts.p')?.title).toBe('Cambio pendiente');
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('recuperar un retirado con borrador publica ese borrador y solo elimina el draft', async () => {
    const f = publishedDraft();
    f.docs.set('p', { ...f.docs.get('p')!, status: 'hidden' });
    f.docs.set('drafts.p', { ...f.docs.get('drafts.p')!, status: 'hidden' });
    const result = (await executeContent({ ...base, action: 'restore' }, f.deps)) as {
      withdrawn: boolean;
    };
    expect(result.withdrawn).toBe(false);
    expect(f.docs.get('p')?.title).toBe('Cambio pendiente');
    expect(f.docs.get('p')?.status).toBe('published');
    expect(f.docs.has('drafts.p')).toBe(false);
  });
  it.each(['withdraw', 'restore'])('revision stale bloquea %s sin mutaciones', async (action) => {
    const f = publishedDraft();
    await expect(
      executeContent({ ...base, action, publishedRev: 'outdated' }, f.deps),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('enlaces explícitos desde páginas o settings impiden retirar una ruta referenciada', async () => {
    for (const source of [
      {
        _type: 'page',
        blocks: [
          { _type: 'richText', body: [{ markDefs: [{ href: '/experiencias/?x=1#programa' }] }] },
        ],
      },
      { _type: 'settings', editorial: { footer: { link: { href: '/%65xperiencias/' } } } },
      {
        _type: 'settings',
        editorial: {
          footer: {
            link: {
              href: 'https://eduardocr90.github.io/restaurant-premium-sanity/experiencias/',
            },
          },
        },
      },
    ]) {
      const f = publishedDraft();
      f.docs.delete('drafts.p');
      f.docs.set('source', { ...source, _id: 'source', _rev: 'source' });
      await expect(
        executeContent({ ...base, action: 'withdraw', draftRev: null }, f.deps),
      ).rejects.toMatchObject({ status: 422 });
      expect(f.mutate).not.toHaveBeenCalled();
    }
  });
  it('no publica enlaces a una página retirada aunque se hayan guardado antes como borrador', async () => {
    const f = publishedDraft();
    f.docs.set('hidden', {
      ...page,
      _id: 'hidden',
      _type: 'page',
      _rev: 'hidden',
      slug: { current: 'retirada' },
      status: 'hidden',
    });
    f.docs.set('drafts.p', {
      ...f.docs.get('drafts.p')!,
      blocks: [
        { _type: 'hero', _key: 'hero', title: 'Título', cta: { label: 'Ver', href: '/retirada/' } },
      ],
    });
    await expect(executeContent({ ...base, action: 'publish' }, f.deps)).rejects.toMatchObject({
      status: 422,
    });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it.each(['discard', 'withdraw', 'restore'])(
    'autorización y tenant preceden toda operación %s',
    async (action) => {
      const f = publishedDraft();
      const authorize = vi.fn(async () => {
        throw new HttpError(403, 'Sin membresía editorial');
      });
      await expect(
        executeContent(
          { ...base, action, projectId: 'hfa8zkyw', dataset: 'production' },
          { authorize },
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(authorize).toHaveBeenCalledWith(restaurantId);
      expect(f.mutate).not.toHaveBeenCalled();
    },
  );
  it('los listados identifican retirados sin confundir drafts nuevos con publicados', async () => {
    const f = publishedDraft();
    f.docs.set('p', { ...f.docs.get('p')!, status: 'hidden' });
    const list = (await executeContent({ restaurantId, action: 'list', kind: 'page' }, f.deps)) as {
      withdrawn: boolean;
      draft: boolean;
      published: boolean;
    }[];
    expect(list[0]).toMatchObject({ withdrawn: true, draft: true, published: true });
    f.docs.delete('p');
    const drafts = (await executeContent(
      { restaurantId, action: 'list', kind: 'page' },
      f.deps,
    )) as { withdrawn: boolean; published: boolean }[];
    expect(drafts[0]).toMatchObject({ withdrawn: false, published: false });
  });
});

it.each(['publish', 'restore'])(
  'conserva las cuatro rutas lógicas al %s, incluso con borradores antiguos',
  async (action) => {
    const f = fakeStore();
    f.docs.set('p', {
      ...page,
      slug: { current: 'carta' },
      status: action === 'restore' ? 'hidden' : 'published',
      _id: 'p',
      _type: 'page',
      _rev: 'pub',
    });
    f.docs.set('drafts.p', {
      ...page,
      slug: { current: 'otra-carta' },
      _id: 'drafts.p',
      _type: 'page',
      _rev: 'draft',
    });
    await expect(
      executeContent(
        { restaurantId, action, kind: 'page', id: 'p', publishedRev: 'pub', draftRev: 'draft' },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(f.mutate).not.toHaveBeenCalled();
  },
);

describe('temas y composición: contrato visual 2', () => {
  const settings = {
    name: 'Ejemplo',
    tagline: 'Firma',
    concept: 'Concepto',
    address: 'Dirección',
    email: 'hello@example.test',
    phone: '000',
    isFictional: true,
    hours: [{ _key: 'hours', days: 'Lunes', time: '12:00' }],
  };
  it('guarda/publica presets sin llenar defaults y preserva extensiones existentes del servidor', async () => {
    const f = fakeStore();
    f.docs.set('restaurant-settings', {
      ...settings,
      _id: 'restaurant-settings',
      _type: 'settings',
      _rev: 'p',
      theme: { name: 'salitre', paper: '#123456', futureNote: 'preserve' },
    });
    const result = (await executeContent(
      {
        action: 'save',
        restaurantId,
        kind: 'settings',
        id: 'restaurant-settings',
        draftRev: null,
        publishedRev: 'p',
        visualContractVersion: 2,
        document: { ...settings, theme: { preset: 'modern', injected: 'drop' } },
      },
      f.deps,
    )) as { draftRev: string; visualContractVersion: number };
    expect(result.visualContractVersion).toBe(2);
    expect(f.docs.get('drafts.restaurant-settings')?.theme).toEqual({
      preset: 'modern',
      futureNote: 'preserve',
    });
    await executeContent(
      {
        action: 'publish',
        restaurantId,
        kind: 'settings',
        id: 'restaurant-settings',
        draftRev: result.draftRev,
        publishedRev: 'p',
      },
      f.deps,
    );
    expect(f.docs.get('restaurant-settings')?.theme).toEqual({
      preset: 'modern',
      futureNote: 'preserve',
    });
  });
  it('no permite a un cliente antiguo borrar ajustes que no conoce', async () => {
    const f = fakeStore();
    f.docs.set('restaurant-settings', {
      ...settings,
      _id: 'restaurant-settings',
      _type: 'settings',
      _rev: 'p',
      theme: { preset: 'casual' },
    });
    await expect(
      executeContent(
        {
          action: 'save',
          restaurantId,
          kind: 'settings',
          id: 'restaurant-settings',
          draftRev: null,
          publishedRev: 'p',
          document: settings,
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('bloques y flags de sección conservan orden, referencias y disponibilidad al publicar', async () => {
    const f = fakeStore();
    f.docs.set('p', { ...page, _id: 'p', _type: 'page', _rev: 'p' });
    const blocks = [
      { _type: 'hero', _key: 'a', title: 'Hero', variant: 'split', enabled: false },
      { _type: 'divider', _key: 'b', enabled: true },
    ];
    const document = { ...page, blocks, composition: { sections: { featured: false } } };
    const result = (await executeContent(
      {
        action: 'save',
        restaurantId,
        kind: 'page',
        id: 'p',
        draftRev: null,
        publishedRev: 'p',
        visualContractVersion: 2,
        document,
      },
      f.deps,
    )) as { draftRev: string };
    await executeContent(
      {
        action: 'publish',
        restaurantId,
        kind: 'page',
        id: 'p',
        draftRev: result.draftRev,
        publishedRev: 'p',
      },
      f.deps,
    );
    expect(f.docs.get('p')?.blocks).toEqual(blocks);
    expect(f.docs.get('p')?.composition).toEqual(document.composition);
  });
  it('sin permisos editoriales un preset no concede autoridad para guardar', async () => {
    const f = fakeStore();
    f.deps.authorize.mockRejectedValue(new HttpError(403, 'Denied'));
    await expect(
      executeContent(
        {
          action: 'save',
          restaurantId,
          kind: 'settings',
          id: 'restaurant-settings',
          draftRev: null,
          publishedRev: null,
          visualContractVersion: 2,
          document: { ...settings, theme: { preset: 'casual' } },
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it.each([
    { preset: 'bad' },
    { paper: 'red;display:none' },
    { contentMax: 1 },
    { hero: '<script>' },
  ])('rechaza ajustes no seguros %j antes de escribir', async (theme) => {
    const f = fakeStore();
    f.docs.set('restaurant-settings', {
      ...settings,
      _id: 'restaurant-settings',
      _type: 'settings',
      _rev: 'p',
    });
    await expect(
      executeContent(
        {
          action: 'save',
          restaurantId,
          kind: 'settings',
          id: 'restaurant-settings',
          draftRev: null,
          publishedRev: 'p',
          visualContractVersion: 2,
          document: { ...settings, theme },
        },
        f.deps,
      ),
    ).rejects.toThrow();
    expect(f.mutate).not.toHaveBeenCalled();
  });
});

describe('Page composition and global design authorization (no remote writes)', () => {
  const blocks = [
    { _key: 'a', _type: 'hero', title: 'Editorial', variant: 'split', alignment: 'left' },
    { _key: 'b', _type: 'divider', spacing: 'large', line: true },
  ];
  function clientFixture() {
    const f = fakeStore();
    f.deps.canManageDesign.mockResolvedValue(false);
    f.docs.set('p', {
      ...page,
      blocks: structuredClone(blocks),
      _id: 'p',
      _type: 'page',
      _rev: 'pub',
    });
    return f;
  }
  const save = (document: Record<string, unknown>) => ({
    restaurantId,
    action: 'save',
    visualContractVersion: 2,
    kind: 'page',
    id: 'p',
    publishedRev: 'pub',
    draftRev: null,
    document,
  });
  it('client can change text, order and visibility without changing layouts', async () => {
    const f = clientFixture();
    await executeContent(
      save({
        ...page,
        title: 'Client text',
        blocks: [
          { ...blocks[1], enabled: false },
          { ...blocks[0], title: 'New content' },
        ],
      }),
      f.deps,
    );
    expect(f.mutate).toHaveBeenCalledOnce();
    const draft = f.docs.get('drafts.p')!;
    await executeContent(
      {
        restaurantId,
        action: 'publish',
        kind: 'page',
        id: 'p',
        publishedRev: 'pub',
        draftRev: draft._rev,
      },
      f.deps,
    );
    expect(f.docs.get('p')?.title).toBe('Client text');
  });
  it('owner can create a page with blocks, configure them and publish only after saving', async () => {
    const f = clientFixture();
    const document = {
      ...page,
      slug: { current: 'nueva-carta' },
      blocks: [{ ...blocks[0], title: '', injection: 'ignored' }, blocks[1]],
    };
    const request = { restaurantId, kind: 'page', id: 'generated-by-sanity' };
    const created = await executeContent({ ...request, action: 'create', document }, f.deps);
    expect(created).toMatchObject({
      permissions: { manageDesign: false, editPageBlocks: true, designDraft: false },
      publishedRev: null,
    });
    const revisions = () => ({
      publishedRev: f.docs.get(request.id)?._rev ?? null,
      draftRev: f.docs.get(`drafts.${request.id}`)?._rev ?? null,
    });
    await expect(
      executeContent({ ...request, action: 'publish', ...revisions() }, f.deps),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ['blocks', 0, 'title'] })],
    });
    expect(f.docs.has(request.id)).toBe(false);
    await executeContent(
      {
        ...request,
        action: 'save',
        visualContractVersion: 2,
        ...revisions(),
        document: { ...document, blocks: [{ ...blocks[0], variant: 'cover' }, blocks[1]] },
      },
      f.deps,
    );
    expect(f.docs.has(request.id)).toBe(false);
    await executeContent({ ...request, action: 'publish', ...revisions() }, f.deps);
    const opened = await executeContent({ ...request, action: 'get' }, f.deps);
    expect(opened).toMatchObject({
      draftRev: null,
      document: { blocks: [{ variant: 'cover', title: 'Editorial' }, { spacing: 'large' }] },
    });
    expect((f.docs.get(request.id)?.blocks as Record<string, unknown>[])[0]).not.toHaveProperty(
      'injection',
    );
  });

  it('owner can remove, reorder and insert valid blocks in an existing page', async () => {
    const f = clientFixture();
    const third = { _key: 'c', _type: 'notice', text: 'Horario de ensayo' };
    const original = { ...f.docs.get('p')!, blocks: [blocks[0], blocks[1], third] };
    f.docs.set('p', original);
    const next = [
      third,
      { ...blocks[0], alignment: 'center' },
      { _type: 'faq', _key: 'd', items: [{ _key: 'e', question: '¿Abierto?', answer: 'Sí.' }] },
    ];
    await executeContent(save({ ...page, blocks: next }), f.deps);
    expect(f.docs.get('p')).toEqual(original);
    await executeContent(
      {
        restaurantId,
        kind: 'page',
        id: 'p',
        action: 'publish',
        publishedRev: 'pub',
        draftRev: f.docs.get('drafts.p')?._rev,
      },
      f.deps,
    );
    expect(f.docs.get('p')?.blocks).toEqual(next);
    await expect(
      executeContent({ restaurantId, kind: 'page', id: 'p', action: 'get' }, f.deps),
    ).resolves.toMatchObject({ document: { blocks: next } });
  });

  it('restores original sections after removing custom blocks, preserving the original in both versions', async () => {
    const f = clientFixture();
    const document = { ...page, slug: { current: 'inicio' }, intro: 'Original' };
    const composition = { hero: { caption: 'Original caption' }, sections: { featured: false } };
    f.docs.set('p', { ...document, composition, _id: 'p', _type: 'page', _rev: 'pub' });
    const publish = () =>
      executeContent(
        {
          restaurantId,
          kind: 'page',
          id: 'p',
          action: 'publish',
          publishedRev: f.docs.get('p')?._rev,
          draftRev: f.docs.get('drafts.p')?._rev,
        },
        f.deps,
      );
    await executeContent(save({ ...document, blocks }), f.deps);
    expect(f.docs.get('p')?.blocks).toEqual([]);
    expect(f.docs.get('drafts.p')?.composition).toEqual(composition);
    await publish();
    expect(f.docs.get('p')).toMatchObject({ composition, blocks, intro: 'Original' });
    await executeContent(
      {
        ...save(document),
        publishedRev: f.docs.get('p')?._rev,
      },
      f.deps,
    );
    await publish();
    expect(f.docs.get('p')).toMatchObject({ composition, blocks: [], intro: 'Original' });
  });

  it('preserves server-owned block metadata and rejects using the same key for another type', async () => {
    const f = clientFixture();
    f.docs.get('p')!.blocks = [{ ...blocks[0], serverMetadata: 'keep' }, blocks[1]];
    const revised = [{ ...blocks[0], title: 'Changed', serverMetadata: 'injected' }, blocks[1]];
    await executeContent(save({ ...page, blocks: revised }), f.deps);
    expect(f.docs.get('drafts.p')?.blocks).toMatchObject([{ serverMetadata: 'keep' }, blocks[1]]);
    await expect(
      executeContent(
        {
          ...save({ ...page, blocks: [{ _key: 'a', _type: 'divider' }] }),
          draftRev: f.docs.get('drafts.p')?._rev,
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });

  it.each([
    { _key: 'c', _type: 'hero', variant: 'unreleased' },
    { _key: 'c', _type: 'global-preset', variant: 'split' },
  ])('cannot introduce arbitrary types or variants (%o)', async (block) => {
    const f = clientFixture();
    await expect(executeContent(save({ ...page, blocks: [block] }), f.deps)).rejects.toThrow();
    expect(f.mutate).not.toHaveBeenCalled();
  });

  it.each(['publish', 'restore', 'discard'])(
    'client cannot %s a draft changing global branding',
    async (action) => {
      const f = clientFixture();
      const published = {
        _id: 'restaurant-settings',
        _type: 'settings',
        _rev: 'pub',
        theme: { preset: 'modern' },
      };
      f.docs.set(published._id, published);
      f.docs.set('drafts.restaurant-settings', {
        ...published,
        _id: 'drafts.restaurant-settings',
        _rev: 'draft',
        theme: { preset: 'casual' },
      });
      // Restore checks withdrawal status first; the existing settings singleton
      // cannot be withdrawn. Publish and discard must still reject the draft.
      await expect(
        executeContent(
          {
            restaurantId,
            action,
            kind: 'settings',
            id: 'restaurant-settings',
            publishedRev: 'pub',
            draftRev: 'draft',
          },
          f.deps,
        ),
      ).rejects.toMatchObject({ status: action === 'restore' ? 422 : 403 });
      expect(f.mutate).not.toHaveBeenCalled();
    },
  );

  it('tenant authorization precedes capability lookup and any content mutation', async () => {
    const f = clientFixture();
    f.deps.authorize.mockRejectedValue(new HttpError(403, 'Wrong tenant'));
    for (const action of ['create', 'save', 'publish'] as const) {
      await expect(
        executeContent(
          {
            ...save({ ...page, blocks }),
            action,
            ...(action === 'publish' ? { draftRev: 'draft' } : {}),
          },
          f.deps,
        ),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(f.deps.canManageDesign).not.toHaveBeenCalled();
    expect(f.mutate).not.toHaveBeenCalled();
  });
  it('Super Admin retains design configuration after normal tenant authorization', async () => {
    const f = clientFixture();
    f.deps.canManageDesign.mockResolvedValue(true);
    const result = await executeContent(
      save({ ...page, blocks: [{ ...blocks[0], variant: 'cover' }, blocks[1]] }),
      f.deps,
    );
    expect(result).toMatchObject({
      permissions: { manageDesign: true, editPageBlocks: true, designDraft: false },
    });
  });
  it.each(['theme', 'logo'])('client cannot replace or unset global branding %s', async (field) => {
    const f = clientFixture();
    const settings = {
      name: 'Restaurant',
      tagline: 'Tagline',
      concept: 'Concept',
      address: 'Address',
      email: 'test@example.test',
      phone: '000',
      isFictional: true,
      hours: [{ days: 'Monday', time: '12:00' }],
      theme: { preset: 'modern' },
      logo: {
        _type: 'editorialImage',
        alt: 'Logo',
        asset: { _type: 'reference', _ref: 'image-logo' },
      },
    };
    f.docs.set('restaurant-settings', {
      ...settings,
      _type: 'settings',
      _id: 'restaurant-settings',
      _rev: 's',
    });
    const changed: Record<string, unknown> = { ...settings };
    delete changed[field];
    await expect(
      executeContent(
        {
          restaurantId,
          action: 'save',
          visualContractVersion: 2,
          kind: 'settings',
          id: 'restaurant-settings',
          publishedRev: 's',
          draftRev: null,
          document: changed,
        },
        f.deps,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.mutate).not.toHaveBeenCalled();
  });
});

describe('configuración editorial en un dataset vacío', () => {
  const fixtures = [
    [
      'story',
      'restaurant-story',
      {
        title: 'Historia de prueba',
        body: 'Texto de prueba',
        philosophy: 'Filosofía',
        chefName: 'Chef de prueba',
        chefBio: 'Biografía',
      },
    ],
    ['gallery', 'restaurant-gallery', { images: [] }],
    [
      'settings',
      'restaurant-settings',
      {
        name: 'Restaurante de prueba',
        tagline: 'Firma',
        concept: 'Concepto',
        address: 'Dirección',
        email: 'test@example.test',
        phone: '5550100',
        isFictional: false,
        hours: [{ days: 'Lunes', time: '10–18' }],
      },
    ],
  ] as const;

  it.each(fixtures)(
    'inicializa %s con su ID fijo, guarda solo borrador y permite publicarlo',
    async (kind, id, document) => {
      const { store, docs } = fakeStore();
      const deps = { authorize: async () => store };
      const target = { restaurantId, kind, id };
      await expect(executeContent({ ...target, action: 'get' }, deps)).resolves.toMatchObject({
        id,
        document: {},
        draftRev: null,
        publishedRev: null,
        permissions: { manageDesign: false },
      });
      const first = { ...target, action: 'save', document, draftRev: null, publishedRev: null };
      await executeContent(first, deps);
      expect(docs.get(`drafts.${id}`)).toMatchObject({ _type: kind, ...document });
      expect(docs.has(id)).toBe(false);
      await expect(executeContent(first, deps)).rejects.toMatchObject({ status: 409 });
      const draftRev = docs.get(`drafts.${id}`)!._rev;
      await executeContent({ ...target, action: 'publish', draftRev, publishedRev: null }, deps);
      expect(docs.get(id)).toMatchObject({ _type: kind, ...document });
      expect(docs.has(`drafts.${id}`)).toBe(false);
    },
  );

  it('no crea un singleton con otro ID ni convierte un documento ordinario ausente en borrador', async () => {
    const { store } = fakeStore();
    const deps = { authorize: async () => store };
    for (const [kind, id, status] of [
      ['story', 'another-story', 400],
      ['page', 'another-page', 404],
    ] as const) {
      await expect(
        executeContent(
          {
            restaurantId,
            kind,
            id,
            action: 'save',
            draftRev: null,
            publishedRev: null,
            document: page,
          },
          deps,
        ),
      ).rejects.toMatchObject({ status });
    }
    expect(store.mutate).not.toHaveBeenCalled();
  });
});

it('guarda el titular en borrador y exige textos revisados antes de publicar', async () => {
  const { docs, store } = fakeStore();
  const deps = { authorize: async () => store };
  const base = { restaurantId, kind: 'legal' as const, id: 'restaurant-legal' };
  const values = {
    ownerName: 'Titular de ensayo',
    taxId: 'PRUEBA',
    fiscalAddress: 'Calle de ensayo',
    email: 'legal@example.test',
    controller: 'Responsable de ensayo',
    notice: 'Aviso de ensayo',
    privacy: 'Privacidad de ensayo',
    cookies: 'Cookies de ensayo',
  };
  docs.set('drafts.restaurant-legal', {
    _id: 'drafts.restaurant-legal',
    _type: 'legal',
    _rev: 'test-1',
    ...values,
    privacy: '[Completar]',
    reviewed: true,
  });
  const publication = {
    ...base,
    action: 'publish' as const,
    draftRev: 'test-1',
    publishedRev: null,
  };
  await expect(executeContent(publication, deps)).rejects.toMatchObject({ status: 422 });
  expect(docs.has(base.id)).toBe(false);
  docs.set('drafts.restaurant-legal', {
    _id: 'drafts.restaurant-legal',
    _type: 'legal',
    _rev: 'test-1',
    ...values,
    reviewed: true,
  });
  docs.set('legacy', {
    _id: 'legacy',
    _type: 'page',
    _rev: 'legacy-rev',
    slug: { current: 'privacidad' },
  });
  await expect(executeContent(publication, deps)).rejects.toMatchObject({ status: 409 });
  docs.delete('legacy');
  await executeContent(publication, deps);
  expect(docs.get(base.id)).toMatchObject(values);
  expect(docs.has('drafts.restaurant-legal')).toBe(false);
});

it('guarda y recupera contenido incompleto y solo publica los bloques visibles completos', async () => {
  const { docs, store } = fakeStore();
  const deps = { authorize: async () => store, canManageDesign: async () => true };
  const id = 'drafts.unfinished';
  docs.set(id, { _id: id, _type: 'page', _rev: 'incomplete', ...page });
  const document = {
    ...page,
    seo: { title: '', description: '' },
    blocks: [{ _type: 'imageText', _key: 'sample', enabled: true, title: 'Borrador', body: '' }],
  };
  const draft = await executeContent(
    {
      restaurantId,
      action: 'save',
      visualContractVersion: 2,
      kind: 'page',
      id: 'unfinished',
      publishedRev: null,
      draftRev: 'incomplete',
      document,
    },
    deps,
  );
  expect(docs.get(id)).toMatchObject({ seo: { description: '' }, blocks: document.blocks });
  expect(draft).toMatchObject({ document });
  await expect(
    executeContent(
      {
        restaurantId,
        action: 'publish',
        kind: 'page',
        id: 'unfinished',
        publishedRev: null,
        draftRev: docs.get(id)?._rev,
      },
      deps,
    ),
  ).rejects.toThrow();
  expect(docs.has('unfinished')).toBe(false);
  const hidden = { ...page, blocks: [{ ...document.blocks[0], enabled: false }] };
  await executeContent(
    {
      restaurantId,
      action: 'save',
      visualContractVersion: 2,
      kind: 'page',
      id: 'unfinished',
      publishedRev: null,
      draftRev: docs.get(id)?._rev,
      document: hidden,
    },
    deps,
  );
  await executeContent(
    {
      restaurantId,
      action: 'publish',
      kind: 'page',
      id: 'unfinished',
      publishedRev: null,
      draftRev: docs.get(id)?._rev,
    },
    deps,
  );
  expect(docs.get('unfinished')).toMatchObject(hidden);
  expect(() =>
    validateContent(
      'page',
      {
        ...page,
        blocks: [{ ...hidden.blocks[0], cta: { label: 'unsafe', href: 'javascript:evil()' } }],
      },
      'draft',
    ),
  ).toThrow();
});

it('devuelve los datos de carta de la revisión en edición sin confundir el estado publicado', async () => {
  const f = fakeStore();
  f.docs.set('dish-test', {
    _id: 'dish-test',
    _type: 'dish',
    _rev: 'pub',
    name: 'Plato',
    price: 14,
    category: { _ref: 'cat' },
    available: true,
  });
  f.docs.set('drafts.dish-test', {
    _id: 'drafts.dish-test',
    _type: 'dish',
    _rev: 'draft',
    name: 'Plato en edición',
    price: 16,
    category: { _ref: 'cat' },
    available: false,
  });
  expect(await executeContent({ restaurantId, action: 'list', kind: 'dish' }, f.deps)).toEqual([
    {
      id: 'dish-test',
      title: 'Plato en edición',
      published: true,
      draft: true,
      withdrawn: false,
      price: 16,
      categoryId: 'cat',
      available: false,
    },
  ]);
});

it('keeps new semantic colors when an older editor saves and enforces Super Admin for changes', async () => {
  const f = fakeStore();
  const id = 'restaurant-settings';
  const theme = { preset: 'casual', colors: { accent: '#884488' } };
  const doc = { name: 'Piloto local', theme };
  f.docs.set(id, { ...doc, _id: id, _type: 'settings', _rev: 'pub' });
  const request = {
    restaurantId,
    action: 'save',
    kind: 'settings',
    id,
    publishedRev: 'pub',
    draftRev: null,
    visualContractVersion: 2,
    document: { name: 'New name', theme: { preset: 'casual' } },
  };
  await executeContent(request, f.deps);
  const draft = f.docs.get(`drafts.${id}`)!;
  expect(draft.theme).toEqual(theme);
  const reset = {
    ...request,
    draftRev: draft._rev,
    paletteContractVersion: 1,
    document: { ...doc, theme: { preset: 'casual', colors: {} } },
  };
  f.deps.canManageDesign.mockResolvedValue(false);
  await expect(executeContent(reset, f.deps)).rejects.toMatchObject({ status: 403 });
  expect(f.docs.get(`drafts.${id}`)?.theme).toEqual(theme);
  f.deps.canManageDesign.mockResolvedValue(true);
  await executeContent(reset, f.deps);
  expect(f.docs.get(`drafts.${id}`)?.theme).toEqual({ preset: 'casual', colors: {} });
  expect(f.docs.get(id)?.theme).toEqual(theme);
});

describe('publicación de identidad y marca del restaurante', () => {
  const id = 'restaurant-settings';
  const base = { restaurantId, kind: 'settings', id };
  const scope = 'appearance';
  const legacy = {
    _id: id,
    _type: 'settings',
    _rev: 'pub',
    name: 'Piloto de ensayo',
    email: '',
    phone: '',
    address: '',
    hours: [],
    translations: [{ language: 'en', fields: [] }],
  };
  type Result = { draftRev: string | null; publishedRev: string; appearanceDraft: boolean };
  async function scoped(f: ReturnType<typeof fakeStore>, action: string, values: object = {}) {
    return (await executeContent({ ...base, scope, action, ...values }, f.deps)) as Result;
  }

  it('publica paleta parcial en contacto legado y conserva el borrador paralelo y sus traducciones', async () => {
    const f = fakeStore();
    f.docs.set(id, legacy);
    f.docs.set('drafts.' + id, {
      ...legacy,
      _id: 'drafts.' + id,
      _rev: 'contact-draft',
      email: 'contact@example.org',
    });
    expect(await scoped(f, 'get')).toMatchObject({ appearanceDraft: false });
    const saved = await scoped(f, 'save', {
      draftRev: 'contact-draft',
      publishedRev: 'pub',
      document: { theme: { colors: { accent: '#222222' } }, phone: 'no pertenece a apariencia' },
    });
    expect(saved.appearanceDraft).toBe(true);
    await expect(
      scoped(f, 'publish', { draftRev: 'contact-draft', publishedRev: 'pub' }),
    ).rejects.toMatchObject({ status: 409 });
    const result = await scoped(f, 'publish', {
      draftRev: saved.draftRev,
      publishedRev: saved.publishedRev,
    });
    expect(result).toMatchObject({ appearanceDraft: false, draftRev: expect.any(String) });
    expect(f.docs.get(id)).toMatchObject({
      email: '',
      phone: '',
      address: '',
      hours: [],
      translations: legacy.translations,
      theme: { colors: { accent: '#222222' } },
    });
    expect(f.docs.get('drafts.' + id)?.email).toBe('contact@example.org');
    await expect(
      executeContent(
        {
          ...base,
          action: 'publish',
          draftRev: result.draftRev,
          publishedRev: result.publishedRev,
        },
        f.deps,
      ),
    ).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['phone'] }),
        expect.objectContaining({ path: ['address'] }),
      ]),
    });
  });

  it('publica logo, lo reemplaza y restaura la marca genérica sin eliminar sus activos', async () => {
    const f = fakeStore();
    f.docs.set(id, legacy);
    let current = await scoped(f, 'get');
    for (const reference of ['image-one-160x128-png', 'image-two-256x64-png', null]) {
      if (reference)
        f.docs.set(reference, { _id: reference, _type: 'sanity.imageAsset', _rev: 'image' });
      const logo = reference
        ? {
            _type: 'editorialImage',
            asset: { _type: 'reference', _ref: reference },
            alt: 'Logo de ensayo',
          }
        : null;
      const saved = await scoped(f, 'save', {
        publishedRev: current.publishedRev,
        draftRev: current.draftRev,
        document: { logo },
      });
      current = await scoped(f, 'publish', {
        publishedRev: saved.publishedRev,
        draftRev: saved.draftRev,
      });
      expect(f.docs.get(id)?.logo).toEqual(logo ?? undefined);
      expect(f.docs.has('drafts.' + id)).toBe(false);
    }
    expect(f.docs.has('image-one-160x128-png')).toBe(true);
    expect(f.docs.has('image-two-256x64-png')).toBe(true);
  });

  it('mantiene una imagen social personalizada al publicar un logo y permite restaurar la herencia', async () => {
    const f = fakeStore();
    const ref = 'image-customsocial-1200x630-png';
    const socialImage = {
      _type: 'editorialImage',
      asset: { _type: 'reference', _ref: ref },
      alt: 'Imagen para compartir',
    };
    f.docs.set(ref, { _id: ref, _rev: 'asset', _type: 'sanity.imageAsset' });
    f.docs.set(id, { ...legacy, socialImage });
    const asset = 'image-logo-160x128-png';
    f.docs.set(asset, { _id: asset, _rev: 'asset', _type: 'sanity.imageAsset' });
    const logo = {
      _type: 'editorialImage',
      asset: { _type: 'reference', _ref: asset },
      alt: 'Logo de ensayo',
    };
    const saved = await scoped(f, 'save', {
      publishedRev: 'pub',
      draftRev: null,
      document: { logo },
    });
    const published = await scoped(f, 'publish', {
      publishedRev: saved.publishedRev,
      draftRev: saved.draftRev,
    });
    expect(f.docs.get(id)?.socialImage).toEqual(socialImage);
    const reset = await scoped(f, 'save', {
      publishedRev: published.publishedRev,
      draftRev: null,
      document: { socialImage: null },
    });
    await scoped(f, 'publish', { publishedRev: reset.publishedRev, draftRev: reset.draftRev });
    expect(f.docs.get(id)?.socialImage).toBeUndefined();
    expect(f.docs.get(id)?.logo).toEqual(logo);
    expect(f.docs.has(ref)).toBe(true);
  });

  it('descarta solo identidad y exige Super Admin y autorización de tenant', async () => {
    const f = fakeStore();
    f.docs.set(id, legacy);
    f.docs.set('drafts.' + id, {
      ...legacy,
      _id: 'drafts.' + id,
      _rev: 'draft',
      phone: 'pendiente',
      theme: { colors: { accent: '#555555' } },
    });
    const request = { ...base, scope, action: 'discard', draftRev: 'draft', publishedRev: 'pub' };
    await expect(
      executeContent(request, { ...f.deps, canManageDesign: async () => false }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      executeContent(request, {
        ...f.deps,
        authorize: async () => {
          throw new HttpError(403, 'Fuera del restaurante');
        },
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.mutate).not.toHaveBeenCalled();
    await scoped(f, 'discard', { draftRev: 'draft', publishedRev: 'pub' });
    expect(f.docs.get('drafts.' + id)?.phone).toBe('pendiente');
    expect(f.docs.get('drafts.' + id)?.theme).toBeUndefined();
    expect(f.docs.get(id)?._rev).toBe('pub');
  });
});

describe('scoped restaurant scheduling and category order', () => {
  const id = 'restaurant-settings';
  const base = { restaurantId, kind: 'settings', id };
  const categoryIds = ['starters', 'mains'];
  const originalHours = [{ _key: 'legacy', days: 'Según temporada', time: 'Consultar al local' }];
  function settingFixture() {
    const { store, docs } = fakeStore();
    docs.set(id, {
      _id: id,
      _type: 'settings',
      _rev: 'pub',
      name: 'Piloto de pruebas',
      hours: originalHours,
    });
    categoryIds.forEach((key) =>
      docs.set(key, { _id: key, _type: 'category', _rev: key, name: key }),
    );
    docs.set('drafts.not-published', {
      _id: 'drafts.not-published',
      _type: 'category',
      _rev: 'new',
      name: 'Nueva',
    });
    return {
      store,
      docs,
      deps: { authorize: async () => store, supportsSchedules: async () => true },
    };
  }
  it('only publishes the scoped order, rejects foreign IDs and restores the original order', async () => {
    const { store, docs, deps } = settingFixture();
    docs.set('drafts.' + id, {
      ...docs.get(id)!,
      _id: 'drafts.' + id,
      _rev: 'other-draft',
      name: 'Borrador de otro editor',
    });
    const request = { ...base, scope: 'menu-order' };
    const expected = { publishedRev: 'pub', draftRev: 'other-draft' };
    await expect(
      executeContent(
        {
          ...request,
          ...expected,
          action: 'save',
          document: { categoryOrder: ['mains', 'different-tenant'] },
        },
        deps,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(store.mutate).not.toHaveBeenCalled();
    const draft = (await executeContent(
      {
        ...request,
        ...expected,
        action: 'save',
        document: { categoryOrder: ['mains', 'starters'], name: 'not-in-scope' },
      },
      deps,
    )) as { draftRev: string };
    expect(docs.get(id)?.categoryOrder).toBeUndefined();
    await expect(
      executeContent({ ...base, ...expected, draftRev: draft.draftRev, action: 'discard' }, deps),
    ).rejects.toMatchObject({ status: 409 });
    await executeContent(
      { ...request, publishedRev: 'pub', draftRev: draft.draftRev, action: 'publish' },
      deps,
    );
    expect(docs.get(id)).toMatchObject({
      name: 'Piloto de pruebas',
      hours: originalHours,
      categoryOrder: ['mains', 'starters'],
    });
    expect(docs.get('drafts.' + id)?.name).toBe('Borrador de otro editor');
    const revisions = {
      publishedRev: docs.get(id)!._rev,
      draftRev: docs.get('drafts.' + id)!._rev,
    };
    const restore = (await executeContent(
      { ...request, ...revisions, action: 'save', document: { categoryOrder: null } },
      deps,
    )) as { draftRev: string };
    await executeContent(
      { ...request, ...revisions, draftRev: restore.draftRev, action: 'publish' },
      deps,
    );
    expect(docs.get(id)?.categoryOrder).toBeUndefined();
    expect(docs.get('drafts.' + id)?.name).toBe('Borrador de otro editor');
  });

  it('prevents older sites and unauthorized members from using the scoped API', async () => {
    const { store, deps } = settingFixture();
    const request = { ...base, scope: 'schedule', action: 'get' };
    await expect(
      executeContent(request, { ...deps, supportsSchedules: async () => false }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      executeContent(
        { ...request, restaurantId: '00000000-0000-4000-8000-000000000002' },
        {
          ...deps,
          authorize: async () => {
            throw new HttpError(403, 'Sin permiso');
          },
        },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(store.mutate).not.toHaveBeenCalled();
  });

  it('does not alter legacy hours on closure publish, translates custom copy and discards scheduled drafts independently', async () => {
    const { docs, deps } = settingFixture();
    const request = { ...base, scope: 'schedule' };
    const closures = {
      timeZone: 'Atlantic/Canary',
      dates: ['2027-01-01', '2027-01-01'],
      message: 'Cierre de prueba',
    };
    const preparePublication = vi.fn(async () => ({ translations: [] }));
    const saved = (await executeContent(
      { ...request, action: 'save', publishedRev: 'pub', draftRev: null, document: { closures } },
      deps,
    )) as { draftRev: string };
    expect(docs.get(id)?.closures).toBeUndefined();
    await executeContent(
      { ...request, action: 'publish', publishedRev: 'pub', draftRev: saved.draftRev },
      { ...deps, preparePublication },
    );
    expect(docs.get(id)).toMatchObject({
      hours: originalHours,
      closures: { ...closures, dates: ['2027-01-01'] },
    });
    expect(preparePublication.mock.calls).toHaveLength(1);
    const pubRev = docs.get(id)!._rev;
    const updated = (await executeContent(
      {
        ...request,
        action: 'save',
        publishedRev: pubRev,
        draftRev: null,
        document: { closures: { ...closures, dates: [] } },
      },
      deps,
    )) as { draftRev: string };
    await executeContent(
      { ...request, action: 'discard', publishedRev: pubRev, draftRev: updated.draftRev },
      deps,
    );
    expect(docs.has('drafts.' + id)).toBe(false);
    expect(docs.get(id)?.closures).toMatchObject({ dates: ['2027-01-01'] });
  });
});
