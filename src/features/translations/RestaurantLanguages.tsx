import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { editorialRoutes } from '../../app/navigation';
import { z } from 'zod';
import {
  additionalLanguages,
  languages,
  type AdditionalLanguage,
} from '../../../shared/localization';
import { editorialTranslations } from '../../services/platform';
import { TranslationUsage } from './TranslationUsage';
import { StatusBanner } from '../../components/StatusBanner';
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
  updated_at: z.string().optional(),
  deploying: z.boolean().optional(),
});
export const languageRows = z.array(languageRow);
type LocaleRow = z.infer<typeof languageRow>;
export function RestaurantLanguages({ id, readOnly = false }: { id: string; readOnly?: boolean }) {
  const [usageRevision, setUsageRevision] = useState(0);
  const [rows, setRows] = useState<LocaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<{ language: AdditionalLanguage; enabled: boolean }>();
  const [operationError, setOperationError] = useState<{
    language: AdditionalLanguage;
    message: string;
  }>();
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
    const timer = pending || operation ? window.setInterval(() => void read(), 8000) : undefined;
    return () => {
      current = false;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [id, pending, operation]);
  async function configure(language: AdditionalLanguage, enabled: boolean) {
    setOperation({ language, enabled });
    setOperationError(undefined);
    try {
      setRows(
        languageRows.parse(
          await editorialTranslations({ action: 'configure', restaurantId: id, language, enabled }),
        ),
      );
    } catch (problem) {
      setOperationError({
        language,
        message: problem instanceof Error ? problem.message : 'No se pudo configurar el idioma.',
      });
    } finally {
      setOperation(undefined);
      setUsageRevision((revision) => revision + 1);
    }
  }
  return (
    <section aria-label="Idiomas de la web">
      <h3>Idiomas de la web</h3>
      <p>Español · Idioma principal</p>
      <Feedback error={error} />
      {loading && <StatusBanner tone="progress" title="Consultando idiomas…" busy />}
      {!loading && (
        <ul className="admin-modules">
          {additionalLanguages
            .filter(
              (language) =>
                !readOnly || rows.some((row) => row.language === language && row.enabled),
            )
            .map((language) => {
              const row = rows.find((value) => value.language === language);
              const state = row?.state ?? 'disabled';
              const resumable =
                !row?.deploying &&
                ['preparing', 'translating', 'publishing', 'error'].includes(state);
              return (
                <li key={language}>
                  <strong>{languages[language]}</strong>{' '}
                  <span className="admin-badge">{labels[state]}</span>
                  {!readOnly && (
                    <div className="button-row">
                      {resumable && (
                        <button
                          type="button"
                          disabled={!!operation}
                          onClick={() => void configure(language, !!row?.enabled)}
                        >
                          Reanudar {languages[language]}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!!operation}
                        onClick={() => void configure(language, !row?.enabled)}
                      >
                        {row?.enabled ? 'Deshabilitar' : 'Habilitar'} {languages[language]}
                      </button>
                    </div>
                  )}
                  {operationError?.language === language && (
                    <StatusBanner tone="error" title={operationError.message} />
                  )}
                  {operation?.language === language && (
                    <StatusBanner
                      tone="progress"
                      busy
                      title={
                        operation.enabled ? 'Preparando el idioma' : 'Deshabilitando el idioma'
                      }
                      description={
                        operation.enabled
                          ? 'Se reutilizarán las traducciones guardadas. La web se publicará automáticamente.'
                          : 'La web se publicará automáticamente. Las traducciones seguirán guardadas.'
                      }
                    />
                  )}
                  {!readOnly && operation?.language !== language && row && (
                    <LanguageStatus row={row} />
                  )}
                </li>
              );
            })}
        </ul>
      )}
      {readOnly ? (
        <>
          {!loading && !error && !rows.some((row) => row.enabled) && (
            <p>Tu web solo utiliza el idioma principal.</p>
          )}
          <Link to={editorialRoutes.pages}>Abrir páginas y sus traducciones</Link>
        </>
      ) : (
        <TranslationUsage key={id} id={id} revision={usageRevision} />
      )}
    </section>
  );
}

function LanguageStatus({ row }: { row: LocaleRow }) {
  const name = languages[row.language];
  const date = row.updated_at;
  if (row.state === 'error') {
    const code = row.error_code ?? '';
    return (
      <StatusBanner
        tone={['base_content', 'route_conflict', 'limit'].includes(code) ? 'pending' : 'error'}
        title={'No se pudo actualizar ' + name}
        description={
          errorLabels[code] ?? 'Reanuda la operación cuando hayas revisado la configuración.'
        }
        date={date}
      />
    );
  }
  if (row.state === 'publishing') {
    return (
      <StatusBanner
        tone="progress"
        busy={row.deploying}
        title={row.deploying ? 'Actualizando la web' : 'Publicación automática solicitada'}
        description={
          row.enabled
            ? `${name} aparecerá en el selector cuando termine el despliegue.`
            : `Las rutas de ${name} desaparecerán al terminar el despliegue. Las traducciones se conservan.`
        }
        date={date}
      />
    );
  }
  if (row.state === 'available' || row.state === 'disabled') {
    return (
      <StatusBanner
        tone="success"
        title={row.enabled ? `${name} disponible en la web` : `${name} retirado de la web`}
        description={
          row.enabled
            ? 'El despliegue ha confirmado el idioma.'
            : 'El despliegue ha confirmado la retirada. Las traducciones se conservan.'
        }
        date={date}
      />
    );
  }
  return <StatusBanner tone="progress" title={labels[row.state]} date={date} />;
}
