import { formatDuration } from '@sandwicheck/shared';
import type { UseResendConfirmationResult } from '@/hooks/use-resend-confirmation';

interface ResendConfirmationProps {
  email: string;
  question: string;
  confirmation: UseResendConfirmationResult;
}

const ResendConfirmation = ({ email, question, confirmation }: ResendConfirmationProps): React.JSX.Element => {
  const { resend, resending, cooldownRemainingMs, emailSentSuccessfully, maxResendsReached } = confirmation;

  if (emailSentSuccessfully) {
    return <p className="text-sm font-bold">A new confirmation email is on its way — please check your inbox.</p>;
  }

  if (maxResendsReached) {
    return (
      <p className="text-sm font-bold">You&apos;ve reached the resend limit. Please contact support for assistance.</p>
    );
  }

  return (
    <div className="grid gap-2">
      <p className="text-sm">
        {cooldownRemainingMs
          ? `Please wait ${formatDuration(cooldownRemainingMs)} before requesting another confirmation email.`
          : question}
      </p>
      <button
        type="button"
        className="button"
        onClick={() => resend(email)}
        disabled={resending || Boolean(cooldownRemainingMs)}
      >
        {resending ? 'Sending...' : 'Resend confirmation email'}
      </button>
    </div>
  );
};

export default ResendConfirmation;
