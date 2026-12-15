import { blockNames, type Block } from '../../../shared/content';
import { optionLabels, variantsForBlock } from '../../../shared/visual';
import { blockFields, type Field } from './fields';

type BlockType = Block['_type'];
type Entry = {
  label: string;
  category: string;
  description: string;
  advice: string;
  examples?: readonly [string, string][];
  sample: string;
  mobile: string;
  defaults?: string;
};
const copy = {
  hero: {
    label: 'Hero / Presentación',
    category: 'Presentación',
    description: 'Abre la página con un titular, una fotografía opcional y un enlace.',
    sample: 'Temporada de verano, con un enlace a la carta.',
    mobile:
      'La imagen se ajusta al ancho disponible. En la presentación dividida se apila con el texto.',
    advice:
      'Usa un titular corto e imagen apaisada con el sujeto cerca del centro. Revisa el recorte en móvil.',
    examples: [
      ['hero', 'Editorial'],
      ['hero-split', 'Dividida'],
      ['hero-cover', 'Portada fotográfica'],
    ],
  },
  richText: {
    label: 'Texto enriquecido',
    category: 'Editorial',
    description: 'Presenta historias, subtítulos, listas, citas y enlaces.',
    sample: 'La historia del local, con subtítulos para separar las etapas.',
    mobile: 'El texto se adapta al ancho de pantalla. Mantén párrafos breves.',
    advice: 'Divide los textos largos con subtítulos. Usa enlaces HTTPS o rutas internas.',
    defaults: 'Anchura de lectura. El formato normal es el de cada párrafo nuevo.',
  },
  imageText: {
    label: 'Imagen y texto',
    category: 'Editorial',
    description:
      'Alterna una fotografía y un texto breve para explicar un producto o una parte de la historia.',
    sample: 'Una foto de la cocina junto a un texto sobre el horno de leña.',
    mobile: 'En móvil se muestra primero la imagen y después el texto.',
    advice: 'Una imagen apaisada o cuadrada y un párrafo corto funcionan bien en ambas posiciones.',
    examples: [
      ['imageText', 'Imagen a la izquierda'],
      ['imageText-right', 'Imagen a la derecha'],
    ],
    defaults: 'Imagen a la izquierda.',
  },
  galleryBlock: {
    label: 'Galería',
    category: 'Imágenes',
    description: 'Agrupa una selección de fotografías para mostrar platos, espacios o equipo.',
    sample: 'Una selección de fotos de la sala y la terraza.',
    mobile: 'La cuadrícula reduce columnas cuando hay menos espacio.',
    advice: 'Mantén una proporción parecida en todas las fotos y describe cada una.',
    examples: [
      ['galleryBlock', 'Cuadrícula'],
      ['galleryBlock-editorial', 'Editorial'],
    ],
  },
  menuSection: {
    label: 'Carta y platos',
    category: 'Carta',
    description: 'Incluye platos y categorías administrados en Carta.',
    sample: 'Una selección de postres en una página de celebraciones.',
    mobile:
      'En pantallas estrechas hay menos columnas. El nombre y precio de cada plato siguen visibles.',
    advice:
      'Selecciona categorías y platos cuando quieras acotar el listado. La cuadrícula aprovecha las fotografías de los platos.',
    examples: [
      ['menuSection', 'Editorial'],
      ['menuSection-grid', 'Cuadrícula'],
    ],
    defaults: 'Sin selección, muestra la carta. «Solo destacados» comienza desactivado.',
  },
  cards: {
    label: 'Tarjetas editoriales',
    category: 'Editorial',
    description: 'Agrupa temas, productos o enlaces con un título por tarjeta.',
    sample: 'Tarjetas para presentar eventos, terraza y menú de grupos.',
    mobile: 'Las tarjetas se distribuyen en menos columnas en pantallas estrechas.',
    examples: [
      ['cards', 'Editorial'],
      ['cards-grid', 'Cuadrícula con borde'],
    ],
    advice:
      'Usa imágenes con una proporción y un encuadre similares y textos de longitud parecida.',
  },
  cta: {
    label: 'Llamada a la acción',
    category: 'Acciones',
    examples: [
      ['cta', 'Editorial'],
      ['cta-split', 'Dividida'],
    ],
    description: 'Destaca una acción concreta con un enlace visible.',
    sample: 'Un botón «Consultar menú para grupos» enlazado a Contacto.',
    mobile: 'El enlace sigue siendo visible y la variante dividida se apila.',
    advice:
      'Usa un verbo claro y comprueba el destino. Si incorporas imagen, elige un encuadre que admita recorte.',
  },
  faq: {
    label: 'Preguntas frecuentes',
    category: 'Información',
    description: 'Organiza preguntas y respuestas breves que se pueden desplegar.',
    sample: 'Preguntas sobre accesibilidad, menús infantiles y reservas.',
    mobile: 'Cada pregunta se puede abrir de forma independiente.',
    advice: 'Agrupa dudas que el visitante pueda resolver sin salir de la página.',
  },
  divider: {
    label: 'Separador',
    category: 'Composición',
    description: 'Añade separación entre bloques, con línea opcional.',
    sample: 'Una línea fina entre Historia y Galería.',
    mobile: 'El separador ocupa el ancho disponible entre las secciones.',
    advice: 'Utilízalo cuando termine una sección y empiece otra.',
    defaults: 'Espacio medio y línea visible.',
  },
  notice: {
    label: 'Aviso',
    category: 'Información',
    description: 'Destaca un aviso puntual, con enlace y fechas opcionales.',
    sample: 'Un cambio de horario por festivo, con enlace a Contacto.',
    mobile: 'El texto y el enlace se adaptan al ancho de la pantalla.',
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

const localPresentationFields = new Set(['position', 'width', 'spacing', 'line']);

export function componentFields(
  type: BlockType,
  editPresentation = true,
  visualEnabled = true,
): Field[] {
  const component = componentCatalog[type];
  if (!editPresentation)
    return component.fields.filter((field) => !localPresentationFields.has(field.name));
  return [
    ...component.fields,
    ...(component.variantOptions.length
      ? [
          {
            name: 'variant',
            label: 'Presentación',
            type: 'select',
            options: visualEnabled ? component.variantOptions : ['editorial', 'compact'],
            optionLabels: component.labels,
            allowInherit: true,
          } as const,
        ]
      : []),
    ...(component.alignment
      ? [
          {
            name: 'alignment',
            label: 'Alineación',
            type: 'select',
            options: ['left', 'center'],
            optionLabels: { left: 'Izquierda', center: 'Centro' },
          } as const,
        ]
      : []),
  ];
}
