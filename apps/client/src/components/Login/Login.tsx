import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import FamilyConsent from '@/components/FamilyConsent';
import GoogleLogin from '@/components/GoogleLogin';
import NewPasswordNeeded from '@/components/NewPasswordNeeded';
import Panel from '@/components/Panel';
import ResendConfirmation from '@/components/ResendConfirmation';
import TextField from '@/components/TextField';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useToast } from '@/context/ToastContext';
import useForm from '@/hooks/use-form';
import useResendConfirmation from '@/hooks/use-resend-confirmation';
import useReturnTo from '@/hooks/use-return-to';
import { readSandwichFromCache } from '@/services/api-sandwiches';
import { isSafeReturnTo } from '@/utils/auth-utils';

const Login = (): React.JSX.Element => {
  const { showError } = useToast();
  const navigate = useNavigate();
  const { returnTo, returnToSearch } = useReturnTo();
  const {
    email,
    setEmail,
    password,
    setPassword,
    LoginHandler,
    parentId,
    linkConsent,
    setLinkConsent,
    errors,
    loginNeedsEmailConfirmation,
    loginNeedsNewPassword,
  } = useForm();
  const { currentUser, isCurrentUserReady } = useAuthGlobalContext();

  const [showResendConfirmation, setShowResendConfirmation] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const confirmation = useResendConfirmation(showError);

  // Redirect authenticated users away from login page
  useEffect(() => {
    if (isCurrentUserReady && currentUser && Object.keys(currentUser).length > 0) {
      // User is authenticated, redirect them
      let destination: string;
      if (isSafeReturnTo(returnTo)) {
        destination = returnTo;
      } else {
        const unExpiredSavedSandwich = readSandwichFromCache();
        destination = unExpiredSavedSandwich ? ROUTE_PATHS.CREATE : ROUTE_PATHS.MENU;
      }
      navigate({ to: destination, replace: true });
    }
  }, [currentUser, isCurrentUserReady, navigate, returnTo]);

  // Surface each error as a toast (a genuine side effect).
  useEffect(() => {
    for (const error of errors) {
      showError(error);
    }
  }, [errors, showError]);

  /*
   * Show the resend-confirmation UI when a login was rejected for an unconfirmed email. Keyed on the
   * structured flag from use-form (EMAIL_NOT_CONFIRMED), not on error-message prose.
   */
  const [previousNeedsConfirmation, setPreviousNeedsConfirmation] = useState(loginNeedsEmailConfirmation);
  if (loginNeedsEmailConfirmation !== previousNeedsConfirmation) {
    setPreviousNeedsConfirmation(loginNeedsEmailConfirmation);
    setShowResendConfirmation(loginNeedsEmailConfirmation);
    if (loginNeedsEmailConfirmation) {
      confirmation.reset();
    }
  }

  const submitLogin = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setIsLoggingIn(true);
    try {
      await LoginHandler(event, returnTo);
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <Panel title="Sandwich creativity with SandwiCheck!">
      <p>Create and share your own delicious creations!</p>

      <form className="grid gap-4" noValidate onSubmit={submitLogin}>
        <TextField
          label="E-mail address"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Link to={ROUTE_PATHS.FORGOT_PASSWORD} search={returnToSearch} className="justify-self-end text-sm underline">
          Forgot password?
        </Link>

        {parentId && <FamilyConsent checked={linkConsent} onChange={setLinkConsent} />}

        {showResendConfirmation && (
          <ResendConfirmation
            email={email}
            question="Need to resend the confirmation email?"
            confirmation={confirmation}
          />
        )}

        {loginNeedsNewPassword && <NewPasswordNeeded key={email} email={email} />}

        <button type="submit" className="button button-primary" disabled={isLoggingIn}>
          {isLoggingIn ? 'Logging in...' : 'Log in'}
        </button>
      </form>

      <GoogleLogin wish={{ inviteToken: parentId, acceptInvite: linkConsent }} />

      <p className="text-sm">
        Don&apos;t have an account?{' '}
        {parentId ? (
          <Link className="underline" to={ROUTE_PATHS.SIGNUP_PARENT} params={{ parentId }} search={returnToSearch}>
            Sign up
          </Link>
        ) : (
          <Link className="underline" to={ROUTE_PATHS.SIGNUP} search={returnToSearch}>
            Sign up
          </Link>
        )}
      </p>
    </Panel>
  );
};

export default Login;
