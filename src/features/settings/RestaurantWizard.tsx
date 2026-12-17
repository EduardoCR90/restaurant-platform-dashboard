import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { modules } from '../../../shared/access';
import { platformDomain, suggestedSlug, validateDomain } from '../../../shared/pages-domain';
import {
  restaurantProvisioningRequest,
  type DomainInstructions,
  type RestaurantProvisioningJob,
  type RestaurantProvisioningRequest,
} from '../../../shared/restaurant-provisioning';
import {
  presetCatalog,
  paletteSchema,
  type PaletteOverrides,
  type PresetName,
} from '../../../shared/visual';
import { z } from 'zod';
import { LogoPicker } from '../content/LogoPicker';
import { logoBase64 } from '../content/logo-file';
import { PaletteEditor } from '../content/PaletteEditor';
import { PresetPicker } from '../content/PresetPicker';
import { Feedback } from '../../components/Feedback';
import { checkProvisioningConflicts, provisionRestaurant } from '../../services/platform';
import { DnsRecords } from './WebsiteDomain';

const steps = [
  'Restaurante',
  'Identidad',
  'Diseño',
  'Colores',
  'Módulos',
  'Dominio y DNS',
  'Confirmación',
];
type StartRequest = Extract<RestaurantProvisioningRequest, { operation: 'start' }>;
type RecordList = DomainInstructions['records'];

