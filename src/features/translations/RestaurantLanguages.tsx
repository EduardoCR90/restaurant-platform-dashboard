import { useEffect, useState } from 'react';
import { z } from 'zod';
import {
  additionalLanguages,
  languages,
  type AdditionalLanguage,
} from '../../../shared/localization';
import { editorialTranslations } from '../../services/platform';
import { TranslationUsage } from './TranslationUsage';
import { Feedback } from '../../components/Feedback';

const labels = {
  disabled: 'Deshabilitado',
  preparing: 'Preparando traducciones',
  translating: 'Traducción en curso',
  publishing: 'Pendiente de publicación',
  available: 'Disponible en la web',
  error: 'Error',
};
const errorLabels: Record<string, string> = {
  limit: 'Límite mensual de traducción alcanzado.',
  base_content: 'Publica Información, Historia y la página de inicio antes de activar otro idioma.',
  route_conflict: 'Una página ya utiliza el prefijo de este idioma. Cambia su slug y reanuda.',
  configuration: 'La configuración del traductor no está disponible.',
  connection: 'El servicio de traducción no respondió. Puedes reanudar.',
  format: 'La traducción recibida no pudo validarse. Puedes reanudar.',
};
const languageRow = z.object({
  language: z.enum(additionalLanguages),
  enabled: z.boolean(),
  state: z.enum(['disabled', 'preparing', 'translating', 'publishing', 'available', 'error']),
  error_code: z.string().nullable(),
});
export const languageRows = z.array(languageRow);
type LocaleRow = z.infer<typeof languageRow>;
export function RestaurantLanguages({ id }: { id: string }) {
  const [usageRevision, setUsageRevision] = useState(0);
  const [rows, setRows] = useState<LocaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<AdditionalLanguage>();
  const [error, setError] = useState('');
  const pending = rows.some((row) =>
    ['preparing', 'translating', 'publishing'].includes(row.state),
  );
  useEffect(() => {
    let current = true;
    async function read() {
      try {
        const payload = await editorialTranslations({ action: 'status', restaurantId: id });
        if (current) {
          setRows(languageRows.parse(payload));
          setError('');
        }
      } catch {
        if (current) setError('No se pudo consultar el estado de los idiomas.');
      } finally {
        if (current) setLoading(false);
      }
    }
    void read();
    const timer = pending || busy ? window.setInterval(() => void read(), 8000) : undefined;
    return () => {
      current = false;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [id, pending, busy]);
  async function configure(language: AdditionalLanguage, enabled: boolean) {
    setBusy(language);
    setError('');
    try {
      setRows(
        languageRows.parse(
          await editorialTranslations({ action: 'configure', restaurantId: id, language, enabled }),
        ),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'No se pudo configurar el idioma.');
    } finally {
      setBusy(undefined);
      setUsageRevision((revision) => revision + 1);
    }
  }
  return (
    <section aria-label="Idiomas de la web">
      <h3>Idiomas de la web</h3>
      <p>Español · Idioma principal</p>
      <Feedback error={error} />
      {loading && <p role="status">Consultando idiomas…</p>}
      {busy && <p role="status">Actualizando {languages[busy]}…</p>}
      {!loading && (
        <ul className="admin-modules">
          {additionalLanguages.map((language) => {
            const row = rows.find((value) => value.language === language);
            const state = row?.state ?? 'disabled';
            const resumable = ['preparing', 'translating', 'publishing', 'error'].includes(state);
            return (
              <li key={language}>
                <strong>{languages[language]}</strong>{' '}
                <span className="admin-badge" role="status">
                  {labels[state]}
                </span>
                {row?.error_code && (
                  <p>{errorLabels[row.error_code] ?? 'No se pudo completar la actualización.'}</p>
                )}
                <div className="button-row">
                  {resumable && (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void configure(language, !!row?.enabled)}
                    >
                      Reanudar {languages[language]}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => void configure(language, !row?.enabled)}
                  >
                    {row?.enabled ? 'Deshabilitar' : 'Habilitar'} {languages[language]}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <TranslationUsage key={id} id={id} revision={usageRevision} />
    </section>
  );
}
