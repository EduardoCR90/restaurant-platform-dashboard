import { useState, type FormEvent } from 'react';
import {
  checkWebsiteDomain,
  configureWebsiteDomain,
  publishWebsiteDomain,
} from '../../services/platform';
import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { Feedback } from '../../components/Feedback';
import {
  normalizeWebsiteDomain,
  validateDomain,
  websiteDomainMode,
} from '../../../shared/pages-domain';
import type { DomainInstructions } from '../../../shared/restaurant-provisioning';

export function DomainRecordType({
  mode,
  id,
}: {
  mode: ReturnType<typeof websiteDomainMode>;
  id?: string;
}) {
  return (
    <p id={id} role="status">
      {mode === 'apex'
        ? 'Dominio raíz · registros A y AAAA'
        : mode === 'subdomain'
          ? 'Subdominio · registro CNAME'
          : 'Introduce una dirección completa para identificar los registros DNS.'}
    </p>
  );
}

export function DnsRecords({ records }: { records: DomainInstructions['records'] }) {
  return (
    <ul className="domain-records" aria-label="Registros DNS">
      {records.map(({ name, type, value }) => (
        <li key={`${type}:${value}`}>
          <strong>{type}</strong> <code>{name}</code> → <code>{value}</code>
        </li>
      ))}
    </ul>
  );
}

const phaseLabels = {
  configuration: 'Añade el dominio al repositorio en GitHub Pages.',
  dns: 'DNS pendiente. Comprueba los registros y espera su propagación.',
  activation: 'El proveedor todavía está verificando el dominio.',
  certificate: 'GitHub Pages todavía está emitiendo el certificado HTTPS.',
  redirect: 'Activa «Enforce HTTPS» en GitHub Pages.',
  ready_to_deploy: 'DNS y HTTPS comprobados. Publica para aplicar la nueva dirección.',
  verified: 'Dominio publicado y HTTPS verificado.',
  unavailable: 'No se pudo consultar el alojamiento. Vuelve a verificar.',
};

export function WebsiteDomain({
  restaurantId,
  initialDomain,
}: {
  restaurantId: string;
  initialDomain: DomainInstructions | null;
}) {
  const { confirm } = useEditorialFeedback();
  const { notifyWebsiteChanged } = useRestaurant();
  const [domain, setDomain] = useState(initialDomain);
  const [hostname, setHostname] = useState(initialDomain?.hostname ?? '');
  const host = normalizeWebsiteDomain(hostname);
  const mode = websiteDomainMode(host);
  const [phase, setPhase] = useState<keyof typeof phaseLabels>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [dispatched, setDispatched] = useState(false);

  async function act(operation: 'save' | 'check' | 'publish') {
    if (busy) return;
    if (
      operation === 'publish' &&
      !(await confirm({
        title: '¿Publicar el dominio?',
        description:
          'La dirección de la web y de la carta se actualizarán cuando finalice el despliegue.',
        action: 'Publicar',
      }))
    )
      return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (operation === 'save') {
        if (!mode || !validateDomain(host))
          throw new Error('Introduce un dominio completo disponible.');
        setDomain(await configureWebsiteDomain(restaurantId, host, mode));
        setPhase(undefined);
        setDispatched(false);
      } else if (operation === 'check') {
        const result = await checkWebsiteDomain(restaurantId);
        setPhase(result.phase);
        if (result.phase === 'verified') notifyWebsiteChanged(restaurantId);
      } else {
        await publishWebsiteDomain(restaurantId);
        setDispatched(true);
        setMessage('Despliegue solicitado. Vuelve a verificar cuando termine.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo completar la comprobación.');
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void act('save');
  }

  return (
    <section id="dominio" className="narrow-form website-domain" aria-label="Dominio y DNS">
      <h2>Dominio y DNS</h2>
      <form onSubmit={submit}>
        <label>
          Dirección de la web
          <input
            value={hostname}
            disabled={busy}
            aria-describedby="website-domain-type"
            onChange={(e) => setHostname(e.target.value)}
            required
            maxLength={253}
            inputMode="url"
            autoCapitalize="none"
          />
        </label>
        <DomainRecordType id="website-domain-type" mode={mode} />
        <button type="submit" disabled={busy || !hostname.trim()}>
          Guardar dominio
        </button>
      </form>
      {domain && (
        <>
          {(phase === 'verified' || (!phase && domain.status === 'verified')) && (
            <a href={`https://${domain.hostname}/`}>{domain.hostname}</a>
          )}
          <p>
            {domain.hostname} ·{' '}
            {phase
              ? phaseLabels[phase]
              : domain.status === 'verified'
                ? 'Dominio publicado'
                : 'Pendiente de verificación'}
          </p>
          {(domain.status !== 'verified' || (phase && phase !== 'verified')) && (
            <>
              <ol>
                <li>
                  Verifica la propiedad en tu cuenta de GitHub y configura este nombre en Settings →
                  Pages del repositorio.
                </li>
                <li>
                  Añade los registros en el proveedor de DNS del dominio, por ejemplo SiteGround si
                  es quien lo gestiona.
                </li>
                <li>
                  Activa «Enforce HTTPS» cuando GitHub emita el certificado. Después verifica y
                  publica el dominio.
                </li>
              </ol>
              <DnsRecords records={domain.records} />
            </>
          )}
          <div className="button-row">
            <button type="button" disabled={busy} onClick={() => void act('check')}>
              Verificar DNS y HTTPS
            </button>
            {phase === 'ready_to_deploy' && (
              <button
                type="button"
                className="primary"
                disabled={busy || dispatched}
                onClick={() => void act('publish')}
              >
                Publicar dominio
              </button>
            )}
          </div>
        </>
      )}
      <Feedback
        error={error}
        message={message}
        activity={busy ? 'Consultando la configuración del dominio…' : undefined}
      />
    </section>
  );
}
