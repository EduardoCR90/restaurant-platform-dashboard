import { RestaurantProvisioningPanel } from '../features/settings/RestaurantProvisioningPanel';
import { EditorialFeedbackProvider } from './EditorialFeedback';
import { lazyScreen } from './lazy-screen';
import { UserDirectory } from '../features/settings/UserDirectory';
import { ComponentDocumentation } from '../features/content/ComponentLibrary';
import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useParams,
} from 'react-router-dom';
import { UnsavedChangesProvider } from './UnsavedChanges';
import { useEffect, useState, Suspense } from 'react';
import { AuthProvider, useAuth } from '../features/auth/AuthProvider';
import { AuthPage } from '../features/auth/AuthPages';
import { RestaurantProvider, useRestaurant } from '../features/restaurants/RestaurantProvider';
import { Layout } from './Layout';
import { HomePage } from '../features/restaurants/HomePage';
import { editorialRoutes } from './navigation';
import { RestaurantLanguages } from '../features/translations/RestaurantLanguages';
import { singletonIds, kindSchema } from '../../shared/content';
const ContentList = lazyScreen<Record<never, never>>(() =>
  import('../features/content/ContentPages').then((m) => ({ default: m.ContentList })),
);
const ScopedEditorial = lazyScreen<{ restaurantId: string; scope: 'menu-order' | 'schedule' }>(() =>
  import('../features/content/ScopedEditorial').then((m) => ({ default: m.ScopedEditorial })),
);
const ContentEditor = lazyScreen<{ appearanceTarget?: Restaurant }>(() =>
  import('../features/content/ContentPages').then((m) => ({ default: m.ContentEditor })),
);
import { SettingsPage, ProfilePage, AdminPage } from '../features/settings/SettingsPages';
import { Feedback, Loading } from '../components/Feedback';
import { supabase, type Restaurant } from '../services/platform';
export function Protected() {
  const auth = useAuth();
  if (auth.loading) return <Loading />;
  if (!auth.session) return <Navigate to="/login" replace />;
  if (!auth.profile)
    return (
      <main className="access-error">
        <h1>Acceso no disponible</h1>
        <Feedback error={auth.error || 'El perfil no tiene acceso activo.'} />
        <button onClick={() => void supabase.auth.signOut()}>Cerrar sesión</button>
      </main>
    );
  return <Outlet />;
}
function Workspace() {
  return (
    <RestaurantProvider>
      <Layout />
    </RestaurantProvider>
  );
}
function RouteFocus() {
  const location = useLocation();
  useEffect(() => {
    document.title = 'CodeCanario · Espacio privado';
    if (!location.hash) {
      document.querySelector<HTMLElement>('#main')?.focus();
      window.scrollTo(0, 0);
    }
  }, [location.pathname, location.hash]);
  return null;
}
function RootFrame() {
  return (
    <AuthProvider>
      <EditorialFeedbackProvider>
        <UnsavedChangesProvider>
          <RouteFocus />
          <Outlet />
        </UnsavedChangesProvider>
      </EditorialFeedbackProvider>
    </AuthProvider>
  );
}
function ScopedEditorialRoute({ scope }: { scope: 'menu-order' | 'schedule' }) {
  const { restaurant, contentAllowed } = useRestaurant();
  if (!restaurant || !contentAllowed) return <Navigate to="/" replace />;
  return (
    <Suspense fallback={<Loading />}>
      <ScopedEditorial
        key={`${restaurant.id}/${scope}`}
        restaurantId={restaurant.id}
        scope={scope}
      />
    </Suspense>
  );
}
function EditorRoute() {
  const { kind, id } = useParams();
  const { restaurant } = useRestaurant();
  return <ContentEditor key={`${restaurant?.id}/${kind}/${id}`} />;
}
function ListRoute() {
  const { kind } = useParams();
  const { restaurant } = useRestaurant();
  const parsed = kindSchema.safeParse(kind);
  const singleton = parsed.success ? singletonIds[parsed.data] : undefined;
  if (singleton) return <Navigate to={`/content/${kind}/${singleton}`} replace />;
  return <ContentList key={`${restaurant?.id}/${kind}`} />;
}
function LanguagesRoute() {
  const { restaurant, websiteLanguagesAllowed, contentAllowed } = useRestaurant();
  if (!restaurant || !websiteLanguagesAllowed || !contentAllowed)
    return <Navigate to="/" replace />;
  return (
    <>
      <h1>Idiomas</h1>
      <p className="lede">
        Consulta qué idiomas están disponibles. Puedes revisar cada traducción desde el contenido
        original.
      </p>
      <RestaurantLanguages key={restaurant.id} id={restaurant.id} readOnly />
    </>
  );
}
function appRoutes() {
  return createRoutesFromElements(
    <Route element={<RootFrame />}>
      <Route path="/login" element={<AuthPage />} />
      <Route path="/auth/reset-password" element={<AuthPage mode="reset" />} />
      <Route path="/auth/update-password" element={<AuthPage mode="update" />} />
      <Route element={<Protected />}>
        <Route element={<Workspace />}>
          <Route
            path="administration/restaurants/new"
            element={<RestaurantProvisioningPanel create />}
          />
          <Route path="administration/users" element={<UserDirectory />} />
          <Route path="administration/modules" element={<AdminPage area="modules" />} />
          <Route path="administration/removals" element={<AdminPage area="removals" />} />
          <Route path="administration/settings" element={<SettingsPage />} />
          <Route index element={<HomePage />} />
          <Route path="documentacion-componentes" element={<ComponentDocumentation />} />
          <Route
            path="content/category/order"
            element={<ScopedEditorialRoute scope="menu-order" />}
          />
          <Route
            path="content/settings/schedule"
            element={<ScopedEditorialRoute scope="schedule" />}
          />
          <Route
            path="content/:kind"
            element={
              <Suspense fallback={<Loading />}>
                <ListRoute />
              </Suspense>
            }
          />
          <Route
            path="content/:kind/:id"
            element={
              <Suspense fallback={<Loading />}>
                <EditorRoute />
              </Suspense>
            }
          />
          <Route path="modules" element={<Navigate to="/" replace />} />
          <Route path="settings" element={<Navigate to={editorialRoutes.settings} replace />} />
          <Route path="settings/languages" element={<LanguagesRoute />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="administration" element={<AdminPage />} />
          <Route
            path="*"
            element={
              <section>
                <h1>No encontramos esa página.</h1>
                <a href="/">Volver al espacio</a>
              </section>
            }
          />
        </Route>
      </Route>
    </Route>,
  );
}
export function App() {
  const [router] = useState(() => createBrowserRouter(appRoutes()));
  return <RouterProvider router={router} />;
}
