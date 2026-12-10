import { StatusBanner } from '../../components/StatusBanner';
import { useEffect, useState } from 'react';
import { Feedback } from '../../components/Feedback';
import {
  confirmRestaurantRemovalDns,
  previewRestaurantRemoval,
  resumeRestaurantRemoval,
} from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import {
  removalDnsPending,
  type RemovalError,
  type RemovalJob,
  type RemovalPlan,
} from '../../../shared/restaurant-removal';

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
  sanity: 'Eliminar proyecto Sanity manualmente',
  database: 'Datos en Supabase pendientes',
  completed: 'Eliminación técnica completada',
};

export function RemovalInventory({ plan }: { plan: RemovalPlan }) {
  return (
    <dl className="admin-inventory">
      <div>
        <dt>Restaurante</dt>
        <dd>
          {plan.name} · {plan.slug}
        </dd>
      </div>
      <div>
        <dt>GitHub y Pages</dt>
        <dd>{plan.repository ?? 'Sin repositorio asociado'}</dd>
      </div>
      <div>
        <dt>Sanity</dt>
        <dd>
          {plan.project_id
            ? `${plan.project_id} · dataset ${plan.dataset} y credenciales del proyecto`
            : 'Sin proyecto asociado'}
        </dd>
      </div>
      <div>
        <dt>Supabase</dt>
        <dd>
          {plan.memberships} membresías, {plan.invitations} invitaciones, credenciales y registros
          del restaurante. Se conservan las cuentas y la auditoría.
        </dd>
      </div>
      {plan.domain && (
        <div>
          <dt>Dominio</dt>
          <dd>{plan.domain}</dd>
        </div>
      )}
    </dl>
  );
}

function removalError(job: RemovalJob) {
  const { stage, error_code: code, plan } = job;
  if (!code) return '';
  const provider = stage === 'github' ? 'GitHub' : stage === 'sanity' ? 'Sanity' : 'Supabase';
  const resource =
    stage === 'github' ? plan.repository : stage === 'sanity' ? plan.project_id : plan.slug;
  if (code === 'permissions' && stage === 'sanity')
    return `Sanity no autorizó verificar la baja del proyecto ${resource}. Revisa con el administrador de la organización que SANITY_PROVISIONER_TOKEN sea válido para ese proyecto y tenga permiso de lectura del proyecto y su organización. Después, continúa desde este paso.`;
  if (code === 'permissions' && stage === 'github')
    return `GitHub no autorizó la comprobación o el borrado de ${resource}. Revisa que GITHUB_PROVISIONER_TOKEN tenga administración de escritura; un PAT clásico requiere delete_repo. Después, continúa desde este paso.`;
  return `${provider} · ${resource ?? plan.slug}. ${errors[code]}`;
}

