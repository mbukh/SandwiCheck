import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import Panel from '@/components/Panel';
import TextField from '@/components/TextField';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useToast } from '@/context/ToastContext';
import useReturnTo from '@/hooks/use-return-to';
import * as apiAuth from '@/services/api-auth';
import validateForm from '@/utils/validate-utils';

function ForgotPassword(): React.JSX.Element {
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const { returnToSearch } = useReturnTo();

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();

    // Validate email
    const errorMessages = validateForm({ email });
    if (errorMessages.length > 0) {
      showToast(errorMessages[0] ?? '');
      return;
    }

    setLoading(true);
    const res = await apiAuth.forgotPassword({ email });
    setLoading(false);
    if (res.success) {
      setSuccess(true);
    } else {
      showToast(res.error?.message || res.message || 'Failed to send reset email');
    }
  };

  if (success) {
    return (
      <Panel icon="success" title="Reset email sent">
        <p>
          If an account exists with this email, a password reset link has been sent. Please check your inbox and spam
          folder.
        </p>
        <p className="text-sm">The reset link will expire in 1 hour.</p>
        <Link to={ROUTE_PATHS.LOGIN} search={returnToSearch} className="button button-primary">
          Back to log in
        </Link>
      </Panel>
    );
  }

  return (
    <Panel title="Reset your password">
      <p>Enter your email address and we&apos;ll send you a link to reset your password.</p>

      <form className="grid gap-4" noValidate onSubmit={handleSubmit}>
        <TextField
          label="E-mail address"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="button button-primary" disabled={loading}>
          {loading ? 'Sending...' : 'Send reset email'}
        </button>
      </form>

      <p className="text-sm">
        Remember your password?{' '}
        <Link className="underline" to={ROUTE_PATHS.LOGIN} search={returnToSearch}>
          Log in
        </Link>
      </p>
    </Panel>
  );
}

export default ForgotPassword;
