import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { restaurantAnalytics } from '../supabase/functions/_shared/restaurant-analytics';

const { managedStore, makeProvider } = vi.hoisted(() => ({
  managedStore: vi.fn(),
  makeProvider: vi.fn(),
}));
vi.mock('../supabase/functions/_shared/managed-editorial-store', () => ({
  managedEditorialStore: managedStore,
}));
vi.mock('../supabase/functions/_shared/google-analytics', () => ({
  googleAnalytics: makeProvider,
  AnalyticsProviderError: class extends Error {},
}));

const reviewedLegal = {
  ownerName: 'Titular de ensayo',
  taxId: 'ID de ensayo',
  fiscalAddress: 'Domicilio de ensayo',
  email: 'legal@example.test',
  controller: 'Responsable de ensayo',
  notice: 'Aviso legal de ensayo',
  privacy: 'Privacidad de ensayo',
  cookies: 'Cookies de ensayo',
  reviewed: true,
};

function service() {
  const lease = '8390aea9-263b-48ce-8c47-2d13fe443bd3';
  const integration = {
    property_name: 'properties/11',
    stream_name: 'properties/11/dataStreams/12',
    measurement_id: 'G-SYNTHETIC',
    timezone: 'Atlantic/Canary',
    fingerprint: null,
    provider_uri: 'https://restaurant.example/',
    enabled_at: null,
    checkpoint: 'stream',
    updated_at: new Date().toISOString(),
  };
  const chain = (data: unknown) => ({
    select: () => ({
      eq: () => ({
        eq: () => ({ maybeSingle: async () => ({ data }) }),
        maybeSingle: async () => ({ data }),
      }),
    }),
  });
  const rpc = vi.fn(async (_name: string, args: { operation: string }) => ({
    data:
      args.operation === 'prepare'
        ? lease
        : args.operation === 'admin_context'
          ? { state: 'review', integration }
          : null,
    error: null,
  }));
  const db = {
    rpc,
    from: (table: string) =>
      chain(
        table === 'website_deployments'
          ? { site_url: 'https://restaurant.example/' }
          : { installed_version: '0.9.0' },
      ),
  } as unknown as SupabaseClient;
  return { ...restaurantAnalytics(db, 'fixture-tenant', 'fixture-admin'), rpc };
}

describe('preconditions for new analytics activation', () => {
  beforeEach(() => {
    managedStore.mockReset();
    makeProvider.mockReset();
  });

  it.each([null, { ...reviewedLegal, cookies: '' }, { ...reviewedLegal, reviewed: false }])(
    'stops before any Google or Sanity write when published policies are unavailable (%j)',
    async (legal) => {
      const mutate = vi.fn();
      const query = vi.fn().mockResolvedValue(legal);
      managedStore.mockResolvedValue({ query, mutate });
      const { configure, rpc } = service();

      await expect(configure()).resolves.toEqual({ state: 'review', setup: 'legal' });
      expect(query).toHaveBeenCalledWith('*[_id==$id && _type=="legal"][0]', {
        id: 'restaurant-legal',
      });
      expect(makeProvider).not.toHaveBeenCalled();
      expect(mutate).not.toHaveBeenCalled();
      expect(rpc.mock.calls.at(-1)?.[1]).toMatchObject({ operation: 'release' });
    },
  );

  it('continues via the existing provider path when reviewed policies are published', async () => {
    managedStore.mockResolvedValue({ query: vi.fn().mockResolvedValue(reviewedLegal) });
    const getProperty = vi.fn().mockRejectedValue(new Error('Synthetic provider interruption'));
    makeProvider.mockReturnValue({ getProperty });
    await expect(service().configure()).resolves.toEqual({ state: 'temporary_error' });
    expect(getProperty).toHaveBeenCalledWith('properties/11');
  });
});
