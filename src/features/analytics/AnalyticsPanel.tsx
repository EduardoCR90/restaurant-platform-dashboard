import { useEffect, useState } from 'react';
import {
  analyticsPeriods,
  type AnalyticsPeriod,
  type AnalyticsResponse,
} from '../../../shared/analytics';
import { languages, type Language } from '../../../shared/localization';
import { StatusBanner, type StatusTone } from '../../components/StatusBanner';
import { configureAnalytics, fetchAnalytics } from '../../services/platform';

const number = new Intl.NumberFormat('es-ES');
const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });
const displayIso = (value: string) => date.format(new Date(value + 'T00:00:00Z'));
const labelMap: Record<string, string> = {
  click_whatsapp: 'WhatsApp',
  click_phone: 'Teléfono',
  click_directions: 'Cómo llegar',
  click_email: 'Correo electrónico',
  mobile: 'Móvil',
  desktop: 'Ordenador',
  tablet: 'Tablet',
  other: 'Otros',
  organic: 'Búsqueda orgánica',
  social: 'Redes sociales',
  direct: 'Tráfico directo',
  referral: 'Referencias',
  inicio: 'Inicio',
  carta: 'Carta',
  restaurante: 'Restaurante',
  reservas: 'Reservas y contacto',
  blog: 'Blog',
  'aviso-legal': 'Aviso legal',
  privacidad: 'Privacidad',
  cookies: 'Cookies',
};
const status: Record<
  AnalyticsResponse['state'],
  { tone: StatusTone; title: string; description: string }
> = {
  pending: {
    tone: 'pending',
    title: 'Integración pendiente',
    description: 'La medición se mostrará cuando esté configurada en esta web.',
  },
  preparing: {
    tone: 'progress',
    title: 'Preparando integración',
    description: 'Estamos preparando la medición para esta web.',
  },
  deploying: {
    tone: 'progress',
    title: 'Publicación solicitada',
    description: 'La medición empezará cuando se confirme la actualización de la web.',
  },
  collecting: {
    tone: 'neutral',
    title: 'Recopilando los primeros datos',
    description: 'Google puede tardar entre 24 y 48 horas en procesar los informes.',
  },
  empty: {
    tone: 'neutral',
    title: 'Sin actividad registrada',
    description: 'No se han registrado visitas en el periodo seleccionado.',
  },
  available: {
    tone: 'success',
    title: 'Estadísticas disponibles',
    description: 'Los datos corresponden a días completos.',
  },
  temporary_error: {
    tone: 'error',
    title: 'Error temporal',
    description: 'Las estadísticas se podrán consultar de nuevo en unos minutos.',
  },
  review: {
    tone: 'pending',
    title: 'Integración pendiente de revisión',
    description: 'Un administrador debe revisar la conexión con Analytics.',
  },
  suspended: {
    tone: 'pending',
    title: 'Analítica suspendida',
    description: 'La medición está suspendida para esta web.',
  },
};
type Report = NonNullable<AnalyticsResponse['report']>;

