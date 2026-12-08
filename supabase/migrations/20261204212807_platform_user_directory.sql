begin;
alter table public.restaurant_invitations drop constraint restaurant_invitations_status_check;
alter table public.restaurant_invitations add constraint restaurant_invitations_status_check
 check(status in ('pending','sent','failed','cancelled'));
alter table public.restaurant_invitations add column delivery_claim uuid;
create index invitation_email_lookup on public.restaurant_invitations(lower(email), updated_at desc);
create index invitation_delivery_lookup on public.restaurant_invitations(delivery_claim) where delivery_claim is not null;

create function public.admin_user_directory(actor uuid, operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare address text; user_key uuid; confirmed boolean; selected jsonb; item jsonb; invitation public.restaurant_invitations;
 claim uuid; search text; page integer; affected integer; target uuid;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then
   raise exception 'Forbidden' using errcode='42501';
 end if;
 if operation='list' then
   search := lower(coalesce(payload->>'search',''));
   page := greatest(0,least(coalesce((payload->>'page')::integer,0),10000));
   return jsonb_build_object(
    'users',coalesce((select jsonb_agg(to_jsonb(row_data)) from (
      select u.id,u.email,p.display_name,p.status, u.email_confirmed_at is not null as confirmed,
       coalesce((select jsonb_agg(jsonb_build_object('restaurant_id',m.restaurant_id,'name',r.name,'role',m.role,'status',m.status) order by r.name)
        from public.restaurant_memberships m join public.restaurants r on r.id=m.restaurant_id where m.user_id=u.id),'[]'::jsonb) as memberships
      from auth.users u join public.profiles p on p.id=u.id
      where u.email is not null and (strpos(lower(u.email),search)>0 or strpos(lower(p.display_name),search)>0)
      order by lower(u.email),u.id limit 26 offset page*25
    ) row_data),'[]'::jsonb),
    'invitations',coalesce((select jsonb_agg(to_jsonb(row_data)) from (
      select i.id,i.email,i.role,r.name,i.status,i.updated_at,u.email_confirmed_at is not null as confirmed
      from public.restaurant_invitations i join public.restaurants r on r.id=i.restaurant_id
      left join auth.users u on u.id=i.user_id
      where strpos(lower(i.email),search)>0 order by i.updated_at desc limit 50
    ) row_data),'[]'::jsonb));
 end if;
 if operation in ('resend','cancel') then
   select * into invitation from public.restaurant_invitations where id=(payload->>'id')::uuid;
   if not found then raise exception 'Invitation unavailable'; end if;
   address := lower(invitation.email);
 elsif operation='prepare' then
   address := lower(btrim(payload->>'email'));
 end if;
 if operation in ('prepare','resend','cancel') then
   if address is null or length(address)>254 then raise exception 'Invalid email'; end if;
   perform pg_advisory_xact_lock(hashtextextended(address,12));
   select id,email_confirmed_at is not null into user_key,confirmed from auth.users where lower(email)=address order by created_at limit 1;
   if operation in ('resend','cancel') then
     select * into invitation from public.restaurant_invitations where id=(payload->>'id')::uuid for update;
     if not found or invitation.status='cancelled' or coalesce(confirmed,false) then raise exception 'Invitation cannot be changed'; end if;
   end if;
   if exists(select 1 from public.restaurant_invitations where lower(email)=address and status='pending'
       and delivery_claim is not null and updated_at>now()-interval '2 minutes') then
     raise exception 'Invitation already in progress';
   end if;
   if operation='cancel' then
     update public.restaurant_invitations set status='cancelled',delivery_claim=null where id=invitation.id;
     if user_key is not null and not exists(select 1 from public.restaurant_invitations where lower(email)=address
         and restaurant_id=invitation.restaurant_id and status in ('pending','sent') and id<>invitation.id) then
       update public.restaurant_memberships set status='suspended' where restaurant_id=invitation.restaurant_id and user_id=user_key;
     end if;
     insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,invitation.restaurant_id,'invitation_cancelled');
     return jsonb_build_object('cancelled',true);
   end if;
   if operation='resend' then
     if exists(select 1 from public.restaurant_invitations where lower(email)=address and status='sent' and updated_at>now()-interval '1 minute') then
       raise exception 'Wait before resending';
     end if;
     selected := jsonb_build_array(jsonb_build_object('restaurant_id',invitation.restaurant_id,'role',invitation.role));
   else
     selected := payload->'restaurants';
     if jsonb_typeof(selected)<>'array' or jsonb_array_length(selected) not between 1 and 20 then raise exception 'Invalid restaurants'; end if;
   end if;
   claim := gen_random_uuid();
   for item in select value from jsonb_array_elements(selected) loop
     target := (item->>'restaurant_id')::uuid;
     if not exists(select 1 from public.restaurants where id=target and status='active') then raise exception 'Restaurant inactive'; end if;
     if operation='resend' then
       update public.restaurant_invitations set status='pending',delivery_claim=claim where id=invitation.id;
     elsif coalesce(confirmed,false) then
       insert into public.restaurant_memberships(restaurant_id,user_id,role,status)
        values(target,user_key,item->>'role','active') on conflict(restaurant_id,user_id) do nothing;
     else
       if exists(select 1 from public.restaurant_memberships where restaurant_id=target and user_id=user_key and status='suspended') then
         raise exception 'Use explicit reassignment';
       end if;
       if exists(select 1 from public.restaurant_invitations where lower(email)=address and restaurant_id=target and status in ('sent','pending')) then
         raise exception 'Use resend for an existing invitation';
       end if;
       insert into public.restaurant_invitations(restaurant_id,email,role,invited_by,user_id,delivery_claim)
        values(target,address,item->>'role',actor,user_key,claim);
     end if;
     insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'directory_'||operation);
   end loop;
   return jsonb_build_object('email',address,'claim',claim,'send',not coalesce(confirmed,false));
 end if;
 if operation='finish' then
   claim := (payload->>'claim')::uuid;
   for invitation in select * from public.restaurant_invitations where delivery_claim=claim and status='pending' for update loop
     select id into user_key from auth.users where lower(email)=lower(invitation.email) and id=(payload->>'user_id')::uuid;
     if user_key is not null and exists(select 1 from public.restaurants where id=invitation.restaurant_id and status='active') then
       insert into public.restaurant_memberships(restaurant_id,user_id,role,status)
        values(invitation.restaurant_id,user_key,invitation.role,'active') on conflict(restaurant_id,user_id) do nothing;
     end if;
     update public.restaurant_invitations set status=case when user_key is null then 'failed' else 'sent' end,
       user_id=coalesce(user_key,restaurant_invitations.user_id),delivery_claim=null where id=invitation.id;
   end loop;
   return jsonb_build_object('recorded',true);
 end if;
 if operation='access' then
   target := (payload->>'restaurant_id')::uuid;
   user_key := (payload->>'user_id')::uuid;
   if not exists(select 1 from public.restaurants where id=target and status='active') then raise exception 'Restaurant inactive'; end if;
   if payload->>'mode'='revoke' then
     update public.restaurant_memberships set status='suspended' where restaurant_id=target and user_id=user_key;
     get diagnostics affected=row_count;
     if affected<>1 then raise exception 'Membership unavailable'; end if;
   elsif payload->>'mode'='role' then
     update public.restaurant_memberships set role=payload->>'role' where restaurant_id=target and user_id=user_key and status='active';
     get diagnostics affected=row_count;
     if affected<>1 then raise exception 'Membership unavailable'; end if;
   elsif payload->>'mode'='assign' then
     if not exists(select 1 from auth.users where id=user_key and email_confirmed_at is not null) then raise exception 'User has not activated account'; end if;
     insert into public.restaurant_memberships(restaurant_id,user_id,role,status)
       values(target,user_key,payload->>'role','active')
       on conflict(restaurant_id,user_id) do update set status='active',role=excluded.role;
   else raise exception 'Unsupported action'; end if;
   insert into app_private.audit_events(actor_id,restaurant_id,action) values(actor,target,'directory_access_'||(payload->>'mode'));
   return jsonb_build_object('updated',true);
 end if;
 raise exception 'Unsupported operation';
