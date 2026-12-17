begin;

-- Keep users and tenant boundaries. Managers already had editorial access to this same restaurant.
update public.restaurant_memberships set role='restaurant_owner' where role='restaurant_manager';
update public.restaurant_memberships set status='suspended'
  where role='restaurant_staff' and status <> 'suspended';
update public.restaurant_invitations set role='restaurant_owner' where role='restaurant_manager';
update public.restaurant_invitations set status='cancelled',delivery_claim=null
  where role='restaurant_staff' and status in ('pending','failed');
-- Historical jobs and their request hashes stay intact. Resume incomplete jobs with Owner.
update public.restaurant_provisioning_jobs set client_role='restaurant_owner'
  where client_role='restaurant_manager' and status <> 'succeeded';

alter table public.restaurant_memberships add constraint editorial_owner_only
  check (role='restaurant_owner' or (role='restaurant_staff' and status='suspended'));
alter table public.restaurant_invitations add constraint editorial_owner_invites
  check (role='restaurant_owner' or (role='restaurant_staff' and status in ('sent','cancelled')));

create or replace function app_private.has_role(r uuid, roles text[] default array['restaurant_owner'])
returns boolean language sql stable security definer set search_path='' as $$
 select app_private.active_user() and exists(select 1 from public.restaurants where id=r and status='active') and
 (public.is_platform_admin() or ('restaurant_owner'=any(roles) and exists(
   select 1 from public.restaurant_memberships
   where restaurant_id=r and user_id=(select auth.uid()) and status='active' and role='restaurant_owner')));
$$;

-- Serialize reservations across the initial and later domain flows.
create function app_private.assert_available_restaurant_domain(host text, tenant uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if host is null then return; end if;
  if host='codecanario.com' or host='github.io' or host like '%.github.io' or
    (host like '%.codecanario.com' and (
      host !~ '^[a-z0-9]+(-[a-z0-9]+)*\.codecanario\.com$'
      or split_part(host,'.',1) in ('admin','api','app','cdn','dashboard','dns','ftp','gastro','mail','ns1','ns2','smtp','status','support','webmail','www')
    )) then raise exception 'Reserved domain' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('restaurant-domain:'||host,0));
  if exists(select 1 from public.restaurant_domains where hostname=host and restaurant_id is distinct from tenant)
    or exists(select 1 from public.restaurant_websites where custom_domain=host and restaurant_id is distinct from tenant)
    or exists(select 1 from public.website_deployments where site_url='https://'||host||'/' and restaurant_id is distinct from tenant)
    or exists(select 1 from public.restaurant_provisioning_jobs where custom_domain=host and
      (tenant is null or restaurant_id is distinct from tenant))
  then raise exception 'Domain already registered' using errcode='23505'; end if;
end;$$;

create function app_private.check_provisioning_domain()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.client_role <> 'restaurant_owner' then
    raise exception 'Owner required' using errcode='22023';
  end if;
  perform app_private.assert_available_restaurant_domain(new.custom_domain,new.restaurant_id);
  return new;
end;$$;
create trigger reserve_provisioning_domain before insert on public.restaurant_provisioning_jobs
  for each row execute function app_private.check_provisioning_domain();

