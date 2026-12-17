import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { managementApi } from './salitre-production.mjs';
export async function configureTemplateGovernance(operation, api) {
  assert.ok(['inspect', 'apply'].includes(operation));
  const schemaQuery =
    "select to_regclass('public.template_releases') is not null as releases, to_regclass('public.restaurant_websites') is not null as websites, to_regclass('public.website_template_builds') is not null as builds, to_regprocedure('public.admin_website_configure(uuid,text,jsonb)') is not null as admin_rpc, to_regprocedure('public.report_template_build(uuid,text,integer,text,text,jsonb)') is not null as report_rpc";
  const schema = await api('database/query', {
    method: 'POST',
    body: { query: schemaQuery, read_only: true },
  });
  const values = Object.values(schema[0]);
  assert.equal(values.length, 5);
  assert.ok(
    values.every((v) => v === true) || values.every((v) => v === false),
    'Partial governance schema; stop for review',
  );
  const provisioningQuery =
    "select to_regclass('public.sanity_provisioning_jobs') is not null as jobs, to_regclass('public.integration_credentials') is not null as credentials, to_regprocedure('public.admin_claim_sanity_provisioning(uuid,text,jsonb)') is not null as claim_rpc, to_regprocedure('public.admin_get_sanity_provisioning(uuid,uuid)') is not null as get_rpc, to_regprocedure('public.admin_checkpoint_sanity_provisioning(uuid,uuid,uuid,text)') is not null as checkpoint_rpc, to_regprocedure('public.admin_complete_sanity_provisioning(uuid,uuid,uuid,text,jsonb)') is not null as complete_rpc, to_regprocedure('public.admin_fail_sanity_provisioning(uuid,uuid,uuid,text,boolean,boolean)') is not null as fail_rpc";
  const provisioning = await api('database/query', {
    method: 'POST',
    body: { query: provisioningQuery, read_only: true },
  });
  const provisioningValues = Object.values(provisioning[0]);
  assert.equal(provisioningValues.length, 7);
  assert.ok(
    provisioningValues.every((v) => v === true) || provisioningValues.every((v) => v === false),
    'Partial provisioning schema; stop for review',
  );
  const astroQuery =
    "select to_regclass('public.astro_provisioning_jobs') is not null as jobs, to_regprocedure('public.admin_claim_astro_provisioning(uuid,text,jsonb)') is not null as claim_rpc, to_regprocedure('public.admin_get_astro_provisioning(uuid,uuid)') is not null as get_rpc, to_regprocedure('public.admin_checkpoint_astro_provisioning(uuid,uuid,uuid,text,jsonb)') is not null as checkpoint_rpc, to_regprocedure('public.admin_await_astro_callback(uuid,uuid,uuid)') is not null as await_rpc, to_regprocedure('public.admin_confirm_astro_source(uuid,text,text,text,text)') is not null as confirm_rpc, to_regprocedure('public.admin_complete_astro_provisioning(uuid,uuid,uuid,text)') is not null as complete_rpc, to_regprocedure('public.admin_fail_astro_provisioning(uuid,uuid,uuid,text,boolean,boolean)') is not null as fail_rpc";
  const astro = await api('database/query', {
    method: 'POST',
    body: { query: astroQuery, read_only: true },
  });
  const astroValues = Object.values(astro[0]);
  assert.equal(astroValues.length, 8);
  assert.ok(
    astroValues.every((v) => v === true) || astroValues.every((v) => v === false),
    'Partial Astro provisioning schema; stop for review',
  );
  const completeQuery =
    "select to_regclass('public.restaurant_provisioning_jobs') is not null as jobs, to_regclass('public.restaurant_domains') is not null as domains, to_regprocedure('public.admin_claim_restaurant_provisioning(uuid,text,jsonb)') is not null as claim_rpc, to_regprocedure('public.admin_list_restaurant_provisioning(uuid,integer)') is not null as list_rpc, to_regprocedure('public.admin_checkpoint_restaurant_provisioning(uuid,uuid,uuid,text,jsonb)') is not null as checkpoint_rpc, to_regprocedure('public.admin_wait_restaurant_provisioning(uuid,uuid,uuid)') is not null as wait_rpc, to_regprocedure('public.admin_prepare_restaurant_invitation(uuid,uuid,uuid)') is not null as invite_rpc, to_regprocedure('public.admin_complete_restaurant_provisioning(uuid,uuid,uuid,uuid)') is not null as complete_rpc, to_regprocedure('public.admin_fail_restaurant_provisioning(uuid,uuid,uuid,text,boolean,boolean)') is not null as fail_rpc";
  const complete = await api('database/query', {
    method: 'POST',
    body: { query: completeQuery, read_only: true },
  });
  const completeValues = Object.values(complete[0]);
  assert.equal(completeValues.length, 9);
  assert.ok(
    completeValues.every((v) => v === true) || completeValues.every((v) => v === false),
    'Partial complete provisioning schema; stop for review',
  );
  const hybridQuery =
    "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='sanity_provisioning_jobs' and column_name='external_project_id') as external_project_id, to_regprocedure('public.admin_pause_sanity_admin(uuid,uuid,uuid,text)') is not null as pause_rpc, to_regprocedure('public.admin_wait_sanity_admin(uuid,uuid,uuid)') is not null as wait_rpc, to_regprocedure('public.admin_resume_restaurant_sanity_admin(uuid,uuid)') is not null as resume_rpc";
  const hybrid = await api('database/query', {
    method: 'POST',
    body: { query: hybridQuery, read_only: true },
  });
  const hybridValues = Object.values(hybrid[0]);
  assert.equal(hybridValues.length, 4);
  assert.ok(
    hybridValues.every((v) => v === true) || hybridValues.every((v) => v === false),
    'Partial hybrid Sanity schema; stop for review',
  );
  const astroSanityContract = await api('database/query', {
    method: 'POST',
    body: {
      query:
        "select coalesce(regexp_replace(pg_get_functiondef(to_regprocedure('public.admin_complete_astro_provisioning(uuid,uuid,uuid,text)')),E'\\\\s+','','g') like '%i.external_project_id=coalesce(s.external_project_id,s.project_id)%',false) as external_project_contract, coalesce(pg_get_functiondef(to_regprocedure('public.admin_get_sanity_provisioning(uuid,uuid)')) like '%project_creating%',false) as provisioning_stability, to_regclass('app_private.restaurant_removals') is not null as restaurant_removal, to_regprocedure('app_private.guard_retired_provisioning()') is not null as lifecycle_recreation",
      read_only: true,
    },
  });
  assert.equal(typeof astroSanityContract[0]?.external_project_contract, 'boolean');
  const astroSanityContractReady = astroSanityContract[0].external_project_contract;
  const provisioningStabilityReady = astroSanityContract[0].provisioning_stability;
  assert.equal(typeof provisioningStabilityReady, 'boolean');
  const restaurantRemovalReady = astroSanityContract[0].restaurant_removal;
  assert.equal(typeof restaurantRemovalReady, 'boolean');
  const lifecycleRecreationReady = astroSanityContract[0].lifecycle_recreation;
  assert.equal(typeof lifecycleRecreationReady, 'boolean');
  const legalQuery =
    "select to_regprocedure('public.authorize_legal(uuid)') is not null as legal_rpc, exists(select 1 from pg_policies where schemaname='public' and tablename='publication_operations' and policyname='tenant_legal_publications') as legal_rls, to_regclass('app_private.provisioning_events') is not null as progress_events, to_regprocedure('public.admin_restaurant_progress(uuid,uuid)') is not null as progress_rpc, to_regprocedure('public.report_verified_pages_domain(uuid,text,integer,text,text)') is not null as domain_rpc, to_regprocedure('public.admin_user_directory(uuid,text,jsonb)') is not null as users_rpc, to_regprocedure('public.admin_restaurant_hybrid_step(uuid,uuid,text,uuid)') is not null as hybrid_removal_rpc, to_regprocedure('public.admin_restaurant_removal_records(uuid,text,uuid,integer)') is not null as removal_records_rpc, to_regprocedure('public.editorial_translation_operation(uuid,text,uuid,uuid,jsonb)') is not null as translation_rpc, to_regprocedure('public.admin_editorial_translation_usage(uuid,uuid)') is not null as translation_usage_rpc, to_regprocedure('public.restaurant_analytics_operation(uuid,uuid,text,int,uuid,jsonb)') is not null as native_analytics_rpc, to_regprocedure('public.restaurant_analytics_transport(text,uuid,uuid,uuid,text,text,jsonb)') is not null as analytics_transport_rpc, to_regprocedure('public.restaurant_web_summary(uuid)') is not null as website_summary_rpc, to_regprocedure('public.admin_prepare_website_domain(uuid,uuid,text,text,text,jsonb)') is not null as onboarding_rpc";
  const inspectLegal = async () =>
    (
      await api('database/query', {
        method: 'POST',
        body: { query: legalQuery, read_only: true },
      })
    )[0];
  const legal = await inspectLegal();
  assert.equal(typeof legal?.legal_rpc, 'boolean');
  assert.equal(legal.legal_rpc, legal.legal_rls, 'Partial legal schema; stop for review');
  const progress = [legal.progress_events, legal.progress_rpc, legal.domain_rpc];
  assert.ok(
    progress.every((v) => v === true) || progress.every((v) => v === false),
    'Partial provisioning progress schema',
  );
  if (operation === 'inspect')
    return {
      status: 'inspected-read-only',
      schemaReady: values.every(Boolean),
      provisioningReady: provisioningValues.every(Boolean),
      astroProvisioningReady: astroValues.every(Boolean),
      completeProvisioningReady: completeValues.every(Boolean),
      hybridSanityReady: hybridValues.every(Boolean),
      astroSanityContractReady,
      provisioningStabilityReady,
      restaurantRemovalReady,
      lifecycleRecreationReady,
      legalReady: legal.legal_rpc,
      progressReady: progress.every(Boolean),
    };
  const catalog = JSON.parse(
    await readFile(new URL('../ops/template-releases.json', import.meta.url), 'utf8'),
  );
  assert.ok(Array.isArray(catalog) && catalog.length > 0);
  for (const release of catalog) {
    assert.match(release.template_key, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.match(release.version, /^\d+\.\d+\.\d+$/);
    assert.match(release.source_commit, /^[a-f0-9]{40}$/);
    assert.match(release.distribution_hash, /^[a-f0-9]{64}$/);
    assert.equal(release.configuration_contract, 1);
    assert.equal(release.content_contract, 'salitre-v1');
    assert.equal(release.visual_contract, 2);
  }
  if (values.every((v) => v === false))
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL('../supabase/migrations/202611010001_template_governance.sql', import.meta.url),
          'utf8',
        ),
      },
    });

  if (provisioningValues.every((v) => v === false))
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL('../supabase/migrations/202611010002_sanity_provisioning.sql', import.meta.url),
          'utf8',
        ),
      },
    });

  if (astroValues.every((v) => v === false))
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL('../supabase/migrations/202611010003_astro_provisioning.sql', import.meta.url),
          'utf8',
        ),
      },
    });

  if (completeValues.every((v) => v === false))
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/202611020001_restaurant_provisioning.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });

  if (hybridValues.every((v) => v === false))
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL('../supabase/migrations/202611030001_hybrid_sanity_admin.sql', import.meta.url),
          'utf8',
        ),
      },
    });

  if (!astroSanityContractReady)
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/202611050001_astro_hybrid_sanity_evidence.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });

  if (!provisioningStabilityReady)
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261201141022_provisioning_stability.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });

  if (!restaurantRemovalReady)
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL('../supabase/migrations/20261201145227_restaurant_removal.sql', import.meta.url),
          'utf8',
        ),
      },
    });

  if (!lifecycleRecreationReady)
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261202105452_lifecycle_recreation.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });

  if (!legal.legal_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261204120954_restaurant_legal_access.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    const ready = await inspectLegal();
    assert.ok(ready.legal_rpc && ready.legal_rls);
  }
  if (!progress.every(Boolean)) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261204194132_provisioning_progress_and_domain.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    const ready = await inspectLegal();
    assert.ok(ready.progress_events && ready.progress_rpc && ready.domain_rpc);
  }
  if (!legal.users_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261204212807_platform_user_directory.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).users_rpc, true);
  }
  if (!legal.hybrid_removal_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210110529_hybrid_restaurant_removal.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).hybrid_removal_rpc, true);
  }
  if (!legal.removal_records_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210114431_restaurant_removal_dns_closure.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).removal_records_rpc, true);
  }
  if (!legal.translation_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210123708_editorial_localization.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).translation_rpc, true);
  }
  if (!legal.translation_usage_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210161818_editorial_translation_usage.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).translation_usage_rpc, true);
  }
  if (!legal.native_analytics_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210215728_native_web_analytics.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).native_analytics_rpc, true);
  }
  if (!legal.analytics_transport_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261210224705_analytics_private_transport.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).analytics_transport_rpc, true);
  }
  if (!legal.website_summary_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261214131000_restaurant_web_summary.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).website_summary_rpc, true);
  }
  if (!legal.onboarding_rpc) {
    await api('database/query', {
      method: 'POST',
      body: {
        query: await readFile(
          new URL(
            '../supabase/migrations/20261217094714_onboarding_roles_and_domain.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      },
    });
    assert.equal((await inspectLegal()).onboarding_rpc, true);
  }
  // Catalog is reviewed code, not HTTP input. Refuse conflicting immutable releases.
  const rows = catalog
    .map(
      (r) =>
        `('${r.template_key}','${r.version}','${r.source_commit}','${r.distribution_hash}',1,'salitre-v1',2)`,
    )
    .join(',');
  const sql = `begin; create temporary table approved_releases (like public.template_releases including all) on commit drop; insert into approved_releases values ${rows};
    do $$ begin if exists(select 1 from approved_releases a join public.template_releases r using(template_key,version) where to_jsonb(a)<>to_jsonb(r)) then raise exception 'Conflicting immutable release';end if;end $$;
    insert into public.template_releases select * from approved_releases on conflict do nothing; commit;`;
  await api('database/query', { method: 'POST', body: { query: sql } });
  const checks = await api('database/query', {
    method: 'POST',
    body: {
      query:
        "select not has_column_privilege('authenticated','public.restaurant_modules','enabled','UPDATE') as modules_protected, has_function_privilege('service_role','public.admin_website_configure(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.admin_website_configure(uuid,text,jsonb)','EXECUTE') as admin_protected, has_function_privilege('service_role','public.admin_claim_sanity_provisioning(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.admin_claim_sanity_provisioning(uuid,text,jsonb)','EXECUTE') and not has_table_privilege('authenticated','public.integration_credentials','SELECT') as provisioning_protected, has_function_privilege('service_role','public.admin_claim_astro_provisioning(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.admin_claim_astro_provisioning(uuid,text,jsonb)','EXECUTE') and not has_table_privilege('authenticated','public.astro_provisioning_jobs','SELECT') as astro_provisioning_protected, has_function_privilege('service_role','public.admin_claim_restaurant_provisioning(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.admin_claim_restaurant_provisioning(uuid,text,jsonb)','EXECUTE') and not has_table_privilege('authenticated','public.restaurant_provisioning_jobs','SELECT') as complete_provisioning_protected, has_function_privilege('service_role','public.admin_resume_restaurant_sanity_admin(uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.admin_resume_restaurant_sanity_admin(uuid,uuid)','EXECUTE') as hybrid_protected",
      read_only: true,
    },
  });
  assert.equal(checks[0]?.modules_protected, true);
  assert.equal(checks[0]?.admin_protected, true);
  assert.equal(checks[0]?.provisioning_protected, true);
  assert.equal(checks[0]?.astro_provisioning_protected, true);
  assert.equal(checks[0]?.complete_provisioning_protected, true);
  assert.equal(checks[0]?.hybrid_protected, true);
  return {
    status: 'metadata-permission-and-provisioning-policy-ready',
    approvedReleases: catalog.length,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
    assert.ok(['workflow_dispatch', 'workflow_run'].includes(process.env.GITHUB_EVENT_NAME));
    const validated = process.env.GOVERNANCE_VALIDATED_SHA;
    assert.match(validated || '', /^[a-f0-9]{40}$/);
    assert.equal(validated, process.env.GITHUB_SHA);
    assert.equal(
      execFileSync('git', ['rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim(),
      validated,
    );
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(process.env.GITHUB_REPOSITORY, 'EduardoCR90/restaurant-platform-dashboard');
    console.log(
      JSON.stringify(
        await configureTemplateGovernance(
          process.env.GOVERNANCE_OPERATION,
          managementApi(process.env.SUPABASE_ACCESS_TOKEN),
        ),
      ),
    );
  } catch {
    console.error(
      'Governance configuration stopped: schema, release identity, permission or connection not verified. No CMS writes, bootstrap or automatic retries.',
    );
    process.exitCode = 1;
  }
}
