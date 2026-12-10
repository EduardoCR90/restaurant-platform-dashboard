import { StatusBanner } from '../../components/StatusBanner';
import { useEffect, useId, useState } from 'react';
import { z } from 'zod';
import { languages, type AdditionalLanguage } from '../../../shared/localization';
import type { Kind } from '../../../shared/content';
import { editorialTranslations } from '../../services/platform';
import { Feedback } from '../../components/Feedback';
import { languageRows } from './RestaurantLanguages';

const snapshotSchema = z.object({
  revision: z.string(),
  fields: z.array(
    z.object({
      path: z.string(),
      source: z.string(),
      text: z.string(),
      sourceHash: z.string(),
      stale: z.boolean(),
      origin: z.enum(['automatic', 'manual']).nullable(),
    }),
  ),
});
type EditorSnapshot = z.infer<typeof snapshotSchema>;
export function TranslationEditor({
  restaurantId,
  kind,
  documentId,
  disabled,
  refreshed,
  sourceRevision,
}: {
  restaurantId: string;
  kind: Kind;
  documentId: string;
  disabled: boolean;
  refreshed: () => Promise<void>;
  sourceRevision: string | null;
}) {
  const fieldId = useId();
  const [languagesEnabled, setLanguages] = useState<AdditionalLanguage[]>([]);
  const [language, setLanguage] = useState<AdditionalLanguage>();
  const [snapshot, setSnapshot] = useState<EditorSnapshot>();
  const [path, setPath] = useState('');
  const [value, setValue] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const selected = snapshot?.fields.find((field) => field.path === path);
  useEffect(() => {
    let current = true;
    void editorialTranslations({ action: 'status', restaurantId })
      .then((data) => {
        if (current)
          setLanguages(
            languageRows
              .parse(data)
              .filter((row) => row.enabled)
              .map((row) => row.language),
          );
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [restaurantId]);
  useEffect(() => {
    if (!language) return;
    let current = true;
    void editorialTranslations({ action: 'editor', restaurantId, kind, documentId, language })
      .then((data) => {
        if (!current) return;
        const next = snapshotSchema.parse(data);
        setSnapshot(next);
        setPath('');
        setValue('');
      })
      .catch((problem) => {
        if (current)
          setError(
            problem instanceof Error
              ? problem.message
              : 'No se pudieron consultar las traducciones.',
          );
      });
    return () => {
      current = false;
    };
  }, [restaurantId, kind, documentId, language, revision, sourceRevision]);
  if (!languagesEnabled.length) return null;
  async function save() {
    if (!selected || !language || !snapshot || disabled || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await editorialTranslations({
        action: 'edit',
        restaurantId,
        kind,
        documentId,
        language,
        revision: snapshot.revision,
        path: selected.path,
        sourceHash: selected.sourceHash,
        text: value,
      });
      setRevision((n) => n + 1);
      setMessage('Traducción guardada en el borrador. Publícalo para actualizar la web.');
      await refreshed().catch(() => setError('Recarga el documento antes de publicar.'));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'No se pudo guardar la traducción.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="block-panel">
      <summary>Traducciones</summary>
      {kind === 'legal' && (
        <p>
          Los textos automáticos requieren revisión de cada campo antes de aparecer en el idioma
          adicional.
        </p>
      )}
      {disabled && <p>Guarda primero los cambios del contenido en español.</p>}
      <div>
        <label htmlFor={fieldId + '-locale'}>Idioma</label>
        <select
          id={fieldId + '-locale'}
          value={language ?? ''}
          disabled={busy || disabled}
          onChange={(event) => {
            setSnapshot(undefined);
            setError('');
            setMessage('');
            const locale = languagesEnabled.find((item) => item === event.target.value);
            setLanguage(locale);
          }}
        >
          <option value="">Selecciona un idioma</option>
          {languagesEnabled.map((item) => (
            <option key={item} value={item}>
              {languages[item]}
            </option>
          ))}
        </select>
      </div>
      {snapshot && (
        <div>
          <label htmlFor={fieldId + '-source'}>Texto original</label>
          <select
            id={fieldId + '-source'}
            value={path}
            disabled={busy || disabled}
            onChange={(event) => {
              setPath(event.target.value);
              setValue(
                snapshot.fields.find((item) => item.path === event.target.value)?.text ?? '',
              );
            }}
          >
            <option value="">Selecciona un texto</option>
            {snapshot.fields.map((item, index) => (
              <option key={item.path} value={item.path}>
                {index + 1}. {item.source.slice(0, 90)}
              </option>
            ))}
          </select>
        </div>
      )}
      {selected && (
        <>
          <p>{selected.source}</p>
          <StatusBanner
            tone={selected.stale ? 'pending' : 'neutral'}
            title={
              selected.stale
                ? 'El original ha cambiado. Revisa la traducción.'
                : selected.origin === 'manual'
                  ? 'Revisada manualmente'
                  : selected.origin === 'automatic'
                    ? 'Traducción automática'
                    : 'Sin traducción'
            }
          />
          <div>
            <label htmlFor={fieldId + '-translation'}>Traducción</label>
            <textarea
              id={fieldId + '-translation'}
              rows={4}
              value={value}
              disabled={busy || disabled}
              onChange={(event) => setValue(event.target.value)}
            />
          </div>
          <button
            type="button"
            disabled={busy || disabled || !value.trim()}
            onClick={() => void save()}
          >
            Guardar traducción revisada
          </button>
        </>
      )}
      <Feedback
        error={error}
        message={message}
        tone="neutral"
        activity={busy ? 'Guardando traducción en el borrador…' : undefined}
      />
    </details>
  );
}
