import { z } from "zod";
// Canonical portable contract, distributed unchanged to the editor/backend and Studio.
export const presetNames = ["elegant", "modern", "casual"] as const;
export const variantOptions = {
  hero: ["editorial", "compact", "split", "cover"],
  menu: ["editorial", "compact", "grid"],
  featured: ["editorial", "compact", "grid"],
  gallery: ["editorial", "compact", "grid"],
  cta: ["editorial", "compact", "split"],
  header: ["editorial", "centered", "compact"],
  footer: ["editorial", "columns", "minimal"],
} as const;
export type VisualComponent = keyof typeof variantOptions;
export function resolveVariant<C extends VisualComponent>(
  component: C,
  value: unknown,
  fallback: unknown = "editorial",
): (typeof variantOptions)[C][number] {
  const options: readonly string[] = variantOptions[component];
  return (
    typeof value === "string" && options.includes(value)
      ? value
      : typeof fallback === "string" && options.includes(fallback)
        ? fallback
        : "editorial"
  ) as (typeof variantOptions)[C][number];
}
export const blockVariantSchemas = {
  hero: z.enum(variantOptions.hero),
  richText: z.enum(["editorial", "compact"]),
  imageText: z.enum(["editorial", "compact"]),
  galleryBlock: z.enum(variantOptions.gallery),
  menuSection: z.enum(variantOptions.menu),
  cards: z.enum(variantOptions.featured),
  cta: z.enum(variantOptions.cta),
  faq: z.enum(["editorial", "compact"]),
  divider: z.enum(["editorial", "compact"]),
  notice: z.enum(["editorial", "compact"]),
};
type OptionalVariants = {
  [K in keyof typeof blockVariantSchemas]: z.ZodOptional<
    (typeof blockVariantSchemas)[K]
  >;
};
export const variantDefaultsSchema = z.object(
  Object.fromEntries(
    Object.entries(blockVariantSchemas).map(([key, schema]) => [
      key,
      schema.optional(),
    ]),
  ) as OptionalVariants,
);
export function variantsForBlock(type: string): readonly string[] {
  return Object.hasOwn(blockVariantSchemas, type)
    ? blockVariantSchemas[type as keyof typeof blockVariantSchemas].options
    : ["editorial", "compact"];
}
export const sectionLabels = {
  hero: "Hero de portada",
  essence: "Concepto gastronómico",
  featured: "Platos destacados",
  storyPreview: "Avance de historia",
  reservation: "CTA de contacto",
  story: "Historia y filosofía",
  chef: "Equipo de cocina",
  gallery: "Galería",
  contact: "Contacto y horarios",
  menu: "Carta",
} as const;
export type SectionName = keyof typeof sectionLabels;
type SectionShape = { [K in SectionName]: z.ZodOptional<z.ZodBoolean> };
const sectionShape = Object.fromEntries(
  Object.keys(sectionLabels).map((key) => [key, z.boolean().optional()]),
) as SectionShape;
export const sectionFlagsSchema = z.object({
  ...sectionShape,
  _type: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/)
    .optional(),
});
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Usa un color #RRGGBB");
// These are sparse, independent Sanity overrides. The renderer keeps contextual
// fallbacks (for example transparent cards and outline buttons) for older sites.
export const paletteFields = {
  background: ["Superficies", "Fondo general", "Lienzo de las páginas."],
  text: ["Superficies", "Texto principal", "Titulares y texto sobre el fondo general."],
  mutedText: ["Superficies", "Texto secundario", "Descripciones, pies y detalles."],
  primary: ["Superficies", "Color principal", "Franjas destacadas, etiquetas e interfaz principal."],
  secondary: ["Superficies", "Color secundario · fondo alternativo", "Superficies de apoyo y fondos secundarios."],
  onPrimary: ["Superficies", "Texto sobre el color principal", "Texto en franjas y etiquetas destacadas."],
  accent: ["Superficies", "Acento", "Énfasis, detalles y selección de texto."],
  link: ["Superficies", "Enlaces", "Enlaces del contenido, la navegación y el pie."],
  linkHover: ["Superficies", "Enlaces al pasar el puntero", "Color de los enlaces al interactuar."],
  separator: ["Superficies", "Separadores", "Líneas entre secciones."],
  focus: ["Superficies", "Foco de teclado", "Contorno al navegar con el teclado."],
  cardBackground: ["Tarjetas", "Fondo de tarjetas", "Fondo de tarjetas y platos en cuadrícula."],
  cardBorder: ["Tarjetas", "Borde de tarjetas", "Líneas y bordes de las tarjetas."],
  buttonBackground: ["Botones", "Botón principal · fondo", "Relleno del botón principal."],
  buttonText: ["Botones", "Botón principal · texto", "Etiqueta e icono."],
  buttonBorder: ["Botones", "Botón principal · borde", "Contorno del botón."],
  buttonHoverBackground: ["Botones", "Botón principal al interactuar · fondo", "Relleno al pasar el puntero."],
  buttonHoverText: ["Botones", "Botón principal al interactuar · texto", "Etiqueta al pasar el puntero."],
  secondaryButtonBackground: ["Botones", "Botón secundario · fondo", "Relleno de la acción secundaria."],
  secondaryButtonText: ["Botones", "Botón secundario · texto", "Etiqueta de la acción secundaria."],
  secondaryButtonBorder: ["Botones", "Botón secundario · borde", "Contorno de la acción secundaria."],
  secondaryButtonHoverBackground: ["Botones", "Botón secundario al interactuar · fondo", "Relleno al pasar el puntero."],
  secondaryButtonHoverText: ["Botones", "Botón secundario al interactuar · texto", "Etiqueta al pasar el puntero."],
  headerBackground: ["Cabecera y pie", "Fondo de cabecera", "Fondo detrás de la marca y la navegación."],
  navigationText: ["Cabecera y pie", "Texto de cabecera", "Marca, enlaces y controles de navegación."],
  footerBackground: ["Cabecera y pie", "Fondo del pie", "Fondo de contacto y enlaces del pie."],
  footerText: ["Cabecera y pie", "Texto del pie", "Marca y texto principal del pie."],
  footerMutedText: ["Cabecera y pie", "Texto secundario del pie", "Datos de contacto y textos auxiliares."],
} as const;
export type PaletteKey = keyof typeof paletteFields;
export type PaletteOverrides = Partial<Record<PaletteKey, string>>;
export const paletteKeys = Object.keys(paletteFields) as PaletteKey[];
const paletteShape = Object.fromEntries(paletteKeys.map((key) => [key, color.optional()])) as
  Record<PaletteKey, z.ZodOptional<typeof color>>;
