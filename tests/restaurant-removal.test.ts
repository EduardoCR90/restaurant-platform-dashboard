// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  executeRestaurantRemoval,
  restaurantRemovalProviders,
  RemovalFailure,
} from '../supabase/functions/_shared/restaurant-removal';
import type { RemovalJob, RemovalPlan } from '../shared/restaurant-removal';
const target = '00000000-0000-4000-8000-000000000022';
const lease = '00000000-0000-4000-8000-000000000033';
const plan: RemovalPlan = {
  restaurant_id: target,
  slug: 'fixture-only',
  name: 'Fixture',
  project_id: 'pfixture',
  dataset: 'production',
  repository: 'owner/fixture-restaurant',
  repository_id: '456',
  domain: null,
  blocked: null,
  memberships: 1,
  invitations: 0,
};
const configuration: Record<string, string> = {
  GITHUB_REPOSITORY_OWNER: 'owner',
  GITHUB_TEMPLATE_REPOSITORY_ID: '123',
  GITHUB_PROVISIONER_TOKEN: 'fixture-github',
  SANITY_PROVISIONER_TOKEN: 'fixture-sanity',
  SANITY_PROVISIONING_ORGANIZATION_ID: 'fixture-org',
};
const env = (name: string) => configuration[name];
const gh = () => Response.json({ id: 456, full_name: plan.repository, is_template: false });
const project = () => Response.json({ id: plan.project_id, organizationId: 'fixture-org' });
const permissions = () => Response.json(['manageProject']);
const datasets = () => Response.json([{ name: 'production' }]);
const unavailable = () => new Response(null, { status: 404 });
const resume = { operation: 'removal_resume', payload: { restaurant_id: target } };
const wait = async () => {};

describe('identidad del recurso y respuestas de proveedor', () => {
  it('impide borrar un repositorio sustituido por otro con el mismo nombre', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: 999, full_name: plan.repository }));
    await expect(
      restaurantRemovalProviders(env, fetcher, wait).githubRepository(plan, true),
    ).rejects.toMatchObject({ code: 'ownership' });
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET']);
  });

  it('bloquea el template y proyectos con otro tenant, organización o datasets inesperados', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const provider = restaurantRemovalProviders(env, fetcher, wait);
    await expect(
      provider.githubRepository({ ...plan, repository_id: '123' }, true),
    ).rejects.toMatchObject({ code: 'ownership' });
    await expect(
      provider.sanityProject({ ...plan, project_id: 'lr4la5n6' }, true),
    ).rejects.toMatchObject({ code: 'ownership' });
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({ id: plan.project_id, organizationId: 'foreign' }),
    );
    await expect(provider.sanityProject(plan, true)).rejects.toMatchObject({ code: 'ownership' });
    fetcher
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(Response.json([{ name: 'production' }, { name: 'shared' }]));
    await expect(provider.sanityProject(plan, true)).rejects.toMatchObject({ code: 'ownership' });
    expect(fetcher.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it.each([401, 403, 404, 502])('no repite ni reconoce un DELETE con HTTP %i', async (status) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(gh())
      .mockResolvedValueOnce(new Response(null, { status }));
    await expect(
      restaurantRemovalProviders(env, fetcher, wait).githubRepository(plan, true),
    ).rejects.toBeInstanceOf(RemovalFailure);
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'DELETE']);
  });

  it('bloquea un PAT clásico sin delete_repo antes de suspender el restaurante', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { id: 456, full_name: plan.repository, permissions: { admin: true } },
          { headers: { 'X-OAuth-Scopes': 'repo, workflow' } },
        ),
      );
    const rpc = vi.fn(async () => ({ plan, digest: '1'.repeat(64) }));
    await expect(
      executeRestaurantRemoval(
        {
          operation: 'removal_start',
          payload: { restaurant_id: target, confirmation: plan.slug, digest: '1'.repeat(64) },
        },
        { rpc, providers: restaurantRemovalProviders(env, fetcher, wait) },
      ),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('permissions') });
    expect(rpc.mock.calls).toHaveLength(1);
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET']);
  });

  it('distingue el rechazo del DELETE en Sanity de la comprobación de permisos', async () => {
    const denied = new Response('private response', { status: 403 });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets())
      .mockResolvedValueOnce(denied)
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(Response.json(['readProject']));
    const provider = restaurantRemovalProviders(env, fetcher, wait);
    await expect(provider.sanityProject(plan, true)).rejects.toMatchObject({
      code: 'permissions',
      step: 'sanity_delete',
      status: 403,
    });
    await expect(provider.sanityProject(plan, true)).rejects.toMatchObject({
      code: 'permissions',
      step: 'sanity_permissions',
    });
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual([
      'GET',
      'GET',
      'GET',
      'DELETE',
      'GET',
      'GET',
    ]);
  });

  it('respeta Retry-After en un rechazo explícito y solo confirma con 204', async () => {
    const pause = vi.fn<(delay: number) => Promise<void>>(async () => {});
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(gh())
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await restaurantRemovalProviders(env, fetcher, pause).githubRepository(plan, true);
    expect(pause.mock.calls).toEqual([[2000]]);
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'DELETE', 'DELETE']);
  });
});

