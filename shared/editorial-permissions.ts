import type { JsonRecord, Kind } from './content.ts';

const record = (value: unknown): JsonRecord =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, canonical(v)]),
  );
}
export function protectedDesign(kind: Kind, value: unknown): unknown {
  const doc = record(value);
  return kind === 'settings' ? canonical({ theme: doc.theme, logo: doc.logo }) : {};
}
export function designChanged(kind: Kind, before: unknown, after: unknown): boolean {
  return (
    JSON.stringify(protectedDesign(kind, before)) !== JSON.stringify(protectedDesign(kind, after))
  );
}
