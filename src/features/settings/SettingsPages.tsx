import { WebsiteVersions } from './WebsiteVersions';
import { CanaryShowcaseImport } from './CanaryShowcaseImport';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { useAuth } from '../auth/AuthProvider';
import { updateName, updateProfile, supabase } from '../../services/platform';
import { Feedback } from '../../components/Feedback';
export { AdminPage } from './AdminPage';
export function SettingsPage() {
  const ctx = useRestaurant();
  const [name, setName] = useState(ctx.restaurant?.name || '');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const allowed =
    ctx.restaurant?.status === 'active' &&
    (ctx.data?.admin || ctx.role === 'restaurant_owner' || ctx.role === 'restaurant_manager');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ctx.restaurant) return;
    setBusy(true);
    setError('');
    try {
      await updateName(ctx.restaurant.id, name);
      await ctx.reload();
      setMessage('Nombre actualizado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="eyebrow">Los detalles de tu negocio</p>
      <h1>Configuración</h1>
      {ctx.restaurant ? (
        <>
          <p className="lede">
            Datos de la plataforma para {ctx.restaurant.name}. La identidad pública se edita en
            contenido.
          </p>
          <WebsiteVersions key={ctx.restaurant.id} />
          {ctx.data?.admin && ctx.restaurant.slug === 'canaryburger' && <CanaryShowcaseImport />}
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
              Identificador: {ctx.restaurant.slug} · Estado: {ctx.restaurant.status}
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
          {ctx.contentAllowed && (
            <Link className="text-link" to="/content/settings/restaurant-settings">
              Editar información pública y horarios ↗
            </Link>
          )}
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
