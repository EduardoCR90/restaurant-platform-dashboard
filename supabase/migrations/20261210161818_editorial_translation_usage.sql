begin;

create function public.admin_editorial_translation_usage(target uuid, actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  month_start date := date_trunc('month', now() at time zone 'UTC')::date;
  result jsonb;
begin
  if not exists (
    select 1 from app_private.platform_administrators a
    join public.profiles p on p.id = a.user_id
    where a.user_id = actor and p.status = 'active'
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.restaurants where id = target) then
    raise exception 'Restaurant not found' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
    'month', month_start,
    'restaurantCharacters', coalesce(sum(u.characters), 0),
    'languages', coalesce(
      jsonb_agg(jsonb_build_object('language', u.language, 'characters', u.characters) order by u.language),
      '[]'::jsonb
    ),
    'platformCharacters', coalesce(
      (select characters from app_private.translation_month_usage where month = month_start),
      0
    )
  ) into result
  from app_private.translation_usage u
  where u.month = month_start and u.restaurant_id = target;
  return result;
end;
$$;

revoke all on function public.admin_editorial_translation_usage(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_editorial_translation_usage(uuid,uuid) to service_role;
commit;
