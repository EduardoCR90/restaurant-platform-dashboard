import { Link } from 'react-router-dom';
import { StatusBanner } from './StatusBanner';

export function AccessDenied() {
  return (
    <section>
      <StatusBanner tone="error" title="No tienes acceso a esta sección" />
      <Link to="/">Volver a Vista general</Link>
    </section>
  );
}
