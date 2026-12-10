begin;

create index restaurant_removal_dns_audit on app_private.audit_events(restaurant_id,created_at)
 where action='restaurant_removal_dns_confirmed';

create function app_private.restaurant_removal_record(job app_private.restaurant_removals) returns jsonb
language sql stable set search_path='' as $$
 select app_private.restaurant_removal_receipt(job) || jsonb_build_object(
  'created_at',job.created_at,
  'technical_completed_at',case when job.stage='completed' then job.updated_at else null end,
  'dns_confirmed_at',(select min(a.created_at) from app_private.audit_events a
   where a.restaurant_id=job.restaurant_id and a.action='restaurant_removal_dns_confirmed')
 );
$$;
revoke all on function app_private.restaurant_removal_record(app_private.restaurant_removals) from public,anon,authenticated;

create function public.admin_restaurant_removal_records(
 actor uuid, operation text, target uuid default null, page_offset integer default 0
) returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.restaurant_removals;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if operation='list' then
  return (select coalesce(jsonb_agg(app_private.restaurant_removal_record(x) order by x.updated_at desc,x.restaurant_id),'[]'::jsonb)
   from app_private.restaurant_removals x
   where x.stage<>'completed' or (x.plan->>'domain' is not null and not exists(
    select 1 from app_private.audit_events a where a.restaurant_id=x.restaurant_id and a.action='restaurant_removal_dns_confirmed'
   )));
 elsif operation='history' then
  if page_offset is null or page_offset not between 0 and 100000 then raise exception 'Invalid history page'; end if;
  return (select coalesce(jsonb_agg(app_private.restaurant_removal_record(x) order by x.updated_at desc,x.restaurant_id),'[]'::jsonb)
   from (select * from app_private.restaurant_removals where stage='completed'
    order by updated_at desc,restaurant_id limit 21 offset page_offset) x);
 elsif operation is distinct from 'confirm_dns' or target is null then
  raise exception 'Invalid removal record operation';
 end if;
 select * into job from app_private.restaurant_removals where restaurant_id=target for update;
 if not found or job.stage<>'completed' or job.plan->>'domain' is null then
  raise exception 'No pending DNS closure';
 end if;
 if not exists(select 1 from app_private.audit_events a where a.restaurant_id=target and a.action='restaurant_removal_dns_confirmed') then
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_removal_dns_confirmed');
 end if;
 return app_private.restaurant_removal_record(job);
end;
$$;
revoke all on function public.admin_restaurant_removal_records(uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.admin_restaurant_removal_records(uuid,text,uuid,integer) to service_role;
commit;
