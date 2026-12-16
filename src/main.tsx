import { StrictMode, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/router';
import { normalizeEmailLinkRoute } from './features/auth/emailLink';
import './styles/global.css';
import './styles/component-library.css';
import './styles/palette.css';
import './styles/presets.css';
import './styles/restaurant-branding.css';
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="access-error">
        <h1>No se pudo abrir el espacio.</h1>
        <p>Recarga la página. Los cambios ya guardados permanecen en el servidor.</p>
        <button onClick={() => window.location.reload()}>Recargar</button>
      </main>
    ) : (
      this.props.children
    );
  }
}
normalizeEmailLinkRoute();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
