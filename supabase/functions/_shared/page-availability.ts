import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError, type ContentStore } from '../../../shared/editor-service.ts';
import {
  availabilityId,
  availabilityMarker,
  markerChange,
  optionalPageChoices,
  type PageAvailability,
  type PageAvailabilityRequest,
} from '../../../shared/page-availability.ts';
import { observePublication } from '../../../shared/publication-mutation.ts';
import { revisionFingerprint } from '../../../shared/publications.ts';
import { checkDatabase, publicationJournal } from './publications.ts';
import { translationSession } from './translation-runner.ts';

const pageRows = z
  .array(z.object({ id: z.string(), slug: z.string(), title: z.string(), status: z.string() }))
  .max(1000);

export async function executePageAvailability(
  admin: SupabaseClient,
  actorId: string,
  input: PageAvailabilityRequest,
  store: ContentStore,
  dispatch: (repository: string) => Promise<void>,
): Promise<PageAvailability> {
  const { restaurantId } = input;
  const [website, integration] = await Promise.all([
    admin
      .from('restaurant_websites')
      .select('installed_version,deployment_id')
      .eq('restaurant_id', restaurantId)
      .maybeSingle(),
    admin
      .from('restaurant_integrations')
      .select('id,external_project_id,external_dataset')
      .eq('restaurant_id', restaurantId)
      .eq('provider', 'sanity')
      .single(),
  ]);
  checkDatabase(website.error || integration.error);
  const [major, minor] = String(website.data?.installed_version ?? '')
    .split('.')
    .map(Number);
  const supported = major > 0 || minor >= 9;
  if (!supported) {
    if (input.action !== 'page_availability')
      throw new HttpError(
        409,
        'La web debe instalar una versión compatible antes de cambiar sus páginas.',
      );
    return { supported, revision: null, pages: [] };
  }
  async function read() {
    const [rawMarker, rawPages] = await Promise.all([
      store.query(
        '*[_id==$id && _type=="restaurantPageAvailability"][0]{_rev,disabled,galleryEnabled}',
        { id: availabilityId },
      ),
      store.query(
        '*[_type=="page" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(slug.current)] | order(title asc)[0...1001]{"id":_id,"slug":slug.current,"title":coalesce(title,slug.current),"status":coalesce(status,"published")}',
        {},
      ),
    ]);
    const marker = availabilityMarker.nullable().parse(rawMarker);
    return {
      marker,
      view: {
        supported,
        revision: marker?._rev ?? null,
        pages: optionalPageChoices(pageRows.parse(rawPages), marker),
      },
    };
  }
  if (input.action === 'page_availability') return (await read()).view;
  if (!integration.data || !website.data?.deployment_id)
    throw new HttpError(409, 'No hay una web lista para publicar.');
  const target = {
    projectId: integration.data.external_project_id as string,
    dataset: integration.data.external_dataset as string,
    documentId: availabilityId,
  };
  return translationSession(admin, restaurantId, actorId).locked(async () => {
    const { marker, view } = await read();
    if (input.revision !== view.revision)
      throw new HttpError(409, 'La disponibilidad ha cambiado. Recarga antes de continuar.');
    const choice =
      input.action === 'set_page_availability'
        ? view.pages.find((row) => row.key === input.key)
        : undefined;
    if (input.action === 'set_page_availability') {
      if (!choice) throw new HttpError(403, 'Esta página no admite cambios de disponibilidad.');
      if (!choice.published)
        throw new HttpError(409, 'Publica primero el contenido de esta página.');
      if (choice.enabled === input.enabled) return { ...view, unchanged: true };
    }
    const last = await admin
      .from('publication_operations')
      .select('state')
      .eq('restaurant_id', restaurantId)
      .eq('integration_id', integration.data!.id)
      .eq('document_id', availabilityId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    checkDatabase(last.error);
    if (
      last.data &&
      ['publishing_sanity', 'awaiting_deployment', 'deploying'].includes(last.data.state)
    )
      throw new HttpError(
        409,
        'Ya se está actualizando la web. Consulta el estado antes de continuar.',
      );
    const journal = await publicationJournal(
      admin,
      {
        ...target,
        operationId: input.operationId,
        restaurantId,
        integrationId: integration.data!.id,
        actorId,
        action: input.action === 'set_page_availability' && !input.enabled ? 'withdraw' : 'publish',
        previousRev: view.revision,
      },
      dispatch,
    );
    if (input.action === 'retry_page_availability') {
      if (!marker || !last.data || !['deployment_error', 'sanity_error'].includes(last.data.state))
        throw new HttpError(409, 'No hay una publicación de páginas para reanudar.');
      await journal.begin();
      await journal.accept(
        await revisionFingerprint(target.projectId, target.dataset, availabilityId, marker._rev),
      );
      return { ...view, publicationId: input.operationId };
    }
    const next = markerChange(marker, input.key, input.enabled);
    const tracked = observePublication(store, target, journal);
    await tracked.mutate(
      marker
        ? [{ patch: { id: availabilityId, ifRevisionID: marker._rev, set: next } }]
        : [{ create: { _id: availabilityId, _type: 'restaurantPageAvailability', ...next } }],
    );
    return { ...(await read()).view, publicationId: input.operationId };
  });
}
