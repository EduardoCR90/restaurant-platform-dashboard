import { z } from 'zod';
import { contactEvents, measurementId, menuEvent } from './analytics.ts';

const event = z.enum(['page_view', 'language_change', menuEvent, ...contactEvents]);
export const trackingInput = z
  .object({
    site: measurementId,
    page: z
      .string()
      .regex(
        /^(inicio|carta|restaurante|reservas|blog|aviso-legal|privacidad|cookies|(?:pagina|articulo)\/[a-f0-9]{16})$/,
      ),
    language: z.enum(['es', 'en', 'de', 'fr', 'it', 'pt']),
    channel: z.enum(['organic', 'social', 'direct', 'referral']),
    client: z.string().regex(/^\d{1,10}\.\d{1,10}$/),
    session: z.int().min(1).max(4_000_000_000),
    device: z.enum(['mobile', 'desktop', 'tablet']),
    events: z.array(event).min(1).max(3),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.events).size === value.events.length &&
      (!value.events.includes(menuEvent) ||
        (value.page === 'carta' && value.events.includes('page_view'))) &&
      (!value.events.includes('language_change') || value.events.includes('page_view')),
  );
export type TrackingInput = z.infer<typeof trackingInput>;

export function measurementPayload(
  input: TrackingInput,
  siteUrl: string,
  countryCode: string | null,
) {
  const site = new URL(siteUrl);
  const base = site.pathname.replace(/\/$/, '');
  const locale = input.language === 'es' ? '' : '/' + input.language;
  return {
    client_id: input.client,
    consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
    non_personalized_ads: true,
    device: { category: input.device },
    ...(/^[A-Z]{2}$/.test(countryCode ?? '') && countryCode !== 'XX'
      ? { user_location: { country_id: countryCode } }
      : {}),
    events: input.events.map((name) => ({
      name,
      params: {
        session_id: input.session,
        engagement_time_msec: 1,
        content_language: input.language,
        content_page: input.page,
        traffic_channel: input.channel,
        page_title: input.page,
        page_location: site.origin + base + locale + '/' + input.page + '/',
      },
    })),
  };
}
