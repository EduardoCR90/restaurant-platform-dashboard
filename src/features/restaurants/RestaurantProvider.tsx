import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  loadRestaurantWeb,
  loadWorkspace,
  type Workspace,
  type Restaurant,
} from '../../services/platform';
import { useAuth } from '../auth/AuthProvider';
import { canUseContent, type Role } from '../../../shared/access';
type Value = {
  data: Workspace | null;
  restaurant: Restaurant | null;
  select: (id: string) => void;
  reload: () => Promise<void>;
  refreshWebsite: () => void;
  notifyWebsiteChanged: (id: string) => void;
  websiteRevision: number;
  loading: boolean;
  error: string;
  role: Role | null;
  contentAllowed: boolean;
  blogAllowed: boolean;
  legalAllowed: boolean;
  websiteLanguagesAllowed: boolean;
  website: Awaited<ReturnType<typeof loadRestaurantWeb>>;
  websiteState: 'loading' | 'error' | 'checked';
};
const Context = createContext<Value | null>(null);
export function RestaurantProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [data, setData] = useState<Workspace | null>(null);
  const [selected, setSelected] = useState('');
  const [web, setWeb] = useState<{
    restaurantId: string;
    revision: number;
    state: Value['websiteState'];
    value: Value['website'];
  }>();
  const [websiteRevision, setWebsiteRevision] = useState(0);
  const refreshWebsite = useCallback(() => setWebsiteRevision((revision) => revision + 1), []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function reload() {
    if (!data) setLoading(true);
    setError('');
    try {
      setData(await loadWorkspace());
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'No se pudo cargar el espacio');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setSelected('');
    void loadWorkspace()
      .then((value) => {
        if (!active) return;
        setData(value);
        let saved = '';
        try {
          saved = localStorage.getItem('restaurant-preference') || '';
        } catch {
          /* Preferencia opcional. */
        }
        setSelected(
          value.restaurants.some((r) => r.id === saved) ? saved : value.restaurants[0]?.id || '',
        );
        setError('');
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'No se pudo cargar el espacio');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session?.user.id]);
  const restaurant =
    data?.restaurants.find((r) => r.id === selected) || data?.restaurants[0] || null;
  const restaurantId = restaurant?.id;
  function notifyWebsiteChanged(id: string) {
    if (id === restaurantId) refreshWebsite();
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('codecanario-website');
      channel.postMessage(id);
      channel.close();
    }
  }

  useEffect(() => {
    if (!restaurantId || restaurant?.status !== 'active') return;
    let active = true;
    setWeb({ restaurantId, revision: websiteRevision, state: 'loading', value: null });
    void loadRestaurantWeb(restaurantId)
      .then((value) => {
        if (active) setWeb({ restaurantId, revision: websiteRevision, state: 'checked', value });
      })
      .catch(() => {
        if (active)
          setWeb({ restaurantId, revision: websiteRevision, state: 'error', value: null });
      });
    return () => {
      active = false;
    };
  }, [restaurantId, restaurant?.status, session?.user.id, websiteRevision]);
  useEffect(() => {
    if (!restaurantId || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('codecanario-website');
    channel.onmessage = (event) => {
      if (event.data === restaurantId) refreshWebsite();
    };
    return () => channel.close();
  }, [restaurantId, refreshWebsite]);
  const role =
    data?.memberships.find(
      (m) =>
        m.restaurant_id === restaurant?.id &&
        m.user_id === session?.user.id &&
        m.status === 'active',
    )?.role ?? null;
  const granted =
    data?.entitlements.some(
      (m) =>
        m.restaurant_id === restaurant?.id && m.module_key === 'content_management' && m.granted,
    ) ?? false;
  const enabled =
    data?.modules.some(
      (m) =>
        m.restaurant_id === restaurant?.id && m.module_key === 'content_management' && m.enabled,
    ) ?? false;
  const managesRestaurant =
    restaurant?.status === 'active' &&
    (data?.admin === true || role === 'restaurant_owner' || role === 'restaurant_manager');
  const currentWeb =
    restaurant?.status === 'active' &&
    web?.restaurantId === restaurantId &&
    web?.revision === websiteRevision
      ? web
      : undefined;
  function select(id: string) {
    if (!data?.restaurants.some((r) => r.id === id)) return;
    setWeb(undefined);
    setSelected(id);
    try {
      localStorage.setItem('restaurant-preference', id);
    } catch {
      /* Nunca es autorización. */
    }
  }
  return (
    <Context.Provider
      value={{
        data,
        restaurant,
        select,
        reload,
        refreshWebsite,
        notifyWebsiteChanged,
        websiteRevision,
        loading,
        error,
        role,
        legalAllowed: managesRestaurant,
        websiteLanguagesAllowed:
          managesRestaurant && canUseContent(role, data?.admin ?? false, granted, enabled),
        website: currentWeb?.value ?? null,
        websiteState:
          currentWeb?.state ?? (restaurant?.status === 'active' ? 'loading' : 'checked'),
        blogAllowed:
          restaurant?.status === 'active' &&
          canUseContent(role, data?.admin ?? false, granted, enabled) &&
          !!data?.entitlements.some(
            (item) =>
              item.restaurant_id === restaurant.id && item.module_key === 'blog' && item.granted,
          ) &&
          !!data?.modules.some(
            (item) =>
              item.restaurant_id === restaurant.id && item.module_key === 'blog' && item.enabled,
          ),
        contentAllowed:
          restaurant?.status === 'active' &&
          canUseContent(role, data?.admin ?? false, granted, enabled),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useRestaurant() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('RestaurantProvider requerido');
  return ctx;
}
