import { useId, useRef, useState } from 'react';
import { editorialRoutes, routeMatches, workspaceNavigation } from './navigation';
import { useUnsavedChanges } from './UnsavedChanges';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../services/platform';
import { useAuth } from '../features/auth/AuthProvider';
import { useRestaurant } from '../features/restaurants/RestaurantProvider';
import { Feedback, Loading } from '../components/Feedback';
export function Layout() {
  const guard = useUnsavedChanges();
  const auth = useAuth();
  const workspace = useRestaurant();
  const navigate = useNavigate();
  const path = useLocation().pathname.replace(/\/$/, '') || '/';
  const administration = routeMatches(path, '/administration') && workspace.data?.admin;
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState<{ path: string; label: string | null }>();
  const navId = useId();
  const groups = workspaceNavigation(workspace);
  const currentGroup = groups.find((group) =>
    group.links.some((link) => routeMatches(path, link.to)),
  );
  const expanded = activeGroup?.path === path ? activeGroup.label : currentGroup?.label;
  const link = (to: string, label: string, end = false) => (
    <NavLink to={to} end={end} onClick={() => dialog.current?.close()}>
      {label}
    </NavLink>
  );
  function navigation(instance: string) {
    return (
      <nav aria-label="Navegación del espacio">
        {link('/', 'Vista general', true)}
        {groups.map((group, index) => {
          const id = navId + instance + index;
          const open = expanded === group.label;
          return (
            <div key={group.label}>
              {group.label === 'Configuración' &&
                workspace.blogAllowed &&
                link(editorialRoutes.blog, 'Blog')}
              <div className="nav-group">
                <div
                  className="nav-group-heading"
                  data-active={currentGroup?.label === group.label}
                >
                  <Link to={group.links[0].to} onClick={() => dialog.current?.close()}>
                    {group.label}
                  </Link>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={id}
                    aria-label={(open ? 'Plegar ' : 'Desplegar ') + group.label}
                    onClick={() => setActiveGroup({ path, label: open ? null : group.label })}
                  >
                    <span aria-hidden="true">{open ? '−' : '+'}</span>
                  </button>
                </div>
                <div id={id} hidden={!open} className="nav-sublinks">
                  {group.links.map((item) => (
                    <div key={item.to}>{link(item.to, item.label)}</div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
        {workspace.blogAllowed &&
          !groups.some((group) => group.label === 'Configuración') &&
          link(editorialRoutes.blog, 'Blog')}
        {workspace.website?.url && (
          <a href={workspace.website.url} target="_blank" rel="noopener noreferrer">
            Ver mi web <span aria-hidden="true">↗</span>
          </a>
        )}
        {workspace.data?.admin && (
          <>
            <hr className="nav-divider" />
            <p className="sidebar-label">Administración</p>
            {link('/administration', 'Restaurantes', true)}
            {link('/administration/users', 'Usuarios e invitaciones')}
            {link('/administration/modules', 'Gestión de módulos')}
            {link('/administration/removals', 'Historial de eliminaciones')}
          </>
        )}
      </nav>
    );
  }
  async function logout() {
    if (!(await guard.confirmLeave())) return;
    const { error } = await supabase.auth.signOut();
    if (!error) {
      guard.setDirty(false);
      navigate('/login', { replace: true });
    }
  }
  return (
    <div className="workspace">
      <a href="#main" className="skip">
        Saltar al contenido
      </a>
      <aside className="sidebar">
        <NavLink className="brand" to="/">
          <img className="brand-emblem" src="/codecanario.svg" width="32" height="32" alt="" />
          CodeCanario
        </NavLink>
        {navigation('desktop')}
        <div className="sidebar-bottom">
          <span>{auth.profile?.display_name || auth.session?.user.email}</span>
          <button onClick={() => void logout()}>Cerrar sesión ↗</button>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="topbar">
          <button
            className="mobile-menu"
            ref={menuButton}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            aria-controls="workspace-menu"
            onClick={() => {
              dialog.current?.showModal();
              setMenuOpen(true);
            }}
          >
            <img className="brand-emblem" src="/codecanario.svg" width="24" height="24" alt="" />
            Menú
          </button>
          {!administration && (
            <div className="restaurant-switch">
              <label htmlFor="restaurant-switch">Restaurante</label>
              <select
                id="restaurant-switch"
                value={workspace.restaurant?.id || ''}
                onChange={async (e) => {
                  const selected = e.currentTarget.value;
                  if (selected === workspace.restaurant?.id) return;
                  if (!(await guard.confirmLeave())) return;
                  guard.setDirty(false);
                  workspace.select(selected);
                  navigate('/');
                }}
                disabled={!workspace.data?.restaurants.length}
              >
                {!workspace.data?.restaurants.length && (
                  <option value="">Sin restaurante asignado</option>
                )}
                {workspace.data?.restaurants.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                    {r.status !== 'active' ? ` · ${r.status}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <NavLink to="/profile" className="user-link">
            Mi perfil <span aria-hidden="true">↗</span>
          </NavLink>
        </header>
        <main id="main" tabIndex={-1}>
          {workspace.loading ? (
            <Loading />
          ) : workspace.error ? (
            <>
              <Feedback error={workspace.error} />
              <button onClick={() => void workspace.reload()}>Volver a intentar</button>
            </>
          ) : (
            <Outlet key={workspace.restaurant?.id || 'none'} />
          )}
        </main>
        <footer className="app-footer">CodeCanario</footer>
      </div>
      <dialog
        ref={dialog}
        onClose={() => {
          setMenuOpen(false);
          menuButton.current?.focus();
        }}
        id="workspace-menu"
        aria-label="Menú del restaurante"
        className="mobile-dialog"
      >
        <button className="close-dialog" onClick={() => dialog.current?.close()}>
          Cerrar menú
        </button>
        {navigation('mobile')}
        {link('/profile', 'Mi perfil')}
        <button onClick={() => void logout()}>Cerrar sesión</button>
      </dialog>
    </div>
  );
}
