// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { localizedDocument, localizableFields, localizedHash } from '../shared/localization';
import { translateDocument, type TranslationEngine } from '../shared/translation-service';
import { azureTranslator, TranslationError } from '../shared/azure-translator';

function fixture() {
  const cache = new Map<string, string>();
  const engine: TranslationEngine = {
    cacheRead: async (_, keys) =>
      Object.fromEntries([...cache].filter(([key]) => keys.includes(key))),
    cacheSave: async (_, values) => {
      for (const [key, value] of Object.entries(values)) cache.set(key, value);
    },
    reserve: vi.fn(async () => true),
    translate: vi.fn(async (texts: string[]) => texts.map((text) => 'EN ' + text)),
    wait: vi.fn(async () => undefined),
  };
  return engine;
}

describe('editorial localization', () => {
  it('preserves stable Portable Text paths, references, prices and protected text', async () => {
    const doc = {
      name: 'Carta Restaurante Iris',
      description: 'Ver https://example.com/carta',
      price: 11,
      category: { _ref: 'c1' },
      allergenCodes: ['milk'],
      body: [{ _key: 'b1', children: [{ _key: 's1', text: 'Bienvenidos', marks: ['a'] }] }],
    };
    const engine = fixture();
    const translations = await translateDocument(doc, 'dish', 'en', engine, ['Restaurante Iris']);
    expect(engine.translate).toHaveBeenCalledWith(
      ['Carta ZXQV0VQXZ', 'Ver ZXQV0VQXZ', 'Bienvenidos'],
      'en',
    );
    expect(localizableFields(doc, 'dish').map((field) => field.path)).toContain(
      '["body","@b1","children","@s1","text"]',
    );
    const value = await localizedDocument({ ...doc, translations }, 'dish', 'en');
    expect(value.complete).toBe(true);
    expect(value.document).toMatchObject({
      name: 'EN Carta Restaurante Iris',
      description: 'EN Ver https://example.com/carta',
      body: [{ _key: 'b1', children: [{ _key: 's1', text: 'EN Bienvenidos', marks: ['a'] }] }],
      price: 11,
      category: { _ref: 'c1' },
      allergenCodes: ['milk'],
    });
  });
  it('reuses unchanged automatic results, sends only changed text and retains manual corrections', async () => {
    const engine = fixture();
    const doc = { name: 'Carta', description: 'Texto antiguo' };
    const translations = await translateDocument(doc, 'dish', 'en', engine, []);
    const name = translations[0].fields.find((field) => field.path === '["name"]')!;
    name.origin = 'manual';
    name.text = 'Corrected menu';
    const changed = { name: 'Otra carta', description: 'Texto nuevo', translations };
    const result = await translateDocument(changed, 'dish', 'en', engine, []);
    expect(engine.translate).toHaveBeenLastCalledWith(['Texto nuevo'], 'en');
    expect(result[0].fields).toContainEqual(name);
    await translateDocument({ ...changed, translations: result }, 'dish', 'en', engine, []);
    expect(engine.translate).toHaveBeenCalledTimes(2);
    expect(
      (await localizedDocument({ ...changed, translations: result }, 'dish', 'en')).complete,
    ).toBe(true);
  });
  it('protects the commercial name in a closure notice, including differently cased mentions', async () => {
    const engine = fixture();
    const doc = {
      name: 'Restaurante Iris',
      closures: { message: 'RESTAURANTE IRIS está cerrado.' },
    };
    const path = '["closures","message"]';
    const old = await translateDocument(doc, 'settings', 'en', fixture(), []);
    old[0].fields.find((field) => field.path === path)!.text = 'Iris Restaurant is closed.';
    const repaired = await translateDocument(
      { ...doc, translations: old },
      'settings',
      'en',
      engine,
      [],
    );
    expect(engine.translate).toHaveBeenCalledWith(['ZXQV0VQXZ está cerrado.'], 'en');
    expect(repaired[0].fields.find((field) => field.path === path)?.text).toBe(
      'EN RESTAURANTE IRIS está cerrado.',
    );
    await translateDocument({ ...doc, translations: repaired }, 'settings', 'en', engine, []);
    expect(engine.translate).toHaveBeenCalledTimes(1);
  });
  it('requires a current manual review for legal fields', async () => {
    const engine = fixture();
    const doc = { notice: 'Aviso' };
    const translations = await translateDocument(doc, 'legal', 'en', engine, []);
    expect((await localizedDocument({ ...doc, translations }, 'legal', 'en')).complete).toBe(false);
    translations[0].fields[0].origin = 'manual';
    translations[0].fields[0].sourceHash = await localizedHash(doc.notice);
    expect((await localizedDocument({ ...doc, translations }, 'legal', 'en')).complete).toBe(true);
    expect(
      (await localizedDocument({ notice: 'Cambio', translations }, 'legal', 'en')).complete,
    ).toBe(false);
  });
  it('stops at the quota, accounts for every attempt and bounds temporary retries', async () => {
    const engine = fixture();
    engine.reserve = vi.fn(async () => false);
    await expect(
      translateDocument({ name: 'Carta' }, 'dish', 'en', engine, []),
    ).rejects.toMatchObject({ category: 'limit' });
    expect(engine.translate).not.toHaveBeenCalled();
    engine.reserve = vi.fn(async () => true);
    engine.translate = vi.fn(async () => {
      throw new TranslationError('provider', 503);
    });
    await expect(
      translateDocument({ name: 'Carta' }, 'dish', 'en', engine, []),
    ).rejects.toMatchObject({ status: 503 });
    expect(engine.wait).toHaveBeenCalledTimes(2);
    expect(engine.reserve).toHaveBeenCalledTimes(3);
  });
  it('rejects unauthorized Azure endpoints without sending the credential', async () => {
    const request = vi.fn();
    const config = {
      AZURE_TRANSLATOR_KEY: 'dummy',
      AZURE_TRANSLATOR_REGION: 'northeurope',
      AZURE_TRANSLATOR_ENDPOINT: 'https://example.com',
    } as Record<string, string>;
    await expect(async () =>
      azureTranslator((name) => config[name], request)(['Carta'], 'en'),
    ).rejects.toMatchObject({ category: 'configuration' });
    expect(request).not.toHaveBeenCalled();
  });
});