export function RestaurantWizard({
  onCreated,
}: {
  onCreated: (job: RestaurantProvisioningJob) => void;
}) {
  const [step, setStep] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [logo, setLogo] = useState<Blob | null>(null);
  const [preparingLogo, setPreparingLogo] = useState(false);
  const [preset, setPreset] = useState<PresetName>();
  const [colors, setColors] = useState<PaletteOverrides>({});
  const [blog, setBlog] = useState(false);
  const [customHost, setCustomHost] = useState<string>();
  const [mode, setMode] = useState<'apex' | 'subdomain'>('subdomain');
  const [records, setRecords] = useState<RecordList>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  const [submission, setSubmission] = useState<StartRequest>();
  const slug = suggestedSlug(name);
  const suggestion = slug ? `${slug}.${platformDomain}` : '';
  const domain = (customHost ?? suggestion).trim().toLowerCase();
  useLayoutEffect(() => {
    title.current?.focus();
  }, [step]);

  function back() {
    setError('');
    setStep((value) => Math.max(0, value - 1));
  }

  async function advance(event: FormEvent) {
    event.preventDefault();
    if (active.current || preparingLogo) return;
    if (step === 1 && !logo) return setError('Sube el logotipo del restaurante.');
    if (step === 2 && !preset) return setError('Elige un diseño y pulsa «Usar este diseño».');
    if (step === 3 && !paletteSchema.safeParse(colors).success)
      return setError('Completa los colores o restablece los valores predeterminados.');
    setError('');
    if (step !== 0 && step !== 5 && step !== 6) {
      setStep(step + 1);
      return;
    }
    active.current = true;
    setBusy(true);
    try {
      if (step === 0) {
        if (!slug) throw new Error('Introduce un nombre con letras o números.');
        if ((await checkProvisioningConflicts(slug)).slugTaken)
          throw new Error('Ya hay un restaurante o un alta con esta dirección. Revisa el nombre.');
      } else if (step === 5 || !submission) {
        if (!validateDomain(domain))
          throw new Error(
            'Introduce un dominio completo. Las direcciones reservadas de la plataforma no están disponibles.',
          );
        const availability = await checkProvisioningConflicts(slug, domain, mode);
        if (availability.slugTaken || availability.domainTaken)
          throw new Error('El nombre o el dominio ya están asociados a otro restaurante o alta.');
        if (!availability.records?.length)
          throw new Error('No se pudieron consultar los registros DNS del alojamiento.');
        setRecords(availability.records);
      }
      if (step < 6) {
        setStep(step + 1);
      } else {
        const input =
          submission ??
          restaurantProvisioningRequest.parse({
            operation: 'start',
            payload: {
              request_id: crypto.randomUUID(),
              name: name.trim(),
              slug,
              client_email: email.trim(),
              logo: await logoBase64(logo!),
              client_role: 'restaurant_owner',
              visual: { preset, ...(Object.keys(colors).length ? { colors } : {}) },
              modules: modules.map(({ key, included }) => ({
                key,
                granted: included || blog,
                enabled: included || blog,
              })),
              domain: { hostname: domain, mode },
            },
          });
        if (input.operation !== 'start') return;
        // A retry after an unknown response uses the exact same UUID and payload.
        setSubmission(input);
        const result = await provisionRestaurant(input);
        if (Array.isArray(result))
          throw new Error('No se pudo confirmar el alta. Reintenta la misma solicitud.');
        onCreated(result);
      }
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof z.ZodError)
          ? reason.message
          : 'Revisa los datos antes de continuar.',
      );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="restaurant-wizard" aria-labelledby="create-restaurant-title">
      <Link to="/administration">← Restaurantes</Link>
      <h1 id="create-restaurant-title">Crear un restaurante</h1>
      <div className="wizard-progress">
        <span>
          Paso {step + 1} de {steps.length}
        </span>
        <progress aria-label="Progreso del alta" value={step + 1} max={steps.length} />
        <ol aria-label="Pasos del alta">
          {steps.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? 'step' : undefined}
              data-completed={i < step}
            >
              {label}
            </li>
          ))}
        </ol>
      </div>
      <form onSubmit={advance}>
        <div className="wizard-body">
          <h2 tabIndex={-1} ref={title}>
            {steps[step]}
          </h2>
          {step === 0 && (
            <div className="wizard-fields">
              <label>
                Nombre del restaurante
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Email del propietario
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  type="email"
                  required
                  maxLength={254}
                />
              </label>
              <p>
                Este correo recibirá la invitación para editar y publicar el contenido del
                restaurante.
              </p>
            </div>
          )}
          {step === 1 && (
            <LogoPicker
              value={logo}
              onChange={setLogo}
              onBusy={setPreparingLogo}
              disabled={busy}
              required
            />
          )}
          {step === 2 && <PresetPicker value={preset} onChange={setPreset} extended />}
          {step === 3 && (
            <PaletteEditor expanded theme={{ preset }} value={colors} onChange={setColors} />
          )}
          {step === 4 && (
            <ul className="wizard-modules">
              {modules.map((item) => (
                <li key={item.key}>
                  {item.included ? (
                    <strong>{item.name} · Incluida</strong>
                  ) : (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={blog}
                        onChange={(e) => setBlog(e.target.checked)}
                      />{' '}
                      Activar {item.name}
                    </label>
                  )}
                  <p>{item.description}</p>
                </li>
              ))}
              <li>
                <strong>Analítica web · Integrada</strong>
                <p>Google Analytics está integrado en la plataforma.</p>
              </li>
            </ul>
          )}
          {step === 5 && (
            <div className="wizard-fields">
              <label>
                Dirección de la web
                <input
                  autoCapitalize="none"
                  inputMode="url"
                  required
                  maxLength={253}
                  value={customHost ?? suggestion}
                  onChange={(e) => {
                    const value = e.target.value;
                    setCustomHost(value);
                    if (
                      value
                        .trim()
                        .toLowerCase()
                        .endsWith('.' + platformDomain)
                    )
                      setMode('subdomain');
                  }}
                />
              </label>
              {customHost !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomHost(undefined);
                    setMode('subdomain');
                  }}
                >
                  Usar dirección sugerida
                </button>
              )}
              {!domain.endsWith('.' + platformDomain) && (
                <label>
                  ¿Dónde se abrirá la web?
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value === 'apex' ? 'apex' : 'subdomain')}
                  >
                    <option value="subdomain">En una dirección como www.ejemplo.com</option>
                    <option value="apex">En el dominio principal, como ejemplo.com</option>
                  </select>
                </label>
              )}
              <p>
                El alta puede completarse con el DNS pendiente. La dirección definitiva se confirma
                después de comprobar el DNS, el despliegue y HTTPS.
              </p>
            </div>
          )}
          {step === 6 && (
            <div className="wizard-summary">
              <dl>
                <div>
                  <dt>Restaurante</dt>
                  <dd>{name}</dd>
                </div>
                <div>
                  <dt>Propietario</dt>
                  <dd>{email}</dd>
                </div>
                <div>
                  <dt>Identidad</dt>
                  <dd>Logotipo preparado</dd>
                </div>
                <div>
                  <dt>Diseño</dt>
                  <dd>{preset && presetCatalog[preset].label}</dd>
                </div>
                <div>
                  <dt>Colores</dt>
                  <dd>
                    {Object.keys(colors).length ? 'Paleta personalizada' : 'Paleta del diseño'}
                  </dd>
                </div>
                <div>
                  <dt>Módulos</dt>
                  <dd>Carta y contenido{blog ? ' · Blog' : ''}</dd>
                </div>
                <div>
                  <dt>Dirección prevista</dt>
                  <dd>{domain} · DNS pendiente</dd>
                </div>
              </dl>
              <details>
                <summary>Registros DNS de GitHub Pages</summary>
                <DnsRecords records={records} />
              </details>
            </div>
          )}
        </div>
        <div className="wizard-actions">
          <Feedback error={error} activity={busy ? 'Comprobando datos del alta…' : undefined} />
          <div>
            {step > 0 && (
              <button type="button" disabled={busy || !!submission} onClick={back}>
                Anterior
              </button>
            )}
            <button type="submit" className="primary" disabled={busy || preparingLogo}>
              {step === 6
                ? submission && error
                  ? 'Reintentar la misma solicitud'
                  : 'Crear restaurante'
                : 'Continuar'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
