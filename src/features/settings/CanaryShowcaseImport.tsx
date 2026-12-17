import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { Feedback } from '../../components/Feedback';
import { useState } from 'react';
import { z } from 'zod';
import { contentApi } from '../../services/platform';
import { kinds, validateContent, type Kind, type JsonRecord } from '../../../shared/content';

const pilotId = '310cf9d5-46d5-44c9-8f89-4343f9a23419';
const key = z.string().regex(/^[a-z0-9-]+$/);
const bundleSchema = z.object({
  format: z.literal('canaryburger-editorial-v1'),
  assets: z.record(
    key,
    z
      .string()
      .max(800_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  ),
  entries: z
    .array(
      z.object({
        key,
        kind: z.enum(kinds),
        document: z.record(z.string(), z.unknown()),
        id: z.string().optional(),
      }),
    )
    .max(40),
});

const retire = [
  { kind: 'page', id: 'WJYf3erpOyjB29EHCeRvkI', slug: 'validacion-canaryburger-31' },
  { kind: 'dish', id: 'ViXggFFNA3NC2lLG0L77RA', name: 'plato 1' },
  { kind: 'category', id: 'ViXggFFNA3NC2lLG0L6lt8', name: 'categoría 01' },
] as const;

type Bundle = z.infer<typeof bundleSchema>;

function mapReferences(
  value: unknown,
  images: Map<string, string>,
  ids: Map<string, string>,
): unknown {
  if (Array.isArray(value)) return value.map((item) => mapReferences(item, images, ids));
  if (value === null || typeof value !== 'object') return value;
  const record = value as JsonRecord;
  if (typeof record.imageKey === 'string') {
    const id = images.get(record.imageKey);
    if (!id) throw new Error('Imagen ausente del paquete');
    return {
      _type: 'editorialImage',
      _key: record._key,
      alt: record.alt,
      asset: { _type: 'reference', _ref: id },
    };
  }
  if (typeof record.documentKey === 'string') {
    const id = ids.get(record.documentKey);
    if (!id) throw new Error('Referencia no publicada');
    return { _type: 'reference', _ref: id };
  }
  return Object.fromEntries(
    Object.entries(record).map(([field, item]) => [field, mapReferences(item, images, ids)]),
  );
}

function validatePackage(bundle: Bundle) {
  const images = new Map(Object.keys(bundle.assets).map((name) => [name, 'image-fixture']));
  const ids = new Map<string, string>();
  for (const entry of bundle.entries) {
    if (ids.has(entry.key)) throw new Error('Documento duplicado en el paquete');
    validateContent(entry.kind, mapReferences(entry.document, images, ids));
    ids.set(entry.key, 'fixture-reference');
  }
  if (
    bundle.entries.filter((entry) => entry.kind === 'dish').length !== 20 ||
    bundle.entries.filter((entry) => entry.kind === 'category').length !== 6
  ) {
    throw new Error('El paquete debe incluir la carta completa de CanaryBurger.');
  }
}

export function CanaryShowcaseImport() {
  const { confirm } = useEditorialFeedback();
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function importShowcase() {
    if (
      !file ||
      busy ||
      !(await confirm({
        title: '¿Publicar el escaparate completo de CanaryBurger?',
        action: 'Publicar',
      }))
    )
      return;
    setBusy(true);
    setError('');
    let label = 'Validando el paquete';
    setStatus(label);
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('El paquete supera 25 MiB.');
      const bundle = bundleSchema.parse(JSON.parse(await file.text()));
      validatePackage(bundle);
      const images = new Map<string, string>();
      const ids = new Map<string, string>();
      const listings = new Map<Kind, Awaited<ReturnType<typeof contentApi.list>>>();
      for (const kind of ['page', 'category', 'dish'] as const) {
        listings.set(kind, await contentApi.list({ action: 'list', restaurantId: pilotId, kind }));
      }

      // Each request uses the signed-in user and the existing, tenant-checked editorial API.
      for (const [imageKey, encoded] of Object.entries(bundle.assets)) {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encoded));
        const digest = Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        const cacheKey = 'canaryburger-editorial-v1:' + digest;
        const previous = sessionStorage.getItem(cacheKey);
        if (previous?.startsWith('image-')) {
          images.set(imageKey, previous);
          continue;
        }
        label = 'Subiendo imagen ' + imageKey;
        setStatus(label);
        const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
        const result = await contentApi.upload(
          pilotId,
          new File([bytes], imageKey + '.webp', { type: 'image/webp' }),
        );
        images.set(imageKey, result._id);
        sessionStorage.setItem(cacheKey, result._id);
      }

      for (const [index, entry] of bundle.entries.entries()) {
        label = `Publicando ${index + 1}/${bundle.entries.length} · ${entry.key}`;
        setStatus(label);
        const document = validateContent(entry.kind, mapReferences(entry.document, images, ids));
        const name = entry.kind === 'page' ? document.title : document.name;
        const found = listings.get(entry.kind)?.find((item) => item.title === name);
        const base = { restaurantId: pilotId, kind: entry.kind };
        const id = entry.id ?? found?.id;
        const current = id ? await contentApi.document({ ...base, action: 'get', id }) : null;
        if (
          current?.publishedRev &&
          !current.draftRev &&
          Object.entries(document).every(
            ([name, value]) => JSON.stringify(current.document[name]) === JSON.stringify(value),
          )
        ) {
          ids.set(entry.key, current.id);
          continue;
        }
        const draft = current
          ? await contentApi.document({
              ...base,
              action: 'save',
              id: current.id,
              draftRev: current.draftRev,
              publishedRev: current.publishedRev,
              document,
              visualContractVersion: 2,
            })
          : await contentApi.document({
              ...base,
              action: 'create',
              document,
              visualContractVersion: 2,
            });
        if (!draft.draftRev) throw new Error('El servidor no devolvió un borrador publicable.');
        await contentApi.document({
          ...base,
          action: 'publish',
          id: draft.id,
          draftRev: draft.draftRev,
          publishedRev: draft.publishedRev,
          operationId: crypto.randomUUID(),
        });
        ids.set(entry.key, draft.id);
      }

      for (const old of retire) {
        label = 'Retirando el contenido de prueba';
        setStatus(label);
        const base = { restaurantId: pilotId, kind: old.kind, id: old.id };
        const current = await contentApi.document({ ...base, action: 'get' });
        if (current.withdrawn || !current.publishedRev) continue;
        if (
          current.draftRev ||
          ('name' in old
            ? current.document.name !== old.name
            : (current.document.slug as { current?: string } | undefined)?.current !== old.slug)
        ) {
          throw new Error('Un documento de prueba cambió. Revísalo antes de retirarlo.');
        }
        await contentApi.document({
          ...base,
          action: 'withdraw',
          draftRev: null,
          publishedRev: current.publishedRev,
          operationId: crypto.randomUUID(),
        });
      }
      setStatus('Contenido publicado. Consulta «Actualización de la web» para ver el despliegue.');
    } catch (reason) {
      setError(
        label + ' · ' + (reason instanceof Error ? reason.message : 'Operación interrumpida.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow-form" aria-label="Carga editorial de CanaryBurger">
      <h2>Cargar escaparate de CanaryBurger</h2>
      <label>
        Paquete editorial
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <button type="button" disabled={!file || busy} onClick={() => void importShowcase()}>
        Publicar escaparate
      </button>
      <Feedback
        error={error}
        message={status}
        activity={busy ? status || 'Procesando contenido…' : undefined}
      />
    </section>
  );
}
