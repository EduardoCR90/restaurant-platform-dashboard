import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../../../shared/editor-service.ts';
import { resolveIntegrationCredential } from './integration-credentials.ts';
import { sanityStore } from './sanity.ts';

export async function managedEditorialStore(admin: SupabaseClient, restaurantId: string) {
  const { data: integration, error } = await admin
    .from('restaurant_integrations')
    .select('id,external_project_id,external_dataset')
    .eq('restaurant_id', restaurantId)
    .eq('provider', 'sanity')
    .single();
  if (error || !integration) throw new HttpError(409, 'Integración editorial pendiente.');
  const credential = await resolveIntegrationCredential(
    integration.id,
    (name) => Deno.env.get(name),
    async (id) => {
      const result = await admin
        .from('integration_credentials')
        .select('ciphertext,iv,key_version')
        .eq('integration_id', id)
        .maybeSingle();
      if (result.error) throw new HttpError(503, 'Credencial editorial no disponible.');
      return result.data;
    },
  );
  if (!credential.managedKeyVersion)
    throw new HttpError(409, 'Esta operación requiere una integración gestionada.');
  return sanityStore(
    integration.external_project_id,
    integration.external_dataset,
    credential.token,
    {
      restaurantId,
      integrationId: integration.id,
      managedProduction: {
        restaurantId,
        integrationId: integration.id,
        projectId: integration.external_project_id,
        dataset: integration.external_dataset,
        keyVersion: credential.managedKeyVersion,
      },
    },
  );
}
