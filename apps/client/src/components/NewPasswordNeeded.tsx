import { useState } from 'react';
import { useToast } from '@/context/ToastContext';
import * as apiAuth from '@/services/api-auth';

/** Shown after a login with an old password, which has to be replaced through the mail link. */
const NewPasswordNeeded = ({ email }: { email: string }): React.JSX.Element => {
  const { showError } = useToast();
  const [status, setStatus] = useState<'asking' | 'sending' | 'sent'>('asking');

  const sendLink = async (): Promise<void> => {
    setStatus('sending');
    const res = await apiAuth.forgotPassword({ email });
    setStatus(res.success ? 'sent' : 'asking');
    if (!res.success) {
      showError(res.error?.message || 'Failed to send the email');
    }
  };

  return (
    <div className="grid gap-2" role="status">
      {status === 'sent' ? (
        <p className="text-sm font-bold">The link is on its way. Please check your inbox and spam folder.</p>
      ) : (
        <>
          <p className="text-sm">We made passwords safer, so you need to choose a new one. We email you a link.</p>
          <button type="button" className="button" onClick={sendLink} disabled={status === 'sending'}>
            {status === 'sending' ? 'Sending...' : 'Email me the link'}
          </button>
        </>
      )}
    </div>
  );
};

export default NewPasswordNeeded;
