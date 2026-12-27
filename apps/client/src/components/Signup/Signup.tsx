import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { MAX_USER_NAME_LENGTH } from '@sandwicheck/shared';
import FamilyConsent from '@/components/FamilyConsent';
import GoogleLogin from '@/components/GoogleLogin';
import Panel from '@/components/Panel';
import ResendConfirmation from '@/components/ResendConfirmation';
import TextField from '@/components/TextField';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useToast } from '@/context/ToastContext';
import useForm from '@/hooks/use-form';
import useResendConfirmation from '@/hooks/use-resend-confirmation';
import useReturnTo from '@/hooks/use-return-to';

const CONSENT_MISSING = 'Please agree to be added as a dependent to continue';

const Signup = (): React.JSX.Element => {
  const { showError } = useToast();
  const confirmation = useResendConfirmation(showError);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tcAgreed, setTcAgreed] = useState(false);
  const { returnTo, returnToSearch } = useReturnTo();
  const {
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    signUpHandler,
    parentId,
    errors,
  } = useForm();

  useEffect(() => {
    for (const error of errors) showError(error);
  }, [errors, showError]);

  const handleSignUp = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    /*
     * The form is noValidate, so the consent checkbox's `required` is inert —
     * enforce the dependent-account consent here.
     */
    if (parentId && !tcAgreed) {
      showError(CONSENT_MISSING);
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await signUpHandler(e, returnTo);
      if (result && result.needsEmailConfirmation) {
        setNeedsEmailConfirmation(true);
        setConfirmationEmail(result.email || email);
        // Reset form fields
        setName('');
        setEmail('');
        setPassword('');
        setConfirmPassword('');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Show email confirmation message if needed
  if (needsEmailConfirmation) {
    return (
      <Panel icon="success" title="Check your email!">
        <p>
          We&apos;ve sent a confirmation email to <strong className="break-words">{confirmationEmail}</strong>. Click
          the link in it to activate your account.
        </p>
        {parentId && (
          <p className="text-sm">
            To join the family that invited you, tick &quot;I agree to be added as a dependent&quot; at your first log
            in.
          </p>
        )}

        {/* In-band recovery if the email never arrives — same resend flow as the login page. */}
        <ResendConfirmation
          email={confirmationEmail}
          question="Didn't get it? Check your spam folder, or resend the confirmation email."
          confirmation={confirmation}
        />

        {parentId ? (
          <Link
            className="text-sm underline"
            to={ROUTE_PATHS.LOGIN_PARENT}
            params={{ parentId }}
            search={returnToSearch}
          >
            Back to log in
          </Link>
        ) : (
          <Link className="text-sm underline" to={ROUTE_PATHS.LOGIN} search={returnToSearch}>
            Back to log in
          </Link>
        )}
      </Panel>
    );
  }

  return (
    <Panel title="Sandwich creativity with SandwiCheck!">
      <p>Create and share your own delicious creations!</p>

      <form className="grid gap-4" noValidate onSubmit={handleSignUp}>
        <TextField
          label="Full name"
          name="name"
          autoComplete="name"
          autoCapitalize="words"
          value={name}
          maxLength={MAX_USER_NAME_LENGTH}
          onChange={(event) => setName(event.target.value)}
        />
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
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <TextField
          label="Confirm password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />

        {parentId && <FamilyConsent checked={tcAgreed} onChange={setTcAgreed} />}

        <button type="submit" className="button button-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account...' : 'Create an account'}
        </button>
      </form>

      <GoogleLogin
        wish={{ inviteToken: parentId, acceptInvite: tcAgreed }}
        problem={parentId && !tcAgreed ? CONSENT_MISSING : undefined}
      />

      <p className="text-sm">
        Already have an account?{' '}
        {parentId ? (
          <Link className="underline" to={ROUTE_PATHS.LOGIN_PARENT} params={{ parentId }} search={returnToSearch}>
            Log in
          </Link>
        ) : (
          <Link className="underline" to={ROUTE_PATHS.LOGIN} search={returnToSearch}>
            Log in
          </Link>
        )}
      </p>
    </Panel>
  );
};

export default Signup;
