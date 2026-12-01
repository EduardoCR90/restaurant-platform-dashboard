begin;

-- Deliberately independent of the restaurant FK. The minimal receipt survives cleanup.
create table app_private.restaurant_removals (
 restaurant_id uuid primary key,
 slug text not null,
 actor_id uuid not null,
 plan jsonb not null,
 stage text not null check(stage in ('github','sanity','database','completed')),
 available_at timestamptz not null,
 lease_token uuid,
 lease_expires_at timestamptz,
 attempts integer not null default 0,
 error_code text check(error_code in ('configuration','permissions','temporary','ownership','unverified','provider','database')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check((lease_token is null)=(lease_expires_at is null))
);
alter table app_private.restaurant_removals enable row level security;
revoke all on app_private.restaurant_removals from public, anon, authenticated;
create index removal_project on app_private.restaurant_removals((plan->>'project_id')) where stage<>'completed';

create function app_private.restaurant_removal_plan(p_target uuid) returns jsonb
language plpgsql set search_path='' as $$
declare r public.restaurants; i public.restaurant_integrations; s public.sanity_provisioning_jobs;
 a public.astro_provisioning_jobs; d public.website_deployments; aggregate_job public.restaurant_provisioning_jobs;
 reason text; domain_name text;
begin
 select * into r from public.restaurants where id=p_target;
 if not found then raise exception 'Restaurant not found'; end if;
 select * into i from public.restaurant_integrations where restaurant_id=p_target;
 select * into s from public.sanity_provisioning_jobs where restaurant_id=p_target;
 select * into a from public.astro_provisioning_jobs where restaurant_id=p_target;
 select * into d from public.website_deployments where restaurant_id=p_target;
 select * into aggregate_job from public.restaurant_provisioning_jobs where slug=r.slug;
 select hostname into domain_name from public.restaurant_domains where restaurant_id=p_target;
 if r.slug in ('canaryburger','salitre','abre-tu-corazon','abretucorazon')
    or coalesce(i.external_project_id,s.external_project_id,'') in ('lr4la5n6','hfa8zkyw','lvtvr3ef') then
  reason='protected';
 elsif i.id is null and s.request_id is null and a.request_id is null and d.id is null and aggregate_job.request_id is null
       and domain_name is null and not exists(select 1 from public.restaurant_websites where restaurant_id=p_target) then
  reason=null;
 elsif not coalesce(
  s.status='succeeded' and s.stage='completed' and s.external_project_id=i.external_project_id
  and s.integration_id=i.id and s.dataset=i.external_dataset and a.status='succeeded' and a.stage='completed'
  and a.sanity_request_id=s.request_id and a.integration_id=i.id
  and a.deployment_id=d.id and a.repository=d.repository and a.repository_id=d.repository_id
  and a.repository_id ~ '^[1-9][0-9]+$' and d.integration_id=i.id and d.project_id=i.external_project_id
  and d.dataset=i.external_dataset and a.repository_id is not null
  and aggregate_job.status='succeeded' and aggregate_job.stage='completed'
  and aggregate_job.restaurant_id=p_target and aggregate_job.integration_id=i.id and aggregate_job.astro_request_id=a.request_id
  and aggregate_job.repository=d.repository
  and aggregate_job.sanity_request_id=s.request_id
  and exists(select 1 from public.integration_credentials where integration_id=i.id)
  and exists(select 1 from public.restaurant_websites w where w.restaurant_id=p_target and w.deployment_id=d.id),false) then
  reason='unproven';
 elsif exists(select 1 from public.restaurant_integrations x where x.restaurant_id<>p_target and x.external_project_id=i.external_project_id)
    or exists(select 1 from public.sanity_provisioning_jobs x where x.restaurant_id<>p_target and x.external_project_id=i.external_project_id)
    or exists(select 1 from public.website_deployments x where x.restaurant_id<>p_target and (x.repository_id=d.repository_id or lower(x.repository)=lower(d.repository) or x.project_id=i.external_project_id))
    or exists(select 1 from public.astro_provisioning_jobs x where x.restaurant_id<>p_target and (x.repository_id=d.repository_id or lower(x.repository)=lower(d.repository))) then
  reason='shared';
 end if;
 return jsonb_build_object('restaurant_id',p_target,'slug',r.slug,'name',r.name,'blocked',reason,
  'project_id',i.external_project_id,'dataset',i.external_dataset,'repository',d.repository,
  'repository_id',d.repository_id,'domain',domain_name,'memberships',(select count(*) from public.restaurant_memberships where restaurant_id=p_target),
  'invitations',(select count(*) from public.restaurant_invitations where restaurant_id=p_target));
end;
$$;
revoke all on function app_private.restaurant_removal_plan(uuid) from public,anon,authenticated;

-- Serialize ownership changes against the freeze; a project already being removed cannot gain
-- a second tenant via the manual integrations form.
create function app_private.guard_restaurant_removal() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; project_key text; repo_key text; repo_id text;
begin
 if tg_table_name='restaurants' then
  target=new.id;
 else
  target=new.restaurant_id;
  perform 1 from public.restaurants where id=target for key share;
 end if;
 if exists(select 1 from app_private.restaurant_removals where restaurant_id=target) then
  raise exception 'Restaurant removal owns this resource' using errcode='55000';
 end if;
 if tg_table_name='restaurant_integrations' or tg_table_name='sanity_provisioning_jobs' then
  project_key=new.external_project_id;
 elsif tg_table_name='website_deployments' then
  project_key=new.project_id;
 end if;
 if project_key is not null then
  perform pg_advisory_xact_lock(hashtextextended('removal-project:'||project_key,0));
  if exists(select 1 from app_private.restaurant_removals where stage<>'completed' and plan->>'project_id'=project_key) then
   raise exception 'Project reserved for removal' using errcode='55000';
  end if;
 end if;
 if tg_table_name in ('astro_provisioning_jobs','website_deployments','restaurant_provisioning_jobs') then
  repo_key=lower(new.repository);
  if tg_table_name<>'restaurant_provisioning_jobs' then repo_id=new.repository_id; end if;
  if repo_id is not null then
   perform pg_advisory_xact_lock(hashtextextended('removal-repo-id:'||repo_id,0));
  end if;
  if repo_key is not null then
   perform pg_advisory_xact_lock(hashtextextended('removal-repo:'||repo_key,0));
   if exists(select 1 from app_private.restaurant_removals where stage<>'completed'
     and (lower(plan->>'repository')=repo_key or plan->>'repository_id'=repo_id)) then
    raise exception 'Repository reserved for removal' using errcode='55000';
   end if;
  end if;
 end if;
 return new;
end;
$$;
revoke all on function app_private.guard_restaurant_removal() from public,anon,authenticated;
do $$
declare relation text;
begin
 foreach relation in array array['restaurants','restaurant_integrations','restaurant_memberships',
  'restaurant_module_entitlements','restaurant_modules','restaurant_invitations','restaurant_websites',
  'restaurant_domains','website_deployments','sanity_provisioning_jobs','astro_provisioning_jobs','restaurant_provisioning_jobs'] loop
  execute format('create trigger guard_restaurant_removal before insert or update on public.%I for each row execute function app_private.guard_restaurant_removal()',relation);
 end loop;
 create trigger guard_restaurant_removal before insert on public.publication_operations for each row execute function app_private.guard_restaurant_removal();
end;
$$;

create function app_private.restaurant_removal_receipt(job app_private.restaurant_removals) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('plan',job.plan,'stage',job.stage,'attempts',job.attempts,'available_at',job.available_at,
  'busy',coalesce(job.lease_expires_at>now(),false),'error_code',job.error_code,'updated_at',job.updated_at);
$$;
revoke all on function app_private.restaurant_removal_receipt(app_private.restaurant_removals) from public,anon,authenticated;

create function public.admin_restaurant_removal(actor uuid, operation text, target uuid default null,
 confirmation text default null, digest text default null, lease uuid default null,
 outcome text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job app_private.restaurant_removals; r public.restaurants; expected jsonb; hash text; next_stage text;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if operation='list' then
  return (select coalesce(jsonb_agg(app_private.restaurant_removal_receipt(x) order by x.updated_at desc),'[]'::jsonb)
   from (select * from app_private.restaurant_removals order by updated_at desc limit 25) x);
 end if;
 if target is null then raise exception 'Removal target required'; end if;
 -- The same per-restaurant row serializes starts and related writes. After finalization
 -- the receipt row still serializes repeated requests.
 if operation='start' then
  select * into r from public.restaurants where id=target for update;
 end if;
 select * into job from app_private.restaurant_removals where restaurant_id=target for update;
 if found and operation in ('preview','start','status') then
  return jsonb_build_object('job',app_private.restaurant_removal_receipt(job));
 end if;
 if operation in ('preview','start') then
  expected=app_private.restaurant_removal_plan(target);
  if operation='start' then
   if expected->>'project_id' is not null then
    perform pg_advisory_xact_lock(hashtextextended('removal-project:'||(expected->>'project_id'),0));
   end if;
   if expected->>'repository_id' is not null then
    perform pg_advisory_xact_lock(hashtextextended('removal-repo-id:'||(expected->>'repository_id'),0));
   end if;
   if expected->>'repository' is not null then
    perform pg_advisory_xact_lock(hashtextextended('removal-repo:'||lower(expected->>'repository'),0));
   end if;
   expected=app_private.restaurant_removal_plan(target);
  end if;
  hash=encode(sha256(convert_to(expected::text,'UTF8')),'hex');
  if operation='preview' then return jsonb_build_object('plan',expected,'digest',hash); end if;
  if expected->>'blocked' is not null or confirmation is distinct from r.slug or digest is distinct from hash then
   raise exception 'Review and confirm the current removal plan';
  end if;
  update public.restaurants set status='suspended' where id=target;
  update public.website_deployments set enabled=false where restaurant_id=target;
  insert into app_private.restaurant_removals(restaurant_id,slug,actor_id,plan,stage,available_at)
   values(target,r.slug,actor,expected,case when expected->>'repository' is null then 'database' else 'github' end,now()+interval '7 minutes') returning * into job;
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_removal_started');
  return jsonb_build_object('job',app_private.restaurant_removal_receipt(job));
 end if;
 if not found then raise exception 'Removal not found'; end if;
 if operation='status' then return app_private.restaurant_removal_receipt(job); end if;
 if operation='claim' then
  if job.stage='completed' or job.available_at>now() or coalesce(job.lease_expires_at>now(),false) then
   return jsonb_build_object('job',app_private.restaurant_removal_receipt(job),'lease',null);
  end if;
  expected=app_private.restaurant_removal_plan(target);
  if expected is distinct from job.plan then
   update app_private.restaurant_removals set error_code='ownership',updated_at=now() where restaurant_id=target returning * into job;
   return jsonb_build_object('job',app_private.restaurant_removal_receipt(job),'lease',null);
  end if;
  update app_private.restaurant_removals set attempts=attempts+1,error_code=null,lease_token=gen_random_uuid(),
   lease_expires_at=now()+interval '3 minutes',updated_at=now() where restaurant_id=target returning * into job;
  return jsonb_build_object('job',app_private.restaurant_removal_receipt(job),'lease',job.lease_token);
 end if;
 if lease is null or job.lease_token is distinct from lease or job.lease_expires_at<=now() then
  if job.stage='completed' and operation='advance' and outcome='database' then return app_private.restaurant_removal_receipt(job); end if;
  raise exception 'Removal lease unavailable';
 end if;
 if operation='fail' then
  if outcome is null or outcome not in ('configuration','permissions','temporary','ownership','unverified','provider','database') then
   raise exception 'Invalid removal error';
  end if;
  update app_private.restaurant_removals set error_code=outcome,lease_token=null,lease_expires_at=null,updated_at=now()
   where restaurant_id=target returning * into job;
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_removal_'||job.stage||'_'||outcome);
  return app_private.restaurant_removal_receipt(job);
 end if;
 if operation<>'advance' then raise exception 'Invalid removal operation'; end if;
 -- A lost PostgREST response can replay a matching acknowledgement with the same lease.
 if (job.stage='sanity' and outcome='github') or (job.stage='database' and outcome='sanity') then
  return app_private.restaurant_removal_receipt(job);
 end if;
 if outcome is distinct from job.stage then raise exception 'Unexpected removal checkpoint'; end if;
 if job.stage='database' then
  expected=app_private.restaurant_removal_plan(target);
  if expected is distinct from job.plan then raise exception 'Removal inventory changed'; end if;
  delete from public.website_template_builds where deployment_id in (select id from public.website_deployments where restaurant_id=target);
  delete from public.publication_operations where restaurant_id=target;
  delete from public.website_deployment_runs where deployment_id in (select id from public.website_deployments where restaurant_id=target);
  delete from public.restaurant_websites where restaurant_id=target;
  delete from public.restaurant_provisioning_jobs where restaurant_id=target;
  delete from public.astro_provisioning_jobs where restaurant_id=target;
  delete from public.sanity_provisioning_jobs where restaurant_id=target;
  delete from public.website_deployments where restaurant_id=target;
  delete from public.integration_credentials where integration_id in (select id from public.restaurant_integrations where restaurant_id=target);
  delete from public.restaurant_integrations where restaurant_id=target;
  delete from public.restaurant_domains where restaurant_id=admin_restaurant_removal.target;
  delete from public.restaurant_invitations where restaurant_id=target;
  delete from public.restaurant_memberships where restaurant_id=target;
  delete from public.restaurant_modules where restaurant_id=target;
  delete from public.restaurant_module_entitlements where restaurant_id=target;
  delete from public.restaurants where id=target and status='suspended';
  if not found then raise exception 'Restaurant not suspended'; end if;
  next_stage='completed';
 else
  next_stage=case job.stage when 'github' then 'sanity' else 'database' end;
 end if;
 update app_private.restaurant_removals set stage=next_stage,error_code=null,updated_at=now(),
  lease_token=case when next_stage='completed' then null else lease end,
  lease_expires_at=case when next_stage='completed' then null else now()+interval '3 minutes' end
  where restaurant_id=target returning * into job;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_removal_'||outcome||'_completed');
 return app_private.restaurant_removal_receipt(job);
end;
$$;
revoke all on function public.admin_restaurant_removal(uuid,text,uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_restaurant_removal(uuid,text,uuid,text,text,uuid,text) to service_role;
commit;
