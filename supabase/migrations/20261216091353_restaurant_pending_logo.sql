create table app_private.restaurant_pending_logos (
  request_id uuid primary key references public.restaurant_provisioning_jobs(request_id) on delete cascade,
  png_base64 text not null check (length(png_base64) between 1 and 1747628)
);
alter table app_private.restaurant_pending_logos enable row level security;
revoke all on app_private.restaurant_pending_logos from public, anon, authenticated, service_role;

create function app_private.admin_start_restaurant_with_logo(actor uuid, payload jsonb, logo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare claim jsonb;
begin
  -- The existing claim authorizes the actor and locks the job in this transaction.
  claim := public.admin_claim_restaurant_provisioning(actor, 'start', payload);
  if (claim->>'execute')::boolean then
    insert into app_private.restaurant_pending_logos(request_id, png_base64)
      values ((payload->>'request_id')::uuid, logo);
  end if;
  return claim;
end
$$;

create function app_private.admin_pending_restaurant_logo(actor uuid, request uuid, lease uuid, clear boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare pending text;
begin
  if not exists (
    select 1 from app_private.platform_administrators a
    join public.profiles p on p.id = a.user_id
    where a.user_id = actor and p.status = 'active'
  ) then raise exception 'Forbidden' using errcode = '42501'; end if;
  perform 1 from public.restaurant_provisioning_jobs j
    where j.request_id = request and j.stage = 'astro' and j.lease_token = lease
      and j.lease_expires_at > now() and j.restaurant_id is not null for update;
  if not found then raise exception 'Invalid provisioning lease' using errcode = '42501'; end if;
  if clear then
    delete from app_private.restaurant_pending_logos where request_id = request;
  else
    select png_base64 into pending from app_private.restaurant_pending_logos where request_id = request;
  end if;
  return pending;
end
$$;

-- Privileged implementation stays outside the exposed API schema.
revoke all on function app_private.admin_start_restaurant_with_logo(uuid,jsonb,text),
  app_private.admin_pending_restaurant_logo(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant usage on schema app_private to service_role;
grant execute on function app_private.admin_start_restaurant_with_logo(uuid,jsonb,text),
  app_private.admin_pending_restaurant_logo(uuid,uuid,uuid,boolean) to service_role;

create function public.admin_start_restaurant_with_logo(actor uuid, payload jsonb, logo text)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.admin_start_restaurant_with_logo(actor, payload, logo);
$$;

create function public.admin_pending_restaurant_logo(actor uuid, request uuid, lease uuid, clear boolean)
returns text language sql security invoker set search_path = '' as $$
  select app_private.admin_pending_restaurant_logo(actor, request, lease, clear);
$$;

revoke all on function public.admin_start_restaurant_with_logo(uuid,jsonb,text),
  public.admin_pending_restaurant_logo(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.admin_start_restaurant_with_logo(uuid,jsonb,text),
  public.admin_pending_restaurant_logo(uuid,uuid,uuid,boolean) to service_role;
