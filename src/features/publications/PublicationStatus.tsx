import { useEffect, useState } from 'react';
import {
  publicationErrors,
  publicationLabels,
  type Publication,
} from '../../../shared/publications';
import { listPublications } from '../../services/platform';
export function PublicationStatus({
  restaurantId,
  documentId,
  publishing = false,
  refresh = 0,
}: {
  restaurantId: string;
  documentId?: string;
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
        const result = await listPublications(restaurantId, documentId);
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
  }, [restaurantId, documentId, refresh, publishing, retry]);
  return (
    <section aria-label="Actualización de la web" className="publication-status">
      <h2>Actualización de la web</h2>
      {publishing && <p role="status">Guardando publicación…</p>}
      {error && (
        <>
          <p role="status">No se puede consultar el estado ahora. Puedes seguir editando.</p>
        </>
      )}
      {(error || items.some((item) => item.state === 'deployment_error')) && (
        <button type="button" onClick={() => setRetry((previous) => previous + 1)}>
          Consultar de nuevo
        </button>
      )}
      <div aria-live="polite" aria-atomic="true">
        {items.slice(0, documentId ? 1 : 3).map((item) => (
          <div key={item.id}>
            <strong>{publicationLabels[item.state]}</strong>
            <p className="muted">
              {new Date(item.created_at).toLocaleString('es-ES')}
              {!documentId
                ? ` · ${item.action === 'withdraw' ? 'Retirada' : item.action === 'restore' ? 'Recuperación' : 'Publicación'}`
                : ''}
            </p>
            {item.error_code && (
              <p>
                {publicationErrors[item.error_code] ||
                  'No se pudo confirmar la actualización. Contacta con el administrador antes de repetir la operación.'}
              </p>
            )}
          </div>
        ))}
        {checking && !publishing && <p>Consultando el estado…</p>}
        {!items.length && !error && !publishing && !checking && (
          <p className="muted">
            Aquí aparecerá el estado de las próximas publicaciones. Guardar un borrador no actualiza
            la web.
          </p>
        )}
      </div>
    </section>
  );
}
