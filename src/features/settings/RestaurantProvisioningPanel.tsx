import { StatusBanner } from '../../components/StatusBanner';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ActionFeedback } from '../../components/ActionFeedback';
import { Feedback, Loading } from '../../components/Feedback';
import {
  loadTemplateCatalog,
  loadProvisioningProgress,
  provisionRestaurant,
  verifyProvisioningDomain,
  checkProvisioningConflicts,
  type ApiError,
} from '../../services/platform';
import {
  restaurantProvisioningRequest,
  type RestaurantProvisioningJob,
  type ProvisioningProgress,
} from '../../../shared/restaurant-provisioning';
import { moduleNames, type TemplateRelease } from '../../../shared/platform-contract';
import { modules as moduleCatalog } from '../../../shared/access';
import { presetNames, paletteSchema, type PaletteOverrides } from '../../../shared/visual';
import { latestStableTemplate, supportsSemanticPalette } from '../../../shared/stable-template';
import { PaletteEditor } from '../content/PaletteEditor';
import { useRestaurant } from '../restaurants/RestaurantProvider';

const stageLabels = {
  sanity: 'Base editorial Sanity',
  astro: 'Repositorio, build y GitHub Pages',
  client_invitation: 'Invitación y permisos del cliente',
  completed: 'Alta completada',
} as const;
const statusLabels = {
  running: 'En curso',
  awaiting: 'Esperando una operación externa',
  succeeded: 'Completado',
  failed: 'Interrumpido',
  manual_review: 'Revisión manual necesaria',
} as const;

const errorDetails: Record<string, string> = {
  seed_failed:
    'No se pudo preparar el contenido inicial. El reintento conserva el contenido existente.',
  connection: 'El proveedor no respondió a tiempo o limitó las solicitudes.',
  dispatch: 'GitHub no confirmó el workflow de inicialización.',
  credentials: 'El proveedor rechazó la credencial del servidor.',
  permissions: 'La credencial del servidor no tiene el permiso necesario.',
  billing_or_quota: 'El proveedor rechazó la operación por el plan o la cuota.',
  template_mismatch: 'El repositorio no coincide con la versión aprobada del template.',
  repository_conflict: 'El repositorio existente no pudo verificarse para este restaurante.',
  provider_conflict: 'El recurso del proveedor no coincide con los datos del alta.',
  credential_ambiguous:
    'Sanity pudo emitir el token. Revisa el token existente antes de continuar.',
  credential_storage: 'Sanity emitió el token, pero no se pudo confirmar su almacenamiento.',
  provider_response: 'No se pudo verificar el resultado del proveedor.',
  database: 'No se pudo confirmar el último checkpoint en Supabase.',
  configuration: 'Falta una configuración requerida del servidor.',
  invitation: 'No se pudo confirmar la cuenta o invitación del cliente.',
  pages: 'No se pudo confirmar la configuración de GitHub Pages.',
  manifest: 'La evidencia del build no coincide con esta solicitud.',
};

const checkpoints: Record<string, string> = {
  ...stageLabels,
  queued: 'Solicitud en cola',
  'sanity:completed': 'Base editorial preparada',
  project_creating: 'Creando proyecto Sanity',
  awaiting_sanity_admin: 'Falta asignar el administrador en Sanity',
  admin_verified: 'Administrador de Sanity verificado',
  project_ready: 'Proyecto Sanity disponible',
  dataset_ready: 'Dataset disponible',
  credential_pending: 'Preparando el acceso editorial',
  repository_created: 'Repositorio creado o recuperado',
  initialization_dispatched: 'Inicialización enviada a GitHub',
  source_ready: 'Código fuente verificado',
  'astro:completed': 'Web publicada en GitHub Pages',
  seed_content: 'Preparando el contenido de ejemplo',
  seed_created: 'Contenido inicial editable preparado',
  seed_preserved: 'Contenido editorial existente conservado',
  domain_verified: 'Dominio personalizado confirmado',
};

const domainLabels = {
  configuration: 'Dominio pendiente de configuración en GitHub Pages',
  dns: 'DNS pendiente de propagación',
  activation: 'Dominio en proceso de activación',
  certificate: 'Certificado HTTPS pendiente',
  redirect: 'Redirección HTTPS pendiente',
  verified: 'Web publicada y verificada',
  unavailable: 'No se pudo consultar GitHub Pages. Vuelve a verificar.',
};

