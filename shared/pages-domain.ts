import { getDomain } from 'tldts';
import { hostnameSchema } from './platform-contract.ts';

export const platformDomain = 'codecanario.com';
const reserved = new Set([
  'admin',
  'api',
  'app',
  'cdn',
  'dashboard',
  'dns',
  'ftp',
  'gastro',
  'mail',
  'ns1',
  'ns2',
  'smtp',
  'status',
  'support',
  'webmail',
  'www',
]);
export const managedSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function suggestedSlug(name: string) {
  return name
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63)
    .replace(/-$/, '');
}

export function reservedWebsiteDomain(hostname: string) {
  if (hostname === platformDomain) return true;
  if (!hostname.endsWith('.' + platformDomain)) return false;
  const label = hostname.slice(0, -(platformDomain.length + 1));
  return !managedSlug.test(label) || reserved.has(label);
}

export function normalizeWebsiteDomain(value: string) {
  return value.trim().toLowerCase().replace(/\.$/, '');
}

export function websiteDomainMode(hostname: string) {
  if (!hostnameSchema.safeParse(hostname).success) return null;
  const root = getDomain(hostname);
  return root ? (root === hostname ? 'apex' : 'subdomain') : null;
}

export function matchesWebsiteDomainMode(hostname: string, mode?: 'apex' | 'subdomain') {
  const expected = websiteDomainMode(hostname);
  return expected !== null && (mode === undefined || mode === expected);
}

export function validateDomain(hostname: string) {
  return (
    websiteDomainMode(hostname) !== null &&
    !reservedWebsiteDomain(hostname) &&
    hostname !== 'github.io' &&
    !hostname.endsWith('.github.io')
  );
}

export function pagesDnsRecords(hostname: string, target: string) {
  const mode = websiteDomainMode(hostname);
  if (!mode) throw new Error('Introduce un dominio completo disponible.');
  if (mode === 'subdomain') return [{ type: 'CNAME' as const, name: hostname, value: target }];
  return [
    ...[108, 109, 110, 111].map((n) => ({
      type: 'A' as const,
      name: hostname,
      value: `185.199.${n}.153`,
    })),
    ...[0, 1, 2, 3].map((n) => ({
      type: 'AAAA' as const,
      name: hostname,
      value: `2606:50c0:800${n}::153`,
    })),
  ];
}
