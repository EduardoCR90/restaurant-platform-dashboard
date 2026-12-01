-- Adds checkpoints and makes matching completion acknowledgements replayable.
-- Existing provisioning records and grants are preserved.
begin;

alter table public.sanity_provisioning_jobs drop constraint sanity_provisioning_jobs_stage_check;
alter table public.sanity_provisioning_jobs add constraint sanity_provisioning_jobs_stage_check
 check(stage in ('queued','project_creating','awaiting_sanity_admin','admin_verified','project_ready','dataset_ready','credential_pending','completed'));

create or replace function public.admin_claim_sanity_provisioning(actor uuid, operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs; restaurant uuid; lease uuid; request uuid;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 if operation not in ('start','retry','verify_admin') then raise exception 'Unsupported operation'; end if;
 request=(payload->>'request_id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended(request::text,0));
 select * into job from public.sanity_provisioning_jobs where request_id=request for update;
 if operation='start' then
  if payload->>'request_hash' !~ '^[a-f0-9]{64}$' or payload->>'name' is null or length(payload->>'name') not between 1 and 120 or payload->>'slug' !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or payload->>'project_id' !~ '^r[a-f0-9]{15}$' or payload->>'dataset'<>'production' then raise exception 'Invalid provisioning request'; end if;
  if found then
   if job.request_hash<>payload->>'request_hash' then raise exception 'Idempotency conflict' using errcode='23505'; end if;
   return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.sanity_provisioning_view(job));
  end if;
  insert into public.restaurants(name,slug,status) values(payload->>'name',payload->>'slug','pending') returning id into restaurant;
  lease=gen_random_uuid();
  insert into public.sanity_provisioning_jobs(request_id,request_hash,restaurant_id,name,slug,project_id,dataset,status,stage,lease_token,lease_expires_at)
   values(request,payload->>'request_hash',restaurant,payload->>'name',payload->>'slug',payload->>'project_id','production','running','queued',lease,now()+interval '5 minutes') returning * into job;
 elsif not found then raise exception 'Provisioning request not found';
 elsif operation='retry' then
  -- A prior worker may have committed the external POST before being interrupted.
  if job.status='running' and job.lease_expires_at<=now() and job.stage in ('project_creating','credential_pending') then
   update public.sanity_provisioning_jobs set status='manual_review',retryable=false,error_code=case when job.stage='credential_pending' then 'credential_ambiguous' else 'provider_response' end,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
   return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.sanity_provisioning_view(job));
  end if;
  if not ((job.status='failed' and job.retryable) or (job.status='running' and job.lease_expires_at<=now())) then raise exception 'Provisioning request is not safely retryable'; end if;
  lease=gen_random_uuid();
  update public.sanity_provisioning_jobs set status='running',attempt_count=attempt_count+1,retryable=false,error_code=null,lease_token=lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 else
  if job.status<>'awaiting' or job.stage<>'awaiting_sanity_admin' or job.external_project_id is null or job.lease_token is not null then raise exception 'Administrator verification is not available'; end if;
  lease=gen_random_uuid();
  update public.sanity_provisioning_jobs set status='running',attempt_count=attempt_count+1,retryable=false,error_code=null,lease_token=lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 end if;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'sanity_provisioning_'||operation);
 return jsonb_build_object('execute',true,'lease_token',lease,'job',app_private.sanity_provisioning_view(job));
end;$$;

create or replace function public.admin_get_sanity_provisioning(actor uuid, request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.sanity_provisioning_jobs where request_id=request for update;
 if not found then raise exception 'Provisioning request not found'; end if;
 if job.status='running' and job.lease_expires_at<=now() then
  update public.sanity_provisioning_jobs set status=case when job.stage in ('project_creating','credential_pending') then 'manual_review' else 'failed' end,
   retryable=job.stage not in ('project_creating','credential_pending'),
   error_code=case job.stage when 'project_creating' then 'provider_response' when 'credential_pending' then 'credential_ambiguous' else 'connection' end,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'sanity_provisioning_lease_expired');
 end if;
 return app_private.sanity_provisioning_view(job);
end;$$;

