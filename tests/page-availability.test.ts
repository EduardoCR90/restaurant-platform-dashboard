import { expect, it } from 'vitest';
import {
  availabilityMarker,
  markerChange,
  optionalPageChoices,
  pageAvailabilityRequest,
} from '../shared/page-availability';
import { canWithdraw } from '../shared/editorial-state';
import { analyticsRange } from '../shared/analytics-range';

const id = '00000000-0000-4000-8000-000000000099';
it('protects the required routes across the availability API and previous withdrawal control', () => {
  for (const slug of ['inicio', 'carta', 'aviso-legal', 'privacidad', 'cookies', 'blog']) {
    expect(
      pageAvailabilityRequest.safeParse({
        action: 'set_page_availability',
        restaurantId: id,
        operationId: id,
        revision: null,
        key: 'route:' + slug,
        enabled: false,
      }).success,
    ).toBe(false);
    expect(canWithdraw('page', { slug: { current: slug } })).toBe(false);
  }
  expect(
    optionalPageChoices(
      [{ id: 'menu', slug: 'carta', title: 'Menú', status: 'published' }],
      null,
    ).map((page) => page.key),
  ).not.toContain('page:menu');
});

it('targets the published page identity and preserves other availability on both transitions', () => {
  const pages = [
    { id: 'season', slug: 'temporada', title: 'Temporada', status: 'published' },
    { id: 'pending', slug: 'pendiente', title: 'Pendiente', status: 'hidden' },
  ];
  const marker = availabilityMarker.parse({
    _rev: 'known',
    disabled: ['route:reservas'],
    galleryEnabled: true,
  });
  const hidden = markerChange(marker, 'page:season', false);
  expect(optionalPageChoices(pages, hidden)).toContainEqual({
    key: 'page:season',
    title: 'Temporada',
    published: true,
    enabled: false,
  });
  expect(optionalPageChoices([{ ...pages[0], slug: 'otro' }], hidden)).toContainEqual({
    key: 'page:season',
    title: 'Temporada',
    published: true,
    enabled: false,
  });
  expect(markerChange(hidden, 'page:season', true)).toEqual({
    disabled: ['route:reservas'],
    galleryEnabled: true,
  });
  expect(optionalPageChoices(pages, marker)).toContainEqual({
    key: 'page:pending',
    title: 'Pendiente',
    published: false,
    enabled: false,
  });
});

it('computes the full GA range in the property calendar, independent of days with traffic', () => {
  expect(analyticsRange(90, 'Atlantic/Canary', '2026-12-14T01:00:00Z')).toEqual({
    start: '2026-09-15',
    end: '2026-12-13',
  });
  expect(analyticsRange(7, 'America/New_York', '2026-12-14T01:00:00Z')).toEqual({
    start: '2026-12-06',
    end: '2026-12-12',
  });
});