export function RestaurantProvisioningPanel({
  onJobs,
}: { onJobs?: (jobs: RestaurantProvisioningJob[]) => void } = {}) {
  const workspace = useRestaurant();
  const [releases, setReleases] = useState<TemplateRelease[]>([]);
  const [jobs, setJobs] = useState<RestaurantProvisioningJob[]>([]);
  const [domainReading, setDomainReading] = useState<{
    id: string;
    result: Awaited<ReturnType<typeof verifyProvisioningDomain>>;
  } | null>(null);
  const [checkingDomain, setCheckingDomain] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const [preflightError, setPreflightError] = useState('');
  const [selected, setSelected] = useState<string | null>(() => {
    try {
      return localStorage.getItem('platform-selected-provisioning');
    } catch {
      return null;
    }
  });
  const [progress, setProgress] = useState<ProvisioningProgress | null>(null);
  const [progressError, setProgressError] = useState(false);
  const [progressRevision, setProgressRevision] = useState(0);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'restaurant_owner' | 'restaurant_manager'>('restaurant_owner');
  const stable = latestStableTemplate(releases);
  const [colors, setColors] = useState<PaletteOverrides>({});
  const [preset, setPreset] = useState<(typeof presetNames)[number]>('elegant');
  const [enabledModules, setEnabledModules] = useState<string[]>(['content_management']);
  const [domain, setDomain] = useState('');
  const [domainMode, setDomainMode] = useState<'apex' | 'subdomain'>('subdomain');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const current = useMemo(
    () => jobs.find((job) => job.request_id === selected) || null,
    [jobs, selected],
  );

  useEffect(() => {
    onJobs?.(jobs);
  }, [jobs, onJobs]);

  const replaceJob = useCallback((job: RestaurantProvisioningJob) => {
    setJobs((items) => [job, ...items.filter((item) => item.request_id !== job.request_id)]);
    setSelected(job.request_id);
  }, []);

  const refreshList = useCallback(async () => {
    const result = await provisionRestaurant({ operation: 'list', payload: { limit: 20 } });
    if (!Array.isArray(result)) throw new Error('Respuesta de altas inválida');
    setJobs(result);
    setSelected((value) =>
      result.some((job) => job.request_id === value) ? value : (result[0]?.request_id ?? null),
    );
  }, []);

  useEffect(() => {
    void Promise.all([loadTemplateCatalog(), refreshList()])
      .then(([catalog]) => {
        setReleases(catalog);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : 'No se pudo cargar el aprovisionador'),
      )
      .finally(() => setLoading(false));
  }, [refreshList]);

  const run = useCallback(
    async (operation: 'status' | 'retry' | 'verify_sanity_admin', requestId: string) => {
      setBusy(true);
      setError('');
      try {
        const result = await provisionRestaurant({ operation, payload: { request_id: requestId } });
        if (Array.isArray(result)) throw new Error('Respuesta de alta inválida');
        setJobs((items) =>
          items.map((job) => (job.request_id === result.request_id ? result : job)),
        );
        setProgressRevision((value) => value + 1);
        if (result.status === 'succeeded') await workspace.reload();
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : 'No se pudo actualizar el estado del alta',
        );
      } finally {
        setBusy(false);
      }
    },
    [workspace],
  );

  const currentId = current?.request_id;
  const needsAutomaticContinuation =
    !!current &&
    (current.status === 'running' || current.status === 'awaiting') &&
    current.sanity?.stage !== 'awaiting_sanity_admin';
  useEffect(() => {
    if (!currentId || !needsAutomaticContinuation || busy) return;
    const timer = window.setTimeout(() => void run('status', currentId), 8_000);
    return () => window.clearTimeout(timer);
  }, [busy, currentId, needsAutomaticContinuation, run]);

  useEffect(() => {
    if (!currentId) return;
    try {
      localStorage.setItem('platform-selected-provisioning', currentId);
    } catch {
      /* Optional preference */
    }
    let stopped = false;
    let timer: number | undefined;
    async function read() {
      if (document.visibilityState === 'hidden') {
        timer = window.setTimeout(() => void read(), 12_000);
        return;
      }
      try {
        const result = await loadProvisioningProgress(currentId!);
        if (stopped) return;
        setProgress(result);
        setProgressError(false);
        setJobs((items) =>
          items.map((job) =>
            job.request_id === currentId &&
            Date.parse(result.job.updated_at) >= Date.parse(job.updated_at)
              ? result.job
              : job,
          ),
        );
        if (
          ['running', 'awaiting'].includes(result.job.status) ||
          result.job.dns?.status === 'dns_pending'
        )
          timer = window.setTimeout(() => void read(), 8_000);
      } catch {
        if (stopped) return;
        setProgressError(true);
        timer = window.setTimeout(() => void read(), 20_000);
      }
    }
    void read();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [currentId, progressRevision]);

  const currentDomainId = current?.dns ? current.request_id : null;
  const persistedDomainStatus = current?.dns?.status;
  const readiness = domainReading?.id === currentId ? domainReading?.result : null;
  const checkDomain = useCallback(async (id: string) => {
    setCheckingDomain(true);
    try {
      setDomainReading({ id, result: await verifyProvisioningDomain(id) });
    } catch {
      setDomainReading({ id, result: { phase: 'unavailable', https: null } });
    } finally {
      setCheckingDomain(false);
    }
  }, []);
  useEffect(() => {
    if (currentDomainId) void checkDomain(currentDomainId);
  }, [currentDomainId, persistedDomainStatus, checkDomain]);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage('Valor copiado.');
    } catch {
      setCopyMessage('Selecciona el valor y cópialo desde la tabla.');
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setPreflightError('');
    try {
      if (!stable) throw new Error('El catálogo no contiene una versión estable del template.');
      const palette = paletteSchema.safeParse(
        supportsSemanticPalette(stable.version) ? colors : {},
      );
      if (!palette.success)
        throw new Error('Completa los colores hexadecimales o vuelve a su valor predeterminado.');
      const request = restaurantProvisioningRequest.parse({
        operation: 'start',
        payload: {
          request_id: crypto.randomUUID(),
          name,
          slug,
          client_email: email,
          client_role: role,
          // Older dashboard deployments sent this field. The Edge now chooses
          // from the live catalog and records the result on the first request.
          template: { template_key: stable.template_key, version: stable.version },
          visual: { preset, ...(Object.keys(palette.data).length ? { colors: palette.data } : {}) },
          modules: moduleNames
            .filter((key) => key !== 'analytics')
            .map((key) => ({
              key,
              granted: enabledModules.includes(key),
              enabled: enabledModules.includes(key),
            })),
          ...(domain ? { domain: { hostname: domain.toLowerCase(), mode: domainMode } } : {}),
        },
      });
      if (request.operation !== 'start') return;
      const conflicts = await checkProvisioningConflicts(
        request.payload.slug,
        request.payload.domain?.hostname,
      );
      if (Object.keys(palette.data).length && !conflicts.semanticPalette)
        throw new Error(
          'La personalización estará disponible cuando termine la actualización del servidor.',
        );
      if (conflicts.slugTaken || conflicts.domainTaken) {
        setPreflightError(
          [
            conflicts.slugTaken ? 'Ese slug ya está reservado por otro restaurante o alta.' : '',
            conflicts.domainTaken ? 'Ese dominio ya está asociado a otro restaurante o alta.' : '',
          ]
            .filter(Boolean)
            .join(' '),
        );
        return;
      }
      const result = await provisionRestaurant(request);
      if (Array.isArray(result)) throw new Error('Respuesta de alta inválida');
      replaceJob(result);
    } catch (caught) {
      const api = caught as ApiError;
      setPreflightError(api instanceof Error ? api.message : 'No se pudo iniciar el alta');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading />;
  return (
    <section className="provisioning" aria-labelledby="restaurant-provisioning-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Alta integral · Solo Super Admin</p>
          <h2 id="restaurant-provisioning-title">Crear un restaurante</h2>
        </div>
        <p>
          Crea el espacio editorial, una web provisional y el acceso del cliente. Tendrás que
          asignar el administrador de Sanity. Si eliges dominio propio, te indicaremos los pasos de
          DNS, GitHub Pages y HTTPS.
        </p>
      </div>
      <form className="provisioning-form" onSubmit={submit}>
        <fieldset>
          <legend>Datos obligatorios del restaurante</legend>
          <label>
            Nombre
            <input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Slug interno
            <input
              required
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Acceso del cliente</legend>
          <label>
            Email del cliente
            <input
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Permiso editorial
            <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="restaurant_owner">Propietario</option>
              <option value="restaurant_manager">Manager</option>
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Web y diseño</legend>
          <label>
            Dirección visual
            <select
              value={preset}
              onChange={(event) => setPreset(event.target.value as typeof preset)}
            >
              <option value="elegant">Elegant</option>
              <option value="modern">Modern</option>
              <option value="casual">Casual</option>
            </select>
          </label>
          <figure className="preset-preview">
            <img
              src={`/component-library/preset-${preset}.webp`}
              alt={`Ejemplo del diseño ${preset}`}
              width="440"
              height="250"
            />
            <figcaption>
              Vista previa del diseño. El cliente añadirá su propio contenido.
            </figcaption>
          </figure>
          {stable && supportsSemanticPalette(stable.version) && (
            <PaletteEditor theme={{ preset }} value={colors} onChange={setColors} />
          )}
          <div className="field-group">
            <span>Módulos</span>
            {moduleCatalog
              .filter((module) => module.key !== 'blog')
              .map((module) => (
                <label className="check-row" key={module.key}>
                  <input
                    type="checkbox"
                    checked={enabledModules.includes(module.key)}
                    disabled={module.key === 'content_management'}
                    onChange={(event) =>
                      setEnabledModules((items) =>
                        event.target.checked
                          ? [...items, module.key]
                          : items.filter((key) => key !== module.key),
                      )
                    }
                  />
                  {module.name}
                </label>
              ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Dominio opcional</legend>
          <label>
            Dominio solicitado
            <input
              value={domain}
              placeholder="www.ejemplo.com"
              onChange={(event) => setDomain(event.target.value)}
            />
          </label>
          <label>
            Tipo de registro
            <select
              value={domainMode}
              disabled={!domain}
              onChange={(event) => setDomainMode(event.target.value as typeof domainMode)}
            >
              <option value="subdomain">Subdominio / www</option>
              <option value="apex">Dominio raíz</option>
            </select>
          </label>
          <p className="muted">
            URL prevista:{' '}
            {domain.trim()
              ? `https://${domain.trim().toLowerCase()}/`
              : slug
                ? `GitHub Pages · /${slug}-restaurant/`
                : 'GitHub Pages (provisional)'}
            . Puedes empezar con la provisional.
          </p>
        </fieldset>
        <button className="primary" disabled={busy || !stable}>
          Preparar restaurante completo
        </button>
        <ActionFeedback
          activity={busy && !currentId ? 'Comprobando disponibilidad y preparando el alta…' : ''}
          error={preflightError}
          message=""
        />
      </form>
      <Feedback error={error} />
      {!stable && !error && (
        <StatusBanner
          tone="pending"
          title="El catálogo no contiene una versión estable del template."
        />
      )}

      {jobs.length > 0 && (
        <div className="provisioning-tracker">
          <div className="provisioning-jobs" aria-label="Altas recientes">
            {jobs.map((job) => (
              <button
                type="button"
                className={job.request_id === selected ? 'active' : ''}
                key={job.request_id}
                onClick={() => setSelected(job.request_id)}
              >
                <strong>{job.name}</strong>
                <span>{statusLabels[job.status]}</span>
              </button>
            ))}
          </div>
          {current && (
            <article className="status-panel">
              <h3>{current.name}</h3>
              <StatusBanner
                tone={
                  current.status === 'succeeded'
                    ? 'success'
                    : current.status === 'failed'
                      ? 'error'
                      : current.status === 'manual_review' || current.status === 'awaiting'
                        ? 'pending'
                        : 'progress'
                }
                title={statusLabels[current.status]}
                description={`${stageLabels[current.stage]} · intento ${current.attempt_count}`}
                date={current.updated_at}
                busy={busy && current.status === 'running'}
              />
              <ol className="stage-list" aria-label="Etapas del alta">
                {Object.entries(stageLabels)
                  .slice(0, 3)
                  .map(([stage, label], index) => {
                    const currentIndex = Object.keys(stageLabels).indexOf(current.stage);
                    return (
                      <li key={stage} className={index === currentIndex ? 'current' : undefined}>
                        {label} ·{' '}
                        {index < currentIndex
                          ? 'Completado'
                          : index === currentIndex
                            ? 'Paso actual'
                            : 'Pendiente'}
                      </li>
                    );
                  })}
              </ol>
              {progress?.analyticsState && (
                <StatusBanner
                  tone={
                    progress.analyticsState === 'ready'
                      ? 'success'
                      : ['review', 'temporary_error'].includes(progress.analyticsState)
                        ? 'pending'
                        : 'progress'
                  }
                  title="Analítica web"
                  description={
                    progress.analyticsState === 'ready'
                      ? 'La medición está preparada para los visitantes que acepten cookies.'
                      : ['review', 'temporary_error'].includes(progress.analyticsState)
                        ? 'Requiere revisión. Puedes reanudarla desde Vista general.'
                        : 'La integración se completa en segundo plano después de publicar la web.'
                  }
                />
              )}
              <section className="provisioning-console" aria-label="Actividad del alta">
                <h4>Actividad del alta</h4>
                {progressError && (
                  <StatusBanner
                    tone="error"
                    title="No se pudo actualizar la actividad. Se conserva el último estado recibido."
                  />
                )}
                {progress?.job.request_id === current.request_id ? (
                  progress.events.length > 0 ? (
                    <ol className="stage-list" aria-label="Últimos eventos">
                      {progress.events.map((event, index) => (
                        <li key={`${event.occurred_at}-${event.source}-${index}`}>
                          <time dateTime={event.occurred_at}>
                            {new Date(event.occurred_at).toLocaleString('es-ES')}
                          </time>
                          <strong>
                            {checkpoints[`${event.source}:${event.stage}`] ??
                              checkpoints[event.stage] ??
                              event.stage}
                          </strong>
                          <span>
                            {statusLabels[event.status as keyof typeof statusLabels] ??
                              event.status}{' '}
                            · intento {event.attempt}
                          </span>
                          {event.error_code && (
                            <span>
                              {errorDetails[event.error_code] ??
                                'Revisa esta etapa antes de continuar.'}
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>Aún no hay eventos registrados para esta alta.</p>
                  )
                ) : (
                  !progressError && <p>Cargando actividad…</p>
                )}
              </section>
              {current.error_code &&
                (() => {
                  const child =
                    current.error_code === 'sanity'
                      ? current.sanity
                      : current.error_code === 'astro'
                        ? current.astro
                        : null;
                  const code = child?.error_code ?? current.error_code;
                  return (
                    <div>
                      <p>{errorDetails[code] ?? 'No se pudo completar esta etapa del alta.'}</p>
                      <p>
                        <small>
                          {code}
                          {child && ` · ${child.stage}`} · Solicitud {current.request_id}
                        </small>
                      </p>
                      {current.status === 'manual_review' && (
                        <p>Verifica el recurso existente antes de volver a ejecutar esta etapa.</p>
                      )}
                    </div>
                  );
                })()}
              {current.sanity?.stage === 'awaiting_sanity_admin' && current.sanity.project_id && (
                <StatusBanner
                  tone="pending"
                  title="Acción manual pendiente"
                  description={
                    <div className="manual-checkpoint">
                      <h4>Asignar administrador en Sanity</h4>
                      <p>
                        El proyecto de Sanity se ha creado correctamente. Accede a Sanity y asigna
                        tu usuario con el rol Administrator. Cuando hayas terminado, pulsa Verificar
                        y continuar.
                      </p>
                      <dl>
                        <div>
                          <dt>Proyecto</dt>
                          <dd>{current.sanity.name}</dd>
                        </div>
                        <div>
                          <dt>Project ID</dt>
                          <dd>{current.sanity.project_id}</dd>
                        </div>
                      </dl>
                      {current.sanity.manage_url && (
                        <a href={current.sanity.manage_url} target="_blank" rel="noreferrer">
                          Abrir proyecto en Sanity Manage
                        </a>
                      )}
                    </div>
                  }
                />
              )}
              {current.status === 'succeeded' && (
                <StatusBanner
                  tone={current.dns && current.dns.status !== 'verified' ? 'pending' : 'success'}
                  title={
                    current.dns?.status === 'verified'
                      ? 'Restaurante activo y web publicada en el dominio personalizado.'
                      : current.dns
                        ? 'Restaurante activo. Falta confirmar el dominio personalizado.'
                        : 'Restaurante activo y web publicada.'
                  }
                />
              )}
              {current.status === 'succeeded' && (
                <div className="provisioning-summary">
                  <strong>Restaurante creado</strong>
                  <p>
                    Diseño: {current.visual.preset ?? 'elegant'}.{' '}
                    {progress?.job.request_id === current.request_id &&
                    progress.invitationStatus === 'sent'
                      ? 'Invitación enviada o acceso asignado.'
                      : progress?.invitationStatus === 'failed'
                        ? 'No se pudo enviar la invitación.'
                        : current.invitation_id
                          ? 'Invitación registrada. Comprueba el acceso del cliente.'
                          : 'Comprueba el acceso del cliente.'}
                  </p>
                  <p>
                    {current.dns
                      ? current.dns.status === 'verified'
                        ? 'Dominio personalizado confirmado.'
                        : 'Web provisional publicada.'
                      : 'Web provisional publicada. Puedes utilizarla como URL pública.'}
                  </p>
                  <p>
                    Siguiente paso: configura la información, las páginas, la carta, las imágenes y
                    los textos legales. Confirma que el cliente pueda entrar.
                  </p>
                </div>
              )}
              {current.dns && (
                <div className="domain-check">
                  <StatusBanner
                    tone={
                      checkingDomain
                        ? 'progress'
                        : current.dns.status === 'verified'
                          ? 'success'
                          : 'pending'
                    }
                    busy={checkingDomain}
                    title={
                      checkingDomain
                        ? 'Comprobando DNS y HTTPS…'
                        : readiness
                          ? domainLabels[readiness.phase]
                          : current.dns.status === 'verified'
                            ? 'Dominio verificado.'
                            : 'Dominio pendiente de verificación.'
                    }
                  />
                  {readiness?.phase === 'redirect' && current.repository && (
                    <p>
                      El certificado está activo. Marca «Enforce HTTPS» en{' '}
                      <a href={`https://github.com/${current.repository}/settings/pages`}>
                        Settings → Pages
                      </a>{' '}
                      y vuelve a comprobar.
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={checkingDomain}
                    onClick={() => void checkDomain(current.request_id)}
                  >
                    Comprobar dominio y HTTPS
                  </button>
                </div>
              )}
              {current.site_url && (
                <p>
                  <a href={current.site_url} target="_blank" rel="noreferrer">
                    {current.dns?.status === 'verified' || !current.dns
                      ? 'Abrir web pública'
                      : 'Abrir URL provisional'}
                  </a>
                  {' · '}
                  {current.site_url}
                </p>
              )}
              {current.status === 'succeeded' &&
                current.modules.some(
                  (module) => module.key === 'content_management' && module.enabled,
                ) &&
                workspace.data?.restaurants.some(
                  (restaurant) => restaurant.id === current.restaurant_id,
                ) && (
                  <Link to="/content/page" onClick={() => workspace.select(current.restaurant_id!)}>
                    Ir a la gestión editorial
                  </Link>
                )}
              {current.repository && (
                <details>
                  <summary>Detalles técnicos</summary>
                  <p>Repositorio: {current.repository}</p>
                  <p>Solicitud: {current.request_id}</p>
                </details>
              )}
              {current.dns?.status === 'dns_pending' && (
                <div className="dns-instructions">
                  <h4>Conectar el dominio personalizado</h4>
                  <ol>
                    <li>
                      Verifica la propiedad del dominio en la cuenta de GitHub con el TXT que GitHub
                      indique.
                    </li>
                    <li>
                      Añade los registros de la tabla en tu registrador y espera su propagación.
                    </li>
                    <li>
                      En{' '}
                      {current.repository ? (
                        <a
                          href={`https://github.com/${current.repository}/settings/pages`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Settings → Pages
                        </a>
                      ) : (
                        'Settings → Pages'
                      )}{' '}
                      indica <strong>{current.dns.hostname}</strong> como dominio personalizado.
                    </li>
                    <li>Cuando GitHub apruebe el certificado, activa «Enforce HTTPS».</li>
                    <li>
                      En Actions, ejecuta «Deploy restaurant website» desde main. El dashboard
                      confirmará el dominio tras el despliegue. Después abre la web y publica desde
                      gestión editorial.
                    </li>
                  </ol>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Tipo</th>
                          <th>Nombre</th>
                          <th>Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.dns.records.map((record) => (
                          <tr key={`${record.type}-${record.name}-${record.value}`}>
                            <td>{record.type}</td>
                            <td>{record.name}</td>
                            <td>
                              {record.value}{' '}
                              <button
                                type="button"
                                onClick={() => void copy(record.value)}
                                aria-label={`Copiar ${record.type} ${record.value}`}
                              >
                                Copiar
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {copyMessage && <StatusBanner tone="success" title={copyMessage} />}
              <div className="button-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('status', current.request_id)}
                >
                  Actualizar estado
                </button>
                {current.status === 'failed' && current.retryable && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => void run('retry', current.request_id)}
                  >
                    Reintentar etapa segura
                  </button>
                )}
                {current.status === 'awaiting' &&
                  current.stage === 'sanity' &&
                  current.sanity?.stage === 'awaiting_sanity_admin' && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => void run('verify_sanity_admin', current.request_id)}
                    >
                      Verificar y continuar
                    </button>
                  )}
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
