begin;
alter table app_private.restaurant_analytics
  add column transport_secret jsonb,
  add column transport_creating boolean not null default false,
  add column transport_window timestamptz,
  add column transport_count integer not null default 0;

create function public.restaurant_analytics_transport(
  action text, target uuid default null, actor uuid default null, lease_id uuid default null,
  measurement text default null, origin text default null, credential jsonb default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  item app_private.restaurant_analytics;
  site text;
  current_minute timestamptz := date_trunc('minute',clock_timestamp());
begin
  if action in ('prepare','save') then
    if not exists(select 1 from public.profiles p join app_private.platform_administrators a on a.user_id=p.id
      where p.id=actor and p.status='active')
      or not exists(select 1 from app_private.restaurant_analytics_leases l where l.restaurant_id=target and l.period=0 and l.lease=lease_id and l.expires_at>now())
      or not exists(select 1 from public.restaurants r where r.id=target and r.status='active') then
        raise exception 'Forbidden' using errcode='42501';
    end if;
    if action='save' and (jsonb_typeof(credential)<>'object' or length(credential::text)>2400)
      then raise exception 'Invalid encrypted credential';end if;
    update app_private.restaurant_analytics a set
      transport_creating=(action='prepare'),
      transport_secret=case when action='save' then credential else a.transport_secret end
      where a.restaurant_id=target;
    return 'true'::jsonb;
  end if;
  if action<>'collect' then raise exception 'Invalid transport operation';end if;
  if length(origin)>270 or origin !~ '^https://[a-zA-Z0-9.-]+$' then return null;end if;
  select a.* into item from app_private.restaurant_analytics a
    join public.restaurants r on r.id=a.restaurant_id and r.status='active'
    join public.website_deployments d on d.restaurant_id=a.restaurant_id and d.enabled
    where a.measurement_id=measurement and a.state in ('deploying','ready')
      and a.transport_secret is not null
      and split_part(d.site_url,'/',1)||'//'||split_part(d.site_url,'/',3)=origin
      and not exists(select 1 from app_private.restaurant_removals x where x.restaurant_id=r.id)
    for update of a;
  if not found then return null;end if;
  select d.site_url into site from public.website_deployments d where d.restaurant_id=item.restaurant_id and d.enabled
    and split_part(d.site_url,'/',1)||'//'||split_part(d.site_url,'/',3)=origin;
  if site is null then return null;end if;
  if item.transport_window=current_minute and item.transport_count>=600 then return null;end if;
  update app_private.restaurant_analytics a set transport_window=current_minute,
    transport_count=case when item.transport_window=current_minute then item.transport_count+1 else 1 end
    where a.restaurant_id=item.restaurant_id;
  return jsonb_build_object('restaurant_id',item.restaurant_id,'measurement_id',item.measurement_id,
    'secret',item.transport_secret,'site_url',site);
end;
$$;
revoke all on function public.restaurant_analytics_transport(text,uuid,uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.restaurant_analytics_transport(text,uuid,uuid,uuid,text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
