import { expect, it } from 'vitest';
import {
  closureSettings,
  hoursConflict,
  formattedHours,
  readLegacyHours,
} from '../shared/scheduling';
import { localizableFields } from '../shared/localization';

it('normalizes multi-day split shifts and accepts adjacent periods', () => {
  const structured = readLegacyHours('viernes a domingo', '9:00 - 12:00 / 12:00 – 17:00')!;
  expect(structured.weekdays).toEqual([5, 6, 7]);
  expect(hoursConflict([structured])).toBeUndefined();
  expect(formattedHours([structured])[0]).toMatchObject({
    days: 'Viernes, Sábado, Domingo',
    time: '09:00–12:00 / 12:00–17:00',
  });
});

it('rejects overlaps into Monday and treats equal boundaries explicitly', () => {
  expect(
    hoursConflict([
      { weekdays: [7], periods: [{ start: '22:00', end: '02:00' }] },
      { weekdays: [1], periods: [{ start: '01:59', end: '09:00' }] },
    ]),
  ).toContain('solapan');
  expect(hoursConflict([{ weekdays: [1], periods: [{ start: '09:00', end: '09:00' }] }])).toContain(
    'distinta',
  );
  expect(
    hoursConflict([
      { weekdays: [7], periods: [{ start: '22:00', end: '02:00' }] },
      { weekdays: [1], periods: [{ start: '02:00', end: '09:00' }] },
    ]),
  ).toBeUndefined();
});

it('keeps opaque legacy schedules and only sends closure copy and legacy weekdays for translation', () => {
  const original = { days: 'Según temporada', time: 'Consultar al local' };
  expect(readLegacyHours(original.days, original.time)).toBeUndefined();
  expect(formattedHours([original])).toEqual([original]);
  expect(
    localizableFields(
      {
        hours: [original, { days: 'Martes', time: '09:00–11:00', weekdays: [2] }],
        closures: {
          dates: ['2027-01-01'],
          message: 'Cierre especial',
          timeZone: 'Atlantic/Canary',
        },
      },
      'settings',
    ).map(({ source }) => source),
  ).toEqual(['Según temporada', 'Cierre especial']);
  expect(
    closureSettings.safeParse({ dates: ['2027-02-29'], timeZone: 'Atlantic/Canary' }).success,
  ).toBe(false);
  expect(closureSettings.safeParse({ dates: [], timeZone: 'Invalid/Local' }).success).toBe(false);
});
