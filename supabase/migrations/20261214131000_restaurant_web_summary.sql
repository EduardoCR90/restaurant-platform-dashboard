begin;
create function public.restaurant_web_summary(target uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('url', d.site_url, 'confirmedAt', evidence.updated_at)
  from public.website_deployments d
  cross join lateral (
    select run.updated_at
    from public.website_deployment_runs run
    where run.deployment_id = d.id and run.state = 'succeeded'
    order by run.updated_at desc
    limit 1
  ) evidence
  where d.restaurant_id = target and d.enabled
    and (select app_private.has_role(target))
    and not exists (select 1 from app_private.restaurant_removals r where r.restaurant_id = target)
  order by evidence.updated_at desc
  limit 1
$$;
revoke all on function public.restaurant_web_summary(uuid) from public, anon, authenticated;
grant execute on function public.restaurant_web_summary(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
