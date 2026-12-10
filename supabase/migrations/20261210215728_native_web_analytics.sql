begin;
create table app_private.restaurant_analytics (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  property_name text unique check (property_name ~ '^properties/[0-9]+$'),
  stream_name text unique check (stream_name ~ '^properties/[0-9]+/dataStreams/[0-9]+$'),
  measurement_id text unique check (measurement_id ~ '^G-[A-Z0-9]{6,20}$'),
  timezone text not null,
  provider_uri text,
  state text not null default 'preparing' check (state in ('preparing','deploying','ready','review','temporary_error','suspended','trashed')),
  checkpoint text not null default 'planned' check (checkpoint in ('planned','creating_property','property','creating_stream','stream','configured')),
  enabled_at timestamptz,
  fingerprint text check(fingerprint ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
create table app_private.restaurant_analytics_cache (
  restaurant_id uuid not null references app_private.restaurant_analytics(restaurant_id) on delete cascade,
  period int not null check(period in (7,30,90)),
  report jsonb,
  fetched_at timestamptz,
  attempted_at timestamptz,
  primary key (restaurant_id,period)
);
create table app_private.restaurant_analytics_leases (
  restaurant_id uuid not null references app_private.restaurant_analytics(restaurant_id) on delete cascade,
  period int not null check(period in (0,7,30,90)),
  lease uuid not null,
  expires_at timestamptz not null,
  primary key (restaurant_id,period)
);
alter table app_private.restaurant_analytics enable row level security;
alter table app_private.restaurant_analytics_cache enable row level security;
alter table app_private.restaurant_analytics_leases enable row level security;
revoke all on app_private.restaurant_analytics,app_private.restaurant_analytics_cache,app_private.restaurant_analytics_leases from public,anon,authenticated;

create function public.restaurant_analytics_operation(target uuid, actor uuid, operation text, days int default 0, token uuid default null, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  is_admin boolean;
  status_text text;
  integration app_private.restaurant_analytics;
  cached app_private.restaurant_analytics_cache;
  current_lease uuid;
  domain_url text;
begin
  select r.status into status_text from public.restaurants r where r.id=target;
  if operation in ('domain_context','domain_saved','domain_error') then
    select d.site_url into domain_url from public.website_deployments d
    join public.restaurant_domains n on n.restaurant_id=d.restaurant_id and n.status='verified'
    where d.id=token and d.restaurant_id=target and d.enabled and d.site_url='https://'||n.hostname||'/';
    if status_text<>'active' or domain_url is null or exists(select 1 from app_private.restaurant_removals where restaurant_id=target)
      then return null; end if;
    select a.* into integration from app_private.restaurant_analytics a where a.restaurant_id=target and a.state in ('ready','deploying','temporary_error');
    if integration.stream_name is null then return null; end if;
    if operation='domain_saved' then
      update app_private.restaurant_analytics a set provider_uri=domain_url,updated_at=now() where a.restaurant_id=target and a.stream_name=integration.stream_name;
    elsif operation='domain_error' then
      update app_private.restaurant_analytics a set state='temporary_error',updated_at=now() where a.restaurant_id=target and a.stream_name=integration.stream_name;
    end if;
    return jsonb_build_object('site_url',domain_url,'integration',to_jsonb(integration));
  end if;
  if not found or not exists(select 1 from public.profiles p where p.id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501';end if;
  is_admin := exists(select 1 from app_private.platform_administrators a where a.user_id=actor);
  if not is_admin and (
    operation not in ('report_context','report_lock','report_save','release')
    or status_text<>'active'
    or not exists(select 1 from public.restaurant_memberships m where m.restaurant_id=target and m.user_id=actor and m.status='active' and m.role in ('restaurant_owner','restaurant_manager'))
  ) then raise exception 'Forbidden' using errcode='42501';end if;
  if operation in ('report_context','report_lock','report_save') and days not in (7,30,90) then raise exception 'Invalid period';end if;
  if operation in ('prepare','integration_save') and (
    status_text<>'active' or exists(select 1 from app_private.restaurant_removals where restaurant_id=target)
  ) then raise exception 'Restaurant inactive';end if;
  if operation='prepare' then
    if not exists(select 1 from pg_timezone_names where name=payload->>'timezone') then raise exception 'Invalid time zone';end if;
    insert into app_private.restaurant_analytics(restaurant_id,timezone) values(target,payload->>'timezone') on conflict do nothing;
  end if;
  select a.* into integration from app_private.restaurant_analytics a where a.restaurant_id=target;
  if operation='report_context' and status_text<>'active' then return jsonb_build_object('state','suspended');end if;
  if operation='retire_context' then
    if not exists(select 1 from app_private.restaurant_removals r where r.restaurant_id=target and r.stage='database' and r.lease_token=token and r.lease_expires_at>now())
      then raise exception 'Removal lease unavailable';end if;
    return case when integration.restaurant_id is not null then to_jsonb(integration) end;
  end if;
  if operation in ('report_context','admin_context') then
    if status_text='active' and integration.state='deploying' and exists(
      select 1 from public.website_deployments d join public.website_deployment_runs w on w.deployment_id=d.id
      where d.restaurant_id=target and d.enabled and w.state='succeeded' and integration.fingerprint=any(w.fingerprints)
    ) then
      update app_private.restaurant_analytics a set state='ready', enabled_at=coalesce(a.enabled_at,now()),updated_at=now()
      where a.restaurant_id=target and a.state='deploying' and a.fingerprint=integration.fingerprint returning a.* into integration;
      select a.* into integration from app_private.restaurant_analytics a where a.restaurant_id=target;
    end if;
    select c.* into cached from app_private.restaurant_analytics_cache c where c.restaurant_id=target and c.period=days;
    return jsonb_build_object('state',coalesce(integration.state,'pending'),'integration',case when integration.restaurant_id is not null then to_jsonb(integration) end,
      'cache',case when cached.restaurant_id is not null then to_jsonb(cached) end,'fresh',coalesce(cached.fetched_at>now()-interval '45 minutes',false),
      'can_retry',coalesce(cached.attempted_at<now()-interval '2 minutes',true));
  end if;
  if integration.restaurant_id is null then raise exception 'Analytics not configured';end if;
  if operation in ('prepare','report_lock','lifecycle_lock') then
    if operation='report_lock' then
      if status_text<>'active' or integration.state<>'ready' then return null;end if;
      if exists(select 1 from app_private.restaurant_analytics_cache c where c.restaurant_id=target and c.period=days and
        (c.attempted_at>now()-interval '2 minutes' or c.fetched_at>now()-interval '45 minutes')) then return null;end if;
    end if;
    insert into app_private.restaurant_analytics_leases values(target,days,gen_random_uuid(),now()+interval '140 seconds')
      on conflict(restaurant_id,period) do update set lease=excluded.lease,expires_at=excluded.expires_at
      where app_private.restaurant_analytics_leases.expires_at<=now() returning lease into current_lease;
    if current_lease is not null and operation='report_lock' then
      insert into app_private.restaurant_analytics_cache(restaurant_id,period,attempted_at) values(target,days,now())
        on conflict(restaurant_id,period) do update set attempted_at=excluded.attempted_at;
    end if;
    return to_jsonb(current_lease);
  end if;
  if not exists(select 1 from app_private.restaurant_analytics_leases l where l.restaurant_id=target and l.period=days and l.lease=token and l.expires_at>now())
     then raise exception 'Analytics lease unavailable';end if;
  if operation='release' then
    delete from app_private.restaurant_analytics_leases l where l.restaurant_id=target and l.period=days and l.lease=token;
  elsif operation='report_save' then
    if integration.state<>'ready' or status_text<>'active' then raise exception 'Analytics unavailable';end if;
    update app_private.restaurant_analytics_cache c set report=payload,fetched_at=now() where c.restaurant_id=target and c.period=days;
  elsif operation in ('integration_save','lifecycle_save') then
    update app_private.restaurant_analytics a set
      state=coalesce(payload->>'state',a.state),
      checkpoint=coalesce(payload->>'checkpoint',a.checkpoint), property_name=coalesce(payload->>'property_name',a.property_name),
      stream_name=coalesce(payload->>'stream_name',a.stream_name), measurement_id=coalesce(payload->>'measurement_id',a.measurement_id),
      provider_uri=coalesce(payload->>'provider_uri',a.provider_uri), fingerprint=coalesce(payload->>'fingerprint',a.fingerprint),
      enabled_at=case when payload->>'state'='ready' then coalesce(a.enabled_at,now()) else a.enabled_at end,updated_at=now()
    where a.restaurant_id=target;
    if payload->>'state' in ('ready','suspended','trashed') and integration.state<>payload->>'state' then
      insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_analytics_'||(payload->>'state'));
    end if;
  else
    raise exception 'Invalid analytics operation';
  end if;
  return 'true'::jsonb;
end;
$$;
revoke all on function public.restaurant_analytics_operation(uuid,uuid,text,int,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.restaurant_analytics_operation(uuid,uuid,text,int,uuid,jsonb) to service_role;
commit;
