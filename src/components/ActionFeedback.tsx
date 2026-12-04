export function ActionFeedback({
  activity,
  error,
  message,
}: {
  activity: string;
  error: string;
  message: string;
}) {
  return (
    <div className="action-feedback">
      <p role="status" aria-live="polite">
        {activity || message}
      </p>
      {error && (
        <p role="alert" className="editorial-field-error">
          {error}
        </p>
      )}
    </div>
  );
}
