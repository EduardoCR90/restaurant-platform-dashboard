import { z } from 'zod';

export const week = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof week)[number];
export const dayNames = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Selecciona una hora válida.');
export const openingPeriod = z.object({ start: clock, end: clock });
export const structuredHours = z.object({
  weekdays: z
    .array(
      z
        .number()
        .int()
        .min(1)
        .max(7)
        .transform((day) => day as Weekday),
    )
    .min(1)
    .max(7)
    .refine((value) => new Set(value).size === value.length, 'Los días no pueden repetirse.'),
  periods: z.array(openingPeriod).min(1).max(6),
});
export const hoursRow = z.object({
  _key: z.string().optional(),
  _type: z.literal('openingHours').optional(),
  days: z.string().min(1),
  time: z.string().min(1),
});
export const hoursGroup = hoursRow
  .partial({ days: true, time: true })
  .extend(structuredHours.shape)
  .or(hoursRow.extend({ weekdays: z.undefined().optional(), periods: z.undefined().optional() }));
export type OpeningHours = z.infer<typeof hoursGroup>;
export type Period = z.infer<typeof openingPeriod>;

export const closureSettings = z.object({
  dates: z
    .array(z.iso.date())
    .max(366)
    .transform((values) => [...new Set(values)].sort()),
  message: z.string().trim().max(280).optional(),
  timeZone: z
    .string()
    .max(80)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('es', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Selecciona un huso horario válido.'),
});
export const defaultClosureMessage = 'Hoy nuestro establecimiento está cerrado';
const weekdaysByName = /lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo/gi;

export function readLegacyHours(days: string, time: string) {
  const clean = days
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '');
  const names = dayNames.map((day) =>
    day
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Mark}/gu, ''),
  );
  const words = clean.match(weekdaysByName) ?? [];
  const indexes = words.map((word) => names.indexOf(word) + 1);
  let weekdayList = indexes;
  if (clean.trim() === 'todos los dias') weekdayList = [...week];
  else if (indexes.length === 2 && /\ba\b|[-–—]/.test(clean)) {
    const [start, end] = indexes;
    weekdayList = [];
    let day = start;
    for (let i = 0; i < 7; i++) {
      weekdayList.push(day);
      if (day === end) break;
      day = (day % 7) + 1;
    }
  } else if (clean.replace(weekdaysByName, '').replace(/\by\b|[ ,/]+/g, '')) return undefined;
  const range = /\b((?:[01]?\d|2[0-3]):[0-5]\d)\s*[-–—]\s*((?:[01]?\d|2[0-3]):[0-5]\d)\b/g;
  if (time.replace(range, '').replace(/\by\b|[ ,/;+]+/g, '')) return undefined;
  const periods = [...time.matchAll(range)].map(([, start, end]) => ({
    start: start.padStart(5, '0'),
    end: end.padStart(5, '0'),
  }));
  const parsed = structuredHours.safeParse({ weekdays: [...new Set(weekdayList)], periods });
  return parsed.data;
}

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

export function hoursConflict(rows: readonly OpeningHours[]) {
  const blocks: { begin: number; end: number; group: number }[] = [];
  const weekLength = 10080;
  for (const [group, row] of rows.entries()) {
    const value =
      row.weekdays && row.periods ? row : readLegacyHours(row.days ?? '', row.time ?? '');
    if (!value?.weekdays || !value.periods) continue;
    for (const day of value.weekdays) {
      for (const period of value.periods) {
        if (!openingPeriod.safeParse(period).success) continue;
        const start = minutes(period.start);
        const end = minutes(period.end);
        if (start === end)
          return `El tramo del grupo ${group + 1} debe tener una hora de cierre distinta.`;
        const begin = (day - 1) * 1440 + start;
        const finish = (day - 1) * 1440 + end + (end < start ? 1440 : 0);
        blocks.push({ begin, end: Math.min(finish, weekLength), group });
        if (finish > weekLength) blocks.push({ begin: 0, end: finish - weekLength, group });
      }
    }
  }
  blocks.sort((a, b) => a.begin - b.begin);
  for (let index = 1; index < blocks.length; index++) {
    const previous = blocks[index - 1],
      current = blocks[index];
    if (previous.end > current.begin)
      return previous.group === current.group
        ? `Hay tramos solapados en el grupo ${current.group + 1}.`
        : `Se solapan los horarios de los grupos ${previous.group + 1} y ${current.group + 1}.`;
  }
  return undefined;
}

export function formattedHours(rows: OpeningHours[]) {
  return rows.map((row) => {
    if (!row.weekdays || !row.periods) return row;
    const weekdays = [...row.weekdays].sort((a, b) => a - b);
    const periods = [...row.periods].sort((a, b) => a.start.localeCompare(b.start));
    return {
      ...row,
      weekdays,
      periods,
      days: weekdays.map((day) => dayNames[day - 1]).join(', '),
      time: periods
        .map(({ start, end }) => `${start}–${end}${end < start ? ' (+1)' : ''}`)
        .join(' / '),
    };
  });
}
