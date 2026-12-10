-- Operator runbook only. Execute this block in the same transaction as the SET LOCAL values
-- documented in docs/restaurant-removal.md. It does not create an RPC or call any provider.
do $reconcile$
declare
  target uuid := current_setting('codecanario.removal_restaurant_id')::uuid;
  confirmed_slug text := current_setting('codecanario.removal_slug');
  confirmed_project text := current_setting('codecanario.removal_project_id');
  confirmed_checkpoint timestamptz := current_setting('codecanario.removal_checkpoint')::timestamptz;
  evidence text := current_setting('codecanario.removal_evidence');
  removal app_private.restaurant_removals;
  claim jsonb;
  receipt jsonb;
  claimed_lease uuid;
begin
  if current_user <> 'postgres' or session_user <> 'postgres' then
    raise exception 'Reconciliation requires the database operator';
  end if;
  if evidence <> 'sanity_manage_and_provider_inventory' then
    raise exception 'Explicit attestation of independent Sanity evidence required';
  end if;

  -- Same ordering as the removal start. The check and cleanup hold both rows until commit.
  perform 1 from public.restaurants where id=target and slug=confirmed_slug and status='suspended' for update;
  if not found then raise exception 'Expected suspended restaurant not found'; end if;

  select * into removal from app_private.restaurant_removals where restaurant_id=target for update;
  if not found or removal.slug is distinct from confirmed_slug
    or removal.plan->>'project_id' is distinct from confirmed_project
    or confirmed_project !~ '^[a-z0-9]{5,32}$'
    or removal.stage <> 'sanity' or removal.error_code is distinct from 'permissions'
    or removal.updated_at is distinct from confirmed_checkpoint
    or removal.available_at > now()
    or coalesce(removal.lease_expires_at > now(),false)
    or removal.plan->>'blocked' is not null
    or removal.plan is distinct from app_private.restaurant_removal_plan(target)
    or not exists (select 1 from app_private.audit_events
      where restaurant_id=target and action='restaurant_removal_github_completed')
    or not exists (select 1 from public.website_deployments where restaurant_id=target and not enabled)
  then
    raise exception 'Manual Sanity reconciliation does not match the saved checkpoint';
  end if;

  if not exists (
    select 1 from app_private.platform_administrators a
    join public.profiles p on p.id=a.user_id
    where a.user_id=removal.actor_id and p.status='active'
  ) then
    raise exception 'The initiating Super Admin must remain active';
  end if;

  claim := public.admin_restaurant_removal(removal.actor_id,'claim',target);
  claimed_lease := (claim->>'lease')::uuid;
  if claimed_lease is null or claim #>> '{job,stage}' is distinct from 'sanity' then
    raise exception 'Unable to acquire the expected removal lease';
  end if;

  receipt := public.admin_restaurant_removal(removal.actor_id,'advance',target,lease=>claimed_lease,outcome=>'sanity');
  if receipt->>'stage' is distinct from 'database' then
    raise exception 'Sanity reconciliation did not advance to database cleanup';
  end if;
  insert into app_private.audit_events(actor_id,restaurant_id,action)
  values(removal.actor_id,target,'restaurant_removal_sanity_manual_confirmed_by_operator');

  receipt := public.admin_restaurant_removal(removal.actor_id,'advance',target,lease=>claimed_lease,outcome=>'database');
  if receipt->>'stage' is distinct from 'completed' then
    raise exception 'Database cleanup was not confirmed';
  end if;
end;
$reconcile$;
