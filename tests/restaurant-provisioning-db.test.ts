// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const admin = id(1);
const client = id(2);
const outsider = id(3);
const request = id(10);
const sanityRequest = id(11);
const astroRequest = id(12);
const restaurant = id(20);
const integration = id(21);
const deployment = id(22);
const release = {
  template_key: 'restaurant-editorial',
  version: '0.4.0',
  source_commit: 'a'.repeat(40),
  distribution_hash: 'b'.repeat(64),
  configuration_contract: 1,
  content_contract: 'salitre-v1',
  visual_contract: 2,
};
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;`,
  );
  for (const migration of [
    '202610310001_platform.sql',
    '202610310002_publications.sql',
    '202611010001_template_governance.sql',
    '202611010002_sanity_provisioning.sql',
    '202611010003_astro_provisioning.sql',
    '202611020001_restaurant_provisioning.sql',
    '202611030001_hybrid_sanity_admin.sql',
    '202611050001_astro_hybrid_sanity_evidence.sql',
    '20261201141022_provisioning_stability.sql',
    '20261201145227_restaurant_removal.sql',
    '20261202105452_lifecycle_recreation.sql',
    '20261204194132_provisioning_progress_and_domain.sql',
    '20261210110529_hybrid_restaurant_removal.sql',
    '20261210114431_restaurant_removal_dns_closure.sql',
    '20261210123708_editorial_localization.sql',
    '20261210161818_editorial_translation_usage.sql',
    '20261210215728_native_web_analytics.sql',
    '20261210224705_analytics_private_transport.sql',
    '20261214131000_restaurant_web_summary.sql',
    '20261215120000_restaurant_pending_logo.sql',
  ])
    await db.exec(await readFile(`supabase/migrations/${migration}`, 'utf8'));
  await db.exec(`insert into auth.users values('${admin}','admin@example.com'),('${client}','client@example.com'),('${outsider}','other@example.com');
    insert into app_private.platform_administrators(user_id) values('${admin}');`);
  await db.query(
    'insert into public.template_releases select * from jsonb_populate_record(null::public.template_releases,$1)',
    [release],
  );
}, 30_000);

afterAll(async () => db?.close());

async function asUser<T>(user: string, fn: () => Promise<T>) {
  await db.exec('begin');
  try {
    await db.exec('set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    return await fn();
  } finally {
    await db.exec('rollback');
  }
}

const payload = (overrides: Record<string, unknown> = {}) => ({
  request_id: request,
  request_hash: 'c'.repeat(64),
  name: 'Burger House',
  slug: 'burger-house',
  client_email: 'client@example.com',
  client_role: 'restaurant_owner',
  template_key: release.template_key,
  template_version: release.version,
  visual: { preset: 'casual' },
  modules: [{ key: 'content_management', granted: true, enabled: true }],
  custom_domain: 'www.burger-house.example',
  domain_mode: 'subdomain',
  sanity_request_id: sanityRequest,
  astro_request_id: astroRequest,
  ...overrides,
});

async function claim(operation: 'start' | 'retry' | 'status', input = payload()) {
  const result = await db.query<{ result: Record<string, unknown> }>(
    'select public.admin_claim_restaurant_provisioning($1,$2,$3) as result',
    [admin, operation, input],
  );
  return result.rows[0].result as {
    execute: boolean;
    lease_token: string;
    job: Record<string, unknown>;
  };
}

describe('complete provisioning persistence and tenant isolation', () => {
  it('allows only active Super Admin through service-role RPCs', async () => {
    await expect(
      db.query('select public.admin_claim_restaurant_provisioning($1,$2,$3)', [
        client,
        'start',
        payload(),
      ]),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asUser(client, () =>
        db.query('select public.admin_claim_restaurant_provisioning($1,$2,$3)', [
          client,
          'start',
          payload(),
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(client, () => db.query('select * from public.restaurant_provisioning_jobs')),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(client, () =>
        db.query('select public.admin_resume_restaurant_sanity_admin($1,$2)', [client, request]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('registers one immutable plan without creating provider resources', async () => {
    const first = await claim('start');
    expect(first).toMatchObject({ execute: true, job: { status: 'running', stage: 'sanity' } });
    const duplicate = await claim('start');
    expect(duplicate).toMatchObject({ execute: false });
    await expect(claim('start', payload({ request_hash: 'd'.repeat(64) }))).rejects.toThrow(
      /Idempotency conflict/,
    );
    const resources = await db.query<{ restaurants: number; integrations: number }>(
      'select (select count(*)::int from public.restaurants) restaurants,(select count(*)::int from public.restaurant_integrations) integrations',
    );
    expect(resources.rows[0]).toEqual({ restaurants: 0, integrations: 0 });
  });

  it('accepts an omitted domain and validates the client email again in SQL', async () => {
    const withoutDomain = payload({
      request_id: id(30),
      request_hash: '4'.repeat(64),
      slug: 'burger-house-dos',
      custom_domain: '',
      domain_mode: '',
      sanity_request_id: id(31),
      astro_request_id: id(32),
    });
    const created = await db.query<{ result: { job: { domain: null } } }>(
      'select public.admin_claim_restaurant_provisioning($1,$2,$3) as result',
      [admin, 'start', withoutDomain],
    );
    expect(created.rows[0].result.job.domain).toBeNull();
    await expect(
      db.query('select public.admin_claim_restaurant_provisioning($1,$2,$3)', [
        admin,
        'start',
        payload({
          request_id: id(33),
          request_hash: '5'.repeat(64),
          slug: 'burger-house-tres',
          client_email: 'invalid-email',
          sanity_request_id: id(34),
          astro_request_id: id(35),
        }),
      ]),
    ).rejects.toThrow(/Invalid provisioning request/);
  });

  it('reanuda la solicitud agregada solo cuando su hijo exacto espera al administrador', async () => {
    const parentRequest = id(40);
    const childRequest = id(41);
    const parent = await db.query<{ result: { lease_token: string } }>(
      'select public.admin_claim_restaurant_provisioning($1,$2,$3) as result',
      [
        admin,
        'start',
        payload({
          request_id: parentRequest,
          request_hash: '6'.repeat(64),
          slug: 'admin-pause-restaurant',
          sanity_request_id: childRequest,
          astro_request_id: id(42),
          custom_domain: '',
          domain_mode: '',
        }),
      ],
    );
    const child = await db.query<{ result: { lease_token: string } }>(
      'select public.admin_claim_sanity_provisioning($1,$2,$3) as result',
      [
        admin,
        'start',
        {
          request_id: childRequest,
          request_hash: '7'.repeat(64),
          name: 'Admin pause restaurant',
          slug: 'admin-pause-restaurant',
          project_id: 'r7234567890abcde',
          dataset: 'production',
        },
      ],
    );
    await db.query('select public.admin_pause_sanity_admin($1,$2,$3,$4)', [
      admin,
      childRequest,
      child.rows[0].result.lease_token,
      'project77',
    ]);
    await db.query('select public.admin_wait_restaurant_provisioning($1,$2,$3)', [
      admin,
      parentRequest,
      parent.rows[0].result.lease_token,
    ]);
    const resumed = await db.query<{ result: { execute: boolean; job: { status: string } } }>(
      'select public.admin_resume_restaurant_sanity_admin($1,$2) as result',
      [admin, parentRequest],
    );
    expect(resumed.rows[0].result).toMatchObject({ execute: true, job: { status: 'running' } });
    await expect(
      db.query('select public.admin_resume_restaurant_sanity_admin($1,$2)', [admin, parentRequest]),
    ).rejects.toThrow(/not available/);
  });

  it('accepts matching child evidence and activates the client only after both complete', async () => {
    await db.exec(`insert into public.restaurants(id,name,slug,status) values('${restaurant}','Burger House','burger-house','pending');
      insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset) values('${integration}','${restaurant}','sanity','r1234567890abcde','production');
      insert into public.sanity_provisioning_jobs(request_id,request_hash,restaurant_id,integration_id,name,slug,project_id,dataset,status,stage,retryable)
       values('${sanityRequest}','${'e'.repeat(64)}','${restaurant}','${integration}','Burger House','burger-house','r1234567890abcde','production','succeeded','completed',false);`);
    const lease = (
      await db.query<{ lease_token: string }>(
        'select lease_token from public.restaurant_provisioning_jobs where request_id=$1',
        [request],
      )
    ).rows[0].lease_token;
    await db.query('select public.admin_checkpoint_restaurant_provisioning($1,$2,$3,$4,$5)', [
      admin,
      request,
      lease,
      'astro',
      { restaurant_id: restaurant, integration_id: integration },
    ]);
    await db.exec(`insert into public.website_deployments(id,restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url)
       values('${deployment}','${restaurant}','${integration}','r1234567890abcde','production','TestOwner/burger-house-restaurant','987654','https://testowner.github.io/burger-house-restaurant/');
      insert into public.restaurant_websites(restaurant_id,deployment_id,desired_template_key,desired_version,custom_domain,custom_domain_status)
       values('${restaurant}','${deployment}','restaurant-editorial','0.4.0','www.burger-house.example','unverified');
      insert into public.restaurant_module_entitlements(restaurant_id,module_key,granted) values('${restaurant}','content_management',true);
      insert into public.restaurant_modules(restaurant_id,module_key,enabled) values('${restaurant}','content_management',true);
      insert into public.astro_provisioning_jobs(request_id,request_hash,sanity_request_id,restaurant_id,integration_id,template_key,template_version,source_template_commit,distribution_hash,visual,modules,custom_domain,repository,repository_id,visibility,site_url,base_path,publication_endpoint,provisioning_endpoint,specification_hash,source_commit,manifest_hash,deployment_id,status,stage,created_by)
       values('${astroRequest}','${'f'.repeat(64)}','${sanityRequest}','${restaurant}','${integration}','restaurant-editorial','0.4.0','${release.source_commit}','${release.distribution_hash}','{"preset":"casual"}','[{"key":"content_management","granted":true,"enabled":true}]','www.burger-house.example','TestOwner/burger-house-restaurant','987654','private','https://testowner.github.io/burger-house-restaurant/','/burger-house-restaurant','https://platform.example/functions/v1/publications','https://platform.example/functions/v1/astro-provisioning','${'1'.repeat(64)}','${'2'.repeat(40)}','${'3'.repeat(64)}','${deployment}','succeeded','completed','${admin}');`);
    await db.query('select public.admin_checkpoint_restaurant_provisioning($1,$2,$3,$4,$5)', [
      admin,
      request,
      lease,
      'client_invitation',
      {
        repository: 'TestOwner/burger-house-restaurant',
        site_url: 'https://testowner.github.io/burger-house-restaurant/',
      },
    ]);
    const prepared = await db.query<{ result: Record<string, unknown> }>(
      'select public.admin_prepare_restaurant_invitation($1,$2,$3) as result',
      [admin, request, lease],
    );
    expect(prepared.rows[0].result).toMatchObject({ client_user_id: client });
    const completed = await db.query<{ result: Record<string, unknown> }>(
      'select public.admin_complete_restaurant_provisioning($1,$2,$3,$4) as result',
      [admin, request, lease, client],
    );
    expect(completed.rows[0].result).toMatchObject({
      status: 'succeeded',
      stage: 'completed',
      site_url: 'https://testowner.github.io/burger-house-restaurant/',
      dns: { status: 'dns_pending', target: 'testowner.github.io' },
    });
    const state = await db.query<{
      status: string;
      role: string;
      membership_status: string;
      invitation_status: string;
      hostname: string;
      mode: string;
      target: string;
      records: unknown;
    }>(
      `select r.status,m.role,m.status membership_status,i.status invitation_status,d.hostname,d.mode,d.target,d.records
       from public.restaurants r join public.restaurant_memberships m on m.restaurant_id=r.id
       join public.restaurant_invitations i on i.restaurant_id=r.id
       join public.restaurant_domains d on d.restaurant_id=r.id where r.id=$1`,
      [restaurant],
    );
    expect(state.rows[0]).toMatchObject({
      status: 'active',
      role: 'restaurant_owner',
      membership_status: 'active',
      invitation_status: 'sent',
      hostname: 'www.burger-house.example',
      mode: 'subdomain',
      target: 'testowner.github.io',
    });
    expect(state.rows[0].records).toEqual([
      { type: 'CNAME', name: 'www.burger-house.example', value: 'testowner.github.io' },
    ]);
  });

  it('shows DNS only to the assigned tenant and never grants web creation controls', async () => {
    await expect(
      asUser(client, () => db.query('select hostname,status from public.restaurant_domains')),
    ).resolves.toMatchObject({
      rows: [{ hostname: 'www.burger-house.example', status: 'dns_pending' }],
    });
    await expect(
      asUser(outsider, () => db.query('select hostname from public.restaurant_domains')),
    ).resolves.toMatchObject({ rows: [] });
    await expect(
      asUser(client, () =>
        db.query('select public.admin_list_restaurant_provisioning($1,$2)', [client, 20]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it('records persisted parent and child events and keeps the console admin-only', async () => {
    const query = 'select public.admin_restaurant_progress($1,$2) as result';
    await expect(asUser(client, () => db.query(query, [admin, request]))).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.query(query, [outsider, request])).rejects.toThrow(/Forbidden/);
    const result = await db.query(query, [admin, request]);
    expect(result.rows).toMatchObject([
      {
        result: {
          job: { stage: 'completed' },
          events: expect.arrayContaining([
            expect.objectContaining({ source: 'restaurant', stage: 'sanity' }),
            expect.objectContaining({ source: 'sanity', stage: 'completed' }),
            expect.objectContaining({ source: 'astro', stage: 'completed' }),
          ]),
        },
      },
    ]);
  });

  it('activates only the exact domain after its latest successful run and guards the original provisioning URL', async () => {
    const query = 'select public.report_verified_pages_domain($1,$2,$3,$4,$5) as verified';
    const sha = '2'.repeat(40);
    const domain = 'https://www.burger-house.example/';
    const old = 'https://testowner.github.io/burger-house-restaurant/';
    const attempt = (site: string, run = '101') => db.query(query, [deployment, run, 1, sha, site]);
    await expect(attempt(domain)).resolves.toMatchObject({ rows: [{ verified: false }] });
    for (const run of ['100', '101'])
      await db.query('select public.report_website_deployment($1,$2,$3,$4,$5,$6)', [
        deployment,
        run,
        1,
        sha,
        'succeeded',
        [],
      ]);
    await expect(attempt(domain, '100')).resolves.toMatchObject({ rows: [{ verified: false }] });
    await expect(attempt('https://another-restaurant.example/')).resolves.toMatchObject({
      rows: [{ verified: false }],
    });
    await expect(asUser(client, () => attempt(domain))).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 2; i++)
      await expect(attempt(domain)).resolves.toMatchObject({ rows: [{ verified: true }] });
    const data = await db.query(
      'select j.site_url,a.site_url as original_url,d.status from public.restaurant_provisioning_jobs j join public.astro_provisioning_jobs a on a.request_id=j.astro_request_id join public.restaurant_domains d on d.restaurant_id=j.restaurant_id where j.request_id=$1',
      [request],
    );
    expect(data.rows).toEqual([{ site_url: domain, original_url: old, status: 'verified' }]);
    const events = await db.query(
      'select stage from app_private.provisioning_events where request_id=$1 and source=$2',
      [request, 'domain'],
    );
    expect(events.rows).toEqual([{ stage: 'domain_verified' }]);
  });
});

describe('eliminación SQL sobre fixtures aislados', () => {
  const other = id(91);
  const protectedId = id(92);
  const args = (operation: string, target: string | null, extra: (string | null)[] = []) => [
    admin,
    operation,
    target,
    ...extra,
    ...Array(4 - extra.length).fill(null),
  ];
  const sql = 'select public.admin_restaurant_removal($1,$2,$3,$4,$5,$6,$7) as result';
  const remove = async (operation: string, target: string | null, extra?: (string | null)[]) =>
    (await db.query<{ result: unknown }>(sql, args(operation, target, extra))).rows[0].result;

  it('bloquea accesos directos y protege proyectos compartidos y restaurantes reservados', async () => {
    await db.exec(`insert into public.restaurants(id,name,slug,status) values
      ('${other}','Otro local','otro-local-de-prueba','active'),
      ('${protectedId}','CanaryBurger','canaryburger','active');
      update public.sanity_provisioning_jobs set external_project_id='r1234567890abcde' where request_id='${sanityRequest}';
      insert into public.integration_credentials(integration_id,provider_token_id,key_version,ciphertext,iv) values
      ('${integration}','provider-fixture','v1','cipherfixture','ivfixture');
      insert into public.restaurant_integrations(restaurant_id,provider,external_project_id,external_dataset)
      values('${other}','sanity','r1234567890abcde','staging');`);
    await expect(asUser(client, () => db.query(sql, args('preview', restaurant)))).rejects.toThrow(
      /permission denied/,
    );
    const notAdmin = args('preview', restaurant);
    notAdmin[0] = client;
    await expect(db.query(sql, notAdmin)).rejects.toThrow(/Forbidden/);
    const shared = (await remove('preview', restaurant)) as { digest: string };
    expect(shared).toMatchObject({ plan: { blocked: 'shared' } });
    await expect(remove('start', restaurant, ['burger-house', shared.digest])).rejects.toThrow(
      /confirm/,
    );
    const protectedPlan = (await remove('preview', protectedId)) as { digest: string };
    expect(protectedPlan).toMatchObject({ plan: { blocked: 'protected' } });
    await expect(
      remove('start', protectedId, ['canaryburger', protectedPlan.digest]),
    ).rejects.toThrow(/confirm/);
    await db.query('delete from public.restaurant_integrations where restaurant_id=$1', [other]);
  });

  it('suspende, bloquea reactivación y limpia solo el tenant tras checkpoints confirmados', async () => {
    const preview = (await remove('preview', restaurant)) as {
      digest: string;
      plan: { blocked: string | null };
    };
    expect(preview.plan).toMatchObject({
      blocked: null,
      project_id: 'r1234567890abcde',
      repository_id: '987654',
    });
    await expect(remove('start', restaurant, ['incorrecto', preview.digest])).rejects.toThrow(
      /confirm/,
    );
    await expect(remove('start', restaurant, ['burger-house', 'a'.repeat(64)])).rejects.toThrow(
      /confirm/,
    );
    await expect(
      remove('start', restaurant, ['burger-house', preview.digest]),
    ).resolves.toMatchObject({ job: { stage: 'github' } });
    await expect(remove('claim', restaurant)).resolves.toMatchObject({ lease: null });
    expect(
      (await db.query('select status from public.restaurants where id=$1', [restaurant])).rows,
    ).toEqual([{ status: 'suspended' }]);
    expect(
      (await db.query('select enabled from public.website_deployments where id=$1', [deployment]))
        .rows,
    ).toEqual([{ enabled: false }]);
    await expect(
      db.query("update public.restaurants set status='active' where id=$1", [restaurant]),
    ).rejects.toThrow(/removal owns/);
    await expect(
      db.query(
        "insert into public.restaurant_integrations(restaurant_id,provider,external_project_id,external_dataset) values($1,'sanity','r1234567890abcde','staging')",
        [other],
      ),
    ).rejects.toThrow(/reserved/);
    await db.query(
      "update app_private.restaurant_removals set available_at=now()-interval '1 second' where restaurant_id=$1",
      [restaurant],
    );
    const first = (await remove('claim', restaurant)) as { lease: string };
    await expect(remove('claim', restaurant)).resolves.toMatchObject({ lease: null });
    await expect(
      remove('advance', restaurant, [null, null, first.lease, 'database']),
    ).rejects.toThrow(/checkpoint/);
    const hybridSql = 'select public.admin_restaurant_hybrid_step($1,$2,$3,$4) as result';
    const hybrid = async (stage: string, token: string | null, actor = admin) =>
      (await db.query<{ result: unknown }>(hybridSql, [actor, restaurant, stage, token])).rows[0]
        .result;
    await expect(hybrid('github', first.lease)).resolves.toMatchObject({
      stage: 'sanity',
      busy: false,
    });
    await expect(hybrid('github', first.lease)).resolves.toMatchObject({
      stage: 'sanity',
      busy: false,
    });
    await expect(hybrid('github', null)).resolves.toMatchObject({
      job: { stage: 'sanity' },
      lease: null,
    });
    await expect(hybrid('sanity', null, client)).rejects.toThrow(/Forbidden/);
    await expect(
      asUser(client, () => db.query(hybridSql, [admin, restaurant, 'sanity', null])),
    ).rejects.toThrow(/permission denied/);
    await expect(hybrid('sanity', first.lease)).rejects.toThrow(/lease/);
    const sanityRemovalClaim = (await hybrid('sanity', null)) as { lease: string };
    expect(sanityRemovalClaim).toMatchObject({ job: { stage: 'sanity', attempts: 2 } });
    await expect(hybrid('sanity', sanityRemovalClaim.lease)).resolves.toMatchObject({
      stage: 'database',
    });
    await expect(hybrid('sanity', sanityRemovalClaim.lease)).resolves.toMatchObject({
      stage: 'database',
    });
    await expect(
      remove('advance', restaurant, [null, null, sanityRemovalClaim.lease, 'database']),
    ).resolves.toMatchObject({ stage: 'completed' });
    expect(
      (
        await db.query(
          `select action from app_private.audit_events
      where restaurant_id=$1 and action='restaurant_removal_sanity_manual_verified'`,
          [restaurant],
        )
      ).rows,
    ).toEqual([{ action: 'restaurant_removal_sanity_manual_verified' }]);
    expect(
      (
        await db.query('select id from public.restaurants where id=any($1) order by id', [
          [restaurant, other, protectedId],
        ])
      ).rows,
    ).toEqual([{ id: other }, { id: protectedId }]);
    expect((await db.query('select id from auth.users where id=$1', [client])).rows).toEqual([
      { id: client },
    ]);
    expect(
      (
        await db.query(
          'select integration_id from public.integration_credentials where integration_id=$1',
          [integration],
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query(
          'select request_id from public.restaurant_provisioning_jobs where request_id=$1',
          [request],
        )
      ).rows,
    ).toHaveLength(0);
    expect(await remove('list', null)).toMatchObject([{ stage: 'completed' }]);
    await expect(claim('start')).rejects.toThrow(/Retired provisioning request/);
    const newRequest = id(101);
    const newSanity = id(102);
    await expect(
      claim(
        'start',
        payload({
          request_id: newRequest,
          sanity_request_id: newSanity,
          astro_request_id: id(103),
        }),
      ),
    ).resolves.toMatchObject({ execute: true, job: { slug: 'burger-house', restaurant_id: null } });
    const fresh = await db.query<{
      result: { lease_token: string; job: { restaurant_id: string; integration_id: string } };
    }>('select public.admin_claim_sanity_provisioning($1,$2,$3) as result', [
      admin,
      'start',
      {
        request_id: newSanity,
        request_hash: '6'.repeat(64),
        name: 'Burger House',
        slug: 'burger-house',
        project_id: 'r123450000000001',
        dataset: 'production',
      },
    ]);
    const job = fresh.rows[0].result;
    expect(job.job.restaurant_id).not.toBe(restaurant);
    expect(job.job.integration_id).not.toBe(integration);
    await expect(
      db.query('select public.admin_pause_sanity_admin($1,$2,$3,$4)', [
        admin,
        newSanity,
        job.lease_token,
        'r1234567890abcde',
      ]),
    ).rejects.toThrow(/Retired provider identity/);
    await expect(
      db.query('select public.admin_pause_sanity_admin($1,$2,$3,$4)', [
        admin,
        newSanity,
        job.lease_token,
        'fresh987',
      ]),
    ).resolves.toMatchObject({ rows: [{ admin_pause_sanity_admin: { project_id: 'fresh987' } }] });
    expect(
      (
        await db.query(
          'select integration_id from public.integration_credentials where integration_id=$1',
          [job.job.integration_id],
        )
      ).rows,
    ).toEqual([]);
    await expect(
      asUser(client, () =>
        db.query('select public.authorize_content($1)', [job.job.restaurant_id]),
      ),
    ).rejects.toThrow(/Forbidden/);
    const verification = await db.query<{ result: { lease_token: string } }>(
      'select public.admin_claim_sanity_provisioning($1,$2,$3) as result',
      [admin, 'verify_admin', { request_id: newSanity }],
    );
    const newLease = verification.rows[0].result.lease_token;
    for (const stage of ['admin_verified', 'dataset_ready', 'credential_pending']) {
      await db.query('select public.admin_checkpoint_sanity_provisioning($1,$2,$3,$4)', [
        admin,
        newSanity,
        newLease,
        stage,
      ]);
    }
    await db.query('select public.admin_complete_sanity_provisioning($1,$2,$3,$4,$5)', [
      admin,
      newSanity,
      newLease,
      'fresh-provider-fixture',
      { key_version: 'v1', ciphertext: 'freshcipher', iv: 'freshiv' },
    ]);
    const credentials = await db.query(
      'select integration_id,provider_token_id from public.integration_credentials where integration_id=any($1)',
      [[integration, job.job.integration_id]],
    );
    expect(credentials.rows).toEqual([
      { integration_id: job.job.integration_id, provider_token_id: 'fresh-provider-fixture' },
    ]);
    expect(
      (
        await db.query(
          'select restaurant_id from public.restaurant_memberships where restaurant_id=any($1)',
          [[restaurant, job.job.restaurant_id]],
        )
      ).rows,
    ).toEqual([]);
    await expect(
      db.query(
        "insert into public.website_deployments(restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url) values($1,$2,'fresh987','production','TestOwner/burger-house-restaurant',$3,'https://testowner.github.io/burger-house-restaurant/')",
        [job.job.restaurant_id, job.job.integration_id, '987654'],
      ),
    ).rejects.toThrow(/Retired provider identity/);
    await expect(
      db.query(
        "insert into public.website_deployments(restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url) values($1,$2,'fresh987','production','TestOwner/burger-house-restaurant',$3,'https://testowner.github.io/burger-house-restaurant/') returning repository_id",
        [job.job.restaurant_id, job.job.integration_id, '987655'],
      ),
    ).resolves.toMatchObject({ rows: [{ repository_id: '987655' }] });
    expect(
      (
        await db.query(
          'select count(*)::int as total from public.publication_operations where restaurant_id=$1',
          [job.job.restaurant_id],
        )
      ).rows,
    ).toEqual([{ total: 0 }]);
  });
});

it('cierra DNS en la auditoría sin reabrir el borrado y conserva expedientes sin dominio', async () => {
  const withDns = id(931);
  const withoutDns = id(932);
  const unfinished = id(933);
  await db.query(
    `insert into app_private.restaurant_removals (restaurant_id,slug,actor_id,plan,stage,available_at)
     values ($1,'with-dns',$4,jsonb_build_object('domain','dns.example.test'),'completed',now()),
            ($2,'without-dns',$4,jsonb_build_object('domain',null),'completed',now()),
            ($3,'unfinished',$4,jsonb_build_object('domain','other.example.test'),'sanity',now())`,
    [withDns, withoutDns, unfinished, admin],
  );
  const statement = 'select public.admin_restaurant_removal_records($1,$2,$3,0) as result';
  const records = async (operation: string, target: string | null = null, actor = admin) =>
    (await db.query<{ result: unknown }>(statement, [actor, operation, target])).rows[0].result;
  await expect(asUser(client, () => db.query(statement, [admin, 'history', null]))).rejects.toThrow(
    /permission denied/,
  );
  await expect(records('history', null, client)).rejects.toThrow(/Forbidden/);
  await expect(records('confirm_dns', withDns, client)).rejects.toThrow(/Forbidden/);
  await expect(records('confirm_dns', unfinished)).rejects.toThrow(/No pending DNS closure/);
  await expect(records('confirm_dns', withoutDns)).rejects.toThrow(/No pending DNS closure/);
  const pending = {
    plan: { domain: 'dns.example.test' },
    stage: 'completed',
    dns_confirmed_at: null,
  };
  expect(await records('list')).toEqual(expect.arrayContaining([expect.objectContaining(pending)]));
  const closure = await records('confirm_dns', withDns);
  expect(closure).toMatchObject({
    stage: 'completed',
    technical_completed_at: expect.any(String),
    dns_confirmed_at: expect.any(String),
  });
  expect(await records('confirm_dns', withDns)).toEqual(closure);
  const open = await records('list');
  expect(JSON.stringify(open)).not.toContain('dns.example.test');
  expect(JSON.stringify(open)).toContain('other.example.test');
  expect(open).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ plan: { domain: null }, stage: 'completed' }),
    ]),
  );
  const history = await records('history');
  expect(history).toEqual(
    expect.arrayContaining([
      closure,
      expect.objectContaining({
        plan: { domain: null },
        stage: 'completed',
        dns_confirmed_at: null,
      }),
    ]),
  );
  expect(
    (
      await db.query(
        `select actor_id,action from app_private.audit_events where restaurant_id=$1`,
        [withDns],
      )
    ).rows,
  ).toEqual([{ actor_id: admin, action: 'restaurant_removal_dns_confirmed' }]);
});

describe('editorial translation quotas and authorization', () => {
  it('isolates work by restaurant and enforces the shared monthly ceiling', async () => {
    const first = id(201);
    const second = id(202);
    await db.query(
      "insert into public.restaurants(id,name,slug,status) values($1,'First','locale-first','active'),($2,'Second','locale-second','active')",
      [first, second],
    );
    async function operation(
      target: string,
      action: string,
      data = {},
      lease?: string,
      actor = admin,
    ) {
      const result = await db.query<{ value: unknown }>(
        'select public.editorial_translation_operation($1,$2,$3,$4,$5) as value',
        [target, action, actor, lease ?? null, data],
      );
      return result.rows[0].value;
    }
    const a = String(await operation(first, 'acquire'));
    const b = String(await operation(second, 'acquire'));
    expect(await operation(first, 'acquire')).toBeNull();
    await expect(
      operation(first, 'configure', { language: 'en', enabled: true }, a, client),
    ).rejects.toThrow(/Forbidden/);
    await operation(first, 'configure', { language: 'en', enabled: true }, a);
    const hash = 'a'.repeat(64);
    await operation(
      first,
      'cache_save',
      { language: 'en', translations: { [hash]: 'private first' } },
      a,
    );
    expect(await operation(second, 'cache_read', { language: 'en', hashes: [hash] }, b)).toEqual(
      {},
    );
    await expect(
      operation(second, 'reserve', { language: 'en', characters: 1, budget: 10 }, a),
    ).rejects.toThrow(/lease unavailable/);
    expect(
      await operation(first, 'reserve', { language: 'en', characters: 7, budget: 10 }, a),
    ).toBe(true);
    expect(
      await operation(second, 'reserve', { language: 'en', characters: 4, budget: 10 }, b),
    ).toBe(false);
    expect(
      await operation(second, 'reserve', { language: 'en', characters: 3, budget: 10 }, b),
    ).toBe(true);
    await expect(asUser(client, () => operation(first, 'list'))).rejects.toThrow(
      /permission denied/,
    );
    expect(
      (await asUser(outsider, () => db.query('select * from public.restaurant_languages'))).rows,
    ).toEqual([]);
  });
});

it('reports only the current UTC month, checks the actor and separates tenant usage from the global counter', async () => {
  const first = id(211);
  const second = id(212);
  const empty = id(213);
  const suspendedAdmin = id(214);
  await db.query(
    "insert into public.restaurants(id,name,slug,status) values($1,'First','usage-first','active'),($2,'Second','usage-second','active'),($3,'Empty','usage-empty','active')",
    [first, second, empty],
  );
  await db.query("insert into auth.users values($1,'suspended@example.test')", [suspendedAdmin]);
  await db.query('insert into app_private.platform_administrators(user_id) values($1)', [
    suspendedAdmin,
  ]);
  await db.query("update public.profiles set status='suspended' where id=$1", [suspendedAdmin]);
  const {
    rows: [{ month }],
  } = await db.query<{ month: string }>(
    "select date_trunc('month',now() at time zone 'UTC')::date::text as month",
  );
  await db.query(
    `insert into app_private.translation_usage(month,restaurant_id,language,characters)
       values ($1,$2,'en',1185),($1,$2,'fr',33),($1,$3,'en',90),
              (($1::date - interval '1 month')::date,$2,'en',9999)`,
    [month, first, second],
  );
  await db.query(
    `insert into app_private.translation_month_usage values($1, 2000),
       (($1::date - interval '1 month')::date, 9999)
       on conflict(month) do update set characters=excluded.characters`,
    [month],
  );
  async function usage(target: string, actor: string) {
    return (
      await db.query<{ result: unknown }>(
        'select public.admin_editorial_translation_usage($1,$2) as result',
        [target, actor],
      )
    ).rows[0].result;
  }
  expect(await usage(first, admin)).toEqual({
    month,
    restaurantCharacters: 1218,
    platformCharacters: 2000,
    languages: [
      { language: 'en', characters: 1185 },
      { language: 'fr', characters: 33 },
    ],
  });
  expect(await usage(second, admin)).toMatchObject({
    restaurantCharacters: 90,
    languages: [{ language: 'en', characters: 90 }],
  });
  expect(await usage(empty, admin)).toMatchObject({ restaurantCharacters: 0, languages: [] });
  await expect(usage(first, client)).rejects.toThrow(/Forbidden/);
  await expect(usage(first, suspendedAdmin)).rejects.toThrow(/Forbidden/);
  await expect(usage(id(999), admin)).rejects.toThrow(/Restaurant not found/);
  await expect(asUser(client, () => usage(first, admin))).rejects.toThrow(/permission denied/);
  await expect(asUser(admin, () => usage(first, admin))).rejects.toThrow(/permission denied/);
  await expect(
    asUser(client, () => db.query('select * from app_private.translation_usage')),
  ).rejects.toThrow(/permission denied/);
});

it('isolates analytics operations, protects private rows and grants one lease per report', async () => {
  const a = id(220),
    b = id(221);
  await db.query(
    "insert into public.restaurants(id,name,slug,status) values($1,'A','analytics-a','active'),($2,'B','analytics-b','active')",
    [a, b],
  );
  await db.query(
    "insert into public.restaurant_memberships(restaurant_id,user_id,role,status) values($1,$2,'restaurant_owner','active')",
    [a, client],
  );
  async function analytics(
    target: string,
    actor: string,
    operation: string,
    days = 0,
    token?: string,
    payload = {},
  ) {
    return (
      await db.query<{ result: unknown }>(
        'select public.restaurant_analytics_operation($1,$2,$3,$4,$5,$6) as result',
        [target, actor, operation, days, token ?? null, payload],
      )
    ).rows[0].result;
  }
  expect(await analytics(a, client, 'report_context', 30)).toMatchObject({ state: 'pending' });
  await expect(analytics(b, client, 'report_context', 30)).rejects.toThrow(/Forbidden/);
  await expect(
    analytics(a, client, 'prepare', 0, undefined, { timezone: 'Atlantic/Canary' }),
  ).rejects.toThrow(/Forbidden/);
  await expect(analytics(a, client, 'report_context', 1)).rejects.toThrow(/Invalid period/);
  await expect(asUser(client, () => analytics(a, admin, 'report_context', 30))).rejects.toThrow(
    /permission denied/,
  );
  const lock = String(
    await analytics(a, admin, 'prepare', 0, undefined, { timezone: 'Atlantic/Canary' }),
  );
  expect(
    await analytics(a, admin, 'prepare', 0, undefined, { timezone: 'Atlantic/Canary' }),
  ).toBeNull();
  await analytics(a, admin, 'integration_save', 0, lock, {
    state: 'ready',
    property_name: 'properties/123',
  });
  const integration = id(222);
  await db.query(
    "insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset) values($1,$2,'sanity','analytics01','production')",
    [integration, a],
  );
  await db.query(
    "insert into public.website_deployments(restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url) values($1,$2,'analytics01','production','Unit/Analytics','222','https://fixture.example/restaurant/')",
    [a, integration],
  );
  await db.query(
    "update app_private.restaurant_analytics set measurement_id='G-TEST123456' where restaurant_id=$1",
    [a],
  );
  const transport = async (operation: string, origin: string | null, token = lock, actor = admin) =>
    (
      await db.query<{ result: unknown }>(
        'select public.restaurant_analytics_transport($1,$2,$3,$4,$5,$6,$7) as result',
        [operation, a, actor, token, 'G-TEST123456', origin, { encrypted_fixture: true }],
      )
    ).rows[0].result;
  await expect(transport('prepare', null, lock, client)).rejects.toThrow(/Forbidden/);
  await expect(transport('save', null, id(223))).rejects.toThrow(/Forbidden/);
  expect(await transport('prepare', null)).toBe(true);
  expect(await transport('save', null)).toBe(true);
  await expect(
    asUser(client, () => transport('collect', 'https://fixture.example')),
  ).rejects.toThrow(/permission denied/);
  expect(await transport('collect', 'https://different.example')).toBeNull();
  expect(await transport('collect', 'https://fixture.example')).toMatchObject({
    restaurant_id: a,
    site_url: 'https://fixture.example/restaurant/',
  });
  await db.query('update public.website_deployments set enabled=false where restaurant_id=$1', [a]);
  expect(await transport('collect', 'https://fixture.example')).toBeNull();
  await analytics(a, admin, 'release', 0, lock);
  const reportLease = String(await analytics(a, client, 'report_lock', 30));
  expect(await analytics(a, client, 'report_lock', 30)).toBeNull();
  await analytics(a, client, 'report_save', 30, reportLease, { visitors: 1 });
  await analytics(a, client, 'release', 30, reportLease);
  expect(await analytics(a, client, 'report_context', 30)).toMatchObject({
    state: 'ready',
    fresh: true,
    cache: { report: { visitors: 1 } },
  });
  expect(await analytics(a, client, 'report_lock', 30)).toBeNull();
  expect(await analytics(b, admin, 'report_context', 30)).toMatchObject({
    state: 'pending',
    cache: null,
  });
});

it('exposes only the public link of a tenant with confirmed deployment evidence', async () => {
  const target = id(230);
  const integrationId = id(231);
  const deploymentId = id(232);
  await db.exec(`
    insert into public.restaurants(id,name,slug,status) values('${target}','Link fixture','link-fixture','active');
    insert into public.restaurant_memberships(restaurant_id,user_id,role,status)
      values('${target}','${client}','restaurant_owner','active');
    insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset)
      values('${integrationId}','${target}','sanity','public127','production');
    insert into public.website_deployments(id,restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url)
      values('${deploymentId}','${target}','${integrationId}','public127','production','Test/summary-fixture','232','https://fixture.example/restaurant/');
    insert into public.website_deployment_runs(deployment_id,run_id,run_attempt,head_sha,state)
      values('${deploymentId}','232',1,'${'e'.repeat(40)}','ready');
  `);
  async function summary(actor: string) {
    return asUser(
      actor,
      async () =>
        (
          await db.query<{ result: unknown }>(
            'select public.restaurant_web_summary($1) as result',
            [target],
          )
        ).rows[0].result,
    );
  }
  expect(await summary(client)).toBeNull();
  await db.query(
    "update public.website_deployment_runs set state='succeeded' where deployment_id=$1",
    [deploymentId],
  );
  expect(await summary(client)).toEqual({
    url: 'https://fixture.example/restaurant/',
    confirmedAt: expect.any(String),
  });
  expect(await summary(admin)).toEqual(await summary(client));
  expect(await summary(outsider)).toBeNull();
  expect(
    (
      await db.query<{ allowed: boolean }>(
        "select has_function_privilege('anon','public.restaurant_web_summary(uuid)','EXECUTE') as allowed",
      )
    ).rows[0].allowed,
  ).toBe(false);
  await db.query("update public.restaurants set status='suspended' where id=$1", [target]);
  expect(await summary(client)).toBeNull();
});

it('stages the initial logo atomically, ties access to the exact live lease and clears on completion', async () => {
  const logoRequest = id(88);
  const target = id(89);
  const input = payload({
    request_id: logoRequest,
    request_hash: '9'.repeat(64),
    slug: 'logo-restaurant',
    sanity_request_id: id(90),
    astro_request_id: id(91),
    custom_domain: '',
    domain_mode: '',
  });
  const start = () =>
    db.query<{ claim: { execute: boolean; lease_token: string; job: unknown } }>(
      'select public.admin_start_restaurant_with_logo($1,$2,$3) as claim',
      [admin, input, 'ZmFrZS1wbmc='],
    );
  const first = (await start()).rows[0].claim;
  expect(first.execute).toBe(true);
  expect(JSON.stringify(first.job)).not.toContain('ZmFrZS1wbmc=');
  await expect(
    asUser(client, () => db.query('select * from app_private.restaurant_pending_logos')),
  ).rejects.toThrow(/permission denied/);
  const read = (actor: string, lease: string, clear = false) =>
    db.query('select public.admin_pending_restaurant_logo($1,$2,$3,$4) as png', [
      actor,
      logoRequest,
      lease,
      clear,
    ]);
  await expect(read(admin, first.lease_token)).rejects.toThrow(/Invalid provisioning lease/);
  await db.query(
    "insert into public.restaurants(id,name,slug) values ($1,'Logo','temporary-logo')",
    [target],
  );
  const logoIntegration = id(93);
  await db.query(
    "insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset) values ($1,$2,'sanity','logofixture','production')",
    [logoIntegration, target],
  );
  await db.query(
    "update public.restaurant_provisioning_jobs set stage='astro',restaurant_id=$1,integration_id=$2 where request_id=$3",
    [target, logoIntegration, logoRequest],
  );
  await expect(read(client, first.lease_token)).rejects.toThrow(/Forbidden/);
  await expect(read(admin, id(92))).rejects.toThrow(/Invalid provisioning lease/);
  expect((await read(admin, first.lease_token)).rows).toEqual([{ png: 'ZmFrZS1wbmc=' }]);
  await read(admin, first.lease_token, true);
  expect((await start()).rows[0].claim.execute).toBe(false);
  expect((await read(admin, first.lease_token)).rows).toEqual([{ png: null }]);
});
