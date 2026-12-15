import { z } from 'zod';

export const analyticsPeriods = [7, 30, 90] as const;
export type AnalyticsPeriod = (typeof analyticsPeriods)[number];
export const contactEvents = [
  'click_whatsapp',
  'click_phone',
  'click_directions',
  'click_email',
] as const;
export const menuEvent = 'view_menu';
export const measurementId = z.string().regex(/^G-[A-Z0-9]{6,20}$/);
const metric = z.int().nonnegative();
const totals = z.object({ visitors: metric, visits: metric, views: metric, contacts: metric });
const distribution = z.array(z.object({ label: z.string().max(120), count: metric }));
export const analyticsReport = z.object({
  current: totals,
  previous: totals,
  series: z.array(
    z.object({ date: z.string().regex(/^\d{8}$/), visitors: metric, visits: metric }),
  ),
  countries: distribution,
  devices: distribution,
  channels: distribution,
  pages: distribution,
  languages: distribution,
  contacts: distribution,
  menuViews: metric,
});
export const analyticsResponse = z.object({
  state: z.enum([
    'pending',
    'preparing',
    'deploying',
    'collecting',
    'empty',
    'available',
    'temporary_error',
    'review',
    'suspended',
  ]),
  setup: z.enum(['legal', 'measurement_protocol']).optional(),
  report: analyticsReport.nullable().optional(),
  updatedAt: z.string().nullable().optional(),
  range: z.object({ start: z.iso.date(), end: z.iso.date() }).optional(),
  stale: z.boolean().optional(),
});
export type AnalyticsResponse = z.infer<typeof analyticsResponse>;
