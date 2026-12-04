import { expect, it } from 'vitest';
import { describeDomain } from '../shared/pages-readiness';
it('distingue la activación del dominio de las comprobaciones observadas por el proveedor', () => {
  const host = 'www.restaurant.example';
  const pages = { cname: host };
  const tls = { ...pages, https_certificate: { state: 'approved' } };
  expect(describeDomain(host, false, null, null).phase).toBe('unavailable');
  expect(describeDomain(host, false, {}, null).phase).toBe('configuration');
  expect(describeDomain(host, false, pages, false).phase).toBe('dns');
  expect(describeDomain(host, false, pages, true).phase).toBe('certificate');
  expect(describeDomain(host, false, tls, null).phase).toBe('activation');
  expect(describeDomain(host, true, tls, null).phase).toBe('redirect');
  expect(describeDomain(host, true, { ...tls, https_enforced: true }, null).phase).toBe('verified');
});
