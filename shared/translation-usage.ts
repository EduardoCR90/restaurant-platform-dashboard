import { z } from 'zod';

export const azureFreeCharacterQuota = 2_000_000;
const characterCount = z.int().nonnegative();
const limit = z
  .int()
  .min(1)
  .max(azureFreeCharacterQuota - 1);

export function translationMonthlyLimit(configured: string | undefined) {
  return limit.safeParse(Number(configured ?? '1800000'));
}

export const translationUsageTotals = z.object({
  month: z.iso.date(),
  restaurantCharacters: characterCount,
  languages: z.array(
    z.object({ language: z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), characters: characterCount }),
  ),
  platformCharacters: characterCount,
});

export const translationUsageSummary = translationUsageTotals.extend({
  azureQuota: z.literal(azureFreeCharacterQuota),
  preventiveLimit: limit,
});
