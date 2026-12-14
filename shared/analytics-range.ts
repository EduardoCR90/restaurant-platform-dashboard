import type { AnalyticsPeriod } from './analytics.ts';

export function analyticsRange(period: AnalyticsPeriod, timeZone: string, timestamp: string) {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const field = (type: 'year' | 'month' | 'day') =>
    Number(values.find((item) => item.type === type)?.value);
  const day = Date.UTC(field('year'), field('month') - 1, field('day'));
  const dateAgo = (offset: number) => new Date(day - offset * 86400000).toISOString().slice(0, 10);
  return { start: dateAgo(period), end: dateAgo(1) };
}