export const paletteSchema = z.object(paletteShape);
export function validPalette(input: unknown): PaletteOverrides {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const data = input as Record<string, unknown>;
  return Object.fromEntries(
    paletteKeys.flatMap((key) => {
      const parsed = color.safeParse(data[key]);
      return parsed.success ? [[key, parsed.data]] : [];
    }),
  );
}
export const paletteVariable = (key: PaletteKey) =>
  `--color-${key.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())}`;

export const visualTokenSchemas = {
  name: z.string().regex(/^[a-z0-9-]{1,64}$/),
  paper: color,
  ink: color,
  accent: color,
  muted: color,
  line: color,
  imagePlaceholder: color,
  surface: color,
  onDarkMuted: color,
  darkLine: color,
  font: z.enum(["editorial", "sans"]),
  sansFont: z.enum(["system", "humanist", "mono"]),
  button: z.enum(["solid", "outline"]),
  cards: z.enum(["editorial", "compact"]),
  buttonShape: z.enum(["square", "soft", "pill"]),
  gutterMin: z.number().min(0.5).max(4),
  gutterVw: z.number().min(1).max(10),
  gutterMax: z.number().min(4).max(12),
  spaceMin: z.number().min(1).max(8),
  spaceVw: z.number().min(1).max(15),
  spaceMax: z.number().min(8).max(20),
  contentMax: z.number().int().min(960).max(2560),
  readingWidth: z.number().min(24).max(64),
  header: z.enum(variantOptions.header),
  footer: z.enum(variantOptions.footer),
  hero: z.enum(variantOptions.hero),
  menu: z.enum(variantOptions.menu),
  featured: z.enum(variantOptions.featured),
  gallery: z.enum(variantOptions.gallery),
  cta: z.enum(variantOptions.cta),
};
export const visualDefaults = {
  name: "default",
  paper: "#f7f7f5",
  ink: "#222222",
  accent: "#555555",
  muted: "#666666",
  line: "#cccccc",
  imagePlaceholder: "#dddddd",
  surface: "#eeeeee",
  onDarkMuted: "#cccccc",
  darkLine: "#555555",
  font: "editorial",
  sansFont: "system",
  button: "solid",
  cards: "editorial",
  buttonShape: "square",
  gutterMin: 1.25,
  gutterVw: 5,
  gutterMax: 6,
  spaceMin: 4,
  spaceVw: 9,
  spaceMax: 10,
  contentMax: 1900,
  readingWidth: 48,
  header: "editorial",
  footer: "editorial",
  hero: "editorial",
  menu: "editorial",
  featured: "editorial",
  gallery: "editorial",
  cta: "editorial",
} as const;
type Tokens = typeof visualTokenSchemas;
type OptionalShape = { [K in keyof Tokens]: z.ZodOptional<Tokens[K]> };
type DefaultShape = { [K in keyof Tokens]: z.ZodDefault<Tokens[K]> };
const optional = Object.fromEntries(
  Object.entries(visualTokenSchemas).map(([k, v]) => [k, v.optional()]),
) as OptionalShape;
const defaults = Object.fromEntries(
  Object.entries(visualTokenSchemas).map(([k, v]) => [
    k,
    (v as z.ZodType).default(visualDefaults[k as keyof Tokens]),
  ]),
) as DefaultShape;
export const storedThemeSchema = z.object({
  ...optional,
  colors: paletteSchema.optional(),
  preset: z.enum(presetNames).optional(),
  _type: z.literal("restaurantTheme").optional(),
});
export const themeSchema = z.object({
  ...defaults,
  colors: paletteSchema.optional(),
  preset: z.enum(presetNames).optional(),
});
export type VisualTheme = z.infer<typeof themeSchema>;
export const managedVisualKeys = [
  ...Object.keys(visualTokenSchemas),
  "preset",
  "colors",
] as const;
export const themePresets: Record<(typeof presetNames)[number], VisualTheme> = {
  elegant: {
    ...visualDefaults,
    name: "elegant",
    preset: "elegant",
    paper: "#f5f1e8",
    ink: "#242821",
    accent: "#7f4a35",
    surface: "#e6dfd2",
    footer: "columns",
  },
  modern: {
    ...visualDefaults,
    name: "modern",
    preset: "modern",
    paper: "#fafafa",
    ink: "#171717",
    accent: "#185f71",
    font: "sans",
    button: "outline",
    buttonShape: "soft",
    gutterMin: 1.5,
    gutterMax: 5,
    spaceMin: 3,
    spaceVw: 6,
    spaceMax: 8,
    contentMax: 1440,
    readingWidth: 44,
    header: "compact",
    footer: "minimal",
    hero: "split",
    menu: "compact",
    featured: "grid",
    gallery: "grid",
    cta: "split",
  },
  casual: {
    ...visualDefaults,
    name: "casual",
    preset: "casual",
    paper: "#fff4df",
    ink: "#26211b",
    accent: "#b83b26",
    surface: "#efdfbd",
    font: "sans",
    sansFont: "humanist",
    buttonShape: "pill",
    gutterMin: 1,
    gutterVw: 3,
    gutterMax: 4,
    spaceMin: 2,
    spaceVw: 5,
    spaceMax: 8,
    contentMax: 1600,
    header: "centered",
    footer: "columns",
    hero: "cover",
    menu: "grid",
    featured: "compact",
    gallery: "compact",
    cta: "compact",
  },
};
export function resolveVisualTheme(
  raw: unknown = {},
  legacy: Partial<VisualTheme> = {},
): VisualTheme {
  const value =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const preset = z.enum(presetNames).safeParse(value.preset);
  const base = preset.success
    ? themePresets[preset.data]
    : { ...visualDefaults, ...legacy };
  const normalized = {
    ...base,
    ...value,
    // Invalid CMS data falls back per token without invalidating the content snapshot.
    ...Object.fromEntries(
      colorFields.map((key) => {
        const parsed = color.safeParse(value[key]);
        return [key, parsed.success ? parsed.data : base[key]];
      }),
    ),
    colors: Object.hasOwn(value, "colors")
      ? validPalette(value.colors)
      : base.colors,
    preset: preset.success
      ? preset.data
      : z.enum(presetNames).safeParse(legacy.preset).success
        ? legacy.preset
        : undefined,
  };
  for (const component of Object.keys(variantOptions) as VisualComponent[])
    Object.assign(normalized, {
      [component]: resolveVariant(component, value[component], base[component]),
    });
  return themeSchema.parse(normalized);
}
export function selectPreset(
  value: Record<string, unknown>,
  preset: (typeof presetNames)[number],
) {
  return {
    ...Object.fromEntries(
      Object.entries(value).filter(([key]) => !managedVisualKeys.includes(key)),
    ),
    preset,
  };
}
export function contrastRatio(a: string, b: string) {
  const light = (hex: string) => {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const [x, y] = [light(a), light(b)].sort((a, b) => b - a);
  return (x + 0.05) / (y + 0.05);
}

export function effectivePalette(theme: VisualTheme): Record<PaletteKey, string> {
  const values = theme.colors ?? {};
  const background = values.background ?? theme.paper;
  const text = values.text ?? theme.ink;
  const outline = theme.button === "outline";
  const link = values.link ?? text;
  return {
    background,
    text,
    mutedText: theme.muted,
    primary: theme.ink,
    secondary: theme.surface,
    onPrimary: theme.paper,
    accent: theme.accent,
    separator: theme.line,
    link,
    linkHover: values.accent ?? theme.accent,
    focus: values.accent ?? theme.accent,
    cardBackground: background,
    cardBorder: theme.line,
    buttonBackground: outline ? background : theme.ink,
    buttonText: outline ? theme.ink : theme.paper,
    buttonBorder: outline ? values.buttonText ?? theme.ink : theme.ink,
    buttonHoverBackground: outline ? background : theme.accent,
    buttonHoverText: outline ? theme.ink : theme.paper,
    secondaryButtonBackground: background,
    secondaryButtonText: link,
    secondaryButtonBorder: background,
    secondaryButtonHoverBackground: background,
    secondaryButtonHoverText: values.linkHover ?? values.accent ?? theme.accent,
    headerBackground: background,
    navigationText: values.link ?? theme.ink,
    footerBackground: theme.ink,
    footerText: theme.paper,
    footerMutedText: theme.onDarkMuted,
    ...values,
  };
}

const palettePairs: ReadonlyArray<readonly [PaletteKey, PaletteKey, number, string]> = [
  ["text", "background", 4.5, "Texto principal sobre el fondo general"],
  ["mutedText", "background", 4.5, "Texto secundario sobre el fondo general"],
  ["text", "secondary", 4.5, "Texto sobre fondos alternativos"],
  ["mutedText", "secondary", 4.5, "Texto secundario sobre fondos alternativos"],
  ["onPrimary", "primary", 4.5, "Texto en franjas destacadas"],
  ["accent", "background", 4.5, "Acento en texto y detalles pequeños"],
  ["background", "accent", 4.5, "Texto seleccionado"],
  ["text", "cardBackground", 4.5, "Texto de tarjetas"],
  ["mutedText", "cardBackground", 4.5, "Texto secundario de tarjetas"],
  ["link", "cardBackground", 4.5, "Enlaces de tarjetas"],
  ["linkHover", "cardBackground", 4.5, "Enlaces de tarjetas al interactuar"],
  ["buttonText", "buttonBackground", 4.5, "Texto del botón principal"],
  ["buttonHoverText", "buttonHoverBackground", 4.5, "Texto del botón principal al interactuar"],
  ["secondaryButtonText", "secondaryButtonBackground", 4.5, "Texto del botón secundario"],
  ["secondaryButtonHoverText", "secondaryButtonHoverBackground", 4.5, "Texto del botón secundario al interactuar"],
  ["navigationText", "headerBackground", 4.5, "Navegación y marca de cabecera"],
  ["footerText", "footerBackground", 4.5, "Texto del pie"],
  ["footerMutedText", "footerBackground", 4.5, "Texto secundario del pie"],
  ["link", "background", 4.5, "Enlaces sobre el fondo general"],
  ["linkHover", "background", 4.5, "Enlaces al interactuar"],
  ["linkHover", "headerBackground", 4.5, "Enlaces de cabecera al interactuar"],
  ["focus", "background", 3, "Indicador de foco en el contenido"],
  ["focus", "headerBackground", 3, "Indicador de foco en la cabecera"],
  ["focus", "cardBackground", 3, "Indicador de foco en tarjetas"],
];

export function paletteContrast(theme: VisualTheme) {
  const colors = effectivePalette(theme);
  const pairs = [...palettePairs];
  const outline = theme.button === "outline";
  // A decorative border need not contrast. Validate it when it is the control boundary.
  if (outline || theme.colors?.buttonBorder)
    pairs.push(["buttonBorder", "background", 3, "Contorno del botón principal"]);
  if (!outline && theme.colors?.buttonBackground && !theme.colors.buttonBorder)
    pairs.push(["buttonBackground", "background", 3, "Forma del botón principal"]);
  if (theme.colors?.secondaryButtonBackground && !theme.colors.secondaryButtonBorder)
    pairs.push(["secondaryButtonBackground", "background", 3, "Forma del botón secundario"]);
  if (theme.colors?.secondaryButtonBorder)
    pairs.push(["secondaryButtonBorder", "background", 3, "Contorno del botón secundario"]);
  if (theme.colors?.link) pairs.push(["link", "footerBackground", 4.5, "Enlaces en el pie"]);
  if (theme.colors?.linkHover) pairs.push(["linkHover", "footerBackground", 4.5, "Enlaces del pie al interactuar"]);
  if (theme.colors?.focus) pairs.push(["focus", "footerBackground", 3, "Indicador de foco en el pie"]);
  return pairs.flatMap(([foreground, background, minimum, label]) => {
    const ratio = contrastRatio(colors[foreground], colors[background]);
    if (ratio >= minimum) return [];
    const candidates = ["#000000", "#FFFFFF"].filter(
      (candidate) => contrastRatio(candidate, colors[background]) >= minimum,
    );
    return [{ foreground, background, minimum, label, ratio, candidates }];
  });
}

export const visualLabels: Record<keyof typeof visualTokenSchemas, string> = {
  name: "Nombre interno",
  paper: "Fondo",
  ink: "Texto",
  accent: "Acento",
  muted: "Texto secundario",
  line: "Líneas",
  imagePlaceholder: "Fondo de imágenes",
  surface: "Superficie secundaria",
  onDarkMuted: "Texto sobre fondo oscuro",
  darkLine: "Líneas sobre fondo oscuro",
  font: "Tipografía de titulares",
  sansFont: "Tipografía de texto",
  button: "Estilo de botones",
  cards: "Tarjetas",
  buttonShape: "Forma de botones",
  gutterMin: "Margen mínimo (rem)",
  gutterVw: "Margen fluido (vw)",
  gutterMax: "Margen máximo (rem)",
  spaceMin: "Espacio mínimo (rem)",
  spaceVw: "Espacio fluido (vw)",
  spaceMax: "Espacio máximo (rem)",
  contentMax: "Anchura máxima (px)",
  readingWidth: "Anchura de lectura (rem)",
  header: "Cabecera",
  footer: "Pie de página",
  hero: "Hero",
  menu: "Carta y categorías",
  featured: "Platos destacados",
  gallery: "Galería",
  cta: "CTA",
};
export const optionLabels: Record<string, string> = {
  editorial: "Editorial",
  compact: "Compacta",
  split: "Dividida",
  cover: "Portada fotográfica",
  grid: "Cuadrícula",
  centered: "Centrada",
  columns: "Columnas",
  minimal: "Mínima",
  sans: "Sans contemporánea",
  system: "Sistema",
  humanist: "Humanista",
  mono: "Monoespaciada",
  solid: "Relleno",
  outline: "Contorno",
  square: "Recta",
  soft: "Suave",
  pill: "Redondeada",
};
export const colorFields = [
  "paper",
  "ink",
  "accent",
  "muted",
  "line",
  "surface",
  "imagePlaceholder",
  "onDarkMuted",
  "darkLine",
] as const;
export const numberFields = [
  "gutterMin",
  "gutterVw",
  "gutterMax",
  "spaceMin",
  "spaceVw",
  "spaceMax",
  "contentMax",
  "readingWidth",
] as const;
export const choiceFields = [
  "font",
  "sansFont",
  "button",
  "buttonShape",
  "cards",
  "header",
  "footer",
  "hero",
  "menu",
  "featured",
  "gallery",
  "cta",
] as const;
