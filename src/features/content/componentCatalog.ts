import { blockNames, type Block } from '../../../shared/content';
import { optionLabels, variantsForBlock } from '../../../shared/visual';
import { blockFields } from './fields';

type BlockType = Block['_type'];
type Entry = {
  label: string;
  category: string;
  description: string;
  advice: string;
  variants?: readonly [string, string][];
  defaults?: string;
};
const copy = {
  hero: {
    label: 'Hero / Presentación',
    category: 'Presentación',
    description: 'Abre la página con una fotografía, un titular y un enlace opcional.',
    advice:
      'Usa un titular corto e imagen apaisada con el sujeto cerca del centro. Revisa el recorte en móvil.',
    variants: [
      ['hero', 'Portada fotográfica'],
      ['hero-split', 'Dividida'],
      ['hero-mobile', 'Portada en móvil'],
    ],
  },
  richText: {
    label: 'Texto enriquecido',
    category: 'Editorial',
    description: 'Presenta historias, subtítulos, listas, citas y enlaces.',
    advice: 'Divide los textos largos con subtítulos. Usa enlaces HTTPS o rutas internas.',
    defaults: 'Anchura de lectura. El formato normal es el de cada párrafo nuevo.',
  },
  imageText: {
    label: 'Imagen y texto',
    category: 'Editorial',
    description:
      'Alterna una fotografía y un texto breve para explicar un producto o una parte de la historia.',
    advice: 'Una imagen apaisada o cuadrada y un párrafo corto funcionan bien en ambas posiciones.',
    variants: [
      ['imageText', 'Imagen a la izquierda'],
      ['imageText-right', 'Imagen a la derecha'],
      ['imageText-mobile', 'Disposición móvil'],
    ],
    defaults: 'Imagen a la izquierda.',
  },
  galleryBlock: {
    label: 'Galería',
    category: 'Imágenes',
    description: 'Agrupa una selección de fotografías para mostrar platos, espacios o equipo.',
    advice: 'Mantén una proporción parecida en todas las fotos y describe cada una.',
    variants: [
      ['galleryBlock', 'Cuadrícula'],
      ['galleryBlock-editorial', 'Editorial'],
      ['galleryBlock-mobile', 'Cuadrícula en móvil'],
    ],
  },
  menuSection: {
    label: 'Carta y platos',
    category: 'Carta',
    description: 'Incluye platos y categorías administrados en Carta.',
    advice:
      'Selecciona categorías y platos cuando quieras acotar el listado. La cuadrícula aprovecha las fotografías de los platos.',
    variants: [
      ['menuSection', 'Editorial'],
      ['menuSection-grid', 'Cuadrícula'],
      ['menuSection-mobile', 'Editorial en móvil'],
    ],
    defaults: 'Sin selección, muestra la carta. «Solo destacados» comienza desactivado.',
  },
  cards: {
    label: 'Tarjetas editoriales',
    category: 'Editorial',
    description: 'Agrupa temas, productos o enlaces con un título por tarjeta.',
    advice:
      'Usa imágenes con una proporción y un encuadre similares y textos de longitud parecida.',
  },
  cta: {
    label: 'Llamada a la acción',
    category: 'Acciones',
    variants: [
      ['cta', 'Editorial'],
      ['cta-split', 'Dividida'],
    ],
    description: 'Destaca una acción concreta con un enlace visible.',
    advice:
      'Usa un verbo claro y comprueba el destino. Si incorporas imagen, elige un encuadre que admita recorte.',
  },
  faq: {
    label: 'Preguntas frecuentes',
    category: 'Información',
    description: 'Organiza preguntas y respuestas breves que se pueden desplegar.',
    advice: 'Agrupa dudas que el visitante pueda resolver sin salir de la página.',
  },
  divider: {
    label: 'Separador',
    category: 'Composición',
    description: 'Añade separación entre bloques, con línea opcional.',
    advice: 'Utilízalo cuando termine una sección y empiece otra.',
    defaults: 'Espacio medio y línea visible.',
  },
  notice: {
    label: 'Aviso',
    category: 'Información',
    description: 'Destaca un aviso puntual, con enlace y fechas opcionales.',
    advice:
      'Para programarlo, indica fechas ISO 8601 con zona horaria. La web evalúa las fechas al reconstruirse.',
    defaults: 'Sin fechas, el aviso puede mostrarse en cualquier build mientras esté visible.',
  },
} satisfies Record<BlockType, Entry>;

const variantRenderers: readonly BlockType[] = [
  'hero',
  'imageText',
  'galleryBlock',
  'menuSection',
  'cards',
  'cta',
];
const alignedRenderers: readonly BlockType[] = ['hero', 'richText', 'cta', 'notice'];

export const componentCatalog = Object.fromEntries(
  blockNames.map((type) => [
    type,
    {
      ...(copy[type] as Entry),
      type,
      fields: blockFields[type],
      variantOptions: variantRenderers.includes(type) ? variantsForBlock(type) : [],
      alignment: alignedRenderers.includes(type),
      labels: optionLabels,
    },
  ]),
) as Record<
  BlockType,
  Entry & {
    type: BlockType;
    fields: (typeof blockFields)[BlockType];
    variantOptions: readonly string[];
    alignment: boolean;
    labels: Record<string, string>;
  }
>;

export const libraryImage = (key: string) => `/component-library/${key}.webp`;