create or replace function public.admin_claim_restaurant_provisioning(actor uuid, operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.restaurant_provisioning_jobs; request uuid; lease uuid; release public.template_releases; module_count integer;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 if operation not in ('start','retry','status') then raise exception 'Unsupported operation'; end if;
 request=(payload->>'request_id')::uuid;
 select * into job from public.restaurant_provisioning_jobs where request_id=request for update;
 if operation='start' then
  if found then
   if job.request_hash<>payload->>'request_hash' then raise exception 'Idempotency conflict' using errcode='23505'; end if;
   return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.restaurant_provisioning_view(job));
  end if;
  if payload->>'request_hash' !~ '^[a-f0-9]{64}$' or payload->>'name' is null or length(payload->>'name') not between 1 and 120 or payload->>'slug' !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or lower(payload->>'client_email')<>payload->>'client_email' or length(payload->>'client_email')>254 or payload->>'client_email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or payload->>'client_role' not in ('restaurant_owner','restaurant_manager') then raise exception 'Invalid provisioning request'; end if;
  if exists(select 1 from public.restaurants r where r.slug=payload->>'slug') or exists(select 1 from public.restaurant_provisioning_jobs p where p.slug=payload->>'slug') then raise exception 'Restaurant slug unavailable' using errcode='23505'; end if;
  select * into release from public.template_releases where template_key=payload->>'template_key' and version=payload->>'template_version';
  if not found then raise exception 'Release not approved'; end if;
  if jsonb_typeof(payload->'visual')<>'object' or octet_length((payload->'visual')::text)>20000 or jsonb_typeof(payload->'modules')<>'array' or jsonb_array_length(payload->'modules')>6 then raise exception 'Invalid configuration'; end if;
  select count(*) into module_count from jsonb_array_elements(payload->'modules') m where m->>'key' in ('content_management','blog') and jsonb_typeof(m->'granted')='boolean' and jsonb_typeof(m->'enabled')='boolean' and (not (m->>'enabled')::boolean or (m->>'granted')::boolean);
  if module_count<>jsonb_array_length(payload->'modules') or module_count<>(select count(distinct m->>'key') from jsonb_array_elements(payload->'modules') m) then raise exception 'Invalid modules'; end if;
  if nullif(payload->>'custom_domain','') is not null and ((payload->>'custom_domain') !~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$' or payload->>'domain_mode' not in ('apex','subdomain')) then raise exception 'Invalid domain'; end if;
  lease=gen_random_uuid();
  insert into public.restaurant_provisioning_jobs(request_id,request_hash,name,slug,client_email,client_role,template_key,template_version,visual,modules,custom_domain,domain_mode,sanity_request_id,astro_request_id,lease_token,lease_expires_at,created_by)
   values(request,payload->>'request_hash',payload->>'name',payload->>'slug',payload->>'client_email',payload->>'client_role',release.template_key,release.version,payload->'visual',payload->'modules',nullif(payload->>'custom_domain',''),nullif(payload->>'domain_mode',''),(payload->>'sanity_request_id')::uuid,(payload->>'astro_request_id')::uuid,lease,now()+interval '5 minutes',actor) returning * into job;
 elsif not found then raise exception 'Provisioning request not found';
 elsif operation='retry' then
  if job.status<>'failed' or not job.retryable or (job.lease_token is not null and job.lease_expires_at>now()) then raise exception 'Provisioning is not safely retryable'; end if;
  lease=gen_random_uuid();
  update public.restaurant_provisioning_jobs set status='running',attempt_count=attempt_count+1,retryable=false,error_code=null,lease_token=lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 else
  if job.status in ('succeeded','manual_review') or (job.status='failed' and not job.retryable) then return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.restaurant_provisioning_view(job)); end if;
  if job.status='failed' and job.retryable then return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.restaurant_provisioning_view(job)); end if;
  if job.lease_token is not null and job.lease_expires_at>now() then return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.restaurant_provisioning_view(job)); end if;
  lease=gen_random_uuid();
  update public.restaurant_provisioning_jobs set status='running',lease_token=lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 end if;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'restaurant_provisioning_'||operation);
 return jsonb_build_object('execute',true,'lease_token',lease,'job',app_private.restaurant_provisioning_view(job));
end;$$;

create function app_private.enable_provisioned_blog()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status <> 'succeeded' and new.status='succeeded' and
    new.modules @> '[{"key":"blog","granted":true,"enabled":true}]'::jsonb then
    insert into public.restaurant_module_entitlements(restaurant_id,module_key,granted)
      values(new.restaurant_id,'blog',true) on conflict do nothing;
    insert into public.restaurant_modules(restaurant_id,module_key,enabled)
      values(new.restaurant_id,'blog',true) on conflict do nothing;
  end if;
  return new;
end;$$;
create trigger enable_provisioned_blog after update of status on public.restaurant_provisioning_jobs
  for each row execute function app_private.enable_provisioned_blog();
revoke all on function app_private.enable_provisioned_blog() from public,anon,authenticated;

create function public.admin_prepare_website_domain(actor uuid, restaurant uuid, host text,
  kind text, dns_target text, dns_records jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare domain public.restaurant_domains; deployment public.website_deployments;
begin
  if not exists(select 1 from public.profiles p join app_private.platform_administrators a
    on a.user_id=p.id where p.id=actor and p.status='active') then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if not exists(select 1 from public.restaurants where id=restaurant and status='active') then
    raise exception 'Active restaurant required' using errcode='22023';
  end if;
  select * into strict deployment from public.website_deployments d where d.restaurant_id=restaurant and d.enabled;
  perform pg_advisory_xact_lock(hashtextextended(deployment.id::text,0));
  if dns_target is distinct from lower(split_part(deployment.repository,'/',1))||'.github.io' then
    raise exception 'Repository mismatch' using errcode='22023';
  end if;
  perform app_private.assert_available_restaurant_domain(host,restaurant);
  select * into domain from public.restaurant_domains where restaurant_id=restaurant;
  if not found or domain.hostname is distinct from host or domain.mode is distinct from kind then
    insert into public.restaurant_domains(restaurant_id,hostname,mode,target,status,records)
      values(restaurant,host,kind,dns_target,'dns_pending',dns_records)
      on conflict (restaurant_id) do update set hostname=excluded.hostname, mode=excluded.mode,
        target=excluded.target,status='dns_pending',records=excluded.records returning * into domain;
    insert into app_private.audit_events(actor_id,restaurant_id,action)
      values(actor,restaurant,'website_domain_requested');
  end if;
  return jsonb_build_object('hostname',domain.hostname,'mode',domain.mode,'target',domain.target,
    'status',domain.status,'records',domain.records);
end;$$;

revoke all on function app_private.assert_available_restaurant_domain(text,uuid),
 app_private.check_provisioning_domain(), public.admin_prepare_website_domain(uuid,uuid,text,text,text,jsonb)
 from public,anon,authenticated;
grant execute on function public.admin_prepare_website_domain(uuid,uuid,text,text,text,jsonb) to service_role;
commit;