end;
$$;
revoke all on function public.admin_user_directory(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_user_directory(uuid,text,jsonb) to service_role;
alter table public.restaurant_modules drop constraint restaurant_modules_module_key_check;
alter table public.restaurant_modules add constraint restaurant_modules_module_key_check check(module_key in ('content_management','reservations','staff_scheduling','qr_menu','events','analytics','blog'));
alter table public.restaurant_module_entitlements drop constraint restaurant_module_entitlements_module_key_check;
alter table public.restaurant_module_entitlements add constraint restaurant_module_entitlements_module_key_check check(module_key in ('content_management','reservations','staff_scheduling','qr_menu','events','analytics','blog'));
create function public.authorize_blog(restaurant uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not app_private.entitled(restaurant,'blog') or not exists(select 1 from public.restaurant_modules
   where restaurant_id=restaurant and module_key='blog' and enabled) then
   raise exception 'Blog unavailable' using errcode='42501';
 end if;
 return public.authorize_content(restaurant);
end;
$$;
revoke all on function public.authorize_blog(uuid) from public,anon;
grant execute on function public.authorize_blog(uuid) to authenticated;
create function public.admin_record_editorial_seed(actor uuid, request uuid, lease uuid, outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare job public.restaurant_provisioning_jobs;
begin
 if not exists(select 1 from app_private.platform_administrators a join public.profiles p on p.id=a.user_id where a.user_id=actor and p.status='active') then raise exception 'Forbidden'; end if;
 select * into job from public.restaurant_provisioning_jobs where request_id=request and lease_token=lease and lease_expires_at>now() and stage='astro';
 if not found or outcome not in ('running','created','already_seeded','existing','failed') then raise exception 'Editorial checkpoint unavailable'; end if;
 if outcome='running' and exists(select 1 from app_private.provisioning_events where request_id=request and stage='seed_content' and attempt=job.attempt_count and status='running') then return; end if;
 if outcome in ('created','already_seeded','existing') and exists(select 1 from app_private.provisioning_events where request_id=request and stage in ('seed_created','seed_preserved') and status='succeeded') then return; end if;
 insert into app_private.provisioning_events(request_id,source,stage,status,attempt,error_code)
 values(request,'sanity',case when outcome='created' then 'seed_created' when outcome in ('already_seeded','existing') then 'seed_preserved' else 'seed_content' end,
   case when outcome in ('created','already_seeded','existing') then 'succeeded' else outcome end,job.attempt_count,
   case when outcome='failed' then 'seed_failed' end);
end;
$$;
revoke all on function public.admin_record_editorial_seed(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_record_editorial_seed(uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