create or replace function public.admin_checkpoint_sanity_provisioning(actor uuid, request uuid, lease uuid, next_stage text) returns void
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.sanity_provisioning_jobs where request_id=request for update;
 if not found or job.status<>'running' or job.lease_token<>lease or job.lease_expires_at<=now() then raise exception 'Provisioning lease unavailable' using errcode='40001'; end if;
 if job.stage=next_stage then return; end if;
 if not ((job.stage='queued' and next_stage='project_creating' and job.external_project_id is null) or (job.stage='awaiting_sanity_admin' and next_stage='admin_verified') or (job.stage in ('admin_verified','project_ready') and next_stage='dataset_ready') or (job.stage='dataset_ready' and next_stage='credential_pending')) then raise exception 'Invalid provisioning transition'; end if;
 update public.sanity_provisioning_jobs set stage=next_stage,lease_expires_at=now()+interval '5 minutes' where request_id=request;
end;$$;

create or replace function public.admin_pause_sanity_admin(actor uuid, request uuid, lease uuid, external_project text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 if external_project !~ '^[a-z0-9]{5,16}$' then raise exception 'Invalid external project'; end if;
 select * into job from public.sanity_provisioning_jobs where request_id=request for update;
 if found and job.status='awaiting' and job.stage='awaiting_sanity_admin' and job.external_project_id=external_project then
  return app_private.sanity_provisioning_view(job);
 end if;
 if not found or job.status<>'running' or job.stage not in ('queued','project_creating') or job.lease_token<>lease or job.lease_expires_at<=now() or (job.external_project_id is not null and job.external_project_id<>external_project) then raise exception 'Provisioning lease unavailable' using errcode='40001'; end if;
 update public.sanity_provisioning_jobs set external_project_id=external_project,status='awaiting',stage='awaiting_sanity_admin',retryable=false,error_code=null,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'sanity_provisioning_awaiting_admin');
 return app_private.sanity_provisioning_view(job);
end;$$;

create or replace function public.admin_wait_sanity_admin(actor uuid, request uuid, lease uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 update public.sanity_provisioning_jobs set status='awaiting',retryable=false,error_code=null,lease_token=null,lease_expires_at=null
 where request_id=request and status='running' and stage='awaiting_sanity_admin' and lease_token=lease returning * into job;
 if not found then
  select * into job from public.sanity_provisioning_jobs where request_id=request and status='awaiting' and stage='awaiting_sanity_admin';
  if not found then raise exception 'Provisioning lease unavailable' using errcode='40001'; end if;
  return app_private.sanity_provisioning_view(job);
 end if;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'sanity_provisioning_admin_not_ready');
 return app_private.sanity_provisioning_view(job);
end;$$;

create or replace function public.admin_complete_sanity_provisioning(actor uuid, request uuid, lease uuid, provider_token text, credential jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.sanity_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.sanity_provisioning_jobs where request_id=request for update;
 if found and job.status='succeeded' and exists(
   select 1 from public.integration_credentials c where c.integration_id=job.integration_id
   and c.provider_token_id=provider_token and c.key_version=credential->>'key_version'
   and c.ciphertext=credential->>'ciphertext' and c.iv=credential->>'iv'
 ) then return app_private.sanity_provisioning_view(job); end if;
 if not found or job.status<>'running' or job.stage<>'credential_pending' or job.external_project_id is null or job.lease_token<>lease or job.lease_expires_at<=now() then raise exception 'Provisioning lease unavailable' using errcode='40001'; end if;
 if provider_token is null or length(provider_token) not between 1 and 200 or credential->>'key_version' !~ '^[a-z0-9][a-z0-9_-]{0,31}$' or credential->>'ciphertext' !~ '^[A-Za-z0-9_-]+$' or credential->>'iv' !~ '^[A-Za-z0-9_-]+$' then raise exception 'Invalid encrypted credential'; end if;
 insert into public.restaurant_integrations(id,restaurant_id,provider,external_project_id,external_dataset) values(job.integration_id,job.restaurant_id,'sanity',job.external_project_id,job.dataset);
 insert into public.integration_credentials(integration_id,provider_token_id,key_version,ciphertext,iv) values(job.integration_id,provider_token,credential->>'key_version',credential->>'ciphertext',credential->>'iv');
 update public.sanity_provisioning_jobs set status='succeeded',stage='completed',retryable=false,error_code=null,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'sanity_provisioning_completed');
 return app_private.sanity_provisioning_view(job);
end;$$;

