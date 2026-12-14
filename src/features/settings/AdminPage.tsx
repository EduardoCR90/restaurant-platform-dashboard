import { AccessDenied } from '../../components/AccessDenied';
import { StatusBanner } from '../../components/StatusBanner';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { adminRequest, modules, roles, type ModuleKey } from '../../../shared/access';
import type { RestaurantProvisioningJob } from '../../../shared/restaurant-provisioning';
import { removalClosed, type RemovalJob } from '../../../shared/restaurant-removal';
import { Feedback } from '../../components/Feedback';
import {
  adminOperation,
  listRestaurantRemovals,
  type Restaurant,
  type Workspace,
} from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { RestaurantProvisioningPanel } from './RestaurantProvisioningPanel';
import { RestaurantRemovalPanel } from './RestaurantRemovalPanel';
import { RestaurantRemovalHistory } from './RestaurantRemovalHistory';
import { RestaurantLanguages } from '../translations/RestaurantLanguages';
import { WebsiteVersions } from './WebsiteVersions';

const statusLabels = {
  active: 'Activo',
  pending: 'Pendiente de activación',
  suspended: 'Suspendido',
};
const statusHelp = {
  active: 'Los miembros autorizados pueden trabajar en los módulos concedidos y activos.',
  pending: 'Los clientes no pueden gestionar el contenido hasta que se active el restaurante.',
  suspended:
    'Se bloquea el acceso editorial. Suspender un restaurante no retira por sí solo la web ya publicada.',
};
const roleLabels = {
  restaurant_owner: 'Propietario',
  restaurant_manager: 'Responsable',
  restaurant_staff: 'Personal',
};
const statuses = Object.entries(statusLabels);

function Section({
  title,
  icon,
  description,
  attention,
  lazy = false,
  children,
}: {
  title: string;
  icon: string;
  description: string;
  attention?: boolean;
  lazy?: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState<boolean>();
  const [visited, setVisited] = useState(false);
  return (
    <details
      className="admin-section"
      open={opened ?? !!attention}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next !== (opened ?? !!attention)) setOpened(next);
        if (lazy && next) setVisited(true);
      }}
    >
      <summary>
        <span className="admin-icon" aria-hidden="true">
          {icon}
        </span>
        <span>
          <strong>{title}</strong>
          <small>{description}</small>
        </span>
        {attention && (
          <span className="admin-badge" data-tone="attention">
            Requiere atención
          </span>
        )}
        <span className="admin-chevron" aria-hidden="true">
          ⌄
        </span>
      </summary>
      <div className="admin-section-body">{(!lazy || visited) && children}</div>
    </details>
  );
}

