import { z } from 'zod';
import { analyticsPeriods, analyticsResponse } from '../../../shared/analytics.ts';
import { HttpError } from '../../../shared/editor-service.ts';
import { authenticate } from '../_shared/auth.ts';
import { handler, limitedJson } from '../_shared/http.ts';
import { publicationAdmin } from '../_shared/publications.ts';
import { restaurantAnalytics } from '../_shared/restaurant-analytics.ts';

const inputSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('report'),
      restaurantId: z.uuid(),
      period: z.literal(analyticsPeriods),
    })
    .strict(),
  z
    .object({
      action: z.literal('configure'),
      restaurantId: z.uuid(),
      timezone: z.string().max(64).optional(),
    })
    .strict(),
]);
Deno.serve(
  handler(async (request) => {
    const { client, user } = await authenticate(request);
    const input = inputSchema.parse(await limitedJson(request));
    const service = restaurantAnalytics(publicationAdmin(), input.restaurantId, user.id);
    if (input.action === 'report')
      return analyticsResponse.parse(await service.report(input.period));
    const role = await client.rpc('is_platform_admin');
    if (role.error || role.data !== true)
      throw new HttpError(403, 'Solo Super Admin puede preparar la integración.');
    if (input.timezone) {
      try {
        new Intl.DateTimeFormat('es-ES', { timeZone: input.timezone });
      } catch {
        throw new HttpError(400, 'La zona horaria no es válida.');
      }
    }
    return analyticsResponse.parse(await service.configure(input.timezone));
  }),
);
