import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { type ConfirmEmailData, ERROR_CODE } from '@sandwicheck/shared';
import Loading from '@/components/Loading';
import Panel, { type PanelIcon } from '@/components/Panel';
import TextField from '@/components/TextField';
import { ROUTE_PATHS } from '@/constants/route-paths';
import usePageTitle from '@/hooks/use-page-title';
import * as apiAuth from '@/services/api-auth';
import type { ApiResult } from '@/types/api';
import { pendingInviteTokenFor, readPendingInvite } from '@/utils/pending-invite';

export const Route = createFileRoute('/confirm-email/$token')({
  component: ConfirmEmail,
});

interface Failure {
  icon: PanelIcon;
  title: string;
  hint?: string;
}

const FAILURES: Record<string, Failure> = {
  [ERROR_CODE.maxResends]: {
    icon: 'warning',
    title: 'Maximum resend limit reached',
    hint: 'Please contact support for assistance.',
  },
  [ERROR_CODE.tokenExpired]: {
    icon: 'expired',
    title: 'Confirmation link expired',
    hint: 'Confirmation links are valid for a limited time. You can request a new confirmation email from the login page.',
  },
  [ERROR_CODE.tokenInvalid]: {
    icon: 'invalid',
    title: 'Invalid confirmation link',
    hint: 'Please check your email for the correct confirmation link, or request a new one from the login page.',
  },
};

const UNKNOWN_FAILURE: Failure = { icon: 'warning', title: 'Confirmation failed' };

function ConfirmEmail(): React.JSX.Element {
  usePageTitle('Confirm your email');
  const { token } = Route.useParams();
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<string | number | null>(null); // ERROR_CODE value (tokenExpired | tokenInvalid | maxResends) | null
  // An invited child who signed up in this browser logs in through the invite route to finish linking.
  const [pendingInvite] = useState(readPendingInvite);
  // Set on success, only when the stored invite was saved for the address just confirmed.
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  // After signup or an email change the account password is re-entered, so a squatter's password can't be activated by the owner.
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const applyConfirmationResult = (res: ApiResult<ConfirmEmailData>, submittedPassword?: string): void => {
    if (res.success) {
      setInviteToken(pendingInviteTokenFor(pendingInvite, res.data?.email));
      setNeedsPassword(false);
      setSuccess(true);
    } else if (res.error?.code === ERROR_CODE.confirmPasswordRequired) {
      setNeedsPassword(true);
      // The first, password-less attempt is expected to land here; only a submitted password is an error.
      setPasswordError(submittedPassword ? res.error.message : null);
    } else {
      const errorMessage = res.error?.message || res.message || 'Failed to confirm email';
      setNeedsPassword(false);
      setError(errorMessage);
      setErrorType(res.error?.code ?? null);
    }
    setLoading(false);
  };

  // The link works once, so ask once per token (StrictMode runs effects twice in development).
  const requestedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (requestedTokenRef.current === token) {
      return;
    }
    requestedTokenRef.current = token;
    // First attempt without a password: accounts without a pending password check confirm right away.
    void apiAuth.confirmEmail(token).then((res) => applyConfirmationResult(res));
    // Run once per token; the password form re-submits explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handlePasswordSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!password) {
      setPasswordError('Enter your account password');
      return;
    }
    setLoading(true);
    void apiAuth.confirmEmail(token, password).then((res) => applyConfirmationResult(res, password));
  };

  const failure = FAILURES[errorType ?? ''] ?? UNKNOWN_FAILURE;

  return (
    <main className="px-5 pt-4 pb-12 md:pt-6 md:pb-16">
      {loading ? (
        <Panel title="Confirming your email...">
          <Loading />
        </Panel>
      ) : needsPassword ? (
        <Panel title="Confirm your email">
          <form className="grid gap-4" noValidate onSubmit={handlePasswordSubmit}>
            <TextField
              label="Enter your account password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? 'confirm-password-error' : undefined}
            />
            {passwordError && (
              <p id="confirm-password-error" role="alert" className="text-sm font-bold">
                {passwordError}
              </p>
            )}
            <button type="submit" className="button button-primary">
              Confirm email
            </button>
          </form>
          <p className="text-sm">
            Didn&apos;t set this account up yourself, or forgot the password?{' '}
            <Link to={ROUTE_PATHS.FORGOT_PASSWORD} className="underline">
              Reset your password
            </Link>{' '}
            to confirm this email and set a new one.
          </p>
        </Panel>
      ) : success ? (
        <Panel icon="success" title="Email Confirmed Successfully!">
          <p>
            Your email has been verified. You can now log in to your account and start creating delicious sandwiches!
          </p>
          {inviteToken ? (
            <>
              <p className="text-sm">
                Joining a family? Tick &quot;I agree to be added as a dependent&quot; when you log in.
              </p>
              <Link to={ROUTE_PATHS.LOGIN_PARENT} params={{ parentId: inviteToken }} className="button button-primary">
                Log In
              </Link>
            </>
          ) : (
            <Link to={ROUTE_PATHS.LOGIN} className="button button-primary">
              Log In
            </Link>
          )}
        </Panel>
      ) : (
        <Panel icon={failure.icon} title={failure.title}>
          <p>{error}</p>
          {failure.hint && <p className="text-sm">{failure.hint}</p>}
          <Link to={ROUTE_PATHS.LOGIN} className="button button-primary">
            Go to log in
          </Link>
        </Panel>
      )}
    </main>
  );
}
