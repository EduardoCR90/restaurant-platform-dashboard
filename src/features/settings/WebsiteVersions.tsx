import { useEffect, useState } from 'react';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { adminOperation, loadWebsiteDomain, loadWebsiteVersions } from '../../services/platform';
import { Feedback } from '../../components/Feedback';
import type { TemplateRelease, WebsiteState } from '../../../shared/platform-contract';
export function WebsiteVersions({
  target,
  readOnly = false,
}: { target?: string; readOnly?: boolean } = {}) {
  const ctx = useRestaurant();
  const restaurantId = target ?? ctx.restaurant?.id;
  const [state, setState] = useState<WebsiteState | null>(null);
  const [catalog, setCatalog] = useState<TemplateRelease[]>([]);
  const [domain, setDomain] = useState<Awaited<ReturnType<typeof loadWebsiteDomain>>>(null);
  const [domainError, setDomainError] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null);
    setChoice('');
    setError('');
    setMessage('');
    setCatalog([]);
    setDomain(null);
    setDomainError('');
    if (restaurantId) {
      void loadWebsiteDomain(restaurantId)
        .then((value) => {
          if (active) setDomain(value);
        })
        .catch(() => {
          if (active) setDomainError('No se pudo consultar el dominio.');
        });
    }
    if (restaurantId)
      void loadWebsiteVersions(restaurantId)
        .then((value) => {
          if (active) {
            setState(value.website);
            setCatalog(value.releases);
          }
        })
        .catch(() => {
          if (active)
            setError('No se pudo consultar la versión. Revisa la configuración de la plataforma.');
        });
    return () => {
      active = false;
    };
  }, [restaurantId, refresh]);
  async function request() {
    const release = catalog.find((item) => item.template_key + '@' + item.version === choice);
    if (!release || !restaurantId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await adminOperation({
        operation: 'select_template',
        payload: {
          restaurant_id: restaurantId,
          template_key: release.template_key,
          version: release.version,
          expected_revision: state?.revision ?? null,
        },
      });
      setRefresh((n) => n + 1);
      setMessage(
        'Versión solicitada. Su instalación requiere la actualización y el despliegue validados; la web actual se conserva.',
      );
    } catch {
      setError(
        'No se pudo seleccionar la versión. Recarga para revisar permisos, compatibilidad y revisión.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="narrow-form" aria-label="Template y versión de la web">
      <h2>Template y versión de la web</h2>
      <p>
        Instalada:{' '}
        {state?.installed_release
          ? `${state.installed_release.template_key} · ${state.installed_release.version}`
          : 'Pendiente de confirmación del despliegue'}
      </p>
      {state?.verified_run_id && <p>Despliegue verificado: {state.verified_run_id}</p>}
      {state?.desired_release && (
        <p>
          Seleccionada: {state.desired_release.template_key} · {state.desired_release.version}
          {state.desired_release.version !== state.installed_release?.version
            ? ' · Pendiente de actualización validada'
            : ''}
        </p>
      )}
      <Feedback error={domainError} />
      {domain && (
        <div>
          <h3>Dominio personalizado</h3>
          {domain.status === 'verified' ? (
            <p>
              Verificado · <a href={`https://${domain.hostname}/`}>{domain.hostname}</a>
            </p>
          ) : (
            <>
              <p>{domain.hostname} · Pendiente de verificación</p>
              <p className="muted">
                Verifica la propiedad y registra el dominio en GitHub Pages antes de configurar
                estos registros en tu proveedor DNS.
              </p>
              <ul>
                {domain.records.map((record) => (
                  <li key={JSON.stringify(record)}>
                    {record.type} · {record.name} → {record.value}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <Feedback
        error={error}
        message={message}
        tone="pending"
        activity={busy ? 'Solicitando versión…' : undefined}
      />
      {ctx.data?.admin && !readOnly && (
        <>
          <label>
            Versión aprobada del template
            <select value={choice} onChange={(e) => setChoice(e.target.value)} disabled={busy}>
              <option value="">Selecciona una versión</option>
              {catalog.map((release) => (
                <option
                  key={release.template_key + '@' + release.version}
                  value={release.template_key + '@' + release.version}
                >
                  {release.template_key} · {release.version}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy || !choice} onClick={() => void request()}>
            Seleccionar actualización validada
          </button>
          <p className="muted">
            Solo Super Admin. Seleccionar no crea una web ni despliega sin controles de integridad,
            compatibilidad y build. El aprovisionamiento automático corresponde a la fase 6.
          </p>
        </>
      )}
    </section>
  );
}
