import { TranslationError } from './azure-translator.ts';
import {
  documentTranslations,
  localizedHash,
  localizableFields,
  type AdditionalLanguage,
  type TranslatedField,
} from './localization.ts';

export interface TranslationEngine {
  cacheRead(language: AdditionalLanguage, hashes: string[]): Promise<Record<string, string>>;
  cacheSave(language: AdditionalLanguage, translations: Record<string, string>): Promise<void>;
  reserve(language: AdditionalLanguage, characters: number): Promise<boolean>;
  translate(sources: string[], language: AdditionalLanguage): Promise<string[]>;
  wait(ms: number): Promise<void>;
}

function escapePattern(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function protect(source: string, terms: string[], ignoreCase = false) {
  const values: string[] = [];
  const normalized = terms.filter((value) => value.trim()).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    [
      ...normalized.map(escapePattern),
      'https?://[^\\s]+',
      '[\\w.+-]+@[\\w.-]+\\.[\\w]+',
      '\\+?\\d[\\d .()-]{7,}\\d',
      'ZXQV\\d+VQXZ',
    ].join('|'),
    ignoreCase ? 'giu' : 'gu',
  );
  const input = source.replace(pattern, (match) => {
    const index = values.push(match) - 1;
    return 'ZXQV' + index + 'VQXZ';
  });
  return {
    input,
    restore(raw: string) {
      let result = raw;
      for (let index = 0; index < values.length; index++) {
        const marker = 'ZXQV' + index + 'VQXZ';
        const first = result.indexOf(marker);
        if (first < 0 || result.lastIndexOf(marker) !== first) throw new TranslationError('format');
        result = result.replace(marker, () => values[index]);
      }
      return result;
    },
  };
}

export async function translateDocument(
  doc: Record<string, unknown>,
  kind: string,
  language: AdditionalLanguage,
  engine: TranslationEngine,
  protectedTerms: string[],
  includePath: (path: string) => boolean = () => true,
) {
  const translations = documentTranslations(doc.translations);
  const existing = new Map(
    translations
      .find((item) => item.language === language)
      ?.fields.map((field) => [field.path, field]),
  );
  const fields: TranslatedField[] = [];
  const missing = new Map<
    string,
    {
      input: string;
      restore(output: string): string;
      fields: Omit<TranslatedField, 'text'>[];
    }
  >();
  for (const { path, source } of localizableFields(doc, kind)) {
    if (!includePath(path)) continue;
    const current = existing.get(path);
    const sourceHash = await localizedHash(source);
    const brand =
      kind === 'settings' && path === '["closures","message"]' && typeof doc.name === 'string'
        ? doc.name.trim()
        : '';
    const originalNames = brand
      ? (source.match(new RegExp(escapePattern(brand), 'giu')) ?? [])
      : [];
    const intactName = originalNames.every((name) => current?.text.includes(name));
    if (
      current &&
      (current.origin === 'manual' || (intactName && current.sourceHash === sourceHash))
    ) {
      fields.push(current);
      continue;
    }
    const { input, restore } = protect(
      source,
      brand ? [brand, ...protectedTerms] : protectedTerms,
      !!brand,
    );
    const row = {
      _type: 'editorialTranslationField' as const,
      _key: (await localizedHash(path)).slice(0, 32),
      path,
      sourceHash,
      origin: 'automatic' as const,
    };
    if (/^\s*ZXQV\d+VQXZ\s*$/.test(input)) {
      fields.push({ ...row, text: source });
      continue;
    }
    if (input.length > 45000) throw new TranslationError('format');
    const hash = await localizedHash(JSON.stringify([source, input]));
    const work = missing.get(hash);
    if (work) work.fields.push(row);
    else missing.set(hash, { input, restore, fields: [row] });
  }
  // Manual work survives removal of the Spanish field and can be reused if restored.
  const paths = new Set([
    ...fields.map((field) => field.path),
    ...[...missing.values()].flatMap((work) => work.fields.map((field) => field.path)),
  ]);
  for (const value of existing.values()) {
    if ((value.origin === 'manual' || !includePath(value.path)) && !paths.has(value.path))
      fields.push(value);
  }
  const pending = new Map(missing);
  const hashes = [...missing.keys()];
  for (let offset = 0; offset < hashes.length; offset += 100) {
    const cached = await engine.cacheRead(language, hashes.slice(offset, offset + 100));
    for (const [hash, text] of Object.entries(cached)) {
      const match = pending.get(hash);
      if (!match) continue;
      fields.push(...match.fields.map((field) => ({ ...field, text })));
      pending.delete(hash);
    }
  }
  async function send(
    batch: [string, typeof missing extends Map<string, infer Value> ? Value : never][],
  ) {
    const characters = batch.reduce((sum, [, item]) => sum + item.input.length, 0);
    if (!batch.length) return;
    let result: string[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!(await engine.reserve(language, characters))) throw new TranslationError('limit');
      try {
        result = await engine.translate(
          batch.map(([, item]) => item.input),
          language,
        );
        break;
      } catch (error) {
        if (
          !(error instanceof TranslationError && [429, 503].includes(error.status ?? 0)) ||
          attempt === 2
        )
          throw error;
        await engine.wait((attempt + 1) * 500);
      }
    }
    const translated = Object.fromEntries(
      batch.map(([hash, item], index) => [hash, item.restore(result[index])]),
    );
    await engine.cacheSave(language, translated);
    for (const [hash, item] of batch)
      fields.push(...item.fields.map((field) => ({ ...field, text: translated[hash] })));
  }
  let batch: typeof pending extends Map<string, infer Value> ? [string, Value][] : never = [];
  let size = 0;
  for (const [hash, item] of pending) {
    if (size + item.input.length > 45000 || batch.length >= 100) {
      await send(batch);
      batch = [];
      size = 0;
    }
    batch.push([hash, item]);
    size += item.input.length;
  }
  await send(batch);
  return [
    ...translations.filter((item) => item.language !== language),
    {
      _type: 'editorialTranslation' as const,
      _key: language,
      language,
      fields: fields.sort((a, b) => a.path.localeCompare(b.path)),
    },
  ];
}
