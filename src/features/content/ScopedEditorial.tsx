import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  closureSettings,
  hoursConflict,
  hoursGroup,
  type OpeningHours,
} from '../../../shared/scheduling';
import { contentApi } from '../../services/platform';
import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { useUnsavedChanges } from '../../app/UnsavedChanges';
import { Feedback, Loading } from '../../components/Feedback';
import { StatusBanner } from '../../components/StatusBanner';
import { PublicationStatus } from '../publications/PublicationStatus';
import type { JsonRecord, Snapshot } from '../../../shared/content';
import { ScheduleFields, type Closures } from './ScheduleFields';

export type Scope = 'menu-order' | 'schedule';
const defaultClosures: Closures = { dates: [], timeZone: 'Atlantic/Canary' };
const editorTitle = { 'menu-order': 'Orden de categorías', schedule: 'Horarios y cierres' };
const equal = (first: unknown, second: unknown) => JSON.stringify(first) === JSON.stringify(second);

function readOrder(snapshot: Snapshot) {
  const available = snapshot.scopeCategories?.map(({ id }) => id) ?? [];
  const saved = Array.isArray(snapshot.document.categoryOrder)
    ? (snapshot.document.categoryOrder.filter((id) => available.includes(id)) as string[])
    : [];
  return [...new Set([...saved, ...available])];
}

function readHours(snapshot: Snapshot): OpeningHours[] {
  return Array.isArray(snapshot.document.hours) ? (snapshot.document.hours as OpeningHours[]) : [];
}

function readClosures(snapshot: Snapshot) {
  return closureSettings.safeParse(snapshot.document.closures).data ?? defaultClosures;
}

