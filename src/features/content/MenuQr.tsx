import { useEffect, useState } from 'react';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { contentApi } from '../../services/platform';
import { StatusBanner } from '../../components/StatusBanner';
import { publicMenuUrl } from './branding-assets';

export function MenuQr() {
  const { restaurant, website, websiteState } = useRestaurant();
  const id = restaurant?.id;
  const url = website?.confirmedAt ? publicMenuUrl(website.url) : null;
  const [preview, setPreview] = useState<{ src: string; size: number; custom: boolean }>();
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [brandingRefresh, setBrandingRefresh] = useState(0);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setBrandingRefresh((value) => value + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  useEffect(() => {
    let active = true;
    let src: string | undefined;
    setPreview(undefined);
    setError('');
    setFeedback('');
    if (!id || !url) return;
    void Promise.all([import('./menu-qr-render'), contentApi.menuQrLogo(id)])
      .then(async ([generator, png]) => {
        if (!active) return;
        const result = await generator.renderMenuQr(url, png);
        if (!active) return;
        src = URL.createObjectURL(result.svg);
        setPreview({ src, size: result.size, custom: result.custom });
      })
      .catch(() => {
        if (active)
          setError(
            'No se pudo preparar el QR con la identidad publicada. Recarga para volver a intentarlo.',
          );
      });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [id, url, brandingRefresh]);

  const filename = `carta-${restaurant?.slug ?? 'restaurante'}`;
  async function downloadPng() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const { menuQrPng } = await import('./menu-qr-render');
      const png = await menuQrPng(preview.src, preview.size);
      const src = URL.createObjectURL(png);
      const link = document.createElement('a');
      link.href = src;
      link.download = filename + '.png';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(src), 1000);
    } catch {
      setError('No se pudo preparar la descarga PNG.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="menu-qr" aria-labelledby="menu-qr-title">
      <div>
        <h2 id="menu-qr-title">Código QR de la carta</h2>
        <p>
          Imprime este código y colócalo en las mesas. Seguirá funcionando mientras la dirección de
          la carta sea la misma.
        </p>
        {!url && (
          <StatusBanner
            tone="neutral"
            title={
              websiteState === 'loading'
                ? 'Comprobando la dirección pública de la carta…'
                : websiteState === 'error'
                  ? 'No se pudo consultar la dirección pública de la carta.'
                  : 'El QR estará disponible cuando la web tenga una dirección pública verificada.'
            }
          />
        )}
        {url && (
          <>
            <a className="menu-qr-link" href={url} target="_blank" rel="noopener noreferrer">
              {url}
            </a>
            {preview && !preview.custom && <p>Usando logotipo genérico de CodeCanario.</p>}
            {preview && <p>Usa PNG para imprimir y SVG para maquetar o ampliar.</p>}
            {new URL(url).hostname.endsWith('.github.io') && (
              <p>
                La dirección es provisional. Prueba el QR con el teléfono antes de imprimir un lote.
              </p>
            )}
            <div className="menu-qr-actions">
              <button
                type="button"
                className="primary"
                disabled={!preview || busy}
                onClick={() => void downloadPng()}
              >
                Descargar PNG
              </button>
              {preview && (
                <a className="button" href={preview.src} download={filename + '.svg'}>
                  Descargar SVG
                </a>
              )}
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setFeedback('Enlace copiado.');
                  } catch {
                    setFeedback('Selecciona el enlace de arriba para copiarlo.');
                  }
                }}
              >
                Copiar enlace de la carta
              </button>
            </div>
            {!preview && !error && <p role="status">Generando código QR…</p>}
          </>
        )}
        {feedback && <p role="status">{feedback}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      {preview && url && (
        <img src={preview.src} alt="Código QR de la carta pública" width="160" height="160" />
      )}
    </section>
  );
}