function pageLabel(value: string) {
  if (value.startsWith('articulo/')) return 'Artículo · ' + value.split('/')[1].slice(0, 6);
  if (value.startsWith('pagina/')) return 'Página · ' + value.split('/')[1].slice(0, 6);
  return labelMap[value] ?? value;
}
function Breakdown({
  title,
  rows,
  label = pageLabel,
  dimension,
  unknown,
}: {
  title: string;
  dimension: string;
  unknown: string;
  rows: Report['pages'];
  label?: (value: string) => string;
}) {
  const total = rows.reduce((acc, row) => acc + row.count, 0);
  return (
    <section className="analytics-breakdown">
      <h3>{title}</h3>
      {total ? (
        <table>
          <thead>
            <tr>
              <th scope="col">{dimension}</th>
              <th scope="col">Total</th>
              <th scope="col">Distribución</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 8).map((row) => (
              <tr key={row.label}>
                <th scope="row">
                  {row.label.trim().toLowerCase() === '(not set)' ? unknown : label(row.label)}
                </th>
                <td>{number.format(row.count)}</td>
                <td>{percent.format(row.count / total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Sin datos para este periodo.</p>
      )}
    </section>
  );
}
function Timeline({ values }: { values: Report['series'] }) {
  const maximum = Math.max(1, ...values.flatMap(({ visits, visitors }) => [visits, visitors]));
  const line = (kind: 'visits' | 'visitors') =>
    values
      .map(
        (value, i) =>
          `${20 + (i * 560) / Math.max(1, values.length - 1)},${155 - (value[kind] * 135) / maximum}`,
      )
      .join(' ');
  const display = (value: string) =>
    date.format(
      new Date(
        Date.UTC(
          Number(value.slice(0, 4)),
          Number(value.slice(4, 6)) - 1,
          Number(value.slice(6, 8)),
        ),
      ),
    );
  return (
    <section className="analytics-timeline">
      <h3>Evolución del tráfico</h3>
      {values.length ? (
        <>
          <p className="analytics-legend">
            <span>Visitantes</span> <span>Visitas</span>
          </p>
          <p className="analytics-date-range">
            {values.length === 1
              ? `Único día con datos · ${display(values[0].date)}`
              : `Días con datos · ${display(values[0].date)} – ${display(values[values.length - 1].date)}`}
          </p>
          <svg
            viewBox="0 0 600 170"
            role="img"
            aria-label="Evolución diaria de visitantes y visitas"
          >
            <path d="M20 20 H580 M20 88 H580 M20 155 H580" className="analytics-gridlines" />
            <polyline points={line('visitors')} className="analytics-visitors" />
            <polyline points={line('visits')} className="analytics-visits" />
            {values.length === 1 && (
              <>
                <circle
                  cx="20"
                  cy={155 - (values[0].visitors * 135) / maximum}
                  r="4"
                  className="analytics-visitors"
                />
                <circle
                  cx="20"
                  cy={155 - (values[0].visits * 135) / maximum}
                  r="2"
                  className="analytics-visits"
                />
              </>
            )}
          </svg>
          <details>
            <summary>Ver datos diarios</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Día</th>
                  <th scope="col">Visitantes</th>
                  <th scope="col">Visitas</th>
                </tr>
              </thead>
              <tbody>
                {values.map((value) => (
                  <tr key={value.date}>
                    <th scope="row">{display(value.date)}</th>
                    <td>{number.format(value.visitors)}</td>
                    <td>{number.format(value.visits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p className="muted">Sin datos para este periodo.</p>
      )}
    </section>
  );
}
const indicators = [
  ['visitors', 'Visitantes', 'Personas activas estimadas por GA4.'],
  ['visits', 'Visitas', 'Sesiones de navegación. Una persona puede tener varias.'],
  ['views', 'Páginas vistas', 'Aperturas de páginas, incluidas las repetidas.'],
  ['contacts', 'Acciones de contacto', 'Clics de contacto, sin confirmar reservas.'],
] as const;
function ReportView({ report }: { report: Report }) {
  return (
    <>
      <dl className="analytics-kpis">
        {indicators.map(([key, label, definition]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{number.format(report.current[key])}</dd>
            <small>{definition}</small>
            {report.previous[key] > 0 && (
              <small>
                {percent.format(
                  (report.current[key] - report.previous[key]) / report.previous[key],
                )}{' '}
                frente al periodo anterior
              </small>
            )}
          </div>
        ))}
      </dl>
      <Timeline values={report.series} />
      <div className="analytics-splits">
        <section>
          <h3>Interés gastronómico</h3>
          <p>
            <strong>{number.format(report.menuViews)}</strong> visitas a la carta
          </p>
          <Breakdown
            title="Páginas más visitadas"
            dimension="Página"
            unknown="Página sin identificar"
            rows={report.pages}
          />
        </section>
        <section>
          <Breakdown
            title="Acciones de potenciales clientes"
            dimension="Acción"
            unknown="Acción sin identificar"
            rows={report.contacts}
          />
          <p className="muted">
            Son señales de intención de contacto. Las reservas se gestionan por separado.
          </p>
        </section>
        <Breakdown
          title="Países y mercados"
          dimension="País"
          unknown="País sin identificar"
          rows={report.countries}
        />
        <Breakdown
          title="Dispositivos"
          dimension="Dispositivo"
          unknown="Dispositivo sin identificar"
          rows={report.devices}
        />
        <section>
          <Breakdown
            title="Visitas por idioma"
            dimension="Idioma"
            unknown="Idioma sin identificar"
            rows={report.languages}
            label={(key) => languages[key as Language] ?? key}
          />
          <p className="muted">Una visita puede incluir páginas en varios idiomas.</p>
        </section>
        <Breakdown
          title="Canales de adquisición"
          dimension="Canal"
          unknown="Canal sin atribuir"
          rows={report.channels}
        />
      </div>
    </>
  );
}

export function AnalyticsPanel({ id, admin }: { id: string; admin: boolean }) {
  const [period, setPeriod] = useState<AnalyticsPeriod>(30);
  const [value, setValue] = useState<AnalyticsResponse>();
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [timezone, setTimezone] = useState('Atlantic/Canary');
  const pending = value?.state === 'deploying' || value?.state === 'preparing';
  useEffect(() => {
    let current = true;
    let reading = false;
    async function read() {
      if (reading || document.hidden) return;
      reading = true;
      try {
        const next = await fetchAnalytics(id, period);
        if (current) setValue(next);
      } catch {
        if (current) setValue({ state: 'temporary_error' });
      } finally {
        reading = false;
      }
    }
    void read();
    const timer = pending ? window.setInterval(() => void read(), 10000) : undefined;
    function onReturn() {
      void read();
    }
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      current = false;
      if (timer !== undefined) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [id, period, revision, pending]);
  async function activate() {
    setBusy(true);
    try {
      const next = await configureAnalytics(id, timezone);
      setValue(next);
      if (next.setup !== 'legal') setRevision((value) => value + 1);
    } catch {
      setValue({ state: 'temporary_error' });
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }
  const info = value && status[value.state];
  const canConfigure =
    admin && value && ['pending', 'preparing', 'review', 'temporary_error'].includes(value.state);
  return (
    <section className="web-analytics" aria-labelledby="analytics-title">
      <div className="analytics-heading">
        <h2 id="analytics-title">Analíticas web</h2>
        <label>
          Periodo
          <select
            value={period}
            disabled={busy}
            onChange={(event) => {
              const next = analyticsPeriods.find((days) => days === Number(event.target.value));
              if (next && next !== period) {
                setValue(undefined);
                setPeriod(next);
              }
            }}
          >
            {analyticsPeriods.map((days) => (
              <option key={days} value={days}>
                Últimos {days} días
              </option>
            ))}
          </select>
          {value?.range && (
            <small aria-live="polite">
              Intervalo consultado: {displayIso(value.range.start)} – {displayIso(value.range.end)}
            </small>
          )}
        </label>
      </div>
      {busy || !value ? (
        <StatusBanner
          tone="progress"
          title={busy ? 'Preparando integración' : 'Cargando estadísticas'}
          busy
        />
      ) : (
        info && (
          <StatusBanner
            {...info}
            date={value.updatedAt}
            description={
              value.stale
                ? 'Mostramos el último informe disponible mientras se recupera la conexión.'
                : admin && value.setup === 'measurement_protocol'
                  ? 'Abre el flujo web en Google Analytics y revisa sus condiciones de recogida de datos. Si falta la credencial, crea un secreto de Measurement Protocol llamado CodeCanario private transport y pulsa Preparar o reanudar analítica. Conserva cualquier secreto que ya tenga ese nombre.'
                  : admin && value.setup === 'legal'
                    ? 'Pide al titular que revise y publique el aviso legal y las políticas de privacidad y cookies antes de preparar la medición. Después, vuelve a pulsar Preparar o reanudar analítica.'
                    : info.description
            }
          />
        )
      )}
      {canConfigure && (
        <div className="analytics-action">
          <label>
            Zona horaria{' '}
            <input
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              disabled={busy}
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void activate()}>
            Preparar o reanudar analítica
          </button>
        </div>
      )}
      {value?.report && <ReportView report={value.report} />}
    </section>
  );
}
