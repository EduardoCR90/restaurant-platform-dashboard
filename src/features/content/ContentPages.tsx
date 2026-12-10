import { TranslationEditor } from '../translations/TranslationEditor';
import { StatusBanner } from '../../components/StatusBanner';
import { ActionFeedback } from '../../components/ActionFeedback';
import { EditorialIssues, fieldIssues, revealFirstEditorialError } from './EditorialValidation';
import { allergens } from '../../../shared/allergens';
import { HistoricalSections } from './HistoricalSections';
import { PublicationStatus } from '../publications/PublicationStatus';
import { useUnsavedChanges } from '../../app/UnsavedChanges';
import { canWithdraw, editorialState, editorialLabels } from '../../../shared/editorial-state';
import { useEffect, useState, useRef, useCallback, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  kindSchema,
  singletonIds,
  validateContent,
  type ContentItem,
  type JsonRecord,
  type Snapshot,
} from '../../../shared/content';
import { contentApi } from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { Feedback, Loading } from '../../components/Feedback';
import { contentFields, initialDocument, normalizeDocument, kindLabels } from './fields';
import { FormFields, type ReferenceOptions } from './Fields';
import { BlockEditor } from './BlockEditor';
function canEditLegal(ctx: ReturnType<typeof useRestaurant>) {
  return (
    ctx.restaurant?.status === 'active' &&
    (ctx.data?.admin || ctx.role === 'restaurant_owner' || ctx.role === 'restaurant_manager')
  );
}
const draftSaved = 'Borrador guardado. Todavía no se ha publicado.';