function Timeline({ job, remaining }: { job: RemovalJob; remaining: number }) {
  const index = ['github', 'sanity', 'database', 'completed'].indexOf(job.stage);
  const external = (step: number, exists: boolean) => {
    if (!exists) return 'No aplica';
    if (step < index) return 'Completado';
    if (step > index || remaining > 0) return 'Pendiente';
    if (job.error_code === 'ownership' || job.error_code === 'unverified')
      return 'Requiere intervención manual';
    if (job.error_code) return 'Error';
    if (step === 1 && !job.busy) return 'Requiere intervención manual';
    return job.busy ? 'En curso' : 'Pendiente';
  };
  const time = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  const steps = [
    {
      label: 'Verificación de recursos y permisos',
      status: 'Completado',
      detail: 'El servidor verificó el inventario antes de suspender el restaurante.',
    },
    { label: 'Suspensión del restaurante', status: 'Completado' },
    {
      label: 'Periodo de seguridad',
      status: remaining > 0 ? 'En curso' : 'Completado',
      detail:
        remaining > 0
          ? 'Tiempo para que finalicen las peticiones que ya estaban en curso.'
          : undefined,
    },
    {
      label: 'Repositorio GitHub y GitHub Pages',
      status: external(0, !!job.plan.repository),
      detail: job.plan.repository,
    },
    {
      label: 'Proyecto Sanity',
      status: external(1, !!job.plan.project_id),
      detail: job.plan.project_id,
    },
    { label: 'Limpieza de Supabase', status: external(2, true) },
    {
      label: 'DNS del dominio',
      status: !job.plan.domain
        ? 'No aplica'
        : job.dns_confirmed_at
          ? 'Completado'
          : index === 3
            ? 'Requiere intervención manual'
            : 'Pendiente',
      detail: removalDnsPending(job)
        ? `Retira en tu proveedor DNS el registro que apunta a GitHub Pages para ${job.plan.domain}.`
        : job.plan.domain,
    },
  ];
  return (
    <ol className="removal-timeline">
      {steps.map((step, i) => (
        <li key={step.label}>
          <span className="timeline-number" aria-hidden="true">
            {i + 1}
          </span>
          <div>
            <strong>{step.label}</strong>
            {step.detail && <p>{step.detail}</p>}
          </div>
          <span
            className="admin-badge"
            data-tone={
              step.status === 'Completado'
                ? 'success'
                : ['Error', 'En curso', 'Requiere intervención manual'].includes(step.status)
                  ? 'attention'
                  : undefined
            }
          >
            {step.status}
            {i === 2 && remaining > 0 && (
              <>
                {' '}
                ·{' '}
                <span role="timer" aria-label="Tiempo de espera restante">
                  {time}
                </span>
              </>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function RestaurantRemovalPanel({
  target,
  current,
  onJob,
}: {
  target: string;
  current?: RemovalJob;
  onJob: (value: RemovalJob) => void;
}) {
  const ctx = useRestaurant();
  const [preview, setPreview] = useState<{ plan: RemovalPlan; digest: string } | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const available = current ? new Date(current.available_at).getTime() : 0;
  const remaining =
    current?.attempts === 0 ? Math.max(0, Math.ceil((available - clock) / 1000)) : 0;
  const [resuming, setResuming] = useState(false);
  useEffect(() => {
    if (available <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= available) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [available]);
  if (!ctx.data?.admin) return null;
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
    if ('job' in result) onJob(result.job);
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
      onJob(result.job);
      setPreview(null);
      setMessage('Restaurante suspendido. Podrás continuar tras el plazo de seguridad indicado.');
      await ctx.reload();
    }
  }
  async function resume() {
    setResuming(true);
    try {
      const job = await resumeRestaurantRemoval(target, current?.stage === 'sanity');
      onJob(job);
      if (job.stage === 'completed') await ctx.reload();
    } finally {
      setResuming(false);
    }
  }
  return (
    <section aria-label="Eliminar un restaurante">
      {!current && (
        <p>
          La eliminación es irreversible. Revisa la propiedad de los recursos antes de confirmar.
        </p>
      )}
      <div className="button-row">
        {!current && (
          <button type="button" disabled={busy} onClick={() => void run(review)}>
            Revisar recursos
          </button>
        )}
        {current && current.stage !== 'completed' && (
          <button type="button" disabled={busy} onClick={() => void run(review)}>
            Actualizar estado
          </button>
        )}
      </div>
      <Feedback error={error} message={message} />
      {preview && !current && (
        <div>
          <RemovalInventory plan={preview.plan} />
          {preview.plan.blocked ? (
            <StatusBanner tone="pending" title={blockedReasons[preview.plan.blocked]} />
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
        <div className="removal-job">
          <StatusBanner
            tone={
              current.stage === 'completed' && !removalDnsPending(current) ? 'success' : 'pending'
            }
            title={stages[current.stage]}
            date={current.updated_at}
          />
          <p>Intentos registrados: {current.attempts}</p>
          {current.stage !== 'completed' &&
            current.plan.repository &&
            current.stage !== 'github' && (
              <p className="removal-notice">
                Eliminación parcial. El repositorio y GitHub Pages ya se eliminaron. El restaurante
                sigue suspendido.
              </p>
            )}
          <Timeline job={current} remaining={remaining} />
          {resuming && (
            <StatusBanner
              tone="progress"
              busy
              title={
                current.stage === 'sanity'
                  ? 'Verificando organización, proyecto y dataset en Sanity…'
                  : 'Solicitando la continuación al servidor…'
              }
            />
          )}
          {current.stage === 'sanity' && current.plan.project_id && (
            <div className="removal-notice">
              <strong>
                {current.plan.name} · Proyecto {current.plan.project_id}
              </strong>
              <p>
                En Sanity Manage, abre Configuración → Zona de peligro y elimina el proyecto
                completo. Luego verifica la baja aquí para limpiar los registros del restaurante.
              </p>
              <a
                href={`https://www.sanity.io/manage/project/${current.plan.project_id}`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir proyecto en Sanity Manage ↗
              </a>
            </div>
          )}
          {current.error_code && !error && (
            <StatusBanner tone="error" title={removalError(current)} date={current.updated_at} />
          )}
          {removalDnsPending(current) && (
            <div className="removal-inventory">
              <p>
                Confirma que ya no hay registros para este dominio. Si nunca los configuraste,
                también puedes cerrar este paso.
              </p>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => onJob(await confirmRestaurantRemovalDns(target)))
                }
              >
                Confirmar retirada de DNS
              </button>
            </div>
          )}
          {current.stage !== 'completed' && (
            <>
              {current.busy && (
                <p>Hay un intento en curso. Actualiza el estado antes de reanudar.</p>
              )}
              {(current.error_code === 'ownership' ||
                (current.error_code === 'unverified' && current.stage !== 'sanity')) && (
                <p>
                  Verifica la identidad y el estado del recurso en la consola del proveedor antes de
                  volver a actuar.
                </p>
              )}
              <button
                type="button"
                className="primary"
                disabled={
                  busy ||
                  current.busy ||
                  remaining > 0 ||
                  current.error_code === 'ownership' ||
                  (current.error_code === 'unverified' && current.stage !== 'sanity')
                }
                onClick={() => void run(resume)}
              >
                {current.stage === 'sanity'
                  ? 'Verificar eliminación y continuar'
                  : 'Continuar eliminación'}
              </button>
            </>
          )}
          <details className="removal-inventory">
            <summary>Ver inventario del expediente</summary>
            <RemovalInventory plan={current.plan} />
          </details>
        </div>
      )}
    </section>
  );
}
