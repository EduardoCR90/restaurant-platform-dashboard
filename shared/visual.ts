import { z } from "zod";
// Canonical portable contract, distributed unchanged to the editor/backend and Studio.
export const legacyPresetNames = ["elegant", "modern", "casual"] as const;
export const presetNames = [
  ...legacyPresetNames, "kanso", "forno", "distrito", "taberna", "lagar", "atlantico",
] as const;
export type PresetName = (typeof presetNames)[number];
export const presetGroups = ["Asiáticos", "Pizzerías", "Bares de platos combinados", "Restaurantes canarios"] as const;
export const presetCatalog = {
  kanso: { label: "Kanso", group: "Asiáticos", description: "Japonés minimalista · imagen enmarcada, tipografía serena y carta lineal." },
  modern: { label: "Modern", group: "Asiáticos", description: "Oriental contemporáneo · portada dividida, líneas limpias y galería en cuadrícula." },
  forno: { label: "Forno", group: "Pizzerías", description: "Italiano tradicional · portada de trattoria y carta de dos columnas." },
  distrito: { label: "Distrito", group: "Pizzerías", description: "Urbano moderno · retícula marcada, titulares rotundos y carta con fotos." },
  casual: { label: "Casual", group: "Bares de platos combinados", description: "Ambiente informal · portada envolvente, botones curvos y carta visual." },
  taberna: { label: "Taberna", group: "Bares de platos combinados", description: "Estilo taberna · fondo oscuro, mostrador a dos columnas y carta compacta." },
  lagar: { label: "Lagar", group: "Restaurantes canarios", description: "Guachinche tradicional · cabecera de rótulo, fotos cálidas y carta por bandas." },
  atlantico: { label: "Atlántico", group: "Restaurantes canarios", description: "Cocina atlántica · cabecera marina, portada panorámica y carta en columnas." },
  elegant: { label: "Elegant", group: "Restaurantes canarios", description: "Gastronómico premium · composición editorial, fotografías amplias y carta sobria." },
} as const satisfies Record<PresetName, { label: string; group: (typeof presetGroups)[number]; description: string }>;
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
function design(
  name: PresetName,
  values: Partial<VisualTheme>,
): VisualTheme {
  return { ...visualDefaults, name, preset: name, ...values };
}
export const themePresets: Record<(typeof presetNames)[number], VisualTheme> = {
  elegant: {
    ...visualDefaults,
    name: "elegant",
    preset: "elegant",
    paper: "#f5f1e8",
    ink: "#242821",
    accent: "#7f4a35",
    surface: "#e6dfd2",
    muted: "#5c5c5c",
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
    muted: "#5c5c5c",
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
  kanso: design("kanso", {
    paper: "#f6f3eb", ink: "#242a25", accent: "#4b5e46", muted: "#545b52",
    surface: "#e8eadf", line: "#b9c2b6", imagePlaceholder: "#d9ded3",
    contentMax: 1340, readingWidth: 42, header: "centered", footer: "minimal",
    hero: "compact", menu: "editorial", gallery: "grid", cta: "editorial", button: "outline",
  }),
  forno: design("forno", {
    paper: "#fff5e3", ink: "#33251e", accent: "#962f25", muted: "#655146",
    surface: "#f4e3c9", line: "#b99172", imagePlaceholder: "#e5ccb0", onDarkMuted: "#f4dbc3",
    header: "centered", footer: "columns", hero: "cover", menu: "compact", gallery: "editorial",
    cta: "editorial", buttonShape: "pill", gutterMax: 5, readingWidth: 43,
  }),
  distrito: design("distrito", {
    paper: "#f8f3ea", ink: "#191919", accent: "#ad301f", muted: "#555048",
    surface: "#f5d894", line: "#242424", imagePlaceholder: "#ddd4c6",
    font: "sans", sansFont: "system", footer: "minimal", header: "compact", hero: "split",
    menu: "grid", gallery: "grid", featured: "grid", cta: "split", spaceMin: 3, spaceMax: 8,
  }),
  taberna: design("taberna", {
    paper: "#2c221d", ink: "#fff0d6", accent: "#efb876", muted: "#e0c3a9",
    surface: "#3d2c24", line: "#94705b", imagePlaceholder: "#634936", onDarkMuted: "#e0c3a9",
    header: "compact", footer: "columns", hero: "split", menu: "compact", gallery: "compact",
    featured: "compact", buttonShape: "soft", cta: "split", contentMax: 1380,
  }),
  lagar: design("lagar", {
    paper: "#fbf1db", ink: "#33261b", accent: "#793b2d", muted: "#5e4d35",
    surface: "#efe2c3", line: "#9b7c54", imagePlaceholder: "#dfcba4",
    header: "editorial", footer: "columns", hero: "split", menu: "compact",
    gallery: "editorial", featured: "compact", cta: "compact", gutterMax: 5, spaceMax: 8,
  }),
  atlantico: design("atlantico", {
    paper: "#f2f7f5", ink: "#12363c", accent: "#176072", muted: "#425e60",
    surface: "#d9eae8", line: "#8facae", imagePlaceholder: "#bdd6d7", onDarkMuted: "#c5e1e3",
    header: "compact", footer: "minimal", hero: "cover", menu: "compact",
    gallery: "grid", featured: "grid", cta: "split", buttonShape: "soft", readingWidth: 47,
  }),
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

// The previous three presets keep their contextual CSS defaults. New designs
// define extra roles here, before applying independent restaurant overrides.
export function presetRoleDefaults(theme: VisualTheme): PaletteOverrides {
  const { preset, paper, ink, accent, surface, line } = theme;
  switch (preset) {
    case "kanso":
      return { headerBackground: paper, navigationText: ink, footerBackground: surface, footerText: ink, footerMutedText: theme.muted, cardBackground: surface, cardBorder: line };
    case "forno":
      return { headerBackground: surface, navigationText: ink, footerBackground: "#59251e", footerText: paper, footerMutedText: "#f4dbc3", buttonBackground: accent, buttonText: paper, cardBackground: surface };
    case "distrito":
      return { headerBackground: ink, navigationText: paper, footerBackground: ink, footerText: paper, cardBackground: surface, cardBorder: line, buttonBackground: ink, buttonText: paper };
    case "taberna":
      return { primary: "#503427", onPrimary: ink, headerBackground: surface, navigationText: ink, footerBackground: "#211914", footerText: ink, footerMutedText: theme.muted, buttonBackground: accent, buttonText: paper, buttonHoverText: paper, cardBackground: surface, cardBorder: line };
    case "lagar":
      return { headerBackground: "#503522", navigationText: paper, footerBackground: "#503522", footerText: paper, footerMutedText: "#ead4ad", cardBackground: surface, cardBorder: line, buttonBackground: accent, buttonText: paper };
    case "atlantico":
      return { headerBackground: ink, navigationText: paper, footerBackground: ink, footerText: paper, cardBackground: surface, cardBorder: line, buttonBackground: accent, buttonText: paper };
    default:
      return {};
  }
}
export function effectivePalette(theme: VisualTheme): Record<PaletteKey, string> {
  const values = { ...presetRoleDefaults(theme), ...theme.colors };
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

// A foreground on a special surface inherits the context when no global override
// is set. Both the stylesheet and dashboard use these actual colors.
export function contextualPalette(theme: VisualTheme) {
  const values = effectivePalette(theme);
  const contextual = (preferred: string, text: string, surface: string, ratio: number) =>
    contrastRatio(preferred, surface) >= ratio ? preferred : text;
  return {
    headerHover: theme.colors?.linkHover ?? contextual(values.linkHover, values.navigationText, values.headerBackground, 4.5),
    headerFocus: theme.colors?.focus ?? contextual(values.focus, values.navigationText, values.headerBackground, 3),
    footerLink: theme.colors?.link ?? values.footerText,
    footerHover: theme.colors?.linkHover ?? contextual(values.linkHover, values.footerText, values.footerBackground, 4.5),
    footerFocus: theme.colors?.focus ?? contextual(values.focus, values.footerText, values.footerBackground, 3),
    primaryLink: theme.colors?.link ?? values.onPrimary,
    primaryHover: theme.colors?.linkHover ?? contextual(values.linkHover, values.onPrimary, values.primary, 4.5),
    primaryFocus: theme.colors?.focus ?? contextual(values.focus, values.onPrimary, values.primary, 3),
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
  ["focus", "background", 3, "Indicador de foco en el contenido"],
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
  const contextual = contextualPalette(theme);
  const contexts: Array<[PaletteKey, PaletteKey, number, string, string]> = [
    ["linkHover", "headerBackground", 4.5, "Enlaces de cabecera al interactuar", contextual.headerHover],
    ["focus", "headerBackground", 3, "Indicador de foco en la cabecera", contextual.headerFocus],
    ["linkHover", "footerBackground", 4.5, "Enlaces del pie al interactuar", contextual.footerHover],
    ["focus", "footerBackground", 3, "Indicador de foco en el pie", contextual.footerFocus],
    ["link", "primary", 4.5, "Enlaces sobre el fondo principal", contextual.primaryLink],
    ["linkHover", "primary", 4.5, "Enlaces sobre el fondo principal al interactuar", contextual.primaryHover],
    ["focus", "primary", 3, "Indicador de foco sobre el fondo principal", contextual.primaryFocus],
  ];
  return [...pairs.map(([foreground, background, minimum, label]) => [foreground, background, minimum, label, colors[foreground]] as const), ...contexts]
    .flatMap(([foreground, background, minimum, label, effective]) => {
    const ratio = contrastRatio(effective, colors[background]);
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
