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

export function validateDomain(hostname: string) {
  return (
    hostnameSchema.safeParse(hostname).success &&
    !reservedWebsiteDomain(hostname) &&
    hostname !== 'github.io' &&
    !hostname.endsWith('.github.io')
  );
}

export function pagesDnsRecords(hostname: string, mode: 'apex' | 'subdomain', target: string) {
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
