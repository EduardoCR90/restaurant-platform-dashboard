import { createClient } from '@supabase/supabase-js';
import { executeContent } from '../../shared/editor-service.ts';
import { adminSupabaseConfiguration } from '../../supabase/functions/_shared/environment.ts';
import {
  credentialKeyring,
  encryptIntegrationCredential,
  resolveIntegrationCredential,
} from '../../supabase/functions/_shared/integration-credentials.ts';
import {
  sanityManagement,
  sanityProvisioningConfiguration,
  SanityManagementError,
} from '../../supabase/functions/_shared/sanity-management.ts';
import { sanityStore } from '../../supabase/functions/_shared/sanity.ts';
import { assertSanityWriteTarget } from '../../supabase/functions/_shared/sanity-write-policy.ts';

const target = {
  restaurantId: '06ff21d0-6377-40f5-91de-12560bb24a0c',
  integrationId: 'f7039e94-1f75-4126-ba19-ccc1e00cd937',
  projectId: 'hfa8zkyw',
  dataset: 'production',
};
const label = 'restaurant-platform-salitre-editor-free-20261202';
const documentId = 'restaurant-story';
const systemFields = new Set(['_id', '_rev', '_createdAt', '_updatedAt']);
function editorialFields(value: Record<string, unknown>) {
  return JSON.stringify(
    Object.fromEntries(Object.entries(value).filter(([key]) => !systemFields.has(key))),
    (_key, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
        : item,
  );
}
const previousTitle = 'Una isla.\nMuchas maneras de sentirla!';
const nextTitle = 'Una isla.\nMuchas maneras de sentirla.';
const env = (name: string) => Deno.env.get(name);

async function confirmedRole(token: string, role: 'editor' | 'viewer') {
  const res = await fetch(
    'https://api.sanity.io/v2021-06-07/projects/hfa8zkyw?includeMembers=true&includeFeatures=false',
    {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    },
  );
  if (!res.ok) throw new Error('role lookup failed');
  const data = await res.json();
  if (data.id !== target.projectId || !Array.isArray(data.members)) return false;
  const self = data.members.find((member: { isCurrentUser?: boolean }) => member.isCurrentUser);
  return (
    self?.isRobot === true &&
    Array.isArray(self.roles) &&
    self.roles.length === 1 &&
    self.roles[0]?.name === role
  );
}

export async function rotate() {
  let phase = 'configuration';
  let tokenIssued = false;
  let providerTokenId: string | null = null;
  let rollback: ((tokenId: string) => Promise<boolean>) | null = null;
  try {
    assertSanityWriteTarget(target, env('SALITRE_PRODUCTION_WRITE_TARGET'));
    const keyring = credentialKeyring(env);
    const configuration = sanityProvisioningConfiguration(env);
    const provider = sanityManagement(configuration);
    const { url, key } = adminSupabaseConfiguration(env);
    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    rollback = async (tokenId) => {
      const removed = await admin
        .from('integration_credentials')
        .delete()
        .eq('integration_id', target.integrationId)
        .eq('provider_token_id', tokenId);
      const active = await admin
        .from('integration_credentials')
        .select('integration_id')
        .eq('integration_id', target.integrationId)
        .maybeSingle();
      return !removed.error && !active.error && !active.data;
    };

    phase = 'integration';
    const [restaurant, integration, protectedRow] = await Promise.all([
      admin
        .from('restaurants')
        .select('id')
        .eq('id', target.restaurantId)
        .eq('slug', 'salitre')
        .eq('status', 'active')
        .single(),
      admin
        .from('restaurant_integrations')
        .select('id')
        .eq('id', target.integrationId)
        .eq('restaurant_id', target.restaurantId)
        .eq('provider', 'sanity')
        .eq('external_project_id', target.projectId)
        .eq('external_dataset', target.dataset)
        .single(),
      admin
        .from('integration_credentials')
        .select('integration_id')
        .eq('integration_id', target.integrationId)
        .maybeSingle(),
    ]);
    if (
      restaurant.error ||
      integration.error ||
      protectedRow.error ||
      !restaurant.data ||
      !integration.data ||
      protectedRow.data
    )
      throw new Error('integration mismatch');

    phase = 'viewer_backup';
    const viewer = await resolveIntegrationCredential(target.integrationId, env, async () => null);
    if (!(await confirmedRole(viewer.token, 'viewer'))) throw new Error('backup role mismatch');

    phase = 'provisioning_preflight';
    const [project, tokens, datasets] = await Promise.all([
      provider.getProject(target.projectId),
      provider.listTokens(target.projectId),
      provider.listDatasets(target.projectId),
    ]);
    if (
      project?.id !== target.projectId ||
      project.organizationId !== configuration.organizationId ||
      !datasets.some((d) => d.name === target.dataset && d.aclMode === 'public') ||
      tokens.some((t) => t.label === label)
    )
      throw new Error('project or token mismatch');

    phase = 'editor_issuance';
    const editor = await provider.createEditorialToken(target.projectId, label);
    tokenIssued = true;
    phase = 'editor_role';
    if (!(await confirmedRole(editor.key, 'editor'))) throw new Error('editor role mismatch');
    const encrypted = await encryptIntegrationCredential(editor.key, target.integrationId, keyring);

    phase = 'draft_preflight';
    const initialStore = sanityStore(target.projectId, target.dataset, editor.key, {
      ...target,
      productionTarget: env('SALITRE_PRODUCTION_WRITE_TARGET'),
    });
    const readInput = {
      restaurantId: target.restaurantId,
      action: 'get' as const,
      kind: 'story' as const,
      id: documentId,
    };
    const draftId = 'drafts.' + documentId;
    async function readStory(store: ReturnType<typeof sanityStore>) {
      const current = await store.query<{ _id: string; _rev: string; title: string }[]>(
        '*[_id in [$id,$draftId]]{_id,_rev,title}',
        { id: documentId, draftId },
      );
      return {
        published: current.find((doc) => doc._id === documentId),
        draft: current.find((doc) => doc._id === draftId),
      };
    }
    const before = await readStory(initialStore);
    const prepareDraft =
      before.published?.title === previousTitle && !!before.published?._rev && !before.draft;

    phase = 'activate_encrypted';
    providerTokenId = editor.id;
    const inserted = await admin.from('integration_credentials').insert({
      integration_id: target.integrationId,
      provider_token_id: editor.id,
      ...encrypted,
    });
    if (inserted.error) throw new Error('credential insertion rejected');

    phase = 'verify_runtime_credential';
    const installed = await resolveIntegrationCredential(target.integrationId, env, async (id) => {
      const stored = await admin
        .from('integration_credentials')
        .select('key_version,ciphertext,iv')
        .eq('integration_id', id)
        .single();
      if (stored.error) throw new Error('credential lookup failed');
      return stored.data;
    });
    if (!installed.managedKeyVersion || installed.token !== editor.key)
      throw new Error('credential mismatch');
    const store = sanityStore(target.projectId, target.dataset, installed.token, {
      ...target,
      productionTarget: env('SALITRE_PRODUCTION_WRITE_TARGET'),
      managedProduction: { ...target, keyVersion: installed.managedKeyVersion },
    });
    if (!(await confirmedRole(installed.token, 'editor'))) throw new Error('editor changed');

    phase = 'dashboard_read';
    const dependencies = {
      authorize: async (id: string) => {
        if (id !== target.restaurantId) throw new Error('invalid restaurant');
        return store;
      },
    };
    const snapshot = (await executeContent(readInput, dependencies)) as {
      document: Record<string, unknown>;
      publishedRev: string | null;
      draftRev: string | null;
    };
    if (!snapshot.publishedRev) throw new Error('published story unavailable');
    if (!prepareDraft || snapshot.draftRev || snapshot.publishedRev !== before.published?._rev) {
      return {
        result: 'editor_active',
        viewer_retained: true,
        draft: 'skipped_existing_or_changed',
      };
    }
    phase = 'dashboard_save_draft';
    const [original] = await store.query<Record<string, unknown>[]>(
      '*[_id == $id && _rev == $rev]',
      { id: documentId, rev: snapshot.publishedRev },
    );
    if (!original) throw new Error('original revision unavailable');
    await executeContent(
      {
        ...readInput,
        action: 'save',
        visualContractVersion: 2,
        publishedRev: snapshot.publishedRev,
        draftRev: null,
        document: { ...snapshot.document, title: nextTitle },
      },
      {
        authorize: async (id) => {
          await dependencies.authorize(id);
          return {
            ...store,
            mutate: async (mutations) => {
              const payload = mutations[0]?.create;
              if (
                mutations.length !== 1 ||
                !payload ||
                typeof payload !== 'object' ||
                !('_id' in payload) ||
                payload._id !== draftId ||
                editorialFields(payload as Record<string, unknown>) !==
                  editorialFields({ ...original, title: nextTitle })
              ) {
                throw new Error('unexpected changes in draft');
              }
              return store.mutate(mutations);
            },
          };
        },
      },
    );
    phase = 'validate_draft';
    const after = await readStory(store);
    if (after.draft?.title !== nextTitle || after.published?._rev !== snapshot.publishedRev)
      throw new Error('unexpected revision after draft save');
    return {
      result: 'editor_active',
      viewer_retained: true,
      draft: 'verified',
      published_unchanged: true,
    };
  } catch (error) {
    let rolledBack: boolean | null = null;
    if (rollback && providerTokenId) {
      rolledBack = await rollback(providerTokenId).catch(() => false);
    }
    const category = error instanceof SanityManagementError ? error.code : 'validation';
    return {
      result: 'stopped',
      phase,
      category,
      token_issued: tokenIssued,
      viewer_restored: rolledBack,
    };
  }
}
