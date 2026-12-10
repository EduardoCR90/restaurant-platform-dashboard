import { StatusBanner, type StatusTone } from './StatusBanner';

export function Feedback({
  error,
  message,
  tone = 'success',
  activity,
}: {
  error?: string;
  message?: string;
  tone?: StatusTone;
  activity?: string;
}) {
  return (
    <>
      {activity ? (
        <StatusBanner tone="progress" title={activity} busy />
      ) : (
        message && <StatusBanner tone={tone} title={message} />
      )}
      {error && <StatusBanner tone="error" title={error} />}
    </>
  );
}
export function Loading() {
  return <StatusBanner tone="progress" title="Cargando tu espacio…" busy />;
}
