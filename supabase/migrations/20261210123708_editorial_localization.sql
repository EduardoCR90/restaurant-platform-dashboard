begin;
create table public.restaurant_languages (
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 language text not null check(language ~ '^[a-z]{2}(-[a-z]{2})?$' and language<>'es'),
 enabled boolean not null default false,
 state text not null default 'disabled' check(state in ('disabled','preparing','translating','publishing','available','error')),
 fingerprint text check(fingerprint ~ '^[a-f0-9]{64}$'),
 error_code text,
 updated_at timestamptz not null default now(),
 primary key(restaurant_id,language)
);
create table app_private.translation_leases (
 restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
 lease uuid not null,
 expires_at timestamptz not null
);
create table app_private.translation_month_usage (
 month date primary key,
 characters bigint not null check(characters>0)
);
create table app_private.translation_usage (
 month date not null,
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 language text not null,
 characters bigint not null check(characters>0),
 primary key(month,restaurant_id,language)
);
create table app_private.translation_cache (
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 language text not null,
 source_hash text not null check(source_hash ~ '^[a-f0-9]{64}$'),
 translated text not null,
 primary key(restaurant_id,language,source_hash)
);
alter table public.restaurant_languages enable row level security;
alter table app_private.translation_leases enable row level security;
alter table app_private.translation_month_usage enable row level security;
alter table app_private.translation_usage enable row level security;
alter table app_private.translation_cache enable row level security;
revoke all on public.restaurant_languages,app_private.translation_leases,app_private.translation_month_usage,app_private.translation_usage,app_private.translation_cache from public,anon,authenticated;
grant select on public.restaurant_languages to authenticated;
grant all on public.restaurant_languages to service_role;
create policy read_restaurant_languages on public.restaurant_languages for select to authenticated using (
 public.is_platform_admin() or app_private.has_role(restaurant_id,array['restaurant_owner','restaurant_manager'])
);
create trigger guard_restaurant_removal before insert or update on public.restaurant_languages
 for each row execute function app_private.guard_restaurant_removal();

create function public.editorial_translation_operation(
 target uuid, operation text, actor uuid default null, lease_id uuid default null, parameters jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 month_start date := date_trunc('month',now() at time zone 'UTC')::date;
 current_state jsonb;
 lang text := parameters->>'language';
 budget integer;
 amount integer;
 now_at timestamptz := clock_timestamp();
 current_lease uuid;
begin
 if operation in ('acquire','configure') then
  perform 1 from public.restaurants where id=target and status='active' for key share;
  if not found or exists(select 1 from app_private.restaurant_removals where restaurant_id=target) then raise exception 'Restaurant inactive'; end if;
 end if;
 if operation='acquire' then
  insert into app_private.translation_leases values(target,gen_random_uuid(),now_at+interval '3 minutes')
   on conflict(restaurant_id) do update set lease=excluded.lease,expires_at=excluded.expires_at
   where app_private.translation_leases.expires_at<=now_at returning lease into current_lease;
  return to_jsonb(current_lease);
 end if;
 if operation='list' then
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.language),'[]'::jsonb) from public.restaurant_languages x where x.restaurant_id=target);
 end if;
 if not exists(select 1 from app_private.translation_leases l where l.restaurant_id=target and l.lease=lease_id and l.expires_at>now_at) then
  raise exception 'Translation lease unavailable';
 end if;
 if operation='release' then
  delete from app_private.translation_leases where restaurant_id=target and lease=lease_id;
  return 'true'::jsonb;
 elsif operation='configure' then
  if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden' using errcode='42501';end if;
  insert into public.restaurant_languages values(
   target,lang,(parameters->>'enabled')::boolean,'preparing',null,null,now_at
  ) on conflict(restaurant_id,language) do update set
   enabled=excluded.enabled,state='preparing',fingerprint=null,error_code=null,updated_at=now_at;
  insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'restaurant_language_configured_'||lang);
 elsif operation='state' then
  update public.restaurant_languages set state=parameters->>'state',error_code=parameters->>'error',
   fingerprint=parameters->>'fingerprint',updated_at=now_at where restaurant_id=target and language=lang;
 elsif operation='reserve' then
  budget := (parameters->>'budget')::integer;
  amount := (parameters->>'characters')::integer;
  if not (budget between 1 and 1999999 and amount between 1 and 45000) then raise exception 'Invalid translation budget'; end if;
  perform pg_advisory_xact_lock(hashtextextended('azure-translator:'||month_start::text,0));
  if coalesce((select characters from app_private.translation_month_usage where month=month_start),0)+amount>budget then return 'false'::jsonb;end if;
  insert into app_private.translation_month_usage values(month_start,amount)
   on conflict(month) do update set characters=app_private.translation_month_usage.characters+excluded.characters;
  insert into app_private.translation_usage values(month_start,target,lang,amount)
   on conflict(month,restaurant_id,language) do update set characters=app_private.translation_usage.characters+excluded.characters;
  return 'true'::jsonb;
 elsif operation='cache_read' then
  return (select coalesce(jsonb_object_agg(source_hash,translated),'{}'::jsonb) from app_private.translation_cache
    where restaurant_id=target and language=lang and source_hash in (select jsonb_array_elements_text(parameters->'hashes')));
 elsif operation='cache_save' then
  insert into app_private.translation_cache select target,lang,key,value
    from jsonb_each_text(parameters->'translations') on conflict do nothing;
 else
  raise exception 'Invalid translation operation';
 end if;
 select to_jsonb(x) into current_state from public.restaurant_languages x where x.restaurant_id=target and x.language=lang;
 return coalesce(current_state,'true'::jsonb);
end;
$$;
revoke all on function public.editorial_translation_operation(uuid,text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.editorial_translation_operation(uuid,text,uuid,uuid,jsonb) to service_role;
commit;
