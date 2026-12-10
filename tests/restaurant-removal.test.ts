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
const verify = { ...resume, operation: 'removal_verify_sanity' };
const org = () => Response.json({ id: 'fixture-org' });
const inventory = (...entries: object[]) => Response.json(entries);
const existingSanity = [
  project,
  permissions,
  datasets,
  org,
  () => inventory({ id: plan.project_id, organizationId: 'fixture-org' }),
  () => Response.json({ result: 1 }),
];
const missingProject = () => Response.json({ error: 'Not Found' }, { status: 404 });
const missingDataset = () =>
  Response.json(
    {
      error: 'Dataset not found',
      message: 'Dataset "production" not found for project ID "pfixture"',
    },
    { status: 404 },
  );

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
    await expect(provider.sanityProject({ ...plan, project_id: 'lr4la5n6' })).rejects.toMatchObject(
      { code: 'ownership' },
    );
    await expect(provider.sanityProject({ ...plan, project_id: 'lvtvr3ef' })).rejects.toMatchObject(
      {
        code: 'ownership',
      },
    );
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({ id: plan.project_id, organizationId: 'foreign' }),
    );
    await expect(provider.sanityProject(plan)).rejects.toMatchObject({ code: 'ownership' });
    fetcher
      .mockResolvedValueOnce(project())
      .mockResolvedValueOnce(permissions())
      .mockResolvedValueOnce(Response.json([{ name: 'production' }, { name: 'shared' }]));
    await expect(provider.sanityProject(plan)).rejects.toMatchObject({ code: 'ownership' });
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

  it('rechaza una ficha con 404 si la API de contenido no confirma el dataset y proyecto exactos', async () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const response of [
      org,
      () => inventory(),
      missingProject,
      unavailable,
      org,
      () => inventory(),
      missingProject,
      () =>
        Response.json(
          {
            error: 'Dataset not found',
            message: 'Dataset "production" not found for project ID "otherproject"',
          },
          { status: 404 },
        ),
    ]) {
      fetcher.mockImplementationOnce(async () => response());
    }
    const pause = vi.fn(wait);
    const providers = restaurantRemovalProviders(env, fetcher, pause);
    for (let attempt = 0; attempt < 2; attempt++)
      await expect(providers.sanityAbsent(plan)).rejects.toMatchObject({
        code: 'unverified',
        step: 'sanity_content',
        status: 404,
      });
    expect(pause).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true);
  });

  it('repite únicamente las lecturas cuando persiste el recurso, con un límite de dos esperas', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const stale = () => inventory({ id: plan.project_id, organizationId: 'fixture-org' });
    for (const response of [
      org,
      stale,
      org,
      () => inventory(),
      missingProject,
      missingDataset,
      org,
      stale,
      org,
      stale,
      org,
      stale,
    ])
      fetcher.mockImplementationOnce(async () => response());
    const pause = vi.fn<(delay: number) => Promise<void>>(async () => {});
    const providers = restaurantRemovalProviders(env, fetcher, pause);
    await expect(providers.sanityAbsent(plan)).resolves.toBeUndefined();
    await expect(providers.sanityAbsent(plan)).rejects.toMatchObject({
      code: 'provider',
      step: 'sanity_inventory',
      status: 200,
    });
    expect(pause.mock.calls).toEqual([[700], [700], [1600]]);
  });

  it('no interpreta como baja el rechazo de la credencial en la ficha', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(org())
      .mockResolvedValueOnce(inventory())
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(
      restaurantRemovalProviders(env, fetcher, wait).sanityAbsent(plan),
    ).rejects.toMatchObject({
      code: 'permissions',
      step: 'sanity_project',
      status: 403,
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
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
      if (op === 'preview') return { job };
      if (op === 'claim') return { job, lease: job.stage === 'completed' ? null : lease };
      if (op === 'advance' || op === 'record_github' || op === 'confirm_sanity')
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
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(gh());
    for (const response of existingSanity) fetcher.mockImplementationOnce(async () => response());
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    const start = {
      operation: 'removal_start',
      payload: { restaurant_id: target, digest: '1'.repeat(64), confirmation: 'wrong' },
    };
    rpc.mockResolvedValueOnce({ plan, digest: '1'.repeat(64) });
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

  it('borra GitHub una vez, espera la intervención y solo avanza tras tres evidencias de ausencia', async () => {
    const { rpc } = journal();
    const fetcher = vi.fn<typeof fetch>();
    for (const response of [
      ...existingSanity,
      gh,
      () => new Response(null, { status: 204 }),
      org,
      () => inventory(),
      missingProject,
      unavailable,
      org,
      () => inventory(),
      missingProject,
      missingDataset,
    ]) {
      fetcher.mockImplementationOnce(async () => response());
    }
    const providers = restaurantRemovalProviders(env, fetcher, wait);
    await expect(executeRestaurantRemoval(verify, { rpc, providers })).rejects.toMatchObject({
      status: 409,
    });
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'sanity',
    });
    const before = fetcher.mock.calls.length;
    await expect(executeRestaurantRemoval(resume, { rpc, providers })).resolves.toMatchObject({
      stage: 'sanity',
    });
    expect(fetcher.mock.calls).toHaveLength(before);
    await expect(executeRestaurantRemoval(verify, { rpc, providers })).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('Dataset en la API de contenido de Sanity (HTTP 404)'),
    });
    await expect(executeRestaurantRemoval(verify, { rpc, providers })).resolves.toMatchObject({
      stage: 'completed',
    });
    await expect(executeRestaurantRemoval(verify, { rpc, providers })).resolves.toMatchObject({
      stage: 'completed',
    });
    expect(
      rpc.mock.calls
        .map(([op]) => op)
        .filter((op) => ['record_github', 'confirm_sanity', 'advance'].includes(op)),
    ).toEqual(['record_github', 'confirm_sanity', 'advance']);
    expect(
      fetcher.mock.calls
        .filter(([, init]) => init?.method === 'DELETE')
        .map(([url]) => String(url)),
    ).toEqual(['https://api.github.com/repos/owner/fixture-restaurant']);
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
    expect(rpc.mock.calls.map(([op]) => op)).toEqual(['preview', 'claim', 'fail']);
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
    expect(rpc.mock.calls.map(([op]) => op)).toEqual(['preview', 'claim', 'fail']);
    expect(fetcher.mock.calls[0][1]?.method).toBe('GET');
  });
});
