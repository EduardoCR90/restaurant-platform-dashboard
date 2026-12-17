export const languages = {
  es: 'Español',
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  it: 'Italiano',
  pt: 'Português',
} as const;
export type Language = keyof typeof languages;
export type AdditionalLanguage = Exclude<Language, 'es'>;
export const additionalLanguages = Object.keys(languages).filter(
  (locale): locale is AdditionalLanguage => locale !== 'es',
);
export const localizationId = 'restaurant-localization';

export type TranslatedField = {
  _type?: 'editorialTranslationField';
  _key: string;
  path: string;
  sourceHash: string;
  text: string;
  origin: 'automatic' | 'manual';
};
export type DocumentTranslation = {
  _type?: 'editorialTranslation';
  _key: AdditionalLanguage;
  language: AdditionalLanguage;
  fields: TranslatedField[];
};
export type LocalizableField = { path: string; source: string };
type Document = Record<string, unknown>;

// Structural fields, commerce values, personal identifiers and routes are deliberately
// outside the allowlist. Portable Text spans retain their keys, marks and link definitions.
const textKeys = new Set([
  'name',
  'title',
  'subtitle',
  'tagline',
  'concept',
  'navigationLabel',
  'eyebrow',
  'intro',
  'description',
  'excerpt',
  'body',
  'philosophy',
  'chefBio',
  'alt',
  'note',
  'days',
  'label',
  'caption',
  'sideNote',
  'before',
  'emphasis',
  'after',
  'empty',
  'providerLabel',
  'hoursTitle',
  'addressTitle',
  'unavailable',
  'signature',
  'line',
  'backToTop',
  'emptyCategory',
  'emptyMenu',
  'disclaimer',
  'noAllergens',
  'question',
  'answer',
  'text',
  'tags',
  'notice',
  'privacy',
  'cookies',
  'purpose',
  'storage',
  'duration',
]);
const ignored = new Set(['translations', 'theme', 'modules', 'markDefs', 'asset']);

function object(value: unknown): Document | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Document)
    : undefined;
}

function walk(
  value: unknown,
  visit: (path: string, value: string) => string,
  kind: string,
  path: string[] = [],
  field = '',
): unknown {
  if (typeof value === 'string') {
    const allowed =
      (textKeys.has(field) ||
        (kind === 'settings' &&
          path.length === 2 &&
          path[0] === 'closures' &&
          field === 'message')) &&
      !(kind === 'settings' && path.length === 1 && field === 'name');
    return allowed && value.trim() ? visit(JSON.stringify(path), value) : value;
  }
  if (Array.isArray(value))
    return value.map((item, index) => {
      const key = object(item)?._key;
      return walk(
        item,
        visit,
        kind,
        [...path, typeof key === 'string' ? '@' + key : '#' + index],
        field,
      );
    });
  const doc = object(value);
  if (!doc) return value;
  return Object.fromEntries(
    Object.entries(doc).map(([key, child]) => [
      key,
      ignored.has(key) ||
      key.startsWith('_') ||
      (kind === 'settings' && path[0] === 'hours' && key === 'days' && Array.isArray(doc.weekdays))
        ? child
        : walk(child, visit, kind, [...path, key], key),
    ]),
  );
}

export function localizableFields(document: Document, kind: string): LocalizableField[] {
  const values: LocalizableField[] = [];
  walk(
    document,
    (path, source) => {
      values.push({ path, source });
      return source;
    },
    kind,
  );
  return values;
}

export async function localizedHash(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function applyLocalizedFields<T extends Document>(
  document: T,
  kind: string,
  values: ReadonlyMap<string, string>,
): T {
  return walk(document, (path, source) => values.get(path) ?? source, kind) as T;
}

export function documentTranslations(value: unknown): DocumentTranslation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = object(item);
    const language = additionalLanguages.find(
      (locale) => locale === record?.language && locale === record._key,
    );
    if (!language || !Array.isArray(record?.fields)) return [];
    const fields = record.fields.filter((field): field is TranslatedField => {
      const row = object(field);
      return (
        !!row &&
        typeof row._key === 'string' &&
        typeof row.path === 'string' &&
        typeof row.sourceHash === 'string' &&
        /^[a-f0-9]{64}$/.test(row.sourceHash) &&
        typeof row.text === 'string' &&
        (row.origin === 'manual' || row.origin === 'automatic')
      );
    });
    return [
      {
        _type: 'editorialTranslation',
        _key: language,
        language,
        fields: fields.map((field) => ({ ...field, _type: 'editorialTranslationField' })),
      },
    ];
  });
}

export async function localizedDocument<T extends Document>(
  document: T,
  kind: string,
  language: AdditionalLanguage,
) {
  const translation = documentTranslations(document.translations).find(
    (item) => item.language === language,
  );
  const fields = localizableFields(document, kind);
  const existing = new Map(translation?.fields.map((field) => [field.path, field]));
  const translated = new Map<string, string>();
  let complete = true;
  await Promise.all(
    fields.map(async ({ path, source }) => {
      const field = existing.get(path);
      if (
        field &&
        ((kind !== 'legal' && field.origin === 'manual') ||
          (field.sourceHash === (await localizedHash(source)) &&
            (kind !== 'legal' || field.origin === 'manual')))
      )
        translated.set(path, field.text);
      else complete = false;
    }),
  );
  return { document: applyLocalizedFields(document, kind, translated), complete };
}
