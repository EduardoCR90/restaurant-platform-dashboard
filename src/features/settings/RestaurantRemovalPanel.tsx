import { useState } from 'react';
import { Feedback } from '../../components/Feedback';
import {
  listRestaurantRemovals,
  previewRestaurantRemoval,
  resumeRestaurantRemoval,
} from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import type { RemovalError, RemovalJob, RemovalPlan } from '../../../shared/restaurant-removal';

const blockedReasons = {
  protected: 'Este restaurante está protegido por una restricción de la plataforma.',
  shared: 'Hay otro restaurante vinculado al mismo proyecto o repositorio.',
  unproven: 'Falta evidencia de propiedad exclusiva. Revisa las referencias antes de continuar.',
};
const errors: Record<RemovalError, string> = {
  configuration: 'Falta configuración del proveedor en el servidor.',
  permissions: 'El proveedor rechazó los permisos de la credencial.',
  temporary:
    'El proveedor no respondió o limitó la solicitud. Comprueba el estado antes de reanudar.',
  ownership: 'La identidad o el inventario del recurso ha cambiado. Revisa la vinculación.',
  unverified:
    'El proveedor no confirmó la eliminación o ya no muestra el recurso. Verifica su estado en la consola del proveedor.',
  provider: 'El proveedor rechazó la operación o devolvió una respuesta inesperada.',
  database: 'Supabase no confirmó el último checkpoint.',
};
const stages = {
  github: 'Repositorio y GitHub Pages pendientes',
  sanity: 'Proyecto Sanity pendiente',
  database: 'Datos en Supabase pendientes',
  completed: 'Eliminación completada',
};

function Inventory({ plan }: { plan: RemovalPlan }) {
  return (
    <dl>
      <dt>Restaurante</dt>
      <dd>
        {plan.name} · {plan.slug}
      </dd>
      <dt>Sanity</dt>
      <dd>
        {plan.project_id
          ? `${plan.project_id} · proyecto completo, datasets y tokens`
          : 'Sin proyecto asociado'}
      </dd>
      <dt>GitHub</dt>
      <dd>
        {plan.repository
          ? `${plan.repository} · repositorio y GitHub Pages`
          : 'Sin repositorio asociado'}
      </dd>
      <dt>Supabase</dt>
      <dd>
        {plan.memberships} membresías, {plan.invitations} invitaciones, credenciales de integración
        y registros propios del restaurante.
      </dd>
      {plan.domain && (
        <>
          <dt>Dominio</dt>
          <dd>
            {plan.domain} · Se desvincula en la plataforma. Los DNS se gestionan en el registrador.
          </dd>
        </>
      )}
    </dl>
  );
}

export function RestaurantRemovalPanel() {
  const ctx = useRestaurant();
  const [target, setTarget] = useState('');
  const [preview, setPreview] = useState<{ plan: RemovalPlan; digest: string } | null>(null);
  const [jobs, setJobs] = useState<RemovalJob[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  if (!ctx.data?.admin) return null;
  const current = jobs.find((job) => job.plan.restaurant_id === target);
  function remember(job: RemovalJob) {
    setJobs((items) => [
      job,
      ...items.filter((item) => item.plan.restaurant_id !== job.plan.restaurant_id),
    ]);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo consultar la eliminación.');
    } finally {
      setBusy(false);
    }
  }
  async function review() {
    setPreview(null);
    const result = await previewRestaurantRemoval({
      operation: 'removal_preview',
      payload: { restaurant_id: target },
    });
    if ('job' in result) remember(result.job);
    else setPreview(result);
  }
  async function start() {
    if (!preview || !acknowledged || confirmation !== preview.plan.slug || preview.plan.blocked)
      return;
    const result = await previewRestaurantRemoval({
      operation: 'removal_start',
      payload: {
        restaurant_id: preview.plan.restaurant_id,
        confirmation,
        digest: preview.digest,
      },
    });
    if ('job' in result) {
      remember(result.job);
      setPreview(null);
      setMessage('Restaurante suspendido. Podrás continuar tras el plazo de seguridad indicado.');
      await ctx.reload();
    }
  }
  async function resume() {
    const job = await resumeRestaurantRemoval(target);
    remember(job);
    if (job.stage === 'completed') await ctx.reload();
  }
  return (
    <section aria-labelledby="restaurant-removal-title">
      <h2 id="restaurant-removal-title">Eliminar un restaurante</h2>
      <p>La eliminación es irreversible. Revisa la propiedad de los recursos antes de confirmar.</p>
      <label htmlFor="removal-target">Restaurante que quieres eliminar</label>
      <select
        id="removal-target"
        value={target}
        disabled={busy}
        onChange={(event) => {
          setTarget(event.target.value);
          setPreview(null);
          setConfirmation('');
          setAcknowledged(false);
          setError('');
          setMessage('');
        }}
      >
        <option value="">Selecciona un restaurante</option>
        {ctx.data.restaurants.map((r) => (
          <option value={r.id} key={r.id}>
            {r.name} · {r.slug}
          </option>
        ))}
        {jobs
          .filter((job) => !ctx.data?.restaurants.some((r) => r.id === job.plan.restaurant_id))
          .map((job) => (
            <option value={job.plan.restaurant_id} key={job.plan.restaurant_id}>
              {job.plan.slug} · {stages[job.stage]}
            </option>
          ))}
      </select>
      <button type="button" disabled={!target || busy} onClick={() => void run(review)}>
        Revisar recursos
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const records = await listRestaurantRemovals();
            setJobs(records);
            setMessage(
              records.length
                ? 'Se han actualizado los estados de eliminación.'
                : 'No hay eliminaciones registradas.',
            );
          })
        }
      >
        Consultar eliminaciones recientes
      </button>
      <Feedback error={error} message={message} />
      {preview && !current && (
        <div>
          <Inventory plan={preview.plan} />
          {preview.plan.blocked ? (
            <p role="status">{blockedReasons[preview.plan.blocked]}</p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(start);
              }}
            >
              <fieldset disabled={busy}>
                <label>
                  Escribe <strong>{preview.plan.slug}</strong> para confirmar
                  <input
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="off"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(event) => setAcknowledged(event.target.checked)}
                  />
                  Entiendo que se eliminarán definitivamente los recursos de este resumen.
                </label>
                <button disabled={!acknowledged || confirmation !== preview.plan.slug}>
                  Confirmar y suspender restaurante
                </button>
              </fieldset>
            </form>
          )}
        </div>
      )}
      {current && (
        <div>
          <p role="status">
            {stages[current.stage]} · Intentos {current.attempts}
          </p>
          <Inventory plan={current.plan} />
          {current.error_code && <p role="alert">{errors[current.error_code]}</p>}
          {current.stage !== 'completed' && (
            <>
              <p>Disponible desde {new Date(current.available_at).toLocaleString('es-ES')}.</p>
              {current.busy && (
                <p>Hay un intento en curso. Consulta el estado antes de reanudar.</p>
              )}
              <button
                type="button"
                disabled={busy || current.error_code === 'ownership'}
                onClick={() => void run(resume)}
              >
                Continuar eliminación
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
