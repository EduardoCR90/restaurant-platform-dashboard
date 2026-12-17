import { expect, it } from 'vitest';
import {
  normalizeWebsiteDomain,
  pagesDnsRecords,
  suggestedSlug,
  validateDomain,
  websiteDomainMode,
} from '../shared/pages-domain';
import { paletteContrast, resolveVisualTheme } from '../shared/visual';
import { suggestPalette } from '../shared/palette-suggestions';
import { directoryRequest } from '../shared/user-directory';
import { adminRequest, modules } from '../shared/access';
import {
  domainInstructions,
  restaurantProvisioningRequest,
} from '../shared/restaurant-provisioning';
import { describeDomain } from '../shared/pages-readiness';

it('suggests a safe domain and generates the real host records', () => {
  expect(suggestedSlug('  Café y Ñame 🥔 ')).toBe('cafe-y-name');
  expect(validateDomain('gastro.codecanario.com')).toBe(false);
  expect(validateDomain('www.codecanario.com')).toBe(false);
  expect(validateDomain('one.nested.codecanario.com')).toBe(false);
  expect(validateDomain('localhost')).toBe(false);
  expect(validateDomain('account.github.io')).toBe(false);
  expect(validateDomain('cafe-y-name.codecanario.com')).toBe(true);
  expect(pagesDnsRecords('www.ejemplo.com', 'actual.github.io')).toEqual([
    { name: 'www.ejemplo.com', type: 'CNAME', value: 'actual.github.io' },
  ]);
  expect(pagesDnsRecords('ejemplo.com', 'actual.github.io')).toHaveLength(8);
});

it('improves failing effective pairs without introducing a different failing pair', () => {
  const theme = { preset: 'elegant' };
  const palette = { background: '#ffffff', text: '#aaaaaa' } as const;
  const before = paletteContrast(resolveVisualTheme({ ...theme, colors: palette }));
  const suggestion = suggestPalette(theme, palette);
  const after = paletteContrast(resolveVisualTheme({ ...theme, colors: suggestion }));
  expect(after.length).toBeLessThan(before.length);
  expect(after.every(({ label }) => before.some((item) => item.label === label))).toBe(true);
  expect(suggestion).not.toEqual(palette);
  expect(palette.text).toBe('#aaaaaa');
});

it('offers only real modules and prevents clients being assigned a new legacy role', () => {
  const restaurant_id = '00000000-0000-4000-8000-000000000001';
  const user_id = '00000000-0000-4000-8000-000000000002';
  expect(modules.map(({ key, included }) => [key, included])).toEqual([
    ['content_management', true],
    ['blog', false],
  ]);
  expect(
    adminRequest.safeParse({
      operation: 'module_activation',
      payload: { restaurant_id, module_key: 'reservations', enabled: true },
    }).success,
  ).toBe(false);
  for (const role of ['restaurant_manager', 'restaurant_staff', 'super_admin'])
    expect(
      directoryRequest.safeParse({
        operation: 'directory_access',
        payload: { restaurant_id, user_id, mode: 'assign', role },
      }).success,
    ).toBe(false);
  expect(
    directoryRequest.safeParse({
      operation: 'directory_access',
      payload: { restaurant_id, user_id, mode: 'assign', role: 'restaurant_owner' },
    }).success,
  ).toBe(true);
});

it('does not request deployment until DNS and enforced HTTPS are both observed', () => {
  const domain = 'www.ejemplo.com';
  const pages = { cname: domain, https_enforced: true, https_certificate: { state: 'approved' } };
  expect(describeDomain(domain, false, pages, true).phase).toBe('ready_to_deploy');
  expect(describeDomain(domain, false, pages, false).phase).toBe('dns');
  expect(describeDomain(domain, false, pages, null).phase).toBe('activation');
  expect(describeDomain(domain, false, { ...pages, https_enforced: false }, true).phase).toBe(
    'redirect',
  );
});

it.each([
  ['example.com', 'apex'],
  ['example.co.uk', 'apex'],
  ['www.example.com', 'subdomain'],
  ['menu.example.com', 'subdomain'],
  ['piloto.codecanario.com', 'subdomain'],
])('classifies %s and recommends its correct DNS records', (host, mode) => {
  expect(websiteDomainMode(host)).toBe(mode);
  const records = pagesDnsRecords(host, 'actual.github.io');
  expect(records.every((record) => record.name === host)).toBe(true);
  if (mode === 'apex') {
    expect(records.map(({ type }) => type)).toEqual([
      'A',
      'A',
      'A',
      'A',
      'AAAA',
      'AAAA',
      'AAAA',
      'AAAA',
    ]);
    expect(records.map(({ value }) => value)).toEqual([
      '185.199.108.153',
      '185.199.109.153',
      '185.199.110.153',
      '185.199.111.153',
      '2606:50c0:8000::153',
      '2606:50c0:8001::153',
      '2606:50c0:8002::153',
      '2606:50c0:8003::153',
    ]);
  } else expect(records).toEqual([{ type: 'CNAME', name: host, value: 'actual.github.io' }]);
});

it('normalizes input and rejects contradictory DNS types in preflight and settings', () => {
  expect(normalizeWebsiteDomain(' Example.COM. ')).toBe('example.com');
  expect(validateDomain('co.uk')).toBe(false);
  for (const [hostname, mode] of [
    ['example.com', 'subdomain'],
    ['menu.example.com', 'apex'],
  ]) {
    expect(
      restaurantProvisioningRequest.safeParse({
        operation: 'preflight',
        payload: { slug: 'prueba', hostname, mode },
      }).success,
    ).toBe(false);
    expect(
      restaurantProvisioningRequest.safeParse({
        operation: 'domain_configure',
        payload: { restaurant_id: '00000000-0000-4000-8000-000000000001', hostname, mode },
      }).success,
    ).toBe(false);
  }
  expect(
    restaurantProvisioningRequest.parse({
      operation: 'preflight',
      payload: { slug: 'prueba', hostname: ' Example.COM. ', mode: 'apex' },
    }),
  ).toMatchObject({ payload: { hostname: 'example.com', mode: 'apex' } });
});

it('corrects inconsistent pending instructions on read while keeping verified records as stored', () => {
  const existing = {
    hostname: 'example.com',
    target: 'actual.github.io',
    mode: 'subdomain',
    records: [{ type: 'CNAME', name: 'example.com', value: 'actual.github.io' }],
  };
  const pending = domainInstructions.parse({ ...existing, status: 'dns_pending' });
  expect(pending.mode).toBe('apex');
  expect(pending.records.map(({ type }) => type)).not.toContain('CNAME');
  expect(domainInstructions.parse({ ...existing, status: 'verified' })).toEqual({
    ...existing,
    status: 'verified',
  });
});
