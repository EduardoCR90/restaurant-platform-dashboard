import { PublicationStatus } from '../publications/PublicationStatus';
import { AnalyticsPanel } from '../analytics/AnalyticsPanel';
import { useAuth } from '../auth/AuthProvider';
import { useRestaurant } from './RestaurantProvider';
export function HomePage() {
  const { profile } = useAuth();
  const ctx = useRestaurant();
  return (
    <>
      <p className="eyebrow">Tu espacio, en perspectiva</p>
      <h1>{profile?.display_name ? `Hola, ${profile.display_name}.` : 'Cada detalle cuenta.'}</h1>
      <p className="lede">
        {ctx.restaurant
          ? `Bienvenido al espacio de ${ctx.restaurant.name}.`
          : 'Aún no tienes un restaurante asignado. Contacta con el administrador para recibir acceso.'}
      </p>
      {ctx.restaurant && (
        <>
          <section className="overview">
            <div>
              <p className="eyebrow">El restaurante</p>
              <h2>{ctx.restaurant.name}</h2>
              <p>
                <span className="status-dot" />
                {ctx.restaurant.status === 'active'
                  ? 'Activo'
                  : ctx.restaurant.status === 'suspended'
                    ? 'Suspendido'
                    : 'Configuración pendiente'}
              </p>
              <p className="muted">
                Tu rol:{' '}
                {ctx.data?.admin
                  ? 'Administrador de plataforma'
                  : ctx.role === 'restaurant_owner'
                    ? 'Propietario'
                    : ctx.role === 'restaurant_manager'
                      ? 'Responsable'
                      : 'Equipo'}
              </p>
            </div>
            {ctx.data?.admin && (
              <div>
                <p className="eyebrow">Conexiones</p>
                {ctx.data?.integrations
                  .filter((i) => i.restaurant_id === ctx.restaurant?.id)
                  .map((i) => (
                    <p key={i.id}>
                      Sanity <span className="badge">Configurada en plataforma</span>
                      <small className="muted">
                        Proyecto {i.external_project_id} · {i.external_dataset}
                      </small>
                    </p>
                  ))}
                {!ctx.data?.integrations.some((i) => i.restaurant_id === ctx.restaurant?.id) && (
                  <p>Sin integración editorial visible para tu cuenta.</p>
                )}
                <p className="muted">La conectividad se comprueba al abrir el editor.</p>
              </div>
            )}
          </section>
          {ctx.contentAllowed && (
            <PublicationStatus key={ctx.restaurant.id} restaurantId={ctx.restaurant.id} />
          )}
          {(ctx.data?.admin ||
            ctx.role === 'restaurant_owner' ||
            ctx.role === 'restaurant_manager') && (
            <AnalyticsPanel
              key={ctx.restaurant.id}
              id={ctx.restaurant.id}
              admin={ctx.data?.admin === true}
            />
          )}
        </>
      )}
    </>
  );
}
