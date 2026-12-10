import { StatusBanner } from '../../components/StatusBanner';
import { useEffect, useState } from 'react';
import { languages, type Language } from '../../../shared/localization';
import { fetchTranslationUsage } from '../../services/platform';
import { Feedback } from '../../components/Feedback';

const formatCharacters = new Intl.NumberFormat('es-ES', { useGrouping: true });
const formatMonth = new Intl.DateTimeFormat('es-ES', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const formatPercent = new Intl.NumberFormat('es-ES', {
  style: 'percent',
  maximumFractionDigits: 2,
});

export function TranslationUsage({ id, revision }: { id: string; revision: number }) {
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof fetchTranslationUsage>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    let reading = false;
    async function read() {
      if (reading || document.visibilityState === 'hidden') return;
      reading = true;
      try {
        const result = await fetchTranslationUsage(id);
        if (current) {
          setUsage(result);
          setError('');
        }
      } catch {
        if (current) {
          setUsage(undefined);
          setError('No se pudo consultar el consumo de traducción.');
        }
      } finally {
        reading = false;
      }
    }
    void read();
    // Publications made from a different tab or session also reserve characters.
    const timer = window.setInterval(() => void read(), 20_000);
    document.addEventListener('visibilitychange', read);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [id, revision]);

  return (
    <section className="translation-usage" aria-label="Consumo de traducción">
      <h4>Consumo de traducción</h4>
      <Feedback error={error} />
      {!usage && !error && <StatusBanner tone="progress" title="Consultando consumo…" busy />}
      {usage && (
        <>
          <p className="muted">{formatMonth.format(new Date(usage.month + 'T00:00:00Z'))}</p>
          <dl className="admin-inventory">
            <div>
              <dt>Restaurante</dt>
              <dd>{formatCharacters.format(usage.restaurantCharacters)} caracteres</dd>
            </div>
            {usage.languages.map(({ language, characters }) => (
              <div key={language}>
                <dt>{languages[language as Language] ?? language}</dt>
                <dd>{formatCharacters.format(characters)} caracteres</dd>
              </div>
            ))}
            <div>
              <dt>Plataforma</dt>
              <dd>{formatCharacters.format(usage.platformCharacters)} caracteres</dd>
            </div>
            <div>
              <dt>Límite preventivo</dt>
              <dd>{formatCharacters.format(usage.preventiveLimit)} caracteres</dd>
            </div>
          </dl>
          <label>
            Cuota gratuita de Azure · {formatCharacters.format(usage.azureQuota)} caracteres ·{' '}
            {formatPercent.format(usage.platformCharacters / usage.azureQuota)}
            <progress
              value={Math.min(usage.platformCharacters, usage.azureQuota)}
              max={usage.azureQuota}
            />
          </label>
        </>
      )}
    </section>
  );
}