describe('eliminación mediante checkpoints', () => {
  function journal() {
    let job: RemovalJob = {
      plan,
      stage: 'github',
      attempts: 0,
      available_at: '2026-01-01',
      updated_at: '2026-01-01',
      busy: false,
      error_code: null,
    };
    const rpc = vi.fn<Parameters<typeof executeRestaurantRemoval>[1]['rpc']>(async (op, args) => {
      if (op === 'preview') return { plan, digest: '1'.repeat(64) };
      if (op === 'claim') return { job, lease: job.stage === 'completed' ? null : lease };
      if (op === 'advance')
        job = {
          ...job,
          stage:
            job.stage === 'github' ? 'sanity' : job.stage === 'sanity' ? 'database' : 'completed',
        };
      if (op === 'fail') job = { ...job, error_code: args?.outcome as RemovalJob['error_code'] };
      return job;
    });
    return { rpc };
  }

  it('comprueba confirmación antes de acceder a proveedor, y el inicio solo previsualiza', async () => {
    const { rpc } = journal();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(gh())
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets());
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    const start = {
      operation: 'removal_start',
      payload: { restaurant_id: target, digest: '1'.repeat(64), confirmation: 'wrong' },
    };
    await expect(executeRestaurantRemoval(start, { rpc, providers })).rejects.toMatchObject({
      status: 409,
    });
    expect(fetcher).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ plan, digest: '1'.repeat(64) }).mockResolvedValueOnce({
      job: {
        plan,
        stage: 'github',
        attempts: 0,
        available_at: '2026-01-01',
        updated_at: '2026-01-01',
        busy: false,
        error_code: null,
      },
    });
    await executeRestaurantRemoval(
      { ...start, payload: { ...start.payload, confirmation: plan.slug } },
      { rpc, providers },
    );
    expect(fetcher.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it('reanuda en Sanity tras fallar su permiso sin repetir GitHub, y termina una sola vez', async () => {
    const { rpc } = journal();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets())
      .mockResolvedValueOnce(gh())
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets())
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets())
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'sanity',
      error_code: 'permissions',
    });
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'completed',
    });
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'completed',
    });
    expect(
      rpc.mock.calls.filter(([op]) => op === 'advance').map(([, args]) => args?.outcome),
    ).toEqual(['github', 'sanity', 'database']);
    expect(
      fetcher.mock.calls.filter(
        ([url, init]) => String(url).includes('github.com') && init?.method === 'DELETE',
      ),
    ).toHaveLength(1);
  });

  it('no borra GitHub si la credencial Sanity carece de manageProject', async () => {
    const { rpc } = journal();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(Response.json(['manageDatasets']));
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'github',
      error_code: 'permissions',
    });
    expect(fetcher.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true);
    expect(rpc.mock.calls.map(([op]) => op)).toEqual(['claim', 'fail']);
  });

  it('retiene la evidencia y no limpia el tenant si el recurso devuelve un 404 opaco', async () => {
    const { rpc } = journal();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(datasets())
      .mockResolvedValueOnce(unavailable());
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'github',
      error_code: 'unverified',
    });
    expect(rpc.mock.calls.map(([op]) => op)).toEqual(['claim', 'fail']);
    expect(fetcher.mock.calls[0][1]?.method).toBe('GET');
  });
});
