import { Feedback } from './Feedback';

export function ActionFeedback({
  activity,
  error,
  message,
  draft = false,
}: {
  activity: string;
  error: string;
  message: string;
  draft?: boolean;
}) {
  return (
    <Feedback
      activity={activity}
      error={error}
      message={message}
      tone={draft ? 'neutral' : 'success'}
    />
  );
}
