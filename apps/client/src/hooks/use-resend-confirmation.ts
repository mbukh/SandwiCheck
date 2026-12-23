import { useCallback, useEffect, useState } from 'react';
import { ERROR_CODE } from '@sandwicheck/shared';
import * as apiAuth from '@/services/api-auth';

const MAX_RESENDS_MESSAGE =
  'Maximum number of confirmation email resends reached. Please contact support for assistance.';

export interface UseResendConfirmationResult {
  /** Resend the confirmation email for `email`; drives the state below. */
  resend: (email: string) => Promise<void>;
  /** True while a resend request is in flight (disable the button). */
  resending: boolean;
  /** Remaining cooldown in ms (from a 429), counted down to null; show a "wait N" message + disable. */
  cooldownRemainingMs: number | null;
  /** True after a resend succeeded; show the inline confirmation instead of the button. */
  emailSentSuccessfully: boolean;
  /** True once the server reports the resend cap (403 MAX_RESENDS); stop offering the button. */
  maxResendsReached: boolean;
  /** Clear the success/cap display state so the affordance can be offered again. */
  reset: () => void;
}

/**
 * Shared "resend confirmation email" behaviour for the Login page and the signup-pending screen.
 *
 * Encapsulates the resend request and its three response signals — success, the 429 cooldown
 * countdown (with timer + cleanup), and the 403 resend cap — so both call sites stay in lockstep
 * instead of duplicating this security-relevant handling. The caller owns when the affordance is
 * shown and passes `showToast`.
 */
const useResendConfirmation = (showToast: (message: string) => void): UseResendConfirmationResult => {
  const [resending, setResending] = useState(false);
  const [cooldownRemainingMs, setCooldownRemainingMs] = useState<number | null>(null);
  const [emailSentSuccessfully, setEmailSentSuccessfully] = useState(false);
  const [maxResendsReached, setMaxResendsReached] = useState(false);

  // Tick the cooldown down to null.
  useEffect(() => {
    if (cooldownRemainingMs === null) {
      return;
    }
    const timer = setTimeout(
      () => setCooldownRemainingMs(cooldownRemainingMs > 1000 ? cooldownRemainingMs - 1000 : null),
      1000,
    );
    return () => clearTimeout(timer);
  }, [cooldownRemainingMs]);

  const reset = useCallback(() => {
    setEmailSentSuccessfully(false);
    setMaxResendsReached(false);
  }, []);

  const resend = useCallback(
    async (email: string): Promise<void> => {
      if (!email) {
        showToast('Please enter your email address first');
        return;
      }

      setResending(true);
      setEmailSentSuccessfully(false);
      setCooldownRemainingMs(null); // Reset cooldown
      const res = await apiAuth.resendConfirmation(email);
      setResending(false);

      if (res.success) {
        // Shown inline by the caller, so no toast.
        setEmailSentSuccessfully(true);
      } else if (res.error?.code === ERROR_CODE.maxResends) {
        setMaxResendsReached(true);
        showToast(MAX_RESENDS_MESSAGE);
      } else {
        // A 429 also says how long to wait.
        setCooldownRemainingMs(res.error?.cooldownRemainingMs || null);
        showToast(res.error?.message || res.message || 'Failed to send confirmation email');
      }
    },
    [showToast],
  );

  return { resend, resending, cooldownRemainingMs, emailSentSuccessfully, maxResendsReached, reset };
};

export default useResendConfirmation;
