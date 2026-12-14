import { protectedPageSlugs } from './page-availability.ts';
export function isWithdrawn(kind: string, document?: Record<string, unknown>): boolean {
  return (
    !!document &&
    (kind === 'page'
      ? document.status === 'hidden'
      : ['dish', 'category', 'post'].includes(kind) && document.visible === false)
  );
}
export function canWithdraw(kind: string, document: Record<string, unknown>): boolean {
  return (
    ['page', 'dish', 'category', 'post'].includes(kind) &&
    !(
      kind === 'page' &&
      protectedPageSlugs.has(String((document.slug as { current?: string } | undefined)?.current))
    )
  );
}
export function editorialState(item: { published: boolean; draft: boolean; withdrawn?: boolean }) {
  if (item.withdrawn) return 'withdrawn';
  if (item.draft) return item.published ? 'pending' : 'draft';
  return 'published';
}
export const editorialLabels = {
  published: 'Publicado',
  draft: 'Borrador',
  pending: 'Cambios pendientes de publicar',
  withdrawn: 'Retirado de publicación',
} as const;
