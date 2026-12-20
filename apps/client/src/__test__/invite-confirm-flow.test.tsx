import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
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

const renderConfirmedPage = async (): Promise<HTMLElement> => {
  vi.mocked(apiAuth.confirmEmail).mockResolvedValue({ success: true, message: 'Email confirmed' });
  render(
    <Suspense>
      <ConfirmEmail />
    </Suspense>,
  );
  return screen.findByRole('link', { name: 'Log In' });
};

describe('confirm-email page', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('sends an invited child to the invite login route after confirming', async () => {
    savePendingInvite('invite-xyz');

    const link = await renderConfirmedPage();

    expect(link).toHaveAttribute('href', '/login/parent/invite-xyz');
    expect(screen.getByText(/I agree to be added as a dependent/)).toBeInTheDocument();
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
      signup.result.current.setPassword('secret1');
      signup.result.current.setConfirmPassword('secret1');
    });
    await act(async () => {
      await signup.result.current.signUpHandler(fakeSubmitEvent);
    });
    expect(signUpMock.mock.calls[0]?.[0]).not.toHaveProperty('inviteToken');
    signup.unmount();

    // 2. Confirm the email (new tab, same browser): the Log In link carries the invite.
    const link = await renderConfirmedPage();
    const parentId = link.getAttribute('href')!.replace('/login/parent/', '');
    expect(parentId).toBe('invite-xyz');

    // 3. Log in on that route with consent: the token is redeemed there, then forgotten.
    matchRouteMock.mockImplementation(({ to }: { to: string }) => (to.includes('login') ? { parentId } : false));
    logInMock.mockResolvedValue({ success: true, data: {} });
    const login = renderHook(() => useForm());
    act(() => {
      login.result.current.setEmail('kid@example.com');
      login.result.current.setPassword('secret1');
      login.result.current.setLinkConsent(true);
    });
    await act(async () => {
      await login.result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(logInMock).toHaveBeenCalledWith({
      email: 'kid@example.com',
      password: 'secret1',
      inviteToken: 'invite-xyz',
      acceptInvite: true,
    });
    expect(readPendingInvite()).toBeNull();
  });
});