type Field = { name: string; label: string; options?: [string, string][] };
function AdminForm({
  operation,
  title,
  action = 'Guardar',
  fixed = {},
  fields,
  reload,
}: {
  operation: string;
  title: string;
  action?: string;
  fixed?: Record<string, string>;
  fields: Field[];
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = { ...Object.fromEntries(new FormData(form)), ...fixed };
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await adminOperation(adminRequest.parse({ operation, payload }));
      form.reset();
      await reload();
      setMessage('Cambio guardado.');
    } catch (problem) {
      setError(
        problem instanceof Error && problem.name !== 'ZodError'
          ? problem.message
          : 'Revisa el formato de los campos.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="narrow-form admin-form" onSubmit={submit}>
      <h3>{title}</h3>
      <fieldset disabled={busy}>
        {fields.map((field) => (
          <label key={field.name}>
            {field.label}
            {field.options ? (
              <select name={field.name} required defaultValue="">
                <option value="">Selecciona</option>
                {field.options.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input name={field.name} required />
            )}
          </label>
        ))}
        <button className="primary">{action}</button>
      </fieldset>
      <Feedback error={error} message={message} activity={busy ? 'Guardando…' : undefined} />
    </form>
  );
}

function ModuleList({
  id,
  data,
  reload,
}: {
  id: string;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [working, setWorking] = useState<ModuleKey>();
  const [feedback, setFeedback] = useState<{ key: ModuleKey; error?: string; message?: string }>();
  async function change(key: ModuleKey, next: { granted: boolean } | { enabled: boolean }) {
    setWorking(key);
    setFeedback(undefined);
    try {
      await adminOperation({
        operation: 'granted' in next ? 'entitlement' : 'module_activation',
        payload: { restaurant_id: id, module_key: key, ...next },
      });
      setFeedback({ key, message: 'Cambio guardado.' });
    } catch (error) {
      setFeedback({
        key,
        error: error instanceof Error ? error.message : 'No se pudo guardar el módulo.',
      });
    } finally {
      await reload();
      setWorking(undefined);
    }
  }
  return (
    <ul className="admin-modules">
      {modules
        .filter((module) => module.implemented)
        .map((module) => {
          const granted = data.entitlements.some(
            (item) => item.restaurant_id === id && item.module_key === module.key && item.granted,
          );
          const enabled = data.modules.some(
            (item) => item.restaurant_id === id && item.module_key === module.key && item.enabled,
          );
          return (
            <li key={module.key}>
              <h3>{module.name}</h3>
              <p>{module.description}</p>
              <div className="admin-badges">
                <span className="admin-badge">Disponible</span>
                <span className="admin-badge" data-tone={granted ? 'success' : undefined}>
                  {granted ? 'Acceso concedido' : 'Sin acceso concedido'}
                </span>
                <span className="admin-badge" data-tone={enabled ? 'success' : undefined}>
                  {enabled ? 'Activado' : 'Desactivado'}
                </span>
              </div>
              <div className="button-row">
                {(!granted || !enabled) && (
                  <button
                    type="button"
                    disabled={!!working}
                    onClick={() => void change(module.key, { granted: !granted })}
                  >
                    {granted ? 'Retirar acceso' : 'Conceder acceso'}
                  </button>
                )}
                {granted && (
                  <button
                    type="button"
                    disabled={!!working}
                    onClick={() => void change(module.key, { enabled: !enabled })}
                  >
                    {enabled ? 'Desactivar módulo' : 'Activar módulo'}
                  </button>
                )}
              </div>
              {working === module.key && <StatusBanner tone="progress" title="Guardando…" busy />}
              {feedback?.key === module.key && (
                <Feedback error={feedback.error} message={feedback.message} />
              )}
            </li>
          );
        })}
    </ul>
  );
}

export function AdminPage({
  area = 'restaurants',
}: {
  area?: 'restaurants' | 'modules' | 'removals';
}) {
  const ctx = useRestaurant();
  const admin = ctx.data?.admin === true;
  const [selection, setSelection] = useState<string>();
  const [jobs, setJobs] = useState<RemovalJob[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [closureNotice, setClosureNotice] = useState('');
  const [provisioningJobs, setProvisioningJobs] = useState<RestaurantProvisioningJob[]>([]);
  const [jobsError, setJobsError] = useState('');
  const [verifying, setVerifying] = useState(true);
  useEffect(() => {
    if (!admin) return;
    let active = true;
    void listRestaurantRemovals()
      .then((items) => {
        if (active) setJobs(items);
      })
      .catch(() => {
        if (active) setJobsError('No se pudo consultar el estado de las eliminaciones.');
      })
      .finally(() => {
        if (active) setVerifying(false);
      });
    return () => {
      active = false;
    };
  }, [admin]);
  const runningRemoval = jobs.some((item) => item.busy);
  useEffect(() => {
    if (!admin || !runningRemoval) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      void listRestaurantRemovals()
        .then((items) => {
          if (active) setJobs(items);
        })
        .catch(() => {
          if (active) setJobsError('No se pudo actualizar el expediente. Usa Actualizar estado.');
        });
    }, 4000);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [admin, jobs, runningRemoval]);
  if (!admin || !ctx.data) return <AccessDenied />;
  if (area === 'removals')
    return (
      <section>
        <h1>Historial de eliminaciones</h1>
        <RestaurantRemovalHistory revision={historyVersion} />
      </section>
    );
  const selectedIsAvailable =
    selection === '' ||
    ctx.data.restaurants.some((item) => item.id === selection) ||
    jobs.some((item) => item.plan.restaurant_id === selection);
  const target =
    (selectedIsAvailable ? selection : undefined) ??
    jobs[0]?.plan.restaurant_id ??
    ctx.restaurant?.id ??
    '';
  const restaurant: Restaurant | undefined = ctx.data.restaurants.find(
    (item) => item.id === target,
  );
  const job = jobs.find((item) => item.plan.restaurant_id === target);
  const integration = ctx.data.integrations.find((item) => item.restaurant_id === target);
  const fixed = { restaurant_id: target };
  const provisioning = provisioningJobs.find((item) => item.restaurant_id === target);
  const provisioningAttention = provisioningJobs.some((item) =>
    ['running', 'awaiting', 'failed', 'manual_review'].includes(item.status),
  );
  function onJob(result: RemovalJob) {
    const id = result.plan.restaurant_id;
    const closed = removalClosed(result);
    setJobsError('');
    if (closed) {
      setSelection((selected) => (selected === id ? undefined : selected));
      setClosureNotice(`Restaurante eliminado correctamente. ${result.plan.name}`);
    } else {
      setSelection(id);
    }
    setJobs((items) => [
      ...(closed ? [] : [result]),
      ...items.filter((item) => item.plan.restaurant_id !== id),
    ]);
    if (result.stage === 'completed') setHistoryVersion((value) => value + 1);
  }
  return (
    <div className="admin-page">
      <h1>{area === 'modules' ? 'Gestión de módulos' : 'Restaurantes'}</h1>
      <div className="admin-selection">
        <label htmlFor="admin-restaurant">Restaurante</label>
        <select
          id="admin-restaurant"
          value={target}
          onChange={(event) => setSelection(event.target.value)}
          disabled={verifying}
        >
          <option value="">Selecciona un restaurante</option>
          {ctx.data.restaurants.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          {jobs
            .filter((item) => !ctx.data?.restaurants.some((r) => r.id === item.plan.restaurant_id))
            .map((item) => (
              <option key={item.plan.restaurant_id} value={item.plan.restaurant_id}>
                {item.plan.name} · Expediente de eliminación
              </option>
            ))}
        </select>
        {restaurant && (
          <p>
            <strong>{restaurant.name}</strong>{' '}
            <span
              className="admin-badge"
              data-tone={restaurant.status === 'active' ? 'success' : 'attention'}
            >
              {statusLabels[restaurant.status]}
            </span>
          </p>
        )}
        <Feedback error={jobsError} message={closureNotice} />
      </div>
      {area === 'modules' ? (
        <section>
          {restaurant && !job && !verifying && !jobsError ? (
            <>
              <h2>{restaurant.name}</h2>
              <ModuleList key={target} id={target} data={ctx.data} reload={ctx.reload} />
              <RestaurantLanguages key={'languages:' + target} id={target} />
            </>
          ) : (
            !verifying && <p>Selecciona un restaurante disponible para configurar sus módulos.</p>
          )}
        </section>
      ) : (
        <>
          <Section
            title="Altas de restaurantes"
            icon="＋"
            description="Crea un restaurante y sigue su aprovisionamiento."
            attention={provisioningAttention}
          >
            <RestaurantProvisioningPanel onJobs={setProvisioningJobs} />
            <AdminForm
              operation="restaurant"
              title="Crear solo la ficha interna"
              action="Crear ficha"
              reload={ctx.reload}
              fields={[
                { name: 'name', label: 'Nombre' },
                { name: 'slug', label: 'Identificador para la URL' },
                { name: 'status', label: 'Estado inicial', options: statuses },
              ]}
            />
          </Section>
          {restaurant && (
            <>
              <Section
                title="Configuración del restaurante"
                icon="◎"
                description="Abre su configuración y gestiona las asignaciones de usuarios."
              >
                {!job && !verifying && !jobsError ? (
                  <>
                    <p>
                      <Link
                        to={`/administration/settings?restaurante=${encodeURIComponent(target)}`}
                      >
                        Abrir configuración de {restaurant.name} ↗
                      </Link>
                    </p>
                    <p>
                      <Link to="/administration/users">Gestionar usuarios e invitaciones ↗</Link>
                    </p>
                    <AdminForm
                      key={target}
                      operation="membership"
                      title="Actualizar una asignación por identificador"
                      fixed={fixed}
                      reload={ctx.reload}
                      fields={[
                        { name: 'user_id', label: 'Identificador del usuario' },
                        {
                          name: 'role',
                          label: 'Rol',
                          options: roles.map((role) => [role, roleLabels[role]]),
                        },
                        {
                          name: 'status',
                          label: 'Acceso',
                          options: [
                            ['active', 'Activo'],
                            ['invited', 'Invitado'],
                            ['suspended', 'Suspendido'],
                          ],
                        },
                      ]}
                    />
                  </>
                ) : (
                  <p>
                    La configuración no está disponible mientras se verifica o ejecuta la
                    eliminación.
                  </p>
                )}
              </Section>
              <Section
                title="Estado del restaurante"
                icon="◉"
                description="Controla el acceso operativo, con independencia del estado de la web."
              >
                <dl className="admin-inventory">
                  {Object.entries(statusHelp).map(([status, text]) => (
                    <div key={status}>
                      <dt>{statusLabels[status as Restaurant['status']]}</dt>
                      <dd>{text}</dd>
                    </div>
                  ))}
                </dl>
                {job ? (
                  <StatusBanner
                    tone="pending"
                    title="Restaurante en eliminación. Su estado no se puede cambiar."
                  />
                ) : (
                  !verifying &&
                  !jobsError && (
                    <AdminForm
                      key={target}
                      operation="restaurant_status"
                      title="Cambiar estado operativo"
                      fixed={fixed}
                      reload={ctx.reload}
                      fields={[
                        {
                          name: 'status',
                          label: 'Nuevo estado',
                          options: statuses.filter(([status]) => status !== restaurant.status),
                        },
                      ]}
                    />
                  )
                )}
              </Section>
              <Section
                title="Dominio y publicación"
                icon="◇"
                description="Consulta el dominio, el último despliegue y la versión de la web."
              >
                <WebsiteVersions
                  key={target}
                  target={target}
                  readOnly={!!job || verifying || !!jobsError}
                />
              </Section>
              <Section
                title="Información técnica"
                icon="⌘"
                description="Consulta los identificadores y la integración editorial."
              >
                <dl className="admin-inventory">
                  <div>
                    <dt>Identificador del restaurante</dt>
                    <dd>{target}</dd>
                  </div>
                  <div>
                    <dt>Slug</dt>
                    <dd>{restaurant.slug}</dd>
                  </div>
                  <div>
                    <dt>Proyecto Sanity</dt>
                    <dd>{integration?.external_project_id ?? 'Sin integración'}</dd>
                  </div>
                  <div>
                    <dt>Dataset</dt>
                    <dd>{integration?.external_dataset ?? 'Sin integración'}</dd>
                  </div>
                  <div>
                    <dt>Repositorio</dt>
                    <dd>
                      {job?.plan.repository ??
                        provisioning?.repository ??
                        'Sin repositorio en el historial de altas recientes'}
                    </dd>
                  </div>
                </dl>
                {!job && !verifying && !jobsError && (
                  <AdminForm
                    key={target}
                    operation="integration"
                    title="Vincular la integración editorial"
                    fixed={fixed}
                    reload={ctx.reload}
                    fields={[
                      { name: 'project_id', label: 'Proyecto Sanity' },
                      { name: 'dataset', label: 'Dataset' },
                    ]}
                  />
                )}
              </Section>
            </>
          )}
          <Section
            title="Usuarios de plataforma"
            icon="♙"
            description="Consulta el directorio y controla el acceso global de una cuenta."
          >
            <p>
              <Link to="/administration/users">Abrir Usuarios e invitaciones ↗</Link>
            </p>
            <AdminForm
              operation="user_status"
              title="Cambiar el estado de una cuenta"
              fixed={{}}
              reload={ctx.reload}
              fields={[
                { name: 'user_id', label: 'Identificador del usuario' },
                {
                  name: 'status',
                  label: 'Estado de la cuenta',
                  options: [
                    ['active', 'Activo'],
                    ['suspended', 'Suspendido'],
                  ],
                },
              ]}
            />
          </Section>
          {target && (
            <Section
              key={target}
              title="Eliminar restaurante"
              icon="−"
              description="Revisa los recursos y sigue la eliminación por etapas."
              attention={!!job && !removalClosed(job)}
            >
              <RestaurantRemovalPanel key={target} target={target} current={job} onJob={onJob} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}
