import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import Panel from '@/components/Panel';
import TextField from '@/components/TextField';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useToast } from '@/context/ToastContext';
import * as apiAuth from '@/services/api-auth';
import validateForm from '@/utils/validate-utils';

function ResetPassword(): React.JSX.Element {
  const parameters = useParams({ strict: false });
  const token: string | undefined = parameters?.token;
  const { showToast } = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [isLinkInvalid, setIsLinkInvalid] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();

    // Validate passwords
    const errorMessages = validateForm({ password: newPassword, confirmPassword });
    if (errorMessages.length > 0) {
      showToast(errorMessages[0] ?? '');
      return;
    }

    setLoading(true);
    const res = await apiAuth.resetPassword({ newPassword, resetToken: token ?? '' });
    setLoading(false);
    if (res.success) {
      setSuccess(true);
    } else if (res.error?.status === 401) {
      setIsLinkInvalid(true);
    } else {
      // The link may still be good (offline, too many tries): keep the form so they can try again.
      showToast(res.error?.message || res.message || 'Failed to reset password');
    }
  };

  if (success) {
    return (
      <Panel icon="success" title="Password reset successfully!">
        <p>Your password has been updated. You can now log in with your new password.</p>
        <Link to={ROUTE_PATHS.LOGIN} className="button button-primary">
          Log in
        </Link>
      </Panel>
    );
  }

  if (isLinkInvalid) {
    return (
      <Panel icon="invalid" title="Invalid or expired reset link">
        <p>The reset link you used is invalid or has expired. Reset links are valid for 1 hour.</p>
        <Link to={ROUTE_PATHS.FORGOT_PASSWORD} className="button button-primary">
          Request New Reset Link
        </Link>
      </Panel>
    );
  }

  return (
    <Panel title="Choose a new password">
      <form className="grid gap-4" noValidate onSubmit={handleSubmit}>
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <TextField
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
        <button type="submit" className="button button-primary" disabled={loading}>
          {loading ? 'Resetting...' : 'Reset Password'}
        </button>
      </form>
    </Panel>
  );
}

export default ResetPassword;
