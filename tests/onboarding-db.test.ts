// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';

test('migrates editorial access within the tenant, reserves domains and retains the current website', async () => {
  const db = new PGlite();
  const id = (n: number) => `a1234567-abcd-4123-8123-${String(n).padStart(12, '0')}`;
  const [admin, manager, staff, a, b, integration] = [1, 2, 3, 4, 5, 6].map(id);
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated;`);
    for (const migration of [
      '202610310001_platform.sql',
      '202610310002_publications.sql',
      '202611010001_template_governance.sql',
      '202611010002_sanity_provisioning.sql',
      '202611010003_astro_provisioning.sql',
      '202611020001_restaurant_provisioning.sql',
      '20261204194132_provisioning_progress_and_domain.sql',
      '20261204212807_platform_user_directory.sql',
    ])
      await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'));
    await db.exec(`
      insert into auth.users(id,email) values('${admin}','admin@example.test'),('${manager}','manager@example.test'),('${staff}','staff@example.test');
      insert into app_private.platform_administrators values('${admin}');
      insert into public.restaurants(id,name,slug,status) values('${a}','A','test-a','active'),('${b}','B','test-b','active');
      insert into public.restaurant_memberships(restaurant_id,user_id,role,status)
        values('${a}','${manager}','restaurant_manager','active'),('${b}','${staff}','restaurant_staff','active');
      insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset)
        values('${integration}','${a}','sanity','example','production');
      insert into public.website_deployments(restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url)
        values('${a}','${integration}','example','production','test/test-a','123','https://test.github.io/test-a/');
      insert into public.restaurant_module_entitlements(restaurant_id,module_key,granted) values('${a}','content_management',true);
      insert into public.restaurant_modules(restaurant_id,module_key,enabled) values('${a}','content_management',true);
      insert into public.restaurant_domains(restaurant_id,hostname,mode,target,status,records)
        values('${b}','taken.codecanario.com','subdomain','test.github.io','verified','[{"type":"CNAME"}]');
    `);
    await db.exec(
      await readFile('supabase/migrations/20261217094714_onboarding_roles_and_domain.sql', 'utf8'),
    );
    expect(
      (
        await db.query(
          'select user_id,role,status from public.restaurant_memberships order by user_id',
        )
      ).rows,
    ).toEqual([
      { user_id: manager, role: 'restaurant_owner', status: 'active' },
      { user_id: staff, role: 'restaurant_staff', status: 'suspended' },
    ]);
    const setup = (actor: string, host: string) =>
      db.query<{ result: { status: string; hostname: string } }>(
        'select public.admin_prepare_website_domain($1,$2,$3,$4,$5,$6) as result',
        [
          actor,
          a,
          host,
          'subdomain',
          'test.github.io',
          JSON.stringify([{ type: 'CNAME', name: host, value: 'test.github.io' }]),
        ],
      );
    await expect(setup(manager, 'mine.codecanario.com')).rejects.toThrow('Forbidden');
    await expect(setup(admin, 'gastro.codecanario.com')).rejects.toThrow('Reserved domain');
    await expect(setup(admin, 'taken.codecanario.com')).rejects.toThrow(
      'Domain already registered',
    );
    expect((await setup(admin, 'mine.codecanario.com')).rows[0].result).toMatchObject({
      status: 'dns_pending',
      hostname: 'mine.codecanario.com',
    });
    expect((await db.query('select site_url from public.website_deployments')).rows).toEqual([
      { site_url: 'https://test.github.io/test-a/' },
    ]);
    await db.exec(
      `set role authenticated; select set_config('request.jwt.claim.sub','${manager}',false);`,
    );
    await expect(setup(admin, 'mine.codecanario.com')).rejects.toThrow('permission denied');
    expect((await db.query('select id from public.restaurants')).rows).toEqual([{ id: a }]);
    expect(
      (await db.query('select public.authorize_content($1) as result', [a])).rows[0],
    ).toBeDefined();
    await expect(db.query('select public.authorize_content($1)', [b])).rejects.toThrow('Forbidden');
    await db.exec(`select set_config('request.jwt.claim.sub','${staff}',false);`);
    expect((await db.query('select id from public.restaurants')).rows).toEqual([]);
    await db.exec('reset role');
    await db.exec(`
      insert into public.template_releases values('restaurant-editorial','0.13.0','${'a'.repeat(40)}','${'b'.repeat(64)}',1,'salitre-v1',2);
      insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset)
        values('${id(7)}','${b}','sanity','exampleb','production');
    `);
    const job = {
      request_id: id(8),
      request_hash: 'c'.repeat(64),
      name: 'Nueva web',
      slug: 'nueva-web',
      client_email: 'client@example.test',
      client_role: 'restaurant_owner',
      template_key: 'restaurant-editorial',
      template_version: '0.13.0',
      visual: {},
      modules: [
        { key: 'content_management', granted: true, enabled: true },
        { key: 'blog', granted: true, enabled: true },
      ],
      custom_domain: 'mine.codecanario.com',
      domain_mode: 'subdomain',
      sanity_request_id: id(9),
      astro_request_id: id(10),
    };
    const claim = (payload: typeof job) =>
      db.query<{ result: { execute: boolean } }>(
        "select public.admin_claim_restaurant_provisioning($1,'start',$2) as result",
        [admin, payload],
      );
    await expect(claim(job)).rejects.toThrow('Domain already registered');
    job.custom_domain = 'nueva-web.codecanario.com';
    expect((await claim(job)).rows[0].result.execute).toBe(true);
    expect((await claim(job)).rows[0].result.execute).toBe(false);
    // Simulate the terminal transition with a fixture to verify the trigger independently of providers.
    await db.query(
      "update public.restaurant_provisioning_jobs set status='succeeded', stage='completed', restaurant_id=$1,integration_id=$2 where request_id=$3",
      [b, id(7), job.request_id],
    );
    expect(
      (
        await db.query(
          "select restaurant_id,enabled from public.restaurant_modules where module_key='blog'",
        )
      ).rows,
    ).toEqual([{ restaurant_id: b, enabled: true }]);

    await expect(
      db.query(
        "update public.restaurant_memberships set role='restaurant_manager' where user_id=$1",
        [manager],
      ),
    ).rejects.toThrow('editorial_owner_only');
  } finally {
    await db.close();
  }
});