export function ScopedEditorial({ restaurantId, scope }: { restaurantId: string; scope: Scope }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [order, setOrder] = useState<string[]>([]);
  const [inheritsOrder, setInheritsOrder] = useState(true);
  const [hours, setHours] = useState<OpeningHours[]>([]);
  const [closures, setClosures] = useState(defaultClosures);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [publication, setPublication] = useState<string>();
  const current = useRef(false);
  const dragged = useRef<string | null>(null);
  const lock = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  const { confirm, toast } = useEditorialFeedback();
  const { setDirty, beginOperation } = useUnsavedChanges();
  const dirtySource = useRef(Symbol('scoped-editor'));
  const base = { restaurantId, scope, kind: 'settings', id: 'restaurant-settings' } as const;

  function accept(result: Snapshot) {
    setSnapshot(result);
    setOrder(readOrder(result));
    setInheritsOrder(!Array.isArray(result.document.categoryOrder));
    setHours(readHours(result));
    setClosures(readClosures(result));
  }

  useEffect(() => {
    current.current = true;
    let active = true;
    void contentApi
      .document({ restaurantId, scope, kind: 'settings', id: 'restaurant-settings', action: 'get' })
      .then((result) => {
        if (active) accept(result);
      })
      .catch((cause) => {
        if (active)
          setError(cause instanceof Error ? cause.message : 'No se pudo abrir esta sección.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      current.current = false;
    };
  }, [restaurantId, scope, refresh]);

  const orderChanged =
    scope === 'menu-order' &&
    !!snapshot &&
    (inheritsOrder === Array.isArray(snapshot.document.categoryOrder) ||
      (!inheritsOrder && !equal(order, readOrder(snapshot))));
  const orderNeedsReview =
    scope === 'menu-order' &&
    snapshot?.scopedDraft &&
    Array.isArray(snapshot.document.categoryOrder) &&
    !equal(readOrder(snapshot), snapshot.document.categoryOrder);
  const hoursChanged = !!snapshot && !equal(hours, readHours(snapshot));
  const conflict = hoursChanged ? hoursConflict(hours) : undefined;
  const closuresChanged = !!snapshot && !equal(closures, readClosures(snapshot));
  const dirty = orderChanged || hoursChanged || closuresChanged;
  useEffect(() => {
    const source = dirtySource.current;
    setDirty(dirty, source);
    return () => setDirty(false, source);
  }, [dirty, setDirty]);

  function move(id: string, position: number) {
    const from = order.indexOf(id);
    if (from < 0 || from === position || position < 0 || position >= order.length) return;
    const updated = order.filter((item) => item !== id);
    updated.splice(position, 0, id);
    setOrder(updated);
    setInheritsOrder(false);
    const title = snapshot?.scopeCategories?.find((item) => item.id === id)?.title;
    setAnnouncement(`${title ?? 'Categoría'}: posición ${position + 1} de ${order.length}.`);
  }

  function drop(event: DragEvent, index: number) {
    if (!dragged.current) return;
    event.preventDefault();
    move(dragged.current, index);
    dragged.current = null;
  }

  async function act(action: 'save' | 'publish' | 'discard') {
    if (!snapshot || lock.current) return;
    lock.current = true;
    let finish: (() => void) | undefined;
    try {
      if (
        action !== 'save' &&
        !(await confirm(
          action === 'publish'
            ? {
                title: '¿Publicar el borrador?',
                description: 'Los cambios se aplicarán a la web tras la actualización.',
                action: 'Publicar',
              }
            : {
                title: '¿Descartar este borrador?',
                description: 'Se recuperarán los valores publicados de esta sección.',
                action: 'Descartar borrador',
              },
        ))
      )
        return;
      if (!current.current) return;
      setError('');
      finish = beginOperation();
      setBusy(
        action === 'save'
          ? 'Guardando borrador…'
          : action === 'discard'
            ? 'Descartando borrador…'
            : 'Publicando cambios…',
      );
      const revisions = { draftRev: snapshot.draftRev, publishedRev: snapshot.publishedRev };
      if (action === 'save') {
        const document: JsonRecord = {};
        if (orderChanged || orderNeedsReview) document.categoryOrder = inheritsOrder ? null : order;
        if (hoursChanged) {
          const parsed = hoursGroup.array().safeParse(hours);
          if (!parsed.success)
            throw new Error('Selecciona días y completa las horas de cada tramo.');
          const conflict = hoursConflict(parsed.data);
          if (conflict) throw new Error(conflict);
          document.hours = parsed.data;
        }
        if (closuresChanged) {
          const parsed = closureSettings.safeParse(closures);
          if (!parsed.success)
            throw new Error(parsed.error.issues[0]?.message || 'Revisa los cierres especiales.');
          document.closures = parsed.data;
        }
        const result = await contentApi.document({ ...base, ...revisions, action, document });
        if (!current.current) return;
        accept(result);
        toast('Borrador guardado.');
      } else if (action === 'discard') {
        const result = await contentApi.discard({ ...base, ...revisions, action });
        if (!current.current) return;
        if (result.snapshot) accept(result.snapshot);
        toast('Borrador descartado.');
      } else if (snapshot.draftRev) {
        const operationId = crypto.randomUUID();
        const result = await contentApi.document({
          ...base,
          ...revisions,
          draftRev: snapshot.draftRev,
          action,
          operationId,
        });
        if (!current.current) return;
        accept(result);
        setPublication(result.publicationId ?? operationId);
        toast('Publicación guardada. La web se está actualizando.');
      }
    } catch (cause) {
      if (current.current)
        setError(cause instanceof Error ? cause.message : 'No se pudo completar la operación.');
    } finally {
      finish?.();
      lock.current = false;
      if (current.current) setBusy('');
    }
  }

  return (
    <section className="scoped-editor">
      <Link
        to={scope === 'menu-order' ? '/content/category' : '/content/settings/restaurant-settings'}
      >
        {scope === 'menu-order' ? '← Volver a Categorías' : '← Volver a Datos y horarios'}
      </Link>
      <h1>{editorTitle[scope]}</h1>
      {loading && <Loading />}
      {error && <Feedback error={error} />}
      {!snapshot && !loading && (
        <button
          type="button"
          onClick={() => {
            setError('');
            setLoading(true);
            setRefresh((value) => value + 1);
          }}
        >
          Volver a cargar
        </button>
      )}
      {snapshot && !snapshot.publishedRev && (
        <StatusBanner
          tone="pending"
          title="Publica primero los datos del restaurante."
          description="Después podrás guardar y publicar cambios en esta sección."
        />
      )}
      {snapshot?.publishedRev && (
        <>
          {busy && <StatusBanner tone="progress" title={busy} />}
          {snapshot.scopedDraft && (
            <StatusBanner
              tone="neutral"
              title="Borrador guardado"
              description="La web conserva la versión publicada hasta que publiques estos cambios."
            />
          )}
          <fieldset disabled={!!busy} className="scoped-fields">
            {scope === 'menu-order' ? (
              <>
                <p>Arrastra las categorías o usa las flechas para decidir el orden en la carta.</p>
                {orderNeedsReview && (
                  <p>
                    Han cambiado las categorías publicadas. Revisa la lista y vuelve a guardar el
                    orden.
                  </p>
                )}
                {!order.length && (
                  <p>No hay categorías publicadas. Publica al menos una para ordenarlas aquí.</p>
                )}
                <p>
                  {inheritsOrder
                    ? 'Se usa el orden heredado de las categorías.'
                    : 'La carta usa un orden personalizado.'}
                </p>
                <button
                  type="button"
                  disabled={inheritsOrder}
                  onClick={() => {
                    setOrder(snapshot.scopeCategories?.map((item) => item.id) ?? []);
                    setInheritsOrder(true);
                    setAnnouncement('Orden heredado restaurado en el borrador.');
                  }}
                >
                  Restaurar orden heredado
                </button>
                <ol className="category-sort">
                  {order.map((id, index) => {
                    const category = snapshot.scopeCategories?.find((item) => item.id === id);
                    return (
                      <li
                        key={id}
                        onDragOver={(event) => {
                          if (dragged.current && !busy) event.preventDefault();
                        }}
                        onDrop={(event) => drop(event, index)}
                      >
                        <span className="category-position" aria-hidden="true">
                          {index + 1}
                        </span>
                        <span
                          className="category-grip"
                          title="Arrastrar categoría"
                          aria-hidden="true"
                          draggable={!busy}
                          onDragStart={(event) => {
                            dragged.current = id;
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', id);
                          }}
                          onDragEnd={() => {
                            dragged.current = null;
                          }}
                        >
                          ⠿
                        </span>
                        <span className="category-title">
                          {category?.title}
                          {category?.visible === false && <small>Oculta</small>}
                        </span>
                        <button
                          type="button"
                          aria-label={`Subir ${category?.title}`}
                          aria-disabled={index === 0}
                          onClick={() => move(id, index - 1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`Bajar ${category?.title}`}
                          aria-disabled={index === order.length - 1}
                          onClick={() => move(id, index + 1)}
                        >
                          ↓
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <div className="sr-only" role="status">
                  {announcement}
                </div>
              </>
            ) : (
              <ScheduleFields
                hours={hours}
                closures={closures}
                conflict={conflict}
                onHours={setHours}
                onClosures={setClosures}
              />
            )}
          </fieldset>
          <div className="editorial-scope-actions">
            <button
              type="button"
              className="primary"
              disabled={(!dirty && !orderNeedsReview) || !!busy || !!conflict}
              onClick={() => void act('save')}
            >
              Guardar borrador
            </button>
            <button
              type="button"
              className="primary"
              disabled={dirty || !!orderNeedsReview || !snapshot.scopedDraft || !!busy}
              onClick={() => void act('publish')}
            >
              Publicar
            </button>
            {snapshot.scopedDraft && (
              <button type="button" disabled={!!busy} onClick={() => void act('discard')}>
                Descartar borrador
              </button>
            )}
          </div>
          {(publication || snapshot.publishedRev) && (
            <PublicationStatus
              restaurantId={restaurantId}
              documentId={base.id}
              operationId={publication}
            />
          )}
        </>
      )}
    </section>
  );
}
