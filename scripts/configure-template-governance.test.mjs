import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configureTemplateGovernance } from './configure-template-governance.mjs';
const ready = { releases: true, websites: true, builds: true, admin_rpc: true, report_rpc: true };
const provisioningReady = {
  jobs: true,
  credentials: true,
  claim_rpc: true,
  get_rpc: true,
  checkpoint_rpc: true,
  complete_rpc: true,
  fail_rpc: true,
};
const astroReady = {
  jobs: true,
  claim_rpc: true,
  get_rpc: true,
  checkpoint_rpc: true,
  await_rpc: true,
  confirm_rpc: true,
  complete_rpc: true,
  fail_rpc: true,
};
const completeReady = {
  jobs: true,
  domains: true,
  claim_rpc: true,
  list_rpc: true,
  checkpoint_rpc: true,
  wait_rpc: true,
  invite_rpc: true,
  complete_rpc: true,
  fail_rpc: true,
};
const hybridReady = {
  external_project_id: true,
  pause_rpc: true,
  wait_rpc: true,
  resume_rpc: true,
};
const astroSanityContractReady = {
  external_project_contract: true,
  provisioning_stability: true,
  restaurant_removal: true,
  lifecycle_recreation: true,
};
const legalReady = {
  legal_rpc: true,
  legal_rls: true,
  progress_events: true,
  progress_rpc: true,
  domain_rpc: true,
  users_rpc: true,
  hybrid_removal_rpc: true,
  removal_records_rpc: true,
  translation_rpc: true,
  translation_usage_rpc: true,
  native_analytics_rpc: true,
  analytics_transport_rpc: true,
  website_summary_rpc: true,
  onboarding_rpc: true,
};
const protections = {
  modules_protected: true,
  admin_protected: true,
  provisioning_protected: true,
  astro_provisioning_protected: true,
  complete_provisioning_protected: true,
  hybrid_protected: true,
};
test('inspect is read-only and refuses a partial schema', async () => {
  const calls = [];
  const result = await configureTemplateGovernance('inspect', async (path, options) => {
    calls.push({ path, options });
    return calls.length === 1
      ? [ready]
      : calls.length === 2
        ? [provisioningReady]
        : calls.length === 3
          ? [astroReady]
          : calls.length === 4
            ? [completeReady]
            : calls.length === 5
              ? [hybridReady]
              : calls.length === 6
                ? [astroSanityContractReady]
                : [legalReady];
  });
  assert.equal(result.schemaReady, true);
  assert.equal(result.provisioningReady, true);
  assert.equal(result.astroProvisioningReady, true);
  assert.equal(result.completeProvisioningReady, true);
  assert.equal(result.hybridSanityReady, true);
  assert.equal(result.astroSanityContractReady, true);
  assert.equal(calls.length, 7);
  assert.equal(result.legalReady, true);
  assert.equal(calls[0].options.body.read_only, true);
  await assert.rejects(
    configureTemplateGovernance('apply', async () => [{ ...ready, builds: false }]),
    /Partial/,
  );
});
test('apply checks immutable release identity and module/RPC privilege protection', async () => {
  const queries = [];
  const result = await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2) return [provisioningReady];
    if (queries.length === 3) return [astroReady];
    if (queries.length === 4) return [completeReady];
    if (queries.length === 5) return [hybridReady];
    if (queries.length === 6) return [astroSanityContractReady];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  assert.equal(result.status, 'metadata-permission-and-provisioning-policy-ready');
  assert.ok(queries.some((query) => query.query.includes('Conflicting immutable release')));
  assert.ok(
    !queries.some((q) =>
      /update public.restaurant_integrations|bootstrap|delete|truncate/i.test(q.query),
    ),
  );
  assert.ok(queries.at(-1).read_only);
});

test('apply installs the reviewed provisioning migration only when the whole schema is absent', async () => {
  const queries = [];
  await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2)
      return [Object.fromEntries(Object.keys(provisioningReady).map((key) => [key, false]))];
    if (queries.length === 3) return [astroReady];
    if (queries.length === 4) return [completeReady];
    if (queries.length === 5) return [hybridReady];
    if (queries.length === 6) return [astroSanityContractReady];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  assert.ok(queries.some((query) => query.query.includes('sanity_provisioning_jobs')));
  assert.ok(queries.some((query) => query.query.includes('integration_credentials')));
  assert.ok(!queries.some((query) => /delete|truncate|drop table/i.test(query.query)));
});

test('apply installs the reviewed Astro provisioning migration only when fully absent', async () => {
  const queries = [];
  await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2) return [provisioningReady];
    if (queries.length === 3)
      return [Object.fromEntries(Object.keys(astroReady).map((key) => [key, false]))];
    if (queries.length === 4) return [completeReady];
    if (queries.length === 5) return [hybridReady];
    if (queries.length === 6) return [astroSanityContractReady];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  assert.ok(queries.some((query) => query.query.includes('astro_provisioning_jobs')));
  assert.ok(queries.some((query) => query.query.includes('admin_confirm_astro_source')));
  assert.ok(!queries.some((query) => /delete|truncate|drop table/i.test(query.query)));
});

