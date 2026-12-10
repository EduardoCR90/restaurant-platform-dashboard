import { useEffect, useState } from 'react';
import { removalDnsPending, type RemovalJob } from '../../../shared/restaurant-removal';
import { Feedback, Loading } from '../../components/Feedback';
import { loadRestaurantRemovalHistory } from '../../services/platform';
import { RemovalInventory } from './RestaurantRemovalPanel';

const pageSize = 20;
const formatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
function formatDate(value: string) {
  return formatter.format(new Date(value));
}

export function RestaurantRemovalHistory({ revision }: { revision: number }) {
  const [offset, setOffset] = useState(0);
  const [records, setRecords] = useState<RemovalJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void loadRestaurantRemovalHistory(offset)
      .then((result) => {
        if (current) setRecords(result);
      })
      .catch(() => {
        if (current) setError('No se pudo consultar el historial de eliminaciones.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [offset, revision]);
  if (loading) return <Loading />;
  if (error) return <Feedback error={error} />;
  return (
    <div aria-label="Expedientes de eliminación">
      {!records.length && <p>No hay eliminaciones registradas en esta página.</p>}
      {records.slice(0, pageSize).map((job) => {
        const pending = removalDnsPending(job);
        const ended = job.technical_completed_at ?? job.updated_at;
        return (
          <details className="block-panel" key={job.plan.restaurant_id}>
            <summary>
              <strong>{job.plan.name}</strong> · {formatDate(ended)} ·{' '}
              {pending ? 'Cierre DNS pendiente' : 'Restaurante eliminado correctamente'}
            </summary>
            <dl className="admin-inventory">
              {job.created_at && (
                <div>
                  <dt>Inicio</dt>
                  <dd>{formatDate(job.created_at)}</dd>
                </div>
              )}
              <div>
                <dt>Eliminación técnica completada</dt>
                <dd>{formatDate(ended)}</dd>
              </div>
              <div>
                <dt>DNS</dt>
                <dd>
                  {job.dns_confirmed_at
                    ? `Retirada confirmada el ${formatDate(job.dns_confirmed_at)}`
                    : pending
                      ? 'Pendiente de confirmación'
                      : 'No aplica'}
                </dd>
              </div>
            </dl>
            <h3>Recursos eliminados</h3>
            <RemovalInventory plan={job.plan} />
          </details>
        );
      })}
      {(offset > 0 || records.length > pageSize) && (
        <div className="button-row">
          <button type="button" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>
            Anterior
          </button>
          <button
            type="button"
            disabled={records.length <= pageSize}
            onClick={() => setOffset(offset + pageSize)}
          >
            Siguiente
          </button>
        </div>
      )}
    </div>
  );
}
