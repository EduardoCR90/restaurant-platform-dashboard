import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { useEffect, useState } from 'react';
import {
  availabilityId,
  type PageAvailability as Snapshot,
} from '../../../shared/page-availability';
import { StatusBanner } from '../../components/StatusBanner';
import { publicPages } from '../../services/platform';
import { PublicationStatus } from '../publications/PublicationStatus';

export function PageAvailability({ restaurantId }: { restaurantId: string }) {
  const { confirm } = useEditorialFeedback();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [loadKey, refresh] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setError('');
    void publicPages({ action: 'page_availability', restaurantId })
      .then((result) => {
        if (current) setSnapshot(result);
      })
      .catch(() => {
        if (current) setError('No se pudo consultar la disponibilidad de las páginas.');
      });
    return () => {
      current = false;
    };
  }, [restaurantId, loadKey]);
  async function change(choice?: Snapshot['pages'][number]) {
    if (!snapshot?.supported || busy) return;
    if (
      choice &&
      !(await confirm({
        title: choice.enabled ? `¿Retirar «${choice.title}»?` : `¿Mostrar «${choice.title}»?`,
        description: choice.enabled
          ? 'Su URL se retirará y se conservarán sus contenidos.'
          : 'La versión publicada será visible en la web.',
        action: choice.enabled ? 'Retirar página' : 'Mostrar página',
      }))
    )
      return;
    setBusy(true);
    setError('');
    const base = { restaurantId, revision: snapshot.revision, operationId: crypto.randomUUID() };
    try {
      setSnapshot(
        await publicPages(
          choice
            ? {
                ...base,
                action: 'set_page_availability',
                key: choice.key,
                enabled: !choice.enabled,
              }
            : { ...base, action: 'retry_page_availability' },
        ),
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'No se pudo actualizar la página.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="public-pages-title" className="editor-group">
      <h2 id="public-pages-title">Disponibilidad de páginas públicas</h2>
      <p>
        Inicio, Carta y los documentos legales se gestionan por separado y quedan fuera de estos
        controles.
      </p>
      {error && (
        <>
          <StatusBanner tone="error" title={error} />
          <button type="button" disabled={busy} onClick={() => refresh((value) => value + 1)}>
            Recargar disponibilidad
          </button>
        </>
      )}
      {!snapshot && !error && <StatusBanner tone="progress" title="Consultando páginas…" busy />}
      {snapshot && !snapshot.supported && (
        <StatusBanner
          tone="neutral"
          title="La web necesita una versión compatible para gestionar páginas opcionales."
        />
      )}
      {snapshot?.supported && (
        <>
          <p>
            El cambio se aplica cuando termina la actualización de la web. Las secciones compartidas
            con otras páginas conservan su contenido.
          </p>
          <ul className="admin-modules">
            {snapshot.pages.map((choice) => (
              <li key={choice.key}>
                <strong>{choice.title}</strong>
                <p>
                  {!choice.published
                    ? 'Contenido pendiente de publicar'
                    : choice.enabled
                      ? 'Configurada para mostrarse'
                      : 'Configurada para ocultarse'}
                </p>
                <button
                  type="button"
                  disabled={busy || !choice.published}
                  onClick={() => void change(choice)}
                >
                  {choice.enabled ? 'Ocultar' : 'Mostrar'} {choice.title}
                </button>
              </li>
            ))}
          </ul>
          <PublicationStatus
            restaurantId={restaurantId}
            documentId={availabilityId}
            operationId={snapshot.publicationId}
            publishing={busy}
            refresh={loadKey}
            onRetryDeployment={() => void change()}
          />
        </>
      )}
    </section>
  );
}