create or replace function public.admin_checkpoint_astro_provisioning(actor uuid, request uuid, lease uuid, next_stage text, evidence jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if not found or job.status<>'running' or job.lease_token<>lease or job.lease_expires_at<=now() then raise exception 'Invalid provisioning lease'; end if;
 if job.stage='repository_created' and next_stage='repository_created' and job.repository_id=evidence->>'repository_id' and job.specification_hash=evidence->>'specification_hash' then return app_private.astro_provisioning_view(job); end if;
 if job.stage='queued' and next_stage='repository_created' then
  if evidence->>'repository_id' !~ '^[1-9][0-9]+$' or evidence->>'specification_hash' !~ '^[a-f0-9]{64}$' then raise exception 'Invalid repository evidence'; end if;
  update public.astro_provisioning_jobs set stage=next_stage,repository_id=evidence->>'repository_id',specification_hash=evidence->>'specification_hash',lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 else raise exception 'Invalid provisioning transition'; end if;
 return app_private.astro_provisioning_view(job);
end;$$;

create or replace function public.admin_await_astro_callback(actor uuid, request uuid, lease uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if found and ((job.stage='initialization_dispatched' and job.status='running' and job.lease_token is null) or job.stage in ('source_ready','completed')) then
  return app_private.astro_provisioning_view(job);
 end if;
 if not found or job.status<>'running' or job.lease_token<>lease or job.lease_expires_at<=now() or job.stage not in ('repository_created','initialization_dispatched') then raise exception 'Invalid provisioning lease'; end if;
 update public.astro_provisioning_jobs set stage='initialization_dispatched',lease_token=null,lease_expires_at=null where request_id=request returning * into job;
 return app_private.astro_provisioning_view(job);
end;$$;

create or replace function public.admin_get_astro_provisioning(actor uuid, request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if not found then raise exception 'Provisioning unavailable'; end if;
 if job.status='running' and ((job.lease_token is not null and job.lease_expires_at<=now()) or
   (job.lease_token is null and job.stage='initialization_dispatched' and job.updated_at<=now()-interval '12 minutes')) then
  update public.astro_provisioning_jobs set status='failed',retryable=true,error_code=case when job.stage='initialization_dispatched' then 'dispatch' else 'connection' end,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'astro_provisioning_lease_expired');
 end if;
 return app_private.astro_provisioning_view(job);
end;$$;

create or replace function public.admin_confirm_astro_source_with_lease(request uuid, repository_name text, repository_identity text, source text, manifest text, callback_lease uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs;
begin
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if callback_lease is null or not found or (job.status='failed' and not job.retryable) or job.status not in ('running','failed','succeeded') or job.stage not in ('repository_created','initialization_dispatched','source_ready','completed') then raise exception 'Provisioning unavailable'; end if;
 if job.repository<>repository_name or job.repository_id<>repository_identity or source !~ '^[a-f0-9]{40}$' or manifest !~ '^[a-f0-9]{64}$' then raise exception 'Source identity mismatch'; end if;
 if job.stage in ('source_ready','completed') and (job.source_commit<>source or job.manifest_hash<>manifest) then raise exception 'Source evidence changed'; end if;
 if job.status='succeeded' then return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.astro_provisioning_view(job)); end if;
 if job.stage='source_ready' and job.status='running' and job.lease_token is not null and job.lease_expires_at>now() then
  return jsonb_build_object('execute',job.lease_token=callback_lease,'lease_token',case when job.lease_token=callback_lease then callback_lease else null end,'job',app_private.astro_provisioning_view(job));
 end if;
 update public.astro_provisioning_jobs set status='running',stage='source_ready',source_commit=source,manifest_hash=manifest,retryable=false,error_code=null,lease_token=callback_lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 return jsonb_build_object('execute',true,'lease_token',callback_lease,'job',app_private.astro_provisioning_view(job));
end;$$;

revoke all on function public.admin_confirm_astro_source_with_lease(uuid,text,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.admin_confirm_astro_source_with_lease(uuid,text,text,text,text,uuid) to service_role;

create or replace function public.admin_confirm_astro_source(request uuid, repository_name text, repository_identity text, source text, manifest text) returns jsonb
language sql security definer set search_path='' as $$
 select public.admin_confirm_astro_source_with_lease(request, repository_name, repository_identity, source, manifest, gen_random_uuid());
$$;

create or replace function public.admin_complete_astro_provisioning(actor uuid, request uuid, lease uuid, pages_url text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs; deployment uuid; module jsonb;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if found and job.status='succeeded' and pages_url=job.site_url then return app_private.astro_provisioning_view(job); end if;
 if not found or job.status<>'running' or job.stage<>'source_ready' or job.lease_token<>lease or job.lease_expires_at<=now() or pages_url<>job.site_url then raise exception 'Invalid provisioning completion'; end if;
 if not exists(select 1 from public.sanity_provisioning_jobs s join public.restaurant_integrations i on i.id=s.integration_id and i.restaurant_id=s.restaurant_id and i.external_project_id=coalesce(s.external_project_id,s.project_id) and i.external_dataset=s.dataset where s.request_id=job.sanity_request_id and s.status='succeeded' and s.stage='completed' and s.restaurant_id=job.restaurant_id and s.integration_id=job.integration_id) then raise exception 'Sanity integration changed'; end if;
 insert into public.website_deployments(restaurant_id,integration_id,project_id,dataset,repository,repository_id,site_url)
  select job.restaurant_id,job.integration_id,i.external_project_id,i.external_dataset,job.repository,job.repository_id,job.site_url from public.restaurant_integrations i where i.id=job.integration_id returning id into deployment;
 insert into public.restaurant_websites(restaurant_id,deployment_id,desired_template_key,desired_version,custom_domain,custom_domain_status)
  values(job.restaurant_id,deployment,job.template_key,job.template_version,job.custom_domain,'unverified');
 for module in select * from jsonb_array_elements(job.modules) loop
  insert into public.restaurant_module_entitlements(restaurant_id,module_key,granted) values(job.restaurant_id,module->>'key',(module->>'granted')::boolean);
  insert into public.restaurant_modules(restaurant_id,module_key,enabled) values(job.restaurant_id,module->>'key',(module->>'enabled')::boolean);
 end loop;
 update public.astro_provisioning_jobs set status='succeeded',stage='completed',deployment_id=deployment,retryable=false,error_code=null,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'astro_provisioning_completed');
 return app_private.astro_provisioning_view(job);
end;$$;

create or replace function public.admin_complete_restaurant_provisioning(actor uuid, request uuid, lease uuid, client uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.restaurant_provisioning_jobs; target text; records jsonb;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.restaurant_provisioning_jobs where request_id=request for update;
 if found and job.status='succeeded' and job.client_user_id=client then return app_private.restaurant_provisioning_view(job); end if;
 if not found or job.stage<>'client_invitation' or job.status<>'running' or job.lease_token<>lease or job.lease_expires_at<=now() then raise exception 'Invalid provisioning lease'; end if;
 if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id and p.status='active' where u.id=client and lower(u.email)=job.client_email) then raise exception 'Client identity mismatch'; end if;
 if not exists(select 1 from public.sanity_provisioning_jobs s where s.request_id=job.sanity_request_id and s.status='succeeded' and s.restaurant_id=job.restaurant_id and s.integration_id=job.integration_id) or not exists(select 1 from public.astro_provisioning_jobs a join public.restaurant_websites w on w.restaurant_id=a.restaurant_id and w.deployment_id=a.deployment_id join public.website_deployments d on d.id=a.deployment_id and d.restaurant_id=a.restaurant_id and d.integration_id=a.integration_id where a.request_id=job.astro_request_id and a.status='succeeded' and a.restaurant_id=job.restaurant_id and a.integration_id=job.integration_id and a.repository=job.repository and a.site_url=job.site_url and d.repository=a.repository and d.site_url=a.site_url) then raise exception 'Provisioning evidence changed'; end if;
 insert into public.restaurant_memberships(restaurant_id,user_id,role,status) values(job.restaurant_id,client,job.client_role,'active') on conflict(restaurant_id,user_id) do update set role=excluded.role,status='active';
 update public.restaurant_invitations set user_id=client,status='sent' where id=job.invitation_id;
 update public.restaurants set status='active' where id=job.restaurant_id and status='pending';
 if not found then raise exception 'Restaurant status changed'; end if;
 if job.custom_domain is not null then
  target=lower(split_part(job.repository,'/',1))||'.github.io';
  if job.domain_mode='subdomain' then records=jsonb_build_array(jsonb_build_object('type','CNAME','name',job.custom_domain,'value',target));
  else records=jsonb_build_array(
   jsonb_build_object('type','A','name',job.custom_domain,'value','185.199.108.153'),jsonb_build_object('type','A','name',job.custom_domain,'value','185.199.109.153'),
   jsonb_build_object('type','A','name',job.custom_domain,'value','185.199.110.153'),jsonb_build_object('type','A','name',job.custom_domain,'value','185.199.111.153'),
   jsonb_build_object('type','AAAA','name',job.custom_domain,'value','2606:50c0:8000::153'),jsonb_build_object('type','AAAA','name',job.custom_domain,'value','2606:50c0:8001::153'),
   jsonb_build_object('type','AAAA','name',job.custom_domain,'value','2606:50c0:8002::153'),jsonb_build_object('type','AAAA','name',job.custom_domain,'value','2606:50c0:8003::153'));
  end if;
  insert into public.restaurant_domains(restaurant_id,hostname,mode,target,records) values(job.restaurant_id,job.custom_domain,job.domain_mode,target,records);
 end if;
 update public.restaurant_provisioning_jobs set status='succeeded',stage='completed',client_user_id=client,retryable=false,error_code=null,lease_token=null,lease_expires_at=null where request_id=request returning * into job;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'restaurant_provisioning_completed');
 return app_private.restaurant_provisioning_view(job);
end;$$;

create or replace function public.admin_checkpoint_restaurant_provisioning(actor uuid, request uuid, lease uuid, next_stage text, evidence jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.restaurant_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into job from public.restaurant_provisioning_jobs where request_id=request for update;
 if not found or job.status<>'running' or job.lease_token<>lease or job.lease_expires_at<=now() then raise exception 'Invalid provisioning lease'; end if;
 if (job.stage='astro' and next_stage='astro' and job.restaurant_id::text=evidence->>'restaurant_id' and job.integration_id::text=evidence->>'integration_id')
  or (job.stage='client_invitation' and next_stage='client_invitation' and job.repository=evidence->>'repository' and job.site_url=evidence->>'site_url')
 then return app_private.restaurant_provisioning_view(job); end if;
 if job.stage='sanity' and next_stage='astro' then
  if not exists(select 1 from public.sanity_provisioning_jobs s where s.request_id=job.sanity_request_id and s.status='succeeded' and s.stage='completed' and s.restaurant_id=(evidence->>'restaurant_id')::uuid and s.integration_id=(evidence->>'integration_id')::uuid) then raise exception 'Sanity evidence mismatch'; end if;
  update public.restaurant_provisioning_jobs set stage='astro',restaurant_id=(evidence->>'restaurant_id')::uuid,integration_id=(evidence->>'integration_id')::uuid,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 elsif job.stage='astro' and next_stage='client_invitation' then
  if not exists(select 1 from public.astro_provisioning_jobs a where a.request_id=job.astro_request_id and a.status='succeeded' and a.stage='completed' and a.restaurant_id=job.restaurant_id and a.integration_id=job.integration_id and a.repository=evidence->>'repository' and a.site_url=evidence->>'site_url') then raise exception 'Astro evidence mismatch'; end if;
  update public.restaurant_provisioning_jobs set stage='client_invitation',repository=evidence->>'repository',site_url=evidence->>'site_url',lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 else raise exception 'Invalid provisioning transition'; end if;
 return app_private.restaurant_provisioning_view(job);
end;$$;

create or replace function public.admin_wait_restaurant_provisioning(actor uuid, request uuid, lease uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.restaurant_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 update public.restaurant_provisioning_jobs set status='awaiting',lease_token=null,lease_expires_at=null where request_id=request and lease_token=lease returning * into job;
 if not found then
  select * into job from public.restaurant_provisioning_jobs where request_id=request and status='awaiting';
  if not found then raise exception 'Invalid provisioning lease'; end if;
 end if;
 return app_private.restaurant_provisioning_view(job);
end;$$;

create or replace function public.admin_claim_astro_provisioning(actor uuid, operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job public.astro_provisioning_jobs; sanity public.sanity_provisioning_jobs; release public.template_releases;
 request uuid; lease uuid; expected_repo text; repo_name text; owner text; module_count integer;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501'; end if;
 if operation not in ('start','retry') then raise exception 'Unsupported operation'; end if;
 request=(payload->>'request_id')::uuid;
 select * into job from public.astro_provisioning_jobs where request_id=request for update;
 if found then
  if operation='start' then
   if payload->>'request_hash' is not null and job.request_hash<>payload->>'request_hash' then raise exception 'Provisioning request changed'; end if;
   return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.astro_provisioning_view(job));
  end if;
  if job.status='succeeded' then return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.astro_provisioning_view(job)); end if;
  if job.status='manual_review' or (job.status='failed' and not job.retryable) then raise exception 'Provisioning requires review'; end if;
  if job.lease_token is not null and job.lease_expires_at>now() then raise exception 'Provisioning already running'; end if;
  if job.status='running' and job.stage='initialization_dispatched' and job.lease_token is null and job.updated_at>now()-interval '12 minutes' then
   return jsonb_build_object('execute',false,'lease_token',null,'job',app_private.astro_provisioning_view(job));
  end if;
  if job.status='running' and job.stage not in ('initialization_dispatched','source_ready') then raise exception 'Provisioning already running'; end if;
  lease=gen_random_uuid();
  update public.astro_provisioning_jobs set status='running',attempt_count=attempt_count+1,retryable=false,error_code=null,lease_token=lease,lease_expires_at=now()+interval '5 minutes' where request_id=request returning * into job;
 else
  if operation<>'start' or payload->>'request_hash' !~ '^[a-f0-9]{64}$' then raise exception 'Invalid provisioning request'; end if;
  select * into sanity from public.sanity_provisioning_jobs where request_id=(payload->>'sanity_request_id')::uuid for update;
  if not found or sanity.status<>'succeeded' or sanity.stage<>'completed' then raise exception 'Sanity provisioning is not complete'; end if;
  select * into release from public.template_releases where template_key=payload->>'template_key' and version=payload->>'template_version';
  if not found then raise exception 'Release not approved'; end if;
  owner=payload->>'repository_owner';
  if owner !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}$' or payload->>'visibility' not in ('private','public') then raise exception 'Invalid GitHub configuration'; end if;
  repo_name=case when length(sanity.slug||'-restaurant')<=100 then sanity.slug||'-restaurant' else regexp_replace(left(sanity.slug,89),'-+$','')||'-restaurant' end;
  expected_repo=owner||'/'||repo_name;
  if jsonb_typeof(payload->'visual')<>'object' or octet_length((payload->'visual')::text)>20000 or jsonb_typeof(payload->'modules')<>'array' or jsonb_array_length(payload->'modules')>6 then raise exception 'Invalid instance configuration'; end if;
  select count(*) into module_count from jsonb_array_elements(payload->'modules') m where
   m->>'key' in ('content_management','reservations','staff_scheduling','qr_menu','events','analytics') and
   jsonb_typeof(m->'granted')='boolean' and jsonb_typeof(m->'enabled')='boolean' and
   (not (m->>'enabled')::boolean or (m->>'granted')::boolean);
  if module_count<>jsonb_array_length(payload->'modules') or module_count<>(select count(distinct m->>'key') from jsonb_array_elements(payload->'modules') m) then raise exception 'Invalid modules'; end if;
  if payload->>'publication_endpoint' !~ '^https://' or payload->>'provisioning_endpoint' !~ '^https://' then raise exception 'Invalid callback endpoint'; end if;
  lease=gen_random_uuid();
  insert into public.astro_provisioning_jobs(request_id,request_hash,sanity_request_id,restaurant_id,integration_id,template_key,template_version,source_template_commit,distribution_hash,visual,modules,custom_domain,repository,visibility,site_url,base_path,publication_endpoint,provisioning_endpoint,lease_token,lease_expires_at,created_by)
   values(request,payload->>'request_hash',sanity.request_id,sanity.restaurant_id,sanity.integration_id,release.template_key,release.version,release.source_commit,release.distribution_hash,payload->'visual',payload->'modules',nullif(payload->>'custom_domain',''),expected_repo,payload->>'visibility','https://' || lower(owner) || '.github.io/' || repo_name || '/','/'||repo_name,payload->>'publication_endpoint',payload->>'provisioning_endpoint',lease,now()+interval '5 minutes',actor) returning * into job;
 end if;
 insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,job.restaurant_id,'astro_provisioning_'||operation);
 return jsonb_build_object('execute',true,'lease_token',lease,'job',app_private.astro_provisioning_view(job));
end;$$;

commit;
