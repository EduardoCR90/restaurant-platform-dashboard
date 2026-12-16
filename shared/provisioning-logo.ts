import { HttpError, type ContentStore } from './editor-service.ts';
import { validateRestaurantLogo } from './restaurant-logo.ts';

export async function provisionRestaurantLogo(store: ContentStore, encoded: string, name: string) {
  const settings = await store.query<{ _rev: string; logo?: { asset?: { _ref?: string } } } | null>(
    '*[_id=="restaurant-settings" && _type=="settings"][0]{_rev,logo}',
    {},
  );
  if (!settings?._rev) throw new HttpError(409, 'Falta la configuración editorial inicial.');
  if (settings.logo?.asset?._ref) return;
  const png = await validateRestaurantLogo(encoded);
  const asset = await store.upload(png, 'image/png');
  await store.mutate([
    {
      patch: {
        id: 'restaurant-settings',
        ifRevisionID: settings._rev,
        set: {
          logo: {
            _type: 'editorialImage',
            asset: { _type: 'reference', _ref: asset._id },
            alt: name,
          },
        },
      },
    },
  ]);
}
