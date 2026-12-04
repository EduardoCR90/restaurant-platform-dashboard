begin;

create table app_private.provisioning_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.restaurant_provisioning_jobs(request_id) on delete cascade,
  source text not null check (source in ('restaurant','sanity','astro','domain')),
  stage text not null,
  status text not null,
  attempt integer not null,
  error_code text,
  occurred_at timestamptz not null default clock_timestamp()
);
create index provisioning_events_request_id_id on app_private.provisioning_events(request_id, id desc);
alter table app_private.provisioning_events enable row level security;

create function app_private.record_provisioning_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parent uuid; source_name text := tg_argv[0];
begin
  if tg_op = 'UPDATE' then
    if row(new.stage, new.status, new.attempt_count, new.error_code)
       is not distinct from row(old.stage, old.status, old.attempt_count, old.error_code) then
      return new;
    end if;
  end if;
  if source_name = 'restaurant' then
    parent := new.request_id;
  elsif source_name = 'sanity' then
    select request_id into parent from public.restaurant_provisioning_jobs
      where sanity_request_id = new.request_id;
  elsif source_name = 'astro' then
    select request_id into parent from public.restaurant_provisioning_jobs
      where astro_request_id = new.request_id;
  end if;
  if parent is not null then
    insert into app_private.provisioning_events(request_id,source,stage,status,attempt,error_code)
      values(parent,source_name,new.stage,new.status,new.attempt_count,new.error_code);
  end if;
  return new;
end;
$$;
revoke all on function app_private.record_provisioning_event() from public, anon, authenticated;
create trigger record_restaurant_progress after insert or update on public.restaurant_provisioning_jobs
  for each row execute function app_private.record_provisioning_event('restaurant');
create trigger record_sanity_progress after insert or update on public.sanity_provisioning_jobs
  for each row execute function app_private.record_provisioning_event('sanity');
create trigger record_astro_progress after insert or update on public.astro_provisioning_jobs
  for each row execute function app_private.record_provisioning_event('astro');

create function public.admin_restaurant_progress(actor uuid, request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare job public.restaurant_provisioning_jobs;
begin
  if not exists(select 1 from app_private.platform_administrators a
    join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  select * into job from public.restaurant_provisioning_jobs where request_id=request;
  if not found then return null; end if;
  return jsonb_build_object('job',app_private.restaurant_provisioning_view(job),'events',coalesce((
    select jsonb_agg(to_jsonb(e) - 'request_id' - 'id' order by e.id desc) from (
      select * from app_private.provisioning_events where request_id=request order by id desc limit 60
    ) e
  ),'[]'::jsonb));
end;
$$;

-- Called for a registered, signed deploy after GitHub confirms the host and its certificate.
create function public.report_verified_pages_domain(target uuid, run text, attempt integer, sha text, site text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare deployment public.website_deployments; domain public.restaurant_domains; request uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(target::text,0));
  select * into deployment from public.website_deployments where id=target and enabled for update;
  if not found then return false; end if;
  select * into domain from public.restaurant_domains where restaurant_id=deployment.restaurant_id for update;
  if not found or site is distinct from ('https://' || domain.hostname || '/') then return false; end if;
  if not exists(select 1 from public.website_deployment_runs d
    where d.deployment_id=target and d.run_id=run and d.run_attempt=attempt
      and d.head_sha=sha and d.state='succeeded')
    or exists(select 1 from public.website_deployment_runs d
      where d.deployment_id=target and d.state='succeeded' and
        (d.run_id::numeric,d.run_attempt) > (run::numeric,attempt))
    or not exists(select 1 from public.restaurants where id=deployment.restaurant_id and status='active') then
    return false;
  end if;
  if domain.status='verified' and deployment.site_url=site then return true; end if;
  update public.restaurant_domains set status='verified' where restaurant_id=deployment.restaurant_id;
  update public.website_deployments set site_url=site where id=target;
  update public.restaurant_websites set custom_domain=domain.hostname, custom_domain_status='verified'
    where restaurant_id=deployment.restaurant_id and deployment_id=target;
  update public.restaurant_provisioning_jobs set site_url=site where restaurant_id=deployment.restaurant_id
    and repository=deployment.repository and status='succeeded' returning request_id into request;
  if request is not null then
    insert into app_private.provisioning_events(request_id,source,stage,status,attempt)
      values(request,'domain','domain_verified','succeeded',attempt);
  end if;
  return true;
end;
$$;

revoke all on function public.admin_restaurant_progress(uuid,uuid),
 public.report_verified_pages_domain(uuid,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.admin_restaurant_progress(uuid,uuid),
 public.report_verified_pages_domain(uuid,text,integer,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
