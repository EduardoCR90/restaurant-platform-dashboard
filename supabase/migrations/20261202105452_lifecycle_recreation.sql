begin;
alter table app_private.restaurant_removals
 add column retired_requests uuid[] not null default '{}';
create index removal_retired_requests on app_private.restaurant_removals using gin(retired_requests);

create function app_private.retire_provisioning_request() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='restaurant_provisioning_jobs' then
  update app_private.restaurant_removals set retired_requests=retired_requests ||
   array[old.request_id,old.sanity_request_id,old.astro_request_id]
   where restaurant_id=old.restaurant_id and stage='database';
 else
  update app_private.restaurant_removals set retired_requests=array_append(retired_requests,old.request_id)
   where restaurant_id=old.restaurant_id and stage='database' and not old.request_id=any(retired_requests);
 end if;
 return old;
end;
$$;

create function app_private.guard_retired_provisioning() returns trigger
language plpgsql security definer set search_path='' as $$
declare requests uuid[]; project_key text; repo_id text;
begin
 if tg_table_name in ('restaurant_provisioning_jobs','sanity_provisioning_jobs','astro_provisioning_jobs') then
  requests=array[new.request_id];
  if tg_table_name='restaurant_provisioning_jobs' then
   requests=requests || array[new.sanity_request_id,new.astro_request_id];
  end if;
  if exists(select 1 from app_private.restaurant_removals where retired_requests && requests) then
   raise exception 'Retired provisioning request; start with a new request ID' using errcode='23505';
  end if;
 end if;
 if tg_table_name in ('restaurant_integrations','sanity_provisioning_jobs') then
  project_key=new.external_project_id;
 elsif tg_table_name='website_deployments' then
  project_key=new.project_id;
 end if;
 if tg_table_name in ('astro_provisioning_jobs','website_deployments') then
  repo_id=new.repository_id;
 end if;
 if project_key is not null or repo_id is not null then
  if exists(select 1 from app_private.restaurant_removals where stage='completed'
    and (plan->>'project_id'=project_key or plan->>'repository_id'=repo_id)) then
   raise exception 'Retired provider identity cannot be reused' using errcode='23505';
  end if;
 end if;
 return new;
end;
$$;
revoke all on function app_private.retire_provisioning_request(),app_private.guard_retired_provisioning() from public,anon,authenticated;
do $$
declare relation text;
begin
 foreach relation in array array['restaurant_provisioning_jobs','sanity_provisioning_jobs','astro_provisioning_jobs'] loop
  execute format('create trigger retire_provisioning_request before delete on public.%I for each row execute function app_private.retire_provisioning_request()',relation);
 end loop;
 foreach relation in array array['restaurant_provisioning_jobs','sanity_provisioning_jobs','astro_provisioning_jobs','restaurant_integrations','website_deployments'] loop
  execute format('create trigger guard_retired_provisioning before insert or update on public.%I for each row execute function app_private.guard_retired_provisioning()',relation);
 end loop;
end;
$$;
commit;
