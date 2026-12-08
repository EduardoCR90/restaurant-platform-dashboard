// @vitest-environment node
import { test, expect, vi } from 'vitest';
import { initializeEditorialContent } from '../shared/editorial-seed';
import type { ContentStore } from '../shared/editor-service';

function setup(count = 0) {
  let marker: null | { _id: string } = null;
  const mutate = vi.fn<ContentStore['mutate']>(async () => {
    marker = { _id: 'platform-editorial-seed' };
    return { results: [] };
  });
  const store: ContentStore = {
    query: async <T>() => ({ count, marker }) as T,
    mutate,
    upload: async () => {
      throw Error('Use supplied test images');
    },
  };
  const images = vi.fn(async () =>
    Array.from({ length: 3 }, (_, index) => ({
      _type: 'editorialImage' as const,
      asset: { _type: 'reference' as const, _ref: `image-${index}` },
      alt: 'Ejemplo',
    })),
  );
  return { store, mutate, images };
}
test('seeds the actual editorial types with exactly eight dishes and no invented contact data', async () => {
  const { store, mutate, images } = setup();
  expect(await initializeEditorialContent(store, 'Restaurante de ensayo', images)).toBe('created');
  const additions = mutate.mock.calls[0][0]
    .slice(1)
    .map((item) => item.createIfNotExists as Record<string, unknown>);
  const settings = additions.find((doc) => doc._type === 'settings');
  expect(settings).toMatchObject({ isFictional: true, hours: [] });
  expect(settings).not.toHaveProperty('address');
  expect(settings).not.toHaveProperty('phone');
  expect(settings).not.toHaveProperty('email');
  const dishes = additions.filter((doc) => doc._type === 'dish');
  expect(dishes).toHaveLength(8);
  const categories = additions.filter((doc) => doc._type === 'category');
  expect(categories).toHaveLength(4);
  for (const category of categories)
    expect(
      dishes.filter((dish) => (dish.category as { _ref: string })._ref === category._id),
    ).toHaveLength(2);
  expect(dishes.every((dish) => !('allergenCodes' in dish))).toBe(true);
  expect(await initializeEditorialContent(store, 'Otro intento', images)).toBe('already_seeded');
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(images).toHaveBeenCalledTimes(1);
});
test('retains existing content and skips uploads', async () => {
  const { store, mutate, images } = setup(1);
  expect(await initializeEditorialContent(store, 'Restaurante', images)).toBe('existing');
  expect(mutate).not.toHaveBeenCalled();
  expect(images).not.toHaveBeenCalled();
});
