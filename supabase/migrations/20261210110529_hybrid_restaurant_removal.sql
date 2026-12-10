begin;

create or replace function app_private.restaurant_removal_plan(p_target uuid) returns jsonb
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
 if r.slug in ('canaryburger','salitre')
    or i.external_project_id in ('lr4la5n6','hfa8zkyw')
    or s.external_project_id in ('lr4la5n6','hfa8zkyw')
    or ((r.slug in ('abre-tu-corazon','abretucorazon') or i.external_project_id='lvtvr3ef' or s.external_project_id='lvtvr3ef')
      and not coalesce(r.id='00ba7e95-9bd0-4df4-bd53-f76855c5e91f' and r.slug='abretucorazon'
       and i.external_project_id='lvtvr3ef' and s.external_project_id='lvtvr3ef'
       and i.external_dataset='production' and d.repository='EduardoCR90/abretucorazon-restaurant'
       and d.repository_id='1444959693',false)) then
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

-- The service calls with a lease only after verifying all provider evidence.
create function public.admin_restaurant_hybrid_step(
 actor uuid, target uuid, expected_stage text, lease uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.restaurant_removals; result jsonb;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if expected_stage is null or expected_stage not in ('github','sanity','database') then
  raise exception 'Invalid expected checkpoint';
 end if;
 select * into job from app_private.restaurant_removals where restaurant_id=target for update;
 if not found then raise exception 'Removal not found'; end if;
 if lease is null then
  if job.stage<>expected_stage then return jsonb_build_object('job',app_private.restaurant_removal_receipt(job),'lease',null); end if;
  return public.admin_restaurant_removal(actor,'claim',target);
 end if;
 if expected_stage='github' then
  if job.stage<>'github' then return app_private.restaurant_removal_receipt(job); end if;
  result := public.admin_restaurant_removal(actor,'advance',target,lease=>lease,outcome=>'github');
  update app_private.restaurant_removals set lease_token=null,lease_expires_at=null
   where restaurant_id=target and stage='sanity' and lease_token=lease returning * into job;
  if not found then raise exception 'GitHub checkpoint did not pause at Sanity'; end if;
  return app_private.restaurant_removal_receipt(job);
 end if;
 if expected_stage<>'sanity' or job.stage not in ('sanity','database') or job.plan->>'project_id' is null
  or job.plan is distinct from app_private.restaurant_removal_plan(target)
  or not exists(select 1 from app_private.audit_events a where a.restaurant_id=target and a.action='restaurant_removal_github_completed') then
  raise exception 'Sanity confirmation does not match the removal checkpoint';
 end if;
 result := public.admin_restaurant_removal(actor,'advance',target,lease=>lease,outcome=>'sanity');
 if job.stage='sanity' and result->>'stage'='database' then
  insert into app_private.audit_events(actor_id,restaurant_id,action)
   values(actor,target,'restaurant_removal_sanity_manual_verified');
 end if;
 return result;
end;
$$;
revoke all on function public.admin_restaurant_hybrid_step(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_restaurant_hybrid_step(uuid,uuid,text,uuid) to service_role;
commit;