test('apply installs the complete provisioning migration only when fully absent', async () => {
  const queries = [];
  await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2) return [provisioningReady];
    if (queries.length === 3) return [astroReady];
    if (queries.length === 4)
      return [Object.fromEntries(Object.keys(completeReady).map((key) => [key, false]))];
    if (queries.length === 5) return [hybridReady];
    if (queries.length === 6) return [astroSanityContractReady];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  assert.ok(queries.some((query) => query.query.includes('restaurant_provisioning_jobs')));
  assert.ok(queries.some((query) => query.query.includes('restaurant_domains')));
  assert.ok(!queries.some((query) => /delete|truncate|drop table/i.test(query.query)));
});

test('apply installs hybrid Sanity pause only when the reviewed schema is fully absent', async () => {
  const queries = [];
  await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2) return [provisioningReady];
    if (queries.length === 3) return [astroReady];
    if (queries.length === 4) return [completeReady];
    if (queries.length === 5)
      return [Object.fromEntries(Object.keys(hybridReady).map((key) => [key, false]))];
    if (queries.length === 6) return [astroSanityContractReady];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  assert.ok(queries.some((query) => query.query.includes('admin_pause_sanity_admin')));
  assert.ok(queries.some((query) => query.query.includes('external_project_id')));
  assert.ok(!queries.some((query) => /truncate|drop table/i.test(query.query)));
});

test('apply upgrades Astro completion to the external Sanity project contract once', async () => {
  const queries = [];
  await configureTemplateGovernance('apply', async (_path, options) => {
    queries.push(options.body);
    if (queries.length === 1) return [ready];
    if (queries.length === 2) return [provisioningReady];
    if (queries.length === 3) return [astroReady];
    if (queries.length === 4) return [completeReady];
    if (queries.length === 5) return [hybridReady];
    if (queries.length === 6)
      return [
        {
          external_project_contract: false,
          provisioning_stability: true,
          restaurant_removal: true,
          lifecycle_recreation: true,
        },
      ];
    if (options.body.query.includes('as legal_rpc')) return [legalReady];
    if (options.body.read_only) return [protections];
    return [];
  });
  const migration = queries.find((query) =>
    query.query.includes('create or replace function public.admin_complete_astro_provisioning'),
  );
  assert.ok(migration);
  assert.match(
    migration.query,
    /create or replace function public\.admin_complete_astro_provisioning/,
  );
  assert.doesNotMatch(migration.query, /delete|truncate|drop table/i);
});

test('apply instala el checkpoint de estabilidad antes de desplegar código', async () => {
  const calls = [];
  const reads = [
    ready,
    provisioningReady,
    astroReady,
    completeReady,
    hybridReady,
    {
      external_project_contract: true,
      provisioning_stability: false,
      restaurant_removal: true,
      lifecycle_recreation: true,
    },
    legalReady,
    protections,
  ];
  await configureTemplateGovernance('apply', async (_path, { body }) => {
    calls.push(body);
    return body.read_only ? [reads.shift()] : [];
  });
  const migration = calls.find((call) => call.query.includes("next_stage='project_creating'"));
  assert.ok(migration);
  assert.equal(migration.read_only, undefined);
  assert.doesNotMatch(migration.query, /delete from|truncate|drop table/i);
});

test('apply instala el flujo de eliminación sin ejecutarlo', async () => {
  const calls = [];
  const reads = [
    ready,
    provisioningReady,
    astroReady,
    completeReady,
    hybridReady,
    {
      external_project_contract: true,
      provisioning_stability: true,
      restaurant_removal: false,
      lifecycle_recreation: false,
    },
    legalReady,
    protections,
  ];
  await configureTemplateGovernance('apply', async (_path, { body }) => {
    calls.push(body);
    return body.read_only ? [reads.shift()] : [];
  });
  const migration = calls.find((call) =>
    call.query.includes('create table app_private.restaurant_removals'),
  );
  assert.ok(migration);
  assert.match(migration.query, /revoke all on function public\.admin_restaurant_removal/);
  assert.equal(
    calls.filter((call) => call.query.startsWith('select public.admin_restaurant_removal')).length,
    0,
  );
});

test('legal rollout distinguishes a missing migration from an incomplete installation', async () => {
  for (const complete of [false, true]) {
    const reads = [
      ready,
      provisioningReady,
      astroReady,
      completeReady,
      hybridReady,
      astroSanityContractReady,
      { ...legalReady, legal_rpc: false, legal_rls: !complete },
      legalReady,
      protections,
    ];
    const writes = [];
    const rollout = configureTemplateGovernance('apply', async (_path, { body }) => {
      if (body.read_only) return [reads.shift()];
      writes.push(body.query);
      return [];
    });
    if (complete) {
      await rollout;
      assert.equal(
        writes.filter((query) => query.includes('create policy tenant_legal_publications')).length,
        1,
      );
    } else {
      await assert.rejects(rollout, /Partial legal schema/);
      assert.deepEqual(writes, []);
    }
  }
});
