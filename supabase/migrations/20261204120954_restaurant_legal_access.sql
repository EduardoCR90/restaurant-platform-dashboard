begin;

-- Keep ordinary content gated by its module. Only the server's selected legal
-- singleton uses this RPC. The integration read remains subject to tenant RLS.
create or replace function public.authorize_legal(restaurant uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare integration jsonb;
begin
  if not app_private.has_role(restaurant, array['restaurant_owner','restaurant_manager']) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', id, 'projectId', external_project_id, 'dataset', external_dataset,
    'schema', configuration->>'schema'
  ) into integration
  from public.restaurant_integrations
  where restaurant_id = restaurant and provider = 'sanity';
  if integration is null then raise exception 'Integration not configured'; end if;
  return integration;
end;
$$;

revoke all on function public.authorize_legal(uuid) from public, anon;
grant execute on function public.authorize_legal(uuid) to authenticated;

create policy tenant_legal_publications on public.publication_operations for select to authenticated
using (document_id = 'restaurant-legal' and
       app_private.has_role(restaurant_id, array['restaurant_owner','restaurant_manager']));

notify pgrst, 'reload schema';
commit;
