import { lazyScreen } from '../../app/lazy-screen';
import { AccessDenied } from '../../components/AccessDenied';
import { WebsiteVersions } from './WebsiteVersions';
import { CanaryShowcaseImport } from './CanaryShowcaseImport';
import { Suspense, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { useAuth } from '../auth/AuthProvider';
import { updateName, updateProfile, supabase, type Restaurant } from '../../services/platform';
import { Feedback, Loading } from '../../components/Feedback';
const AppearanceEditor = lazyScreen<{ appearanceTarget?: Restaurant }>(() =>
  import('../content/ContentPages').then(({ ContentEditor }) => ({ default: ContentEditor })),
);
export { AdminPage } from './AdminPage';
export function SettingsPage() {
  const ctx = useRestaurant();
  const [params] = useSearchParams();
  if (!ctx.data?.admin) return <AccessDenied />;
  const target = params.get('restaurante') ?? ctx.restaurant?.id;
  const restaurant = ctx.data.restaurants.find((item) => item.id === target);
  return <TechnicalSettings key={restaurant?.id} restaurant={restaurant} reload={ctx.reload} />;
}
function TechnicalSettings({
  restaurant,
  reload,
}: {
  restaurant: Restaurant | undefined;
  reload: () => Promise<void>;
}) {
  const [name, setName] = useState(restaurant?.name || '');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const allowed = restaurant?.status === 'active';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!restaurant) return;
    setBusy(true);
    setError('');
    try {
      await updateName(restaurant.id, name);
      await reload();
      setMessage('Nombre actualizado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="eyebrow">Administración de plataforma</p>
      <h1>Configuración</h1>
      {restaurant ? (
        <>
          <p className="lede">
            Datos de la plataforma para {restaurant.name}. La identidad pública se edita en
            contenido.
          </p>
          <WebsiteVersions target={restaurant.id} />
          <details
            className="editor-group"
            onToggle={(event) => {
              if (event.currentTarget.open) setAppearanceOpen(true);
            }}
          >
            <summary>Personalización visual</summary>
            {appearanceOpen && (
              <>
                <p>
                  La paleta se guarda en el borrador de Datos y horarios. Para mostrarla en la web,
                  publica con el template v0.10.0 o posterior.
                </p>
                <Suspense fallback={<Loading />}>
                  <AppearanceEditor key={restaurant.id} appearanceTarget={restaurant} />
                </Suspense>
              </>
            )}
          </details>
          {restaurant.slug === 'canaryburger' && <CanaryShowcaseImport />}
          <form className="narrow-form" onSubmit={submit}>
            <label>
              Nombre en plataforma
              <input
                value={name}
                maxLength={120}
                required
                disabled={!allowed || busy}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p>
              Identificador: {restaurant.slug} · Estado: {restaurant.status}
            </p>
            <Feedback
              error={error}
              message={message}
              activity={busy ? 'Guardando cambios…' : undefined}
            />
            <button className="primary" disabled={!allowed || busy}>
              Guardar nombre
            </button>
          </form>
        </>
      ) : (
        <p>No tienes restaurante asignado.</p>
      )}
    </>
  );
}
export function ProfilePage() {
  const auth = useAuth();
  const [name, setName] = useState(auth.profile?.display_name || '');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!auth.session) return;
    setBusy(true);
    setError('');
    try {
      await updateProfile(auth.session.user.id, name);
      await auth.refresh();
      setMessage('Perfil actualizado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="eyebrow">Tu cuenta de equipo</p>
      <h1>Mi perfil</h1>
      <form className="narrow-form" onSubmit={save}>
        <label>
          Nombre
          <input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Email
          <input value={auth.session?.user.email || ''} readOnly type="email" />
        </label>
        <Feedback
          error={error}
          message={message}
          activity={busy ? 'Guardando cambios…' : undefined}
        />
        <button className="primary" disabled={busy}>
          Guardar perfil
        </button>
      </form>
      <Link to="/auth/update-password">Cambiar contraseña</Link>
      <button className="logout" onClick={() => void supabase.auth.signOut()}>
        Cerrar sesión
      </button>
    </>
  );
}
