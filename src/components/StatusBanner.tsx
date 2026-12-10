import type { ReactNode } from 'react';

const icons = { neutral: '—', progress: '↻', success: '✓', pending: '!', error: '×' };
export type StatusTone = keyof typeof icons;

const formatDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

export function StatusBanner({
  tone,
  title,
  description,
  date,
  busy = false,
  announce = true,
}: {
  tone: StatusTone;
  title: string;
  description?: ReactNode;
  date?: string | null;
  busy?: boolean;
  announce?: boolean;
}) {
  const timestamp = date ? new Date(date) : null;
  return (
    <div
      className="status-banner"
      data-tone={tone}
      role={announce ? (tone === 'error' ? 'alert' : 'status') : undefined}
      aria-atomic={announce ? true : undefined}
    >
      <span
        className="status-banner-icon"
        aria-hidden="true"
        data-icon={busy && tone === 'progress' ? undefined : icons[tone]}
      >
        {busy && tone === 'progress' && <span className="status-banner-spinner" />}
      </span>
      <div>
        <strong>{title}</strong>
        {description && <div className="status-banner-description">{description}</div>}
        {date && timestamp && Number.isFinite(timestamp.getTime()) && (
          <time dateTime={date}>{formatDate.format(timestamp)}</time>
        )}
      </div>
    </div>
  );
}
