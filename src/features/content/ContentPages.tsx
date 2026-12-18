import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { ImageField } from './Fields';
import { LogoPicker } from './LogoPicker';
import { logoBase64 } from './logo-file';
import { sanityBrandingAsset } from './branding-assets';
import { PageAvailability } from './PageAvailability';
import { TranslationEditor } from '../translations/TranslationEditor';
import { StatusBanner } from '../../components/StatusBanner';
import { ActionFeedback } from '../../components/ActionFeedback';
import { EditorialIssues, fieldIssues, revealFirstEditorialError } from './EditorialValidation';
import { EditorialForm } from './EditorialForm';
import { ComponentDocsBanner } from './ComponentLibrary';
import { HistoricalSections } from './HistoricalSections';
import { PublicationStatus } from '../publications/PublicationStatus';
import { useUnsavedChanges } from '../../app/UnsavedChanges';
import { canWithdraw, editorialState, editorialLabels } from '../../../shared/editorial-state';
import { useEffect, useState, useRef, useCallback, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  appearanceFields,
  originalCompositionSlugs,
  kindSchema,
  singletonIds,
  validateContent,
  type ContentItem,
  type JsonRecord,
  type Snapshot,
} from '../../../shared/content';
import { contentApi, type Restaurant } from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { Feedback, Loading } from '../../components/Feedback';
import { contentFields, initialDocument, normalizeDocument, kindLabels } from './fields';
import type { ReferenceOptions } from './Fields';
import { MenuQr } from './MenuQr';
import { ThemeEditor } from './ThemeEditor';
import { BlockEditor } from './BlockEditor';
import { BlogWizard, blogIssueStep, issuesInBlogStep } from './BlogWizard';
const draftSaved = 'Borrador guardado. Estos cambios todavía no son públicos.';
const currency = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const filterStateLabels = {
  published: 'Publicado',
  draft: 'Borrador',
  pending: 'Pendiente',
  withdrawn: 'Retirado',
};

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
  return (legal ? ctx.legalAllowed : blog ? ctx.blogAllowed : ctx.contentAllowed) ? (
    <>{children}</>
  ) : (
    <section>
      <p className="eyebrow">Acceso editorial</p>
      <h1>Este espacio no está disponible.</h1>
      <p>Consulta con el administrador de tu restaurante si necesitas acceso a esta sección.</p>
      <Link to="/">Volver a Vista general</Link>
    </section>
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
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [stateFilter, setStateFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [categories, setCategories] = useState<ContentItem[]>([]);
  const [categoryOrdering, setCategoryOrdering] = useState(false);
  useEffect(() => {
    if (loadedKind !== 'category' || !ctx.restaurant || !allowed) return;
    let active = true;
    void contentApi
      .document({
        action: 'get',
        restaurantId: ctx.restaurant.id,
        kind: 'settings',
        id: 'restaurant-settings',
      })
      .then((result) => {
        if (active) setCategoryOrdering(!!result.schedulingAvailable && !!result.publishedRev);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [loadedKind, ctx.restaurant, allowed]);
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
    const restaurantId = ctx.restaurant.id;
    void Promise.all([
      contentApi.list({ action: 'list', kind: loadedKind, restaurantId }),
      loadedKind === 'dish'
        ? contentApi.list({ action: 'list', kind: 'category', restaurantId })
        : [],
    ])
      .then(([data, categories]) => {
        if (active) {
          setItems(data);
          setCategories(categories);
        }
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
  const visibleItems = items.filter(
    (item) =>
      item.title.toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es')) &&
      (!stateFilter || editorialState(item) === stateFilter) &&
      (!categoryFilter || item.categoryId === categoryFilter) &&
      (!availabilityFilter || item.available === (availabilityFilter === 'yes')),
  );
  return (
    <ContentGate blog={loadedKind === 'post'}>
      <p className="eyebrow">Edición y publicación</p>
      <div className={categoryOrdering ? 'page-heading category-list-heading' : 'page-heading'}>
        <h1>{kindLabels[kind.data]}</h1>
        {categoryOrdering && (
          <Link className="button" to="/content/category/order">
            Ordenar categorías
          </Link>
        )}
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
      <div className="list-filters">
        <label className="search">
          Buscar
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nombre o título"
          />
        </label>
        <div>
          <label htmlFor="list-state">Estado editorial</label>
          <select
            id="list-state"
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value)}
          >
            <option value="">Todos los estados</option>
            {Object.entries(filterStateLabels).map(([state, label]) => (
              <option key={state} value={state}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {kind.data === 'dish' && (
          <>
            <div>
              <label htmlFor="list-category">Categoría</label>
              <select
                id="list-category"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="">Todas las categorías</option>
                {categories.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="list-availability">Disponibilidad</label>
              <select
                id="list-availability"
                value={availabilityFilter}
                onChange={(event) => setAvailabilityFilter(event.target.value)}
              >
                <option value="">Todas</option>
                <option value="yes">Disponible</option>
                <option value="no">No disponible</option>
              </select>
            </div>
          </>
        )}
      </div>
      {kind.data === 'page' && (
        <p>
          <Link to="/documentacion-componentes">Consultar la guía de componentes</Link>
        </p>
      )}
      {kind.data === 'dish' &&
        (ctx.role === 'restaurant_owner' || ctx.data?.admin) &&
        ctx.restaurant && <MenuQr key={ctx.restaurant.id} />}
      <Feedback error={error} />
      {error && <button onClick={() => setRetry(retry + 1)}>Volver a intentar</button>}
      {loading ? (
        <Loading />
      ) : (
        <div className="content-list">
          {visibleItems.map((item) => (
            <Link key={item.id} to={`/content/${kind.data}/${item.id}`}>
              <span>
                <strong>{item.title}</strong>
                <small>{editorialLabels[editorialState(item)]}</small>
                {kind.data === 'dish' && (
                  <small>
                    {[
                      categories.find((category) => category.id === item.categoryId)?.title ||
                        'Sin categoría indicada',
                      item.price === undefined
                        ? 'Sin precio indicado'
                        : currency.format(item.price),
                      item.available === undefined
                        ? 'Disponibilidad sin indicar'
                        : item.available
                          ? 'Disponible'
                          : 'No disponible',
                    ].join(' · ')}
                  </small>
                )}
              </span>
              <span aria-hidden="true">↗</span>
            </Link>
          ))}
          {!!items.length && !visibleItems.length && (
            <p className="empty-note">No hay resultados para esta búsqueda.</p>
          )}
          {!items.length && !error && (
            <p className="empty-note">Aún no hay {kindLabels[kind.data].toLowerCase()}.</p>
          )}
        </div>
      )}
      {kind.data === 'page' && ctx.restaurant && (
        <details
          className="editor-group"
          onToggle={(event) => {
            if (event.currentTarget.open) setAvailabilityOpen(true);
          }}
        >
          <summary>Páginas públicas</summary>
          {availabilityOpen && (
            <PageAvailability key={ctx.restaurant.id} restaurantId={ctx.restaurant.id} />
          )}
        </details>
      )}
      {ctx.restaurant && (
        <details className="editor-group">
          <summary>Historial de actualizaciones</summary>
          <PublicationStatus key={ctx.restaurant.id} restaurantId={ctx.restaurant.id} />
        </details>
      )}
    </ContentGate>
  );
}
export function ContentEditor({ appearanceTarget }: { appearanceTarget?: Restaurant } = {}) {
  const guard = useUnsavedChanges();
  const { confirm, toast } = useEditorialFeedback();
  const baseline = useRef<JsonRecord>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      guard.setDirty(false);
    };
  }, [guard]);
  const params = useParams();
  const id = appearanceTarget ? 'restaurant-settings' : params.id;
  const parsed = kindSchema.safeParse(appearanceTarget ? 'settings' : params.kind);
  const kind = parsed.success ? parsed.data : null;
  const ctx = useRestaurant();
  const restaurant = appearanceTarget ?? ctx.restaurant;
  const navigate = useNavigate();
  const location = useLocation();
  const createdDraftMessage = useRef(location.state?.savedDraft === true);
  const allowed = appearanceTarget
    ? ctx.data?.admin === true && appearanceTarget.status === 'active'
    : kind === 'legal'
      ? !!ctx.legalAllowed
      : kind === 'post'
        ? ctx.blogAllowed
        : ctx.contentAllowed;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [postStep, setPostStep] = useState<number>(location.state?.postStep ?? 0);
  const [postImageBusy, setPostImageBusy] = useState(false);
  const [pendingLogo, setPendingLogo] = useState<Blob | null>(null);
  const scope = appearanceTarget ? ('appearance' as const) : undefined;
  const [preparingLogo, setPreparingLogo] = useState(false);
  const [document, setDocument] = useState<JsonRecord>({});
  const [options, setOptions] = useState<ReferenceOptions>({ category: [], dish: [] });
  const hasDraft = scope ? snapshot?.appearanceDraft === true : !!snapshot?.draftRev;
  const globalCategoryOrder = !scope && kind === 'category' && snapshot?.schedulingAvailable;
  const visualSchedule =
    !scope && kind === 'settings' && snapshot?.schedulingAvailable && !!snapshot.publishedRev;
  const appearanceUnavailable = !!scope && snapshot?.appearanceDraft === undefined;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [trackedPublication, setTrackedPublication] = useState<string>();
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
    setPostStep(location.state?.postStep ?? 0);
    setPostImageBusy(false);
  }, [id, restaurant?.id, location.state]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setIssues([]);
    setDirty(false);
    setSnapshot(null);
    setPendingLogo(null);
    setDocument({});
    setOptions({ category: [], dish: [] });
    baseline.current = {};
    setMessage(createdDraftMessage.current ? draftSaved : '');
    createdDraftMessage.current = false;
    if (!kind || !restaurant || !id || !allowed) {
      setLoading(false);
      return;
    }
    async function load() {
      const restaurantId = restaurant!.id;
      const [categories, dishes, doc] = await Promise.all([
        kind === 'page' || kind === 'dish'
          ? contentApi.list({ restaurantId, action: 'list', kind: 'category' })
          : [],
        kind === 'page' ? contentApi.list({ restaurantId, action: 'list', kind: 'dish' }) : [],
        id === 'new'
          ? Promise.resolve(null)
          : contentApi.document({ restaurantId, action: 'get', scope, kind: kind!, id: id! }),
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
  }, [kind, id, restaurant, allowed, version, setDirty, scope]);
  useEffect(() => {
    if (!loading && location.hash === '#horarios')
      window.document.getElementById('horarios')?.scrollIntoView({ block: 'start' });
  }, [loading, location.hash]);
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
    if (kind === 'post')
      setIssues((items) =>
        items.filter(
          (issue) =>
            typeof issue.path[0] !== 'string' || next[issue.path[0]] === document[issue.path[0]],
        ),
      );
    setDirty(!!pendingLogo || JSON.stringify(next) !== JSON.stringify(baseline.current));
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
    if (issues.length) {
      const target = kind === 'post' ? blogIssueStep(issues) : -1;
      if (target >= 0) setPostStep(target);
      revealFirstEditorialError();
    }
  }
  function changePostStep(direction: -1 | 1) {
    if (direction === 1) {
      try {
        validateContent('post', document);
      } catch (reason) {
        const errors = issuesInBlogStep(fieldIssues(reason), postStep);
        if (errors.length) {
          setIssues(errors);
          revealFirstEditorialError();
          return;
        }
      }
    }
    setIssues([]);
    setPostStep(postStep + direction);
    requestAnimationFrame(() =>
      window.document.querySelector<HTMLElement>('[data-blog-step-heading]')?.focus(),
    );
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      busy ||
      preparingLogo ||
      postImageBusy ||
      appearanceUnavailable ||
      loading ||
      !dirty ||
      !kind ||
      !restaurant ||
      (id !== 'new' && !snapshot)
    )
      return;
    const finish = guard.beginOperation();
    setBusy(true);
    setActivity('Guardando borrador…');
    setIssues([]);
    setError('');
    setMessage('');
    try {
      const valid = scope
        ? Object.fromEntries(
            appearanceFields
              .filter((field) => field in document)
              .map((field) => [field, document[field]]),
          )
        : validateContent(kind, document, 'draft');
      if (pendingLogo) {
        const asset = await contentApi.uploadLogo(restaurant.id, await logoBase64(pendingLogo));
        valid.logo = {
          _type: 'editorialImage',
          asset: { _type: 'reference', _ref: asset._id },
          alt: restaurant.name,
        };
      }
      const next = await contentApi.document(
        snapshot
          ? {
              restaurantId: restaurant.id,
              action: 'save',
              scope,
              visualContractVersion: 2,
              ...(kind === 'settings' && snapshot.semanticPalette
                ? { paletteContractVersion: 1 }
                : {}),
              kind,
              id: snapshot.id,
              draftRev: snapshot.draftRev,
              publishedRev: snapshot.publishedRev,
              document: valid,
            }
          : {
              restaurantId: restaurant.id,
              action: 'create',
              visualContractVersion: 2,
              kind,
              document: valid,
            },
      );
      if (!mounted.current) return;
      setSnapshot(next);
      setPendingLogo(null);
      baseline.current = normalizeDocument(kind, next.document);
      setDocument(baseline.current);
      setDirty(false);
      setMessage(draftSaved);
      toast('Se guardaron los cambios.');
      finish();
      if (id === 'new')
        navigate(`/content/${kind}/${next.id}`, {
          replace: true,
          state: { savedDraft: true, ...(kind === 'post' ? { postStep } : {}) },
        });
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
    if (
      busy ||
      preparingLogo ||
      postImageBusy ||
      !hasDraft ||
      !kind ||
      !restaurant ||
      !snapshot?.draftRev ||
      dirty
    )
      return;
    try {
      if (!scope) validateContent(kind, document);
    } catch (reason) {
      setMessage('');
      showError(reason, 'No se puede publicar este borrador.');
      return;
    }
    const allergenReview =
      kind === 'dish' && (!Array.isArray(document.allergenCodes) || !document.allergenCodes.length)
        ? ' La lista de grupos oficiales está vacía. Revisa los ingredientes y el detalle libre antes de continuar.'
        : '';
    if (
      !(await confirm({
        title: '¿Publicar este borrador?',
        description:
          'Los cambios aparecerán cuando la web termine de actualizarse.' +
          allergenReview +
          (scope ? ' Se publicarán solo la apariencia y la marca.' : ''),
        action: 'Publicar',
      }))
    )
      return;
    const finish = guard.beginOperation();
    setPublicationPending(true);
    const operationId = crypto.randomUUID();
    setTrackedPublication(operationId);
    setBusy(true);
    setActivity('Publicando contenido…');
    setIssues([]);
    setError('');
    setMessage('');
    try {
      const next = await contentApi.document({
        restaurantId: restaurant.id,
        action: 'publish',
        scope,
        operationId,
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
      if (scope === 'appearance') ctx.notifyWebsiteChanged(restaurant.id);
      setMessage('Publicación guardada. Puedes seguir la actualización de la web en esta página.');
      toast('La actualización de la web está en curso.');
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
      !restaurant ||
      !(await confirm({
        title: '¿Eliminar esta entrada?',
        description: 'También se eliminará su borrador. Esta operación es definitiva.',
        action: 'Eliminar',
      }))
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
        restaurantId: restaurant.id,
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
    if (busy || preparingLogo || appearanceUnavailable || !restaurant || !kind || !id) return;
    const text =
      action === 'discard'
        ? hasDraft
          ? snapshot?.publishedRev
            ? '¿Descartar el borrador y los cambios locales? Se conservará la versión publicada.'
            : '¿Descartar este documento nunca publicado? Se eliminará únicamente su borrador y los cambios locales.'
          : '¿Descartar los cambios locales sin guardar?'
        : action === 'withdraw'
          ? '¿Ocultar este contenido? Se conservará y podrás volver a publicarlo.' +
            (kind === 'category'
              ? ' Sus platos también dejarán de mostrarse hasta recuperar la categoría.'
              : '')
          : '¿Volver a publicar? Se incorporará el borrador guardado, si existe. Los cambios aparecerán cuando la web termine de actualizarse.';
    const [title, description] = text.split(/(?<=\?) /, 2);
    if (
      !(await confirm({
        title,
        description,
        action: { discard: 'Descartar', withdraw: 'Ocultar', restore: 'Publicar' }[action],
      }))
    )
      return;
    if (action === 'discard' && !hasDraft) {
      setPendingLogo(null);
      setDocument(baseline.current);
      setDirty(false);
      setMessage('Cambios locales descartados.');
      return;
    }
    if (!snapshot) return;
    const finish = guard.beginOperation();
    setPublicationPending(action !== 'discard');
    const operationId = action === 'discard' ? undefined : crypto.randomUUID();
    if (operationId) setTrackedPublication(operationId);
    setActivity(action === 'discard' ? 'Descartando cambios…' : 'Guardando publicación…');
    setBusy(true);
    setError('');
    setMessage('');
    const request = {
      restaurantId: restaurant.id,
      kind,
      id: snapshot.id,
      draftRev: snapshot.draftRev,
      publishedRev: snapshot.publishedRev,
    };
    try {
      const next =
        action === 'discard'
          ? (await contentApi.discard({ ...request, action, scope })).snapshot
          : await contentApi.document({ ...request, action, operationId });
      if (!mounted.current) return;
      setPendingLogo(null);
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
  if (appearanceTarget && !allowed)
    return <p>La edición visual requiere un restaurante activo y permisos de Super Admin.</p>;
  const Heading = appearanceTarget ? 'h3' : 'h1';
  const content = (
    <>
      {kind !== 'legal' && !singletonIds[kind] && (
        <Link to={`/content/${kind}`}>← Volver a {kindLabels[kind].toLowerCase()}</Link>
      )}
      {!appearanceTarget && kind === 'settings' && document.isFictional === true && (
        <StatusBanner
          tone="pending"
          title="Tu web contiene material de ejemplo y está fuera de indexación."
          description="Personaliza sus textos, imágenes, carta, alérgenos y contacto antes de lanzarla. Revisa también la indexación de cada página."
        />
      )}
      {kind !== 'settings' && <p className="eyebrow">{kindLabels[kind]}</p>}

      <div className="page-heading">
        <Heading>
          {appearanceTarget
            ? 'Identidad de la web'
            : id === 'new'
              ? (
                  {
                    dish: 'Crear plato',
                    category: 'Crear categoría',
                    page: 'Crear página',
                    post: 'Crear entrada',
                  } as Partial<Record<string, string>>
                )[kind] || 'Crear contenido'
              : String(document.title || document.name || kindLabels[kind])}
        </Heading>
        <span className="badge">
          {snapshot && (snapshot.draftRev || snapshot.publishedRev)
            ? editorialLabels[
                editorialState({
                  draft: hasDraft,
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
          {globalCategoryOrder && (
            <Link className="button" to="/content/category/order">
              Ordenar categorías
            </Link>
          )}
          {visualSchedule && (
            <section id="horarios" className="editor-group schedule-link">
              <h2>Horarios y cierres</h2>
              <p>Edita los días de apertura, los tramos y los cierres especiales.</p>
              <Link className="button" to="/content/settings/schedule">
                Editar horarios y cierres
              </Link>
            </section>
          )}
          {!snapshot && !Object.keys(document).length && error && <Feedback error={error} />}
          <div className="editor-actions">
            <button
              onClick={async () => {
                if (
                  !dirty ||
                  (await confirm({
                    title: '¿Recargar el documento?',
                    description: 'Perderás los cambios locales sin guardar.',
                    action: 'Recargar',
                  }))
                )
                  setVersion(version + 1);
              }}
              disabled={busy}
            >
              Recargar documento
            </button>
            <span className="muted">
              {dirty
                ? 'Cambios sin guardar. La web todavía no cambia.'
                : hasDraft
                  ? 'Borrador guardado'
                  : 'Sin cambios locales'}
            </span>
          </div>
          {snapshot?.withdrawn && snapshot.draftRev && (
            <p>Hay cambios guardados pendientes. Volver a publicar incorporará ese borrador.</p>
          )}
          {!scope && !!snapshot?.publishedRev && !!snapshot.draftRev && !snapshot.withdrawn && (
            <p>Publica o descarta el borrador pendiente antes de retirar el contenido.</p>
          )}
          {kind !== 'post' && (
            <p className="muted">
              Guardar un borrador no cambia tu web. Después de publicar, consulta «Actualización de
              la web».
            </p>
          )}
          {(!error || Object.keys(document).length > 0) && (
            <EditorialIssues.Provider value={issues}>
              <form
                className={kind === 'post' ? 'editor-form blog-editor-form' : 'editor-form'}
                onSubmit={save}
                noValidate
              >
                {kind === 'settings' && snapshot?.visualContractVersion !== 2 && (
                  <StatusBanner
                    tone="pending"
                    title="La configuración visual estará disponible al completar la actualización del servidor."
                    description="Recarga el documento después."
                  />
                )}
                {snapshot?.permissions?.designDraft && !snapshot.permissions.manageDesign && (
                  <StatusBanner
                    tone="pending"
                    title="Este borrador incluye cambios de diseño de Super Admin."
                    description="Su publicación o descarte requiere Super Admin."
                  />
                )}
                <fieldset disabled={busy}>
                  {scope &&
                    !appearanceUnavailable &&
                    snapshot?.permissions?.manageDesign === true && (
                      <fieldset>
                        <LogoPicker
                          value={pendingLogo}
                          current={sanityBrandingAsset(
                            document.logo,
                            ctx.data?.integrations.find(
                              (item) => item.restaurant_id === restaurant?.id,
                            ),
                          )}
                          disabled={busy}
                          onBusy={setPreparingLogo}
                          onChange={(logo) => {
                            setPendingLogo(logo);
                            setDirty(
                              !!logo ||
                                JSON.stringify(document) !== JSON.stringify(baseline.current),
                            );
                          }}
                        />
                        {document.logo != null && !pendingLogo && (
                          <button type="button" onClick={() => change({ ...document, logo: null })}>
                            Restablecer logotipo de CodeCanario
                          </button>
                        )}
                      </fieldset>
                    )}
                  {scope &&
                    !appearanceUnavailable &&
                    snapshot?.permissions?.manageDesign === true && (
                      <fieldset>
                        <legend>Imagen social predeterminada</legend>
                        <p>
                          La web comparte el logotipo cuando no tiene una imagen social
                          personalizada.
                        </p>
                        <ImageField
                          restaurantId={restaurant?.id}
                          value={document.socialImage}
                          removable
                          restoreLabel="Usar logotipo del restaurante"
                          onBusy={setPreparingLogo}
                          onChange={(socialImage) => change({ ...document, socialImage })}
                        />
                      </fieldset>
                    )}
                  {scope &&
                    !snapshot?.publishedRev &&
                    snapshot &&
                    (ctx.restaurant?.id === restaurant?.id ? (
                      <Link to="/content/settings/restaurant-settings">
                        Completar y publicar Datos y horarios
                      </Link>
                    ) : (
                      <p>
                        Selecciona este restaurante en el selector y abre Datos y horarios para
                        publicar su ficha inicial.
                      </p>
                    ))}
                  {appearanceTarget ? (
                    !appearanceUnavailable &&
                    snapshot?.permissions?.manageDesign === true &&
                    snapshot.semanticPalette ? (
                      <ThemeEditor
                        value={document.theme}
                        onChange={(theme) => change({ ...document, theme })}
                        semanticPalette
                        provisionedPreset={snapshot.provisionedPreset}
                      />
                    ) : (
                      <StatusBanner
                        tone="pending"
                        title="La configuración cromática necesita la versión actual del servidor editorial."
                      />
                    )
                  ) : kind === 'post' ? (
                    <BlogWizard
                      value={document}
                      onChange={change}
                      busy={busy}
                      step={postStep}
                      onImageBusy={setPostImageBusy}
                    />
                  ) : (
                    <EditorialForm
                      kind={kind}
                      definitions={contentFields(
                        kind,
                        document,
                        snapshot?.visualContractVersion === 2,
                        ctx.data?.admin === true && snapshot?.permissions?.manageDesign === true,
                      ).filter(
                        (field) =>
                          !(globalCategoryOrder && field.name === 'order') &&
                          !(visualSchedule && field.name === 'hours'),
                      )}
                      value={document}
                      onChange={change}
                      options={options}
                      legalDraft={
                        kind === 'legal' ? (
                          <div>
                            <p>
                              Los textos generados son borradores. Confirma los datos, los
                              tratamientos y la revisión jurídica antes de publicar.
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
                        ) : undefined
                      }
                    />
                  )}
                  {kind === 'page' && (
                    <details className="editor-group">
                      <summary>Bloques y composición de la página</summary>
                      <ComponentDocsBanner />
                      {snapshot?.visualContractVersion === 2 && (
                        <HistoricalSections document={document} onChange={change} />
                      )}
                      <BlockEditor
                        canEditBlocks={
                          id === 'new' ||
                          snapshot?.permissions?.editPageBlocks === true ||
                          snapshot?.permissions?.manageDesign === true
                        }
                        visualEnabled={id === 'new' || snapshot?.visualContractVersion === 2}
                        historical={originalCompositionSlugs.has(
                          String((document.slug as { current?: string })?.current),
                        )}
                        value={document.blocks}
                        onChange={(blocks) => change({ ...document, blocks })}
                        options={options}
                      />
                    </details>
                  )}
                </fieldset>
                <div className={kind === 'post' ? 'save-bar blog-save-bar' : 'save-bar'}>
                  {kind === 'post' && (
                    <div className="blog-step-actions">
                      {postStep > 0 && (
                        <button
                          type="button"
                          disabled={busy || postImageBusy}
                          onClick={() => changePostStep(-1)}
                        >
                          Anterior
                        </button>
                      )}
                      {postStep < 2 && (
                        <button
                          type="button"
                          className="primary"
                          disabled={busy || postImageBusy}
                          onClick={() => changePostStep(1)}
                        >
                          Siguiente
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    className="primary"
                    disabled={
                      busy || preparingLogo || postImageBusy || appearanceUnavailable || !dirty
                    }
                  >
                    Guardar borrador
                  </button>
                  {!snapshot?.withdrawn && (kind !== 'post' || postStep === 2) && (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        preparingLogo ||
                        postImageBusy ||
                        dirty ||
                        !hasDraft ||
                        (!!snapshot?.permissions?.designDraft &&
                          !snapshot?.permissions?.manageDesign)
                      }
                      onClick={() => void publish()}
                    >
                      Publicar cambios ↗
                    </button>
                  )}
                  {(dirty || hasDraft) && (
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
                    (kind !== 'post' || postStep === 2) &&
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
                    {dirty
                      ? 'Guarda el borrador para habilitar la publicación.'
                      : !snapshot?.draftRev
                        ? 'Publicar cambios se habilita cuando hay un borrador guardado.'
                        : snapshot.permissions?.designDraft && !snapshot.permissions.manageDesign
                          ? 'Este borrador requiere revisión de Super Admin.'
                          : 'Publicar cambios solicita la actualización de la web.'}
                  </small>
                </div>
                <ActionFeedback
                  activity={busy ? activity : ''}
                  error={error}
                  message={message}
                  draft={message === draftSaved}
                />
                {restaurant && id !== 'new' && message && (
                  <p>
                    <a href="#actualizacion-web">Consultar Actualización de la web</a>
                  </p>
                )}
                {restaurant && id !== 'new' && (
                  <PublicationStatus
                    key={`${restaurant.id}:${id}`}
                    restaurantId={restaurant.id}
                    documentId={id}
                    publishing={publicationPending}
                    operationId={trackedPublication}
                    anchor="actualizacion-web"
                    refresh={publicationRefresh}
                  />
                )}
              </form>
              {!appearanceTarget && snapshot && id !== 'new' && restaurant && (
                <TranslationEditor
                  key={restaurant.id + ':' + snapshot.id}
                  restaurantId={restaurant.id}
                  kind={kind}
                  documentId={snapshot.id}
                  disabled={dirty || busy}
                  sourceRevision={snapshot.draftRev ?? snapshot.publishedRev}
                  refreshed={async () => {
                    const next = await contentApi.document({
                      restaurantId: restaurant!.id,
                      action: 'get',
                      kind,
                      id: snapshot.id,
                    });
                    if (mounted.current) setSnapshot(next);
                  }}
                />
              )}
            </EditorialIssues.Provider>
          )}
        </>
      )}
    </>
  );
  return appearanceTarget ? (
    content
  ) : (
    <ContentGate legal={kind === 'legal'} blog={kind === 'post'}>
      {content}
    </ContentGate>
  );
}
