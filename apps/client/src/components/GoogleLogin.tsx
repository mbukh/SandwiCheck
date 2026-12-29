import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { GOOGLE_RESULT, type GoogleLoginDto } from '@sandwicheck/shared';
import googleLogo from '@/assets/images/icons/google.svg';
import { useToast } from '@/context/ToastContext';
import useReturnTo from '@/hooks/use-return-to';
import { api, toResult, trpc } from '@/services/trpc';

/** By `?google=`, for a login that came back without success. */
const MESSAGES = new Map<unknown, string>([
  [GOOGLE_RESULT.cancelled, 'You stopped the login with Google. Nothing has changed.'],
  [GOOGLE_RESULT.failed, 'The login with Google did not work. Please try again.'],
  [
    GOOGLE_RESULT.unconfirmed,
    'This email is not confirmed yet. Open the link in our mail or use "Forgot password?", then Google works too.',
  ],
  [
    GOOGLE_RESULT.invited,
    'Somebody added this email to their family. They can see and change the account. If you know them, open the link in our mail or use "Forgot password?", then Google works too.',
  ],
  [GOOGLE_RESULT.usePassword, 'Google cannot tell us for sure who owns this email. Please use a password instead.'],
]);

interface GoogleLoginProps {
  /** To join the family of an invite. */
  wish: Omit<GoogleLoginDto, 'returnTo'>;
  /** What the person still has to do first, if anything. */
  problem?: string;
}

const GoogleLogin = ({ wish, problem }: GoogleLoginProps): React.JSX.Element | null => {
  const { google } = useSearch({ strict: false });
  const { showError } = useToast();
  const { returnTo } = useReturnTo();
  // Also stays hidden when the server does not know this question yet.
  const { data: isAvailable } = useQuery(trpc.session.canUseGoogle.queryOptions(undefined, { staleTime: Infinity }));

  const goToGoogle = async (): Promise<void> => {
    if (problem) {
      showError(problem);
      return;
    }
    const res = await toResult(api.session.startGoogleLogin.mutate({ ...wish, returnTo: returnTo ?? undefined }));
    if (res.data) {
      globalThis.location.assign(res.data.url);
    } else {
      showError(res.error?.message ?? MESSAGES.get(GOOGLE_RESULT.failed)!);
    }
  };

  const message = MESSAGES.get(google);

  return (
    <>
      {message && (
        <p role="alert" className="text-sm font-bold">
          {message}
        </p>
      )}
      {isAvailable && (
        <button type="button" className="button" onClick={goToGoogle}>
          <img src={googleLogo} alt="" width={20} height={20} />
          Continue with Google
        </button>
      )}
    </>
  );
};

export default GoogleLogin;
