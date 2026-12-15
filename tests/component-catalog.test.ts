import { describe, expect, it } from 'vitest';
import { blockNames, blockSchema } from '../shared/content';
import { componentCatalog, componentFields } from '../src/features/content/componentCatalog';

describe('the global guide follows the page editor and publication contract', () => {
  it.each(blockNames)(
    'documents the mandatory fields and allowed local variants for %s',
    (type) => {
      const schema = blockSchema.options.find((option) => option.shape._type.value === type)!;
      const fields = componentFields(type);
      const cases = Object.entries(schema.shape).filter(
        ([key, field]) => key !== '_key' && key !== '_type' && !field.safeParse(undefined).success,
      );
      expect(
        fields
          .filter((field) => field.required)
          .map((field) => field.name)
          .sort(),
      ).toEqual(cases.map(([key]) => key).sort());
      for (const variant of componentCatalog[type].variantOptions) {
        expect(schema.shape.variant.safeParse(variant).success).toBe(true);
      }
      const variant = fields.find((field) => field.name === 'variant');
      expect(variant?.options ?? []).toEqual(componentCatalog[type].variantOptions);
      if (variant) expect(variant.allowInherit).toBe(true);
    },
  );
});
