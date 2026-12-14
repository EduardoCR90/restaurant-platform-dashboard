import { useEffect, useState } from 'react';
import {
  publicationErrors,
  publicationLabels,
  type Publication,
} from '../../../shared/publications';
import { StatusBanner, type StatusTone } from '../../components/StatusBanner';
import { listPublications } from '../../services/platform';
const tones: Record<Publication['state'], StatusTone> = {
  publishing_sanity: 'progress',
  awaiting_deployment: 'progress',
  deploying: 'progress',
  updated: 'success',
  sanity_error: 'error',
  deployment_error: 'error',
};
export function PublicationStatus({
  restaurantId,
  documentId,
  operationId,
  anchor,
  onRetryDeployment,
  publishing = false,
  refresh = 0,
}: {
  restaurantId: string;
  documentId?: string;
  operationId?: string;
  anchor?: string;
  onRetryDeployment?: () => void;
  publishing?: boolean;
  refresh?: number;
}) {
  const [items, setItems] = useState<Publication[]>([]);
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout>;
    setItems([]);
    setError(false);
    setChecking(true);
    async function load() {
      if (inFlight) return;
      clearTimeout(timer);
      inFlight = true;
      try {
        const reports = await listPublications(restaurantId, documentId);
        const result = operationId
          ? reports.filter((report) => report.id === operationId)
          : reports;
        if (!active) return;
        setItems(result);
        setError(false);
        if (
          !document.hidden &&
          result.some(({ state }) =>
            ['publishing_sanity', 'awaiting_deployment', 'deploying'].includes(state),
          )
        ) {
          timer = setTimeout(() => {
            if (!document.hidden) void load();
          }, 8000);
        }
      } catch {
        if (active) {
          setItems([]);
          setError(true);
        }
      } finally {
        inFlight = false;
        if (active) setChecking(false);
      }
    }
    function onVisibilityChange() {
      if (document.hidden) clearTimeout(timer);
      else void load();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [restaurantId, documentId, operationId, refresh, publishing, retry]);
  return (
    <section
      id={anchor}
      tabIndex={anchor ? -1 : undefined}
      aria-label="Actualización de la web"
      className="publication-status"
    >
      <h2>Actualización de la web</h2>
      {publishing && (
        <StatusBanner tone="progress" title="Guardando publicación…" busy announce={false} />
      )}
      {error && (
        <StatusBanner
          tone="error"
          title="No se puede consultar el estado ahora."
          description="Puedes seguir editando."
        />
      )}
      {(error ||
        (operationId && !items.length && !publishing && !checking) ||
        items.some((item) => item.state === 'deployment_error')) && (
        <button type="button" onClick={() => setRetry((previous) => previous + 1)}>
          Consultar de nuevo
        </button>
      )}
      {onRetryDeployment &&
        !publishing &&
        items.some(
          (item) => item.state === 'deployment_error' || item.state === 'sanity_error',
        ) && (
          <button type="button" onClick={onRetryDeployment}>
            Reintentar actualización de las páginas
          </button>
        )}
      <div aria-live="polite" aria-atomic="true">
        {(!publishing ? items.slice(0, documentId ? 1 : 3) : []).map((item) => (
          <StatusBanner
            key={item.id}
            tone={tones[item.state]}
            title={publicationLabels[item.state]}
            busy={item.state === 'publishing_sanity' || item.state === 'deploying'}
            date={item.completed_at ?? item.accepted_at ?? item.created_at}
            description={
              item.error_code
                ? publicationErrors[item.error_code] ||
                  'No se pudo confirmar la actualización. Contacta con el administrador antes de repetir la operación.'
                : item.state === 'awaiting_deployment'
                  ? 'El contenido está guardado. Esperando que arranque el despliegue.'
                  : !documentId
                    ? item.action === 'withdraw'
                      ? 'Retirada'
                      : item.action === 'restore'
                        ? 'Recuperación'
                        : 'Publicación'
                    : undefined
            }
            announce={false}
          />
        ))}
        {checking && !publishing && (
          <StatusBanner tone="progress" title="Consultando el estado…" busy announce={false} />
        )}
        {!items.length && !error && !publishing && !checking && (
          <p className="muted">
            {operationId
              ? 'Aún no se ha confirmado el estado de este cambio. Consulta de nuevo antes de volver a publicar.'
              : 'Aquí aparecerá el estado de las próximas publicaciones.'}
          </p>
        )}
      </div>
    </section>
  );
}
