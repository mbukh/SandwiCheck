import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { ERROR_CODE } from '@sandwicheck/shared';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import useForm from '@/hooks/use-form';
import * as apiAuth from '@/services/api-auth';
import { readPendingInvite, savePendingInvite } from '@/utils/pending-invite';

const signUpMock = vi.fn();
const logInMock = vi.fn();
const matchRouteMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useMatchRoute: () => matchRouteMock,
  useNavigate: () => vi.fn(),
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ token: 'email-confirm-token' }) }),
  // The router plugin code-splits route components (autoCodeSplitting) into a lazy import.
  lazyRouteComponent: (importer: () => Promise<Record<string, ComponentType>>, exportName = 'default') =>
    lazy(async () => {
      const module = await importer();
      return { default: module[exportName]! };
    }),
  Link: ({ to, params, children }: { to: string; params?: { parentId: string }; children: ReactNode }) => (
    <a href={params ? to.replace('$parentId', params.parentId) : to}>{children}</a>
  ),
}));

vi.mock('@/context/AuthGlobalContext', () => ({
  useAuthGlobalContext: () => ({ logIn: logInMock, signUp: signUpMock, currentUser: {} }),
}));

vi.mock('@/context/ModalContext', () => ({
  useModalContext: () => ({ closeActiveModal: () => false }),
}));

vi.mock('@/services/api-auth', () => ({ confirmEmail: vi.fn() }));

const { Route } = await import('@/routes/confirm-email.$token');
const ConfirmEmail = Route.options.component!;

const fakeSubmitEvent = { preventDefault: () => {} } as React.FormEvent;

const PASSWORD_REQUIRED = {
  success: false,
  error: { status: 401, message: 'Enter your account password', code: ERROR_CODE.confirmPasswordRequired },
};

const renderConfirmPage = (): void => {
  render(
    <Suspense>
      <ConfirmEmail />
    </Suspense>,
  );
};

const renderConfirmedPage = async (): Promise<HTMLElement> => {
  vi.mocked(apiAuth.confirmEmail).mockResolvedValue({
    success: true,
    message: 'Email confirmed',
    data: { email: 'kid@example.com' },
  });
  renderConfirmPage();
  return screen.findByRole('link', { name: 'Log In' });
};

const submitSignupPassword = async (password: string): Promise<void> => {
  const input = await screen.findByLabelText('Enter your account password');
  fireEvent.change(input, { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm email' }));
};

describe('confirm-email page', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('sends an invited child to the invite login route after confirming', async () => {
    savePendingInvite('invite-xyz', 'kid@example.com');

    const link = await renderConfirmedPage();

    expect(link).toHaveAttribute('href', '/login/parent/invite-xyz');
    expect(screen.getByText(/I agree to be added as a dependent/)).toBeInTheDocument();
  });

  it('ignores an invite saved in this browser for a different account', async () => {
    // Someone else signed up through an invite on this browser; this confirmation is for kid@example.com.
    savePendingInvite('invite-xyz', 'sibling@example.com');

    const link = await renderConfirmedPage();

    expect(link).toHaveAttribute('href', '/login');
    expect(screen.queryByText(/I agree to be added as a dependent/)).not.toBeInTheDocument();
    // The other account's invite stays for its own confirmation.
    expect(readPendingInvite()?.token).toBe('invite-xyz');
  });

  it('sends everyone else to the plain login route', async () => {
    const link = await renderConfirmedPage();

    expect(link).toHaveAttribute('href', '/login');
    expect(screen.queryByText(/I agree to be added as a dependent/)).not.toBeInTheDocument();
  });
});

describe('invite token survives signup → confirm email → login', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('links the invited child at the first consented login, never at signup', async () => {
    // 1. Signup through the invite link.
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('signup') ? { parentId: 'invite-xyz' } : false,
    );
    signUpMock.mockResolvedValue({ success: true, data: { requiresEmailConfirmation: true } });
    const signup = renderHook(() => useForm());
    act(() => {
      signup.result.current.setName('Kid Name');
      signup.result.current.setEmail('kid@example.com');
      signup.result.current.setPassword('secret-one');
      signup.result.current.setConfirmPassword('secret-one');
    });
    await act(async () => {
      await signup.result.current.signUpHandler(fakeSubmitEvent);
    });
    expect(signUpMock.mock.calls[0]?.[0]).not.toHaveProperty('inviteToken');
    signup.unmount();

    // 2. Confirm the email (new tab, same browser) with the account password: the Log In link carries the invite.
    vi.mocked(apiAuth.confirmEmail)
      .mockResolvedValueOnce(PASSWORD_REQUIRED)
      .mockResolvedValueOnce({ success: true, message: 'Email confirmed', data: { email: 'kid@example.com' } });
    renderConfirmPage();
    await submitSignupPassword('secret-one');
    const link = await screen.findByRole('link', { name: 'Log In' });
    const parentId = link.getAttribute('href')!.replace('/login/parent/', '');
    expect(parentId).toBe('invite-xyz');

    // 3. Log in on that route with consent: the token is redeemed there, then forgotten.
    matchRouteMock.mockImplementation(({ to }: { to: string }) => (to.includes('login') ? { parentId } : false));
    logInMock.mockResolvedValue({ success: true, data: {} });
    const login = renderHook(() => useForm());
    act(() => {
      login.result.current.setEmail('kid@example.com');
      login.result.current.setPassword('secret-one');
      login.result.current.setLinkConsent(true);
    });
    await act(async () => {
      await login.result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(logInMock).toHaveBeenCalledWith({
      email: 'kid@example.com',
      password: 'secret-one',
      inviteToken: 'invite-xyz',
      acceptInvite: true,
    });
    expect(readPendingInvite()).toBeNull();
  });
});

describe('confirm-email page: account password step', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('asks a signup account for its password and confirms once it matches', async () => {
    vi.mocked(apiAuth.confirmEmail)
      .mockResolvedValueOnce(PASSWORD_REQUIRED)
      .mockResolvedValueOnce({ success: true, message: 'Email confirmed', data: { email: 'kid@example.com' } });
    renderConfirmPage();

    // The first, password-less attempt shows the form without an error.
    await screen.findByLabelText('Enter your account password');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await submitSignupPassword('secret-one');

    expect(await screen.findByText('Email Confirmed Successfully!')).toBeInTheDocument();
    expect(apiAuth.confirmEmail).toHaveBeenNthCalledWith(1, 'email-confirm-token');
    expect(apiAuth.confirmEmail).toHaveBeenNthCalledWith(2, 'email-confirm-token', 'secret-one');
  });

  it('keeps the account unconfirmed on a wrong password and points to password reset', async () => {
    vi.mocked(apiAuth.confirmEmail)
      .mockResolvedValueOnce(PASSWORD_REQUIRED)
      .mockResolvedValueOnce({
        ...PASSWORD_REQUIRED,
        error: { ...PASSWORD_REQUIRED.error, message: 'That password does not match this account' },
      });
    renderConfirmPage();

    await submitSignupPassword('wrong-password');

    expect(await screen.findByRole('alert')).toHaveTextContent('That password does not match');
    expect(screen.queryByText('Email Confirmed Successfully!')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reset your password' })).toHaveAttribute('href', '/forgot-password');
  });

  it('does not call the server when the password field is empty', async () => {
    vi.mocked(apiAuth.confirmEmail).mockResolvedValueOnce(PASSWORD_REQUIRED);
    renderConfirmPage();

    await submitSignupPassword('');

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your account password');
    expect(apiAuth.confirmEmail).toHaveBeenCalledTimes(1);
  });
});
