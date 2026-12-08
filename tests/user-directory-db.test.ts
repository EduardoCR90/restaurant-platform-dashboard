// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { test, expect } from 'vitest';

test('directory reuses one Auth identity and protects invitation and membership changes', async () => {
  const db = new PGlite();
  const id = (n: number) => `a1234567-abcd-4123-8123-${String(n).padStart(12, '0')}`;
  const [admin, client, outsider, a, b] = [1, 2, 3, 4, 5].map(id);
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    for (const migration of [
      '202610310001_platform.sql',
      '202610310002_publications.sql',
      '202611010001_template_governance.sql',
      '202611010002_sanity_provisioning.sql',
      '202611010003_astro_provisioning.sql',
      '202611020001_restaurant_provisioning.sql',
      '20261204194132_provisioning_progress_and_domain.sql',
      '20261204212807_platform_user_directory.sql',
    ])
      await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'));
    await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('${admin}','admin@example.test',now()),('${outsider}','outsider@example.test',now());
    insert into app_private.platform_administrators values('${admin}');
    insert into public.restaurants(id,name,slug,status) values('${a}','A','a','active'),('${b}','B','b','active');`);
    async function rpc<T = Record<string, unknown>>(
      operation: string,
      payload: unknown,
      actor = admin,
    ) {
      return (
        await db.query<{ value: T }>('select public.admin_user_directory($1,$2,$3) as value', [
          actor,
          operation,
          payload,
        ])
      ).rows[0].value;
    }
    await expect(rpc('list', {}, outsider)).rejects.toThrow('Forbidden');
    await db.exec('set role authenticated');
    await expect(rpc('list', {})).rejects.toThrow('permission denied');
    await db.exec('reset role');
    const prepare = {
      email: 'CLIENT@example.test',
      restaurants: [
        { restaurant_id: a, role: 'restaurant_owner' },
        { restaurant_id: b, role: 'restaurant_manager' },
      ],
    };
    const claim = await rpc<{ claim: string; send: boolean }>('prepare', prepare);
    expect(claim.send).toBe(true);
    await expect(rpc('prepare', prepare)).rejects.toThrow('progress');
    await db.query("insert into auth.users(id,email) values($1,'client@example.test')", [client]);
    await rpc('finish', { claim: claim.claim, user_id: client });
    const first = (
      await rpc<{ invitations: { id: string; name: string }[] }>('list', { search: 'CLIENT' })
    ).invitations;
    expect(first).toHaveLength(2);
    const aInvite = first.find((i) => i.name === 'A')!;
    const bInvite = first.find((i) => i.name === 'B')!;
    await expect(rpc('resend', { id: bInvite.id })).rejects.toThrow('Wait');
    await db.exec(
      "alter table public.restaurant_invitations disable trigger touch_updated_at;update public.restaurant_invitations set updated_at=now()-interval '2 hours';alter table public.restaurant_invitations enable trigger touch_updated_at",
    );
    const resent = await rpc<{ claim: string }>('resend', { id: bInvite.id });
    await rpc('finish', { claim: resent.claim, user_id: client });
    await rpc('cancel', { id: aInvite.id });
    expect(
      (
        await db.query(
          'select restaurant_id,status from public.restaurant_memberships order by restaurant_id',
        )
      ).rows,
    ).toEqual([
      { restaurant_id: a, status: 'suspended' },
      { restaurant_id: b, status: 'active' },
    ]);
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [client]);
    expect(
      await rpc('prepare', { ...prepare, restaurants: [prepare.restaurants[1]] }),
    ).toMatchObject({ send: false });
    await rpc('access', {
      user_id: client,
      restaurant_id: a,
      role: 'restaurant_staff',
      mode: 'assign',
    });
    await rpc('access', {
      user_id: client,
      restaurant_id: b,
      role: 'restaurant_owner',
      mode: 'role',
    });
    await rpc('access', {
      user_id: client,
      restaurant_id: b,
      role: 'restaurant_owner',
      mode: 'revoke',
    });
    expect(
      (
        await db.query(
          'select restaurant_id,status,role from public.restaurant_memberships order by restaurant_id',
        )
      ).rows,
    ).toEqual([
      { restaurant_id: a, status: 'active', role: 'restaurant_staff' },
      { restaurant_id: b, status: 'suspended', role: 'restaurant_owner' },
    ]);
    expect(
      (await db.query("select id from auth.users where email='client@example.test'")).rows,
    ).toEqual([{ id: client }]);
  } finally {
    await db.close();
  }
}, 15000);
