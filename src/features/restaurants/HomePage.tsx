import { Link } from 'react-router-dom';
import { editorialRoutes } from '../../app/navigation';
import { PublicationStatus } from '../publications/PublicationStatus';
import { AnalyticsPanel } from '../analytics/AnalyticsPanel';
import { useRestaurant } from './RestaurantProvider';

export function HomePage() {
  const ctx = useRestaurant();
  if (!ctx.restaurant)
    return (
      <>
        <h1>Vista general</h1>
        <p className="lede">
          Aún no tienes un restaurante asignado. Contacta con el administrador para recibir acceso.
        </p>
      </>
    );
  return (
    <>
      <p className="eyebrow">Vista general</p>
      <h1>{ctx.restaurant.name}</h1>
      <section className="overview" aria-labelledby="public-web-title">
        <div>
          <h2 id="public-web-title">Tu web</h2>
          <p role="status">
            {ctx.website
              ? 'Publicación confirmada'
              : ctx.websiteState === 'loading'
                ? 'Consultando el estado de la web…'
                : ctx.websiteState === 'error'
                  ? 'El estado de la web no está disponible ahora.'
                  : 'Aún no hay un despliegue confirmado para este restaurante.'}
          </p>
          {ctx.website && (
            <p className="muted">
              Confirmado el{' '}
              <time dateTime={ctx.website.confirmedAt}>
                {new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(
                  new Date(ctx.website.confirmedAt),
                )}
              </time>
            </p>
          )}
          {ctx.restaurant.status !== 'active' && (
            <p>
              Acceso editorial{' '}
              {ctx.restaurant.status === 'suspended' ? 'suspendido' : 'pendiente de activación'}.
            </p>
          )}
          <div className="button-row">
            {ctx.contentAllowed && (
              <Link className="button primary" to={editorialRoutes.dishes}>
                Editar carta
              </Link>
            )}
            {ctx.contentAllowed && (
              <Link className="button" to={editorialRoutes.settings + '#horarios'}>
                Cambiar horarios
              </Link>
            )}
            {ctx.website && (
              <a
                className="button"
                href={ctx.website.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ver mi web
              </a>
            )}
          </div>
        </div>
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
  );
}