export function ContentGate({
  children,
  legal = false,
  blog = false,
}: {
  children: React.ReactNode;
  legal?: boolean;
  blog?: boolean;
}) {
  const ctx = useRestaurant();
  return (legal ? canEditLegal(ctx) : blog ? ctx.blogAllowed : ctx.contentAllowed) ? (
    <>{children}</>
  ) : (
    <section>
      <p className="eyebrow">Acceso editorial</p>
      <h1>Este espacio no está disponible.</h1>
      <p>
        Necesitas un restaurante activo y permisos de propietario o responsable.
        {!legal && ' El módulo de contenido también debe estar activo.'}
      </p>
      <Link to="/modules">Consultar módulos</Link>
    </section>
  );
}
function ContentNav() {
  return (
    <nav className="section-nav" aria-label="Tipos de contenido">
      {(['page', 'category', 'dish', 'settings', 'story', 'gallery'] as const).map((kind) => (
        <Link
          key={kind}
          to={singletonIds[kind] ? `/content/${kind}/${singletonIds[kind]}` : `/content/${kind}`}
        >
          {kindLabels[kind]}
        </Link>
      ))}
    </nav>
  );
}
export function ContentList() {
  const { kind: raw } = useParams();
  const kind = kindSchema.safeParse(raw);
  const loadedKind = kind.success ? kind.data : null;
  const ctx = useRestaurant();
  const allowed = loadedKind === 'post' ? ctx.blogAllowed : ctx.contentAllowed;
  const [items, setItems] = useState<ContentItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setItems([]);
    if (!loadedKind || !ctx.restaurant || !allowed) {
      setLoading(false);
      return;
    }
    void contentApi
      .list({ action: 'list', kind: loadedKind, restaurantId: ctx.restaurant.id })
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'No se pudo cargar');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadedKind, ctx.restaurant, allowed, retry]);
  if (!kind.success) return <p>Tipo de contenido no válido.</p>;
  const visibleItems = items.filter((item) =>
    item.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <ContentGate blog={loadedKind === 'post'}>
      <ContentNav />
      <p className="eyebrow">Edición y publicación</p>
      <div className="page-heading">
        <h1>{kindLabels[kind.data]}</h1>
        {!singletonIds[kind.data] && (
          <Link className="button primary" to={`/content/${kind.data}/new`}>
            Crear{' '}
            {kind.data === 'page'
              ? 'página'
              : kind.data === 'dish'
                ? 'plato'
                : kind.data === 'post'
                  ? 'entrada'
                  : 'categoría'}{' '}
            ↗
          </Link>
        )}
      </div>
      <p className="lede">
        Tus cambios se guardan como borrador. Publicar los envía al flujo editorial de la web.
      </p>
      <label className="search">
        Buscar
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Nombre o título"
        />
      </label>
      <Feedback error={error} />
      {error && <button onClick={() => setRetry(retry + 1)}>Volver a intentar</button>}
      {ctx.restaurant && (
        <PublicationStatus key={ctx.restaurant.id} restaurantId={ctx.restaurant.id} />
      )}
      {loading ? (
        <Loading />
      ) : (
        <div className="content-list">
          {visibleItems.map((item) => (
            <Link key={item.id} to={`/content/${kind.data}/${item.id}`}>
              <span>
                <strong>{item.title}</strong>
                <small>{editorialLabels[editorialState(item)]}</small>
              </span>
              <span aria-hidden="true">↗</span>
            </Link>
          ))}
          {!!items.length && !visibleItems.length && (
            <p className="empty-note">No hay resultados para esta búsqueda.</p>
          )}
          {!items.length && !error && (
            <p className="empty-note">
              Todavía no hay contenido de este tipo. Crea el primero para comenzar.
            </p>
          )}
        </div>
      )}
    </ContentGate>
  );
}
export function ContentEditor() {
  const guard = useUnsavedChanges();
  const baseline = useRef<JsonRecord>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      guard.setDirty(false);
    };
  }, [guard]);
  const { kind: raw, id } = useParams();
  const parsed = kindSchema.safeParse(raw);
  const kind = parsed.success ? parsed.data : null;
  const ctx = useRestaurant();
  const navigate = useNavigate();
  const location = useLocation();
  const createdDraftMessage = useRef(location.state?.savedDraft === true);
  const allowed =
    kind === 'legal' ? !!canEditLegal(ctx) : kind === 'post' ? ctx.blogAllowed : ctx.contentAllowed;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [document, setDocument] = useState<JsonRecord>({});
  const [options, setOptions] = useState<ReferenceOptions>({ category: [], dish: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [publicationPending, setPublicationPending] = useState(false);
  const [publicationRefresh, setPublicationRefresh] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [activity, setActivity] = useState('');
  const [issues, setIssues] = useState<ReturnType<typeof fieldIssues>>([]);
  const [dirty, setLocalDirty] = useState(false);
  const setDirty = useCallback(
    (value: boolean) => {
      setLocalDirty(value);
      guard.setDirty(value);
    },
    [guard],
  );
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setIssues([]);
    setDirty(false);
    setSnapshot(null);
    setDocument({});
    setOptions({ category: [], dish: [] });
    baseline.current = {};
    setMessage(createdDraftMessage.current ? draftSaved : '');
    createdDraftMessage.current = false;
    if (!kind || !ctx.restaurant || !id || !allowed) {
      setLoading(false);
      return;
    }
    async function load() {
      const restaurantId = ctx.restaurant!.id;
      const [categories, dishes, doc] = await Promise.all([
        kind === 'page' || kind === 'dish'
          ? contentApi.list({ restaurantId, action: 'list', kind: 'category' })
          : [],
        kind === 'page' ? contentApi.list({ restaurantId, action: 'list', kind: 'dish' }) : [],
        id === 'new'
          ? Promise.resolve(null)
          : contentApi.document({ restaurantId, action: 'get', kind: kind!, id: id! }),
      ]);
      if (active) {
        setOptions({
          category: categories.filter((c) => c.published),
          dish: dishes.filter((d) => d.published),
        });
        setSnapshot(doc);
        const loaded =
          doc?.draftRev || doc?.publishedRev
            ? normalizeDocument(kind!, doc.document)
            : initialDocument(kind!);
        baseline.current = loaded;
        setDocument(loaded);
      }
    }
    void load()
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'No se pudo abrir');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind, id, ctx.restaurant, allowed, version, setDirty]);
  if (!kind || !id) return <p>Documento no válido.</p>;
  function change(next: JsonRecord) {
    if (
      kind === 'legal' &&
      Object.keys({ ...document, ...next }).some(
        (key) => key !== 'reviewed' && JSON.stringify(next[key]) !== JSON.stringify(document[key]),
      )
    )
      next = { ...next, reviewed: false };
    setDocument(next);
    setDirty(JSON.stringify(next) !== JSON.stringify(baseline.current));
    setMessage('');
  }
  function showError(reason: unknown, fallback: string) {
    const issues = fieldIssues(reason);
    setIssues(issues);
    setError(
      issues.length
        ? 'Revisa los campos indicados en el formulario.'
        : reason instanceof Error
          ? reason.message
          : fallback,
    );
    if (issues.length) revealFirstEditorialError();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || loading || !dirty || !kind || !ctx.restaurant || (id !== 'new' && !snapshot))
      return;
    const finish = guard.beginOperation();
    setBusy(true);
    setActivity('Guardando borrador…');
    setIssues([]);
    setError('');
    setMessage('');
    try {
      const valid = validateContent(kind, document, 'draft');
      const next = await contentApi.document(
        snapshot
          ? {
              restaurantId: ctx.restaurant.id,
              action: 'save',
              visualContractVersion: 2,
              kind,
              id: snapshot.id,
              draftRev: snapshot.draftRev,
              publishedRev: snapshot.publishedRev,
              document: valid,
            }
          : {
              restaurantId: ctx.restaurant.id,
              action: 'create',
              visualContractVersion: 2,
              kind,
              document: valid,
            },
      );
      if (!mounted.current) return;
      setSnapshot(next);
      baseline.current = normalizeDocument(kind, next.document);
      setDocument(baseline.current);
      setDirty(false);
      setMessage(draftSaved);
      finish();
      if (id === 'new')
        navigate(`/content/${kind}/${next.id}`, { replace: true, state: { savedDraft: true } });
    } catch (e) {
      if (!mounted.current) return;
      showError(e, 'No se pudo guardar el borrador.');
    } finally {
      finish();
      if (mounted.current) {
        setBusy(false);
        setPublicationPending(false);
        setPublicationRefresh((n) => n + 1);
      }
    }
  }
  async function publish() {
    if (busy || !kind || !ctx.restaurant || !snapshot?.draftRev || dirty) return;
    try {
      validateContent(kind, document);
    } catch (reason) {
      setMessage('');
      showError(reason, 'No se puede publicar este borrador.');
      return;
    }
    if (
      !window.confirm(
        '¿Publicar este borrador? Los cambios aparecerán cuando la web termine de actualizarse.',
      )
    )
      return;
    const finish = guard.beginOperation();
    setPublicationPending(true);
    setBusy(true);
    setActivity('Publicando contenido…');
    setIssues([]);
    setError('');
    setMessage('');
    try {
      const next = await contentApi.document({
        restaurantId: ctx.restaurant.id,
        action: 'publish',
        operationId: crypto.randomUUID(),
        kind,
        id: snapshot.id,
        draftRev: snapshot.draftRev,
        publishedRev: snapshot.publishedRev,
      });
      if (!mounted.current) return;
      setSnapshot(next);
      baseline.current = normalizeDocument(kind, next.document);
      setDocument(baseline.current);
      setDirty(false);
      setMessage('Publicación guardada. Puedes seguir la actualización de la web en esta página.');
    } catch (e) {
      if (mounted.current) showError(e, 'No se pudo publicar.');
    } finally {
      finish();
      if (mounted.current) {
        setBusy(false);
        setPublicationPending(false);
        setPublicationRefresh((n) => n + 1);
      }
    }
  }
  async function deletePost() {
    if (
      busy ||
      !snapshot ||
      !ctx.restaurant ||
      !window.confirm('¿Eliminar esta entrada y su borrador? Esta operación es definitiva.')
    )
      return;
    const finish = guard.beginOperation();
    setBusy(true);
    setError('');
    setMessage('');
    setActivity('Eliminando entrada…');
    try {
      await contentApi.deletePost({
        action: 'delete_post',
        kind: 'post',
        restaurantId: ctx.restaurant.id,
        id: snapshot.id,
        draftRev: snapshot.draftRev,
        publishedRev: snapshot.publishedRev,
      });
      setDirty(false);
      finish();
      navigate('/content/post');
    } catch (error) {
      showError(error, 'No se pudo eliminar la entrada.');
    } finally {
      finish();
      if (mounted.current) setBusy(false);
    }
  }
  async function editorialAction(action: 'discard' | 'withdraw' | 'restore') {
    if (busy || !ctx.restaurant || !kind || !id) return;
    const text =
      action === 'discard'
        ? snapshot?.draftRev
          ? snapshot.publishedRev
            ? '¿Descartar el borrador y los cambios locales? Se conservará la versión publicada.'
            : '¿Descartar este documento nunca publicado? Se eliminará únicamente su borrador y los cambios locales.'
          : '¿Descartar los cambios locales sin guardar?'
        : action === 'withdraw'
          ? '¿Ocultar este contenido? Se conservará y podrás volver a publicarlo.' +
            (kind === 'category'
              ? ' Sus platos también dejarán de mostrarse hasta recuperar la categoría.'
              : '')
          : '¿Volver a publicar? Se incorporará el borrador guardado, si existe. Los cambios aparecerán cuando la web termine de actualizarse.';
    if (!window.confirm(text)) return;
    if (action === 'discard' && !snapshot?.draftRev) {
      setDocument(baseline.current);
      setDirty(false);
      setMessage('Cambios locales descartados.');
      return;
    }
    if (!snapshot) return;
    const finish = guard.beginOperation();
    setPublicationPending(action !== 'discard');
    setActivity(action === 'discard' ? 'Descartando cambios…' : 'Guardando publicación…');
    setBusy(true);
    setError('');
    setMessage('');
    const request = {
      restaurantId: ctx.restaurant.id,
      kind,
      id: snapshot.id,
      draftRev: snapshot.draftRev,
      publishedRev: snapshot.publishedRev,
    };
    try {
      const next =
        action === 'discard'
          ? (await contentApi.discard({ ...request, action })).snapshot
          : await contentApi.document({ ...request, action, operationId: crypto.randomUUID() });
      if (!mounted.current) return;
      setDirty(false);
      if (!next) {
        finish();
        navigate(`/content/${kind}`, { replace: true });
        return;
      }
      setSnapshot(next);
      baseline.current =
        next.draftRev || next.publishedRev
          ? normalizeDocument(kind, next.document)
          : initialDocument(kind);
      setDocument(baseline.current);
      setMessage(
        action === 'discard'
          ? next.publishedRev
            ? 'Borrador descartado. Se ha recuperado la versión anterior.'
            : 'Borrador descartado. Puedes crear uno nuevo.'
          : action === 'withdraw'
            ? 'Retirada guardada. El contenido se ocultará al actualizarse la web.'
            : 'Publicación guardada. Puedes seguir la actualización de la web en esta página.',
      );
    } catch (e) {
      if (mounted.current)
        setError(e instanceof Error ? e.message : 'No se pudo completar la operación');
    } finally {
      finish();
      if (mounted.current) {
        setBusy(false);
        setPublicationPending(false);
        setPublicationRefresh((n) => n + 1);
      }
    }
  }
  return (
    <ContentGate legal={kind === 'legal'} blog={kind === 'post'}>
      {kind !== 'legal' && <ContentNav />}
      {kind === 'settings' && document.isFictional === true && (
        <StatusBanner
          tone="pending"
          title="Tu web contiene material de ejemplo y está fuera de indexación."
          description="Personaliza sus textos, imágenes, carta, alérgenos y contacto antes de lanzarla. Revisa también la indexación de cada página."
        />
      )}
      <p className="eyebrow">{kindLabels[kind]}</p>
      {snapshot && id !== 'new' && ctx.restaurant && (
        <TranslationEditor
          key={ctx.restaurant.id + ':' + snapshot.id}
          restaurantId={ctx.restaurant.id}
          kind={kind}
          documentId={snapshot.id}
          disabled={dirty || busy}
          sourceRevision={snapshot.draftRev ?? snapshot.publishedRev}
          refreshed={async () => {
            const next = await contentApi.document({
              restaurantId: ctx.restaurant!.id,
              action: 'get',
              kind,
              id: snapshot.id,
            });
            if (mounted.current) setSnapshot(next);
          }}
        />
      )}

      <div className="page-heading">
        <h1>
          {id === 'new'
            ? 'Crear contenido'
            : String(document.title || document.name || kindLabels[kind])}
        </h1>
        <span className="badge">
          {snapshot && (snapshot.draftRev || snapshot.publishedRev)
            ? editorialLabels[
                editorialState({
                  draft: !!snapshot.draftRev,
                  published: !!snapshot.publishedRev,
                  withdrawn: snapshot.withdrawn,
                })
              ]
            : 'Nuevo · sin guardar'}
        </span>
      </div>
      {loading ? (
        <Loading />
      ) : (
        <>
          {!snapshot && !Object.keys(document).length && error && <Feedback error={error} />}
          <div className="editor-actions">
            <button
              onClick={() => {
                if (!dirty || window.confirm('Perderás los cambios sin guardar. ¿Recargar?'))
                  setVersion(version + 1);
              }}
              disabled={busy}
            >
              Recargar documento
            </button>
            <span className="muted">
              {dirty
                ? 'Cambios locales sin guardar'
                : snapshot?.draftRev
                  ? 'Borrador guardado'
                  : 'Sin cambios locales'}
            </span>
          </div>
          {snapshot?.withdrawn && snapshot.draftRev && (
            <p>Hay cambios guardados pendientes. Volver a publicar incorporará ese borrador.</p>
          )}
          {!!snapshot?.publishedRev && !!snapshot.draftRev && !snapshot.withdrawn && (
            <p>Publica o descarta el borrador pendiente antes de retirar el contenido.</p>
          )}
          <p className="muted">
            Guardar un borrador no cambia tu web. Después de publicar, consulta «Actualización de la
            web».
          </p>
          {(!error || Object.keys(document).length > 0) && (
            <EditorialIssues.Provider value={issues}>
              <form className="editor-form" onSubmit={save} noValidate>
                {kind === 'page' && (
                  <p>
                    Sin bloques se conserva la composición original de las páginas habituales.
                    Añadir bloques sustituye esa composición completa; no los añadas para cambiar
                    solo un texto.
                  </p>
                )}
                {kind === 'settings' && snapshot?.visualContractVersion !== 2 && (
                  <StatusBanner
                    tone="pending"
                    title="La configuración visual estará disponible al completar la actualización del servidor."
                    description="Recarga el documento después."
                  />
                )}
                {!ctx.data?.admin && (
                  <p className="muted">
                    Puedes editar contenidos, orden y visibilidad. El diseño global, el branding y
                    la estructura los configura Super Admin.
                  </p>
                )}
                {snapshot?.permissions?.designDraft && !snapshot.permissions.manageDesign && (
                  <StatusBanner
                    tone="pending"
                    title="Este borrador incluye cambios de diseño de Super Admin."
                    description="Su publicación o descarte requiere Super Admin."
                  />
                )}
                {kind === 'legal' && (
                  <div>
                    <p>
                      Los textos generados son borradores. Confirma los datos, los tratamientos y la
                      revisión jurídica antes de publicar.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        change({
                          ...document,
                          notice:
                            document.notice ||
                            `Este sitio presenta la actividad de ${document.ownerName || '[titular]'}. Contacto: ${document.email || '[correo del titular]'}.\n\n[Describe la actividad, las condiciones de uso y la información específica que resulte aplicable.]`,
                          privacy:
                            document.privacy ||
                            `Responsable: ${document.controller || '[responsable del tratamiento]'}.\n\n[Describe cada tratamiento, su finalidad y base jurídica, destinatarios, transferencias, conservación, derechos y vías de reclamación.]`,
                          cookies:
                            document.cookies ||
                            '[Describe las tecnologías que realmente usa este sitio, sus finalidades, duración y responsables. Indica cómo modificar o retirar el consentimiento cuando corresponda.]',
                          reviewed: false,
                        })
                      }
                    >
                      Completar textos vacíos con un borrador
                    </button>
                  </div>
                )}
                <fieldset disabled={busy}>
                  {kind === 'dish' && (
                    <fieldset>
                      <legend>Alérgenos confirmados del producto</legend>
                      {Object.entries(allergens).map(([code, label]) => {
                        const choices = Array.isArray(document.allergenCodes)
                          ? document.allergenCodes
                          : [];
                        return (
                          <label key={code}>
                            <input
                              type="checkbox"
                              checked={choices.includes(code)}
                              onChange={(event) =>
                                change({
                                  ...document,
                                  allergenCodes: event.target.checked
                                    ? [...choices, code]
                                    : choices.filter((value) => value !== code),
                                })
                              }
                            />
                            {label}
                          </label>
                        );
                      })}
                    </fieldset>
                  )}
                  <FormFields
                    definitions={contentFields(
                      kind,
                      document,
                      snapshot?.visualContractVersion === 2,
                      ctx.data?.admin === true && snapshot?.permissions?.manageDesign === true,
                    )}
                    value={document}
                    onChange={change}
                    options={options}
                  />
                  {kind === 'page' && snapshot?.visualContractVersion === 2 && (
                    <HistoricalSections document={document} onChange={change} />
                  )}
                  {kind === 'page' && (
                    <BlockEditor
                      manageDesign={
                        ctx.data?.admin === true &&
                        (id === 'new' || snapshot?.permissions?.manageDesign === true)
                      }
                      visualEnabled={snapshot?.visualContractVersion === 2}
                      historical={['inicio', 'carta', 'restaurante', 'reservas'].includes(
                        String((document.slug as { current?: string })?.current),
                      )}
                      value={document.blocks}
                      onChange={(blocks) => change({ ...document, blocks })}
                      options={options}
                    />
                  )}
                </fieldset>
                <div className="save-bar">
                  <button className="primary" disabled={busy || !dirty}>
                    Guardar borrador
                  </button>
                  {!snapshot?.withdrawn && (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        dirty ||
                        !snapshot?.draftRev ||
                        (!!snapshot.permissions?.designDraft && !snapshot.permissions.manageDesign)
                      }
                      onClick={() => void publish()}
                    >
                      Publicar cambios ↗
                    </button>
                  )}
                  {(dirty || snapshot?.draftRev) && (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        (!!snapshot?.permissions?.designDraft && !snapshot.permissions.manageDesign)
                      }
                      onClick={() => void editorialAction('discard')}
                    >
                      Descartar cambios
                    </button>
                  )}
                  {snapshot?.publishedRev &&
                    canWithdraw(kind, document) &&
                    (snapshot.withdrawn ? (
                      <button
                        type="button"
                        disabled={
                          busy ||
                          dirty ||
                          (!!snapshot.permissions?.designDraft &&
                            !snapshot.permissions.manageDesign)
                        }
                        onClick={() => void editorialAction('restore')}
                      >
                        Volver a publicar
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || dirty || !!snapshot.draftRev}
                        onClick={() => void editorialAction('withdraw')}
                      >
                        Retirar de publicación
                      </button>
                    ))}
                  {kind === 'post' &&
                    snapshot &&
                    (snapshot.withdrawn || !snapshot.publishedRev) && (
                      <button
                        type="button"
                        disabled={busy || dirty}
                        onClick={() => void deletePost()}
                      >
                        Eliminar entrada
                      </button>
                    )}
                  <small>
                    {kind === 'post'
                      ? 'Retira una entrada visible antes de eliminarla.'
                      : 'Las páginas publicadas se pueden retirar.'}
                  </small>
                </div>
                <ActionFeedback
                  activity={busy ? activity : ''}
                  error={error}
                  message={message}
                  draft={message === draftSaved}
                />
                {ctx.restaurant && id !== 'new' && (
                  <PublicationStatus
                    key={`${ctx.restaurant.id}:${id}`}
                    restaurantId={ctx.restaurant.id}
                    documentId={id}
                    publishing={publicationPending}
                    refresh={publicationRefresh}
                  />
                )}
              </form>
            </EditorialIssues.Provider>
          )}
        </>
      )}
    </ContentGate>
  );
}
