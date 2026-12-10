import { restaurantAnalytics, runAnalyticsInBackground } from '../_shared/restaurant-analytics.ts';
import { AnalyticsProviderError } from '../_shared/google-analytics.ts';
import { managedEditorialStore } from '../_shared/managed-editorial-store.ts';
import { githubManagement, githubProvisioningConfiguration } from '../_shared/github-management.ts';
import { directoryRequest } from '../../../shared/user-directory.ts';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import { adminRequest } from '../../../shared/access.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import { authenticate } from '../_shared/auth.ts';
import { adminSupabaseConfiguration } from '../_shared/environment.ts';
import { handler, limitedJson } from '../_shared/http.ts';
import {
  executeRestaurantRemoval,
  restaurantRemovalProviders,
  RemovalFailure,
} from '../_shared/restaurant-removal.ts';
import { isTemporaryProvisioningDatabaseError } from '../_shared/provisioning-backoff.ts';
Deno.serve(
  handler(async (request) => {
    const { client, user } = await authenticate(request);
    const { data: allowed, error: authError } = await client.rpc('is_platform_admin');
    if (authError || allowed !== true)
      throw new HttpError(403, 'Requiere administrador global activo');
    const raw = await limitedJson(request);
    const { url, key } = adminSupabaseConfiguration((name) => Deno.env.get(name));
    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    if (
      raw &&
      typeof raw === 'object' &&
      'operation' in raw &&
      typeof raw.operation === 'string' &&
      raw.operation.startsWith('removal_')
    ) {
      return executeRestaurantRemoval(raw, {
        providers: restaurantRemovalProviders((name) => Deno.env.get(name)),
        async archiveAnalytics(restaurantId, lease) {
          try {
            await restaurantAnalytics(admin, restaurantId, user.id).retire(lease);
          } catch (error) {
            throw new RemovalFailure(
              error instanceof AnalyticsProviderError && [401, 403].includes(error.status)
                ? 'permissions'
                : 'unverified',
            );
          }
        },
        async rpc(operation, args = {}) {
          const hybridStep =
            operation === 'claim' ||
            operation === 'confirm_sanity' ||
            operation === 'record_github';
          const records =
            operation === 'list' || operation === 'history' || operation === 'confirm_dns';
          const { data, error, status } = records
            ? await admin.rpc('admin_restaurant_removal_records', {
                actor: user.id,
                operation,
                ...args,
              })
            : hybridStep
              ? await admin.rpc('admin_restaurant_hybrid_step', { actor: user.id, ...args })
              : await admin.rpc('admin_restaurant_removal', { actor: user.id, operation, ...args });

          if (error || data == null) {
            if (isTemporaryProvisioningDatabaseError(error, status))
              throw new RemovalFailure('database', 0);
            if (
              operation === 'advance' ||
              operation === 'confirm_sanity' ||
              operation === 'record_github' ||
              operation === 'fail'
            )
              throw new RemovalFailure('database');
            throw new HttpError(
              error?.code === '42501' ? 403 : 409,
              operation === 'confirm_dns'
                ? 'No se pudo confirmar la retirada de DNS. Comprueba que la eliminación técnica haya terminado.'
                : 'No se pudo consultar o continuar la eliminación. Actualiza el resumen y revisa el estado.',
            );
          }
          return data;
        },
      });
    }
    if (
      raw &&
      typeof raw === 'object' &&
      'operation' in raw &&
      typeof raw.operation === 'string' &&
      raw.operation.startsWith('directory_')
    ) {
      const input = directoryRequest.parse(raw);
      const rpc = async (operation: string, payload: unknown) => {
        const { data, error } = await admin.rpc('admin_user_directory', {
          actor: user.id,
          operation,
          payload,
        });
        if (error || !data)
          throw new HttpError(
            409,
            'No se pudo completar la operación. Revisa permisos, estado de la invitación o asignaciones existentes.',
          );
        return data;
      };
      if (input.operation === 'directory_list') return rpc('list', input.payload);
      if (input.operation === 'directory_access') return rpc('access', input.payload);
      if (input.operation === 'directory_cancel') return rpc('cancel', input.payload);
      const redirect = Deno.env.get('INVITE_REDIRECT_URL');
      if (!redirect?.startsWith('https://'))
        throw new HttpError(503, 'Configura el destino seguro de invitaciones.');
      const prepared = z
        .object({ email: z.email(), claim: z.uuid(), send: z.boolean() })
        .parse(
          await rpc(input.operation === 'directory_invite' ? 'prepare' : 'resend', input.payload),
        );
      if (!prepared.send) return { assigned: true };
      const { data, error } = await admin.auth.admin.inviteUserByEmail(prepared.email, {
        redirectTo: redirect,
      });
      await rpc('finish', { claim: prepared.claim, user_id: data.user?.id ?? null });
      if (error || !data.user)
        throw new HttpError(
          502,
          'No se pudo confirmar el envío. Revisa la invitación antes de reenviar.',
        );
      return { sent: true };
    }
    const input = adminRequest.parse(raw);
    if (input.operation === 'invite') {
      const redirect = Deno.env.get('INVITE_REDIRECT_URL');
      if (!redirect?.startsWith('https://'))
        throw new HttpError(503, 'Configura el destino seguro de invitaciones');
      const { data: restaurant, error: rError } = await admin
        .from('restaurants')
        .select('id,status')
        .eq('id', input.payload.restaurant_id)
        .single();
      if (rError || restaurant?.status !== 'active')
        throw new HttpError(422, 'Restaurante no activo');
      const { data: invitation, error: recordError } = await admin
        .from('restaurant_invitations')
        .insert({
          restaurant_id: restaurant.id,
          email: input.payload.email,
          role: input.payload.role,
          invited_by: user.id,
        })
        .select('id')
        .single();
      if (recordError) throw new HttpError(502, 'No se pudo registrar la invitación');
      const { data, error } = await admin.auth.admin.inviteUserByEmail(input.payload.email, {
        redirectTo: redirect,
      });
      if (error || !data.user) {
        await admin
          .from('restaurant_invitations')
          .update({ status: 'failed' })
          .eq('id', invitation.id);
        throw new HttpError(
          409,
          'Invitación no enviada. Revisa el usuario y el correo configurado antes de reintentar.',
        );
      }
      const { error: membershipError } = await admin.rpc('admin_configure', {
        actor: user.id,
        operation: 'membership',
        payload: {
          restaurant_id: restaurant.id,
          user_id: data.user.id,
          role: input.payload.role,
          status: 'active',
        },
      });
      if (membershipError) {
        await admin
          .from('restaurant_invitations')
          .update({ status: 'failed', user_id: data.user.id })
          .eq('id', invitation.id);
        throw new HttpError(
          502,
          'Usuario invitado; membresía pendiente. Un administrador debe revisarla.',
        );
      }
      const { error: completionError } = await admin
        .from('restaurant_invitations')
        .update({ status: 'sent', user_id: data.user.id })
        .eq('id', invitation.id)
        .eq('restaurant_id', restaurant.id)
        .select('id')
        .single();
      if (completionError)
        throw new HttpError(
          502,
          'Se envió la invitación y se asignó la membresía, pero no se pudo cerrar el registro. Revísalo antes de reenviar.',
        );
      return { id: invitation.id };
    }
    if (
      input.operation === 'entitlement' &&
      input.payload.module_key === 'blog' &&
      !input.payload.granted
    ) {
      const current = await admin
        .from('restaurant_modules')
        .select('enabled')
        .eq('restaurant_id', input.payload.restaurant_id)
        .eq('module_key', 'blog')
        .maybeSingle();
      if (current.error || current.data?.enabled)
        throw new HttpError(
          409,
          'Desactiva el blog y confirma su despliegue antes de retirar el módulo.',
        );
    }
    const blog =
      input.operation === 'module_activation' && input.payload.module_key === 'blog'
        ? input.payload
        : null;
    const blogStore = blog ? await managedEditorialStore(admin, blog.restaurant_id) : null;
    if (blog?.enabled && blogStore) {
      const version = await admin
        .from('restaurant_websites')
        .select('installed_version')
        .eq('restaurant_id', blog.restaurant_id)
        .maybeSingle();
      const [major, minor] = (version.data?.installed_version ?? '').split('.').map(Number);
      if (version.error || !(major > 0 || (major === 0 && minor >= 6)))
        throw new HttpError(
          409,
          'Actualiza la web al template 0.6.0 o posterior antes de activar el blog.',
        );
      const collision = await blogStore.query<boolean>(
        'count(*[_type == "page" && slug.current == "blog"]) > 0',
        {},
      );
      if (collision)
        throw new HttpError(409, 'Cambia primero la ruta de la página que ya utiliza /blog/.');
    }

    const { data, error } = await admin.rpc(
      ['module_activation', 'select_template'].includes(input.operation)
        ? 'admin_website_configure'
        : 'admin_configure',
      {
        actor: user.id,
        operation: input.operation,
        payload: input.payload,
      },
    );
    if (error)
      throw new HttpError(
        422,
        'Operación rechazada. Revisa los datos y los conflictos de unicidad.',
      );
    if (blog && blogStore) {
      try {
        await blogStore.mutate([
          {
            createIfNotExists: {
              _id: 'restaurant-blog',
              _type: 'blogConfiguration',
              enabled: false,
            },
          },
          { patch: { id: 'restaurant-blog', set: { enabled: blog.enabled } } },
        ]);
        const website = await admin
          .from('website_deployments')
          .select('repository')
          .eq('restaurant_id', blog.restaurant_id)
          .eq('enabled', true)
          .single();
        if (website.error || !website.data) throw new Error('Missing website');
        const config = githubProvisioningConfiguration((name) => Deno.env.get(name));
        await githubManagement({ ...config, workflow: 'deploy.yml' }).dispatch(
          website.data.repository,
          {},
        );
      } catch {
        throw new HttpError(
          502,
          'Se guardó el cambio del módulo. Repite la misma acción para sincronizar la web y solicitar el despliegue.',
        );
      }
    }
    if (input.operation === 'restaurant_status') {
      const analytics = restaurantAnalytics(admin, input.payload.restaurant_id, user.id);
      if (input.payload.status === 'suspended') void runAnalyticsInBackground(analytics.suspend());
      if (input.payload.status === 'active') {
        void runAnalyticsInBackground(
          analytics
            .technicalState()
            .then((state) => (state === 'suspended' ? analytics.configure() : undefined)),
        );
      }
    }
    return { id: data };
  }),
);
