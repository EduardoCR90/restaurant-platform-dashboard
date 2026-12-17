import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { AccessDenied } from '../../components/AccessDenied';
import { StatusBanner } from '../../components/StatusBanner';
import { useState, useEffect, type FormEvent } from 'react';
import { adminOperation } from '../../services/platform';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { directoryResult, type DirectoryResult } from '../../../shared/user-directory';
import { roles, type Role } from '../../../shared/access';
import { ActionFeedback } from '../../components/ActionFeedback';

const roleLabels = {
  restaurant_owner: 'Propietario',
  restaurant_manager: 'Responsable',
  restaurant_staff: 'Personal',
};
const stateLabel = {
  pending: 'Pendiente',
  sent: 'Enviada',
  failed: 'Envío pendiente de revisión',
  cancelled: 'Cancelada',
};
type User = DirectoryResult['users'][number];

export function UserDirectory() {
  const { confirm } = useEditorialFeedback();
  const workspace = useRestaurant();
  const admin = workspace.data?.admin === true;
  const restaurants = workspace.data?.restaurants.filter((r) => r.status === 'active') ?? [];
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<DirectoryResult>({ users: [], invitations: [] });
  const [email, setEmail] = useState('');
  const [selected, setSelected] = useState<Record<string, Role>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!admin) return;
    let active = true;
    const timer = window.setTimeout(
      async () => {
        setLoading(true);
        try {
          const data = directoryResult.parse(
            await adminOperation({ operation: 'directory_list', payload: { search, page } }),
          );
          if (active) setResult(data);
        } catch {
          if (active) setError('No se pudo cargar el directorio. Vuelve a consultar.');
        } finally {
          if (active) setLoading(false);
        }
      },
      search ? 220 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [admin, page, revision, search]);
  async function act(operation: string, payload: unknown, success: string) {
    if (busy) return false;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await adminOperation({ operation, payload });
      setMessage(
        operation === 'directory_invite' &&
          response &&
          typeof response === 'object' &&
          'assigned' in response
          ? 'Acceso asignado a la cuenta existente.'
          : success,
      );
      setRevision((value) => value + 1);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el cambio.');
      setRevision((value) => value + 1);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function invite(e: FormEvent) {
    e.preventDefault();
    const assignments = Object.entries(selected).map(([restaurant_id, role]) => ({
      restaurant_id,
      role,
    }));
    if (
      await act(
        'directory_invite',
        { email: email.trim(), restaurants: assignments },
        'Invitación enviada.',
      )
    ) {
      setEmail('');
      setSelected({});
    }
  }
  if (!admin) return <AccessDenied />;
  return (
    <section className="user-directory">
      <h1>Usuarios e invitaciones</h1>
      <form onSubmit={invite} className="narrow-form">
        <h2>Invitar a un cliente</h2>
        <label>
          Correo electrónico
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <fieldset disabled={busy}>
          <legend>Restaurantes y roles</legend>
          {restaurants.map((restaurant) => (
            <div key={restaurant.id}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!selected[restaurant.id]}
                  onChange={(event) =>
                    setSelected((previous) => {
                      const next = { ...previous };
                      if (event.target.checked) next[restaurant.id] = 'restaurant_owner';
                      else delete next[restaurant.id];
                      return next;
                    })
                  }
                />
                {restaurant.name}
              </label>
              {selected[restaurant.id] && (
                <label>
                  Rol en {restaurant.name}
                  <select
                    value={selected[restaurant.id]}
                    onChange={(event) =>
                      setSelected((previous) => ({
                        ...previous,
                        [restaurant.id]: event.target.value as Role,
                      }))
                    }
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {roleLabels[role]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ))}
        </fieldset>
        <button className="primary" disabled={busy || !Object.keys(selected).length}>
          Invitar o asignar acceso
        </button>
        <ActionFeedback
          activity={busy ? 'Aplicando cambios…' : ''}
          error={error}
          message={message}
        />
      </form>
      <h2>Directorio</h2>
      <label>
        Buscar por nombre o correo
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
        />
      </label>
      {loading && <StatusBanner tone="progress" title="Consultando usuarios…" busy />}
      {!loading && !result.users.length && <p>No hay usuarios para esta búsqueda.</p>}
      {result.users.slice(0, 25).map((user) => (
        <details key={user.id} className="block-panel">
          <summary>
            {user.display_name || user.email}
            {user.display_name && ` · ${user.email}`} ·{' '}
            {user.status === 'suspended'
              ? 'Cuenta suspendida'
              : user.confirmed
                ? 'Acceso activado'
                : 'Confirmación de correo pendiente'}
          </summary>
          <UserAssignments
            user={user}
            restaurants={restaurants}
            busy={busy}
            change={(restaurant_id, role, mode) =>
              void act(
                'directory_access',
                { user_id: user.id, restaurant_id, role, mode },
                'Asignación actualizada.',
              )
            }
          />
        </details>
      ))}
      <div className="button-row">
        <button
          type="button"
          disabled={!page || loading}
          onClick={() => setPage((value) => value - 1)}
        >
          Anterior
        </button>
        <button
          type="button"
          disabled={loading || result.users.length <= 25}
          onClick={() => setPage((value) => value + 1)}
        >
          Siguiente
        </button>
      </div>
      <h2>Invitaciones recientes</h2>
      {!result.invitations.length && <p>No hay invitaciones para esta búsqueda.</p>}
      <ul>
        {result.invitations.map((invite) => (
          <li key={invite.id}>
            <p>
              {invite.email} · {invite.name} ·{' '}
              {invite.confirmed && invite.status !== 'cancelled'
                ? 'Correo confirmado'
                : stateLabel[invite.status]}
            </p>
            {!invite.confirmed && invite.status !== 'cancelled' && (
              <div className="button-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act('directory_resend', { id: invite.id }, 'Invitación reenviada.')
                  }
                >
                  Reenviar invitación
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: `¿Cancelar la invitación a ${invite.name}? Se suspenderá ese acceso pendiente.`,
                        action: 'Confirmar cambio',
                      })
                    )
                      void act('directory_cancel', { id: invite.id }, 'Invitación cancelada.');
                  }}
                >
                  Cancelar invitación
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function UserAssignments({
  user,
  restaurants,
  busy,
  change,
}: {
  user: User;
  restaurants: { id: string; name: string }[];
  busy: boolean;
  change: (restaurant: string, role: Role, mode: 'assign' | 'role' | 'revoke') => void;
}) {
  const { confirm } = useEditorialFeedback();
  const [restaurant, setRestaurant] = useState('');
  const [role, setRole] = useState<Role>('restaurant_manager');
  return (
    <>
      {user.memberships.map((item) => (
        <div key={item.restaurant_id}>
          <p>
            {item.name} · {item.status === 'suspended' ? 'Acceso revocado' : roleLabels[item.role]}
          </p>
          {item.status === 'active' && (
            <>
              <label>
                Rol en {item.name}
                <select
                  disabled={busy}
                  value={item.role}
                  onChange={async (event) => {
                    const role = event.currentTarget.value as Role;
                    if (
                      await confirm({
                        title: `¿Cambiar permisos en ${item.name}?`,
                        action: 'Confirmar cambio',
                      })
                    )
                      change(item.restaurant_id, role, 'role');
                  }}
                >
                  {roles.map((value) => (
                    <option key={value} value={value}>
                      {roleLabels[value]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `¿Revocar el acceso a ${item.name}?`,
                      action: 'Confirmar cambio',
                    })
                  )
                    change(item.restaurant_id, item.role, 'revoke');
                }}
              >
                Revocar acceso a {item.name}
              </button>
            </>
          )}
        </div>
      ))}
      {user.confirmed && (
        <div>
          <label>
            Restaurante adicional
            <select value={restaurant} onChange={(event) => setRestaurant(event.target.value)}>
              <option value="">Selecciona un restaurante</option>
              {restaurants
                .filter(
                  (r) =>
                    !user.memberships.some(
                      (m) => m.restaurant_id === r.id && m.status === 'active',
                    ),
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Rol para la asignación
            <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
              {roles.map((value) => (
                <option key={value} value={value}>
                  {roleLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={
              busy ||
              !restaurant ||
              user.memberships.some((m) => m.restaurant_id === restaurant && m.status === 'active')
            }
            onClick={() => change(restaurant, role, 'assign')}
          >
            Asignar restaurante
          </button>
        </div>
      )}
    </>
  );
}
