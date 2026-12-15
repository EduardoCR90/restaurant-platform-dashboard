import { storedThemeSchema } from './visual.ts';
import type { ContentStore, SanityDocument } from './editor-service.ts';

export const seedMarker = 'platform-editorial-seed';
const types = ['settings', 'page', 'story', 'gallery', 'category', 'dish', 'legal', 'post'];
const menu = [
  [
    'entrantes',
    'Entrantes',
    [
      ['Croquetas de la casa', 'Bocados cremosos con un exterior crujiente.', 6],
      ['Ensalada de temporada', 'Verduras de temporada con aliño suave.', 8],
    ],
  ],
  [
    'principales',
    'Platos principales',
    [
      ['Arroz de verduras', 'Arroz meloso con verduras de temporada.', 13],
      ['Pollo asado', 'Pollo dorado con guarnición del día.', 14],
    ],
  ],
  [
    'bebidas',
    'Bebidas',
    [
      ['Limonada de la casa', 'Bebida refrescante de limón.', 4],
      ['Agua con gas', 'Botella individual de agua mineral.', 2.5],
    ],
  ],
  [
    'postres',
    'Postres',
    [
      ['Tarta de queso', 'Porción de tarta cremosa.', 6],
      ['Fruta de temporada', 'Selección de fruta fresca.', 4],
    ],
  ],
] as const;
type Image = { _type: 'editorialImage'; asset: { _type: 'reference'; _ref: string }; alt: string };
export function buildSeedDocuments(name: string, photos: readonly Image[], visual?: unknown) {
  const theme = visual ? storedThemeSchema.parse(visual) : undefined;
  const title = `Bienvenidos a ${name}`;
  const labels = [
    ['inicio', title, 'Una propuesta de ejemplo para conocer nuestra carta.'],
    ['carta', 'Carta', 'Productos orientativos de ejemplo para personalizar.'],
    ['restaurante', 'Historia', 'Conoce el espacio y personaliza su historia.'],
    ['reservas', 'Contacto', 'Los datos se mostrarán cuando el restaurante los confirme.'],
  ] as const;
  const documents: Record<string, unknown>[] = [
    {
      _id: 'restaurant-settings',
      _type: 'settings',
      name,
      tagline: 'Cocina para compartir',
      concept: 'Contenido inicial de ejemplo para presentar el restaurante.',
      hours: [],
      isFictional: true,
      ...(theme && Object.keys(theme).length
        ? { theme: { _type: 'restaurantTheme', ...theme } }
        : {}),
      editorial: { menu: { noAllergens: 'Información de alérgenos pendiente de confirmar' } },
    },
    {
      _id: 'restaurant-story',
      _type: 'story',
      title: 'Nuestra historia',
      body: 'Este es un texto de ejemplo. Cuenta cómo nació el restaurante y qué hace especial su propuesta.',
      philosophy: 'Sustituye este texto por los valores de tu cocina.',
      image: photos[1],
    },
    {
      _id: 'restaurant-gallery',
      _type: 'gallery',
      images: photos.map((photo, index) => ({ ...photo, _key: `gallery-${index}` })),
    },
    ...labels.map(([slug, label, intro], index) => ({
      _id: `starter-page-${slug}`,
      _type: 'page',
      slug: { _type: 'slug', current: slug },
      title: label,
      intro,
      noindex: true,
      showInNavigation: true,
      navigationOrder: index,
      seo: { title: label, description: intro },
      ...(slug === 'inicio'
        ? {
            blocks: [
              {
                _type: 'hero',
                _key: 'starter-hero',
                title: label,
                subtitle: 'Una propuesta de ejemplo',
                image: photos[0],
                cta: { label: 'Ver la carta', href: '/carta/' },
              },
              {
                _type: 'imageText',
                _key: 'starter-welcome',
                title: 'Nuestra cocina',
                body: 'Personaliza esta presentación con tu propuesta y tus fotografías.',
                image: photos[1],
              },
            ],
          }
        : slug === 'restaurante'
          ? { image: photos[1] }
          : {}),
    })),
  ];
  menu.forEach(([key, label, products], index) => {
    const category = `starter-category-${key}`;
    documents.push({
      _id: category,
      _type: 'category',
      name: label,
      note: 'Contenido de ejemplo · precios orientativos',
      order: index,
      visible: true,
    });
    products.forEach(([name, description, price], dishIndex) => {
      documents.push({
        _id: `starter-dish-${key}-${dishIndex + 1}`,
        _type: 'dish',
        name,
        description,
        price,
        category: { _type: 'reference', _ref: category },
        order: dishIndex,
        available: true,
        visible: true,
        featured: false,
        allergens: [],
      });
    });
  });
  return documents;
}
type SeedState = { marker: Pick<SanityDocument, '_id'> | null; count: number };
const state = (store: ContentStore) =>
  store.query<SeedState>('{"marker": *[_id==$id][0]{_id},"count":count(*[_type in $types])}', {
    id: seedMarker,
    types,
  });
export async function initializeEditorialContent(
  store: ContentStore,
  name: string,
  loadImages: () => Promise<readonly Image[]>,
  visual?: unknown,
): Promise<'created' | 'already_seeded' | 'existing'> {
  const first = await state(store);
  if (first.marker) return 'already_seeded';
  if (first.count > 0) return 'existing';
  const photos = await loadImages();
  const latest = await state(store);
  if (latest.marker) return 'already_seeded';
  if (latest.count > 0) return 'existing';
  try {
    await store.mutate([
      { create: { _id: seedMarker, _type: 'platformEditorialSeed', version: 1 } },
      ...buildSeedDocuments(name, photos, visual).map((document) => ({
        createIfNotExists: document,
      })),
    ]);
  } catch (error) {
    if ((await state(store)).marker) return 'already_seeded';
    throw error;
  }
  return 'created';
}
