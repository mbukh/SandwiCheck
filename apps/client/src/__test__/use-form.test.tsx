import { ERROR_CODE } from '@sandwicheck/shared';
import { act, renderHook } from '@testing-library/react';
import useForm from '@/hooks/use-form';
import { readPendingInvite, savePendingInvite } from '@/utils/pending-invite';

const signUpMock = vi.fn();
const logInMock = vi.fn();
const matchRouteMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useMatchRoute: () => matchRouteMock,
  useNavigate: () => vi.fn(),
}));

vi.mock('@/context/AuthGlobalContext', () => ({
  useAuthGlobalContext: () => ({ logIn: logInMock, signUp: signUpMock, currentUser: {} }),
}));

vi.mock('@/context/ModalContext', () => ({
  useModalContext: () => ({ closeActiveModal: () => false }),
}));

const fakeSubmitEvent = { preventDefault: () => {} } as React.FormEvent;

const fillValidFields = (result: { current: ReturnType<typeof useForm> }): void => {
  act(() => {
    result.current.setName('Kid Name');
    result.current.setEmail('kid@example.com');
    result.current.setPassword('secret-one');
    result.current.setConfirmPassword('secret-one');
  });
};

describe('useForm signUpHandler', () => {
  beforeEach(() => {
    signUpMock.mockReset();
    // The server signals a pending account via data.requiresEmailConfirmation, not message prose.
    signUpMock.mockResolvedValue({
      success: true,
      message: 'Please check your email to confirm your account',
      data: { requiresEmailConfirmation: true },
    });
    matchRouteMock.mockReset();
    localStorage.clear();
  });

  it('signs up as "child" through an invite link without sending the token, and keeps it for login', async () => {
    // Simulate being on /signup/parent/$parentId
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('signup') ? { parentId: 'invite-token-123' } : false,
    );

    const { result } = renderHook(() => useForm());
    fillValidFields(result);

    await act(async () => {
      await result.current.signUpHandler(fakeSubmitEvent);
    });

    expect(signUpMock).toHaveBeenCalledWith({
      name: 'Kid Name',
      email: 'kid@example.com',
      password: 'secret-one',
      role: 'child',
    });
    expect(readPendingInvite()).toEqual(
      expect.objectContaining({ token: 'invite-token-123', email: 'kid@example.com' }),
    );
    expect(result.current.errors).toEqual([]);
  });

  it('does not keep the invite token when signup fails', async () => {
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('signup') ? { parentId: 'invite-token-123' } : false,
    );
    signUpMock.mockResolvedValue({ success: false, error: { status: 400, message: 'Email is invalid' } });

    const { result } = renderHook(() => useForm());
    fillValidFields(result);

    await act(async () => {
      await result.current.signUpHandler(fakeSubmitEvent);
    });

    expect(readPendingInvite()).toBeNull();
  });

  it('rejects a regular signup client-side when no role is selected', async () => {
    matchRouteMock.mockReturnValue(false);

    const { result } = renderHook(() => useForm());
    fillValidFields(result);

    await act(async () => {
      await result.current.signUpHandler(fakeSubmitEvent);
    });

    expect(signUpMock).not.toHaveBeenCalled();
    expect(result.current.errors).toContain('Please select a valid role: either parent or child');
  });

  it('sends the selected role on a regular signup', async () => {
    matchRouteMock.mockReturnValue(false);

    const { result } = renderHook(() => useForm());
    fillValidFields(result);
    act(() => {
      result.current.setRole('parent');
    });

    await act(async () => {
      await result.current.signUpHandler(fakeSubmitEvent);
    });

    expect(signUpMock).toHaveBeenCalledWith({
      name: 'Kid Name',
      email: 'kid@example.com',
      password: 'secret-one',
      role: 'parent',
    });
    expect(readPendingInvite()).toBeNull();
  });
});

describe('useForm LoginHandler', () => {
  beforeEach(() => {
    logInMock.mockReset();
    matchRouteMock.mockReset();
    matchRouteMock.mockReturnValue(false);
    localStorage.clear();
  });

  const fillLogin = (result: { current: ReturnType<typeof useForm> }): void => {
    act(() => {
      result.current.setEmail('user@example.com');
      result.current.setPassword('secret-one');
    });
  };

  it('flags email-not-confirmed when login is rejected with EMAIL_NOT_CONFIRMED', async () => {
    logInMock.mockResolvedValue({
      success: false,
      error: {
        status: 401,
        message: 'Please confirm your email before logging in',
        code: ERROR_CODE.emailNotConfirmed,
      },
    });

    const { result } = renderHook(() => useForm());
    fillLogin(result);

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(result.current.loginNeedsEmailConfirmation).toBe(true);
    expect(result.current.errors).toEqual(['Please confirm your email before logging in']);
  });

  it('says the email or password is wrong (flag stays false) for a code-less 401', async () => {
    logInMock.mockResolvedValue({ success: false, error: { status: 401, message: 'Invalid credentials' } });

    const { result } = renderHook(() => useForm());
    fillLogin(result);

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(result.current.loginNeedsEmailConfirmation).toBe(false);
    expect(result.current.errors).toEqual(['Wrong email or password']);
  });

  it('passes on the reason when the login failed for something else', async () => {
    const message = 'Too many login attempts, please try again later';
    logInMock.mockResolvedValue({ success: false, error: { status: 429, message } });

    const { result } = renderHook(() => useForm());
    fillLogin(result);

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(result.current.errors).toEqual([message]);
  });

  it('omits the invite token on login when the user has not consented', async () => {
    // Simulate landing on /login/parent/$parentId (a parent invite link).
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('login') ? { parentId: 'parent-invite-1' } : false,
    );
    logInMock.mockResolvedValue({ success: false, error: { status: 401, message: 'Invalid credentials' } });

    const { result } = renderHook(() => useForm());
    fillLogin(result);
    // We really are on an invite route — so omitting the token below is a deliberate gate, not a no-op.
    expect(result.current.parentId).toBe('parent-invite-1');

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(logInMock).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret-one',
      inviteToken: undefined,
      acceptInvite: undefined,
    });
  });

  it('redeems the invite token on login only after explicit consent', async () => {
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('login') ? { parentId: 'parent-invite-1' } : false,
    );
    logInMock.mockResolvedValue({ success: false, error: { status: 401, message: 'Invalid credentials' } });

    const { result } = renderHook(() => useForm());
    fillLogin(result);
    act(() => {
      result.current.setLinkConsent(true);
    });

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(logInMock).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret-one',
      inviteToken: 'parent-invite-1',
      acceptInvite: true,
    });
  });

  it('clears the kept invite token after a successful consented login', async () => {
    savePendingInvite('parent-invite-1', 'kid@example.com');
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('login') ? { parentId: 'parent-invite-1' } : false,
    );
    logInMock.mockResolvedValue({ success: true, data: {} });

    const { result } = renderHook(() => useForm());
    fillLogin(result);
    act(() => {
      result.current.setLinkConsent(true);
    });

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(readPendingInvite()).toBeNull();
  });

  it('keeps the invite token when the login on the invite route was not consented', async () => {
    savePendingInvite('parent-invite-1', 'kid@example.com');
    matchRouteMock.mockImplementation(({ to }: { to: string }) =>
      to.includes('login') ? { parentId: 'parent-invite-1' } : false,
    );
    logInMock.mockResolvedValue({ success: true, data: {} });

    const { result } = renderHook(() => useForm());
    fillLogin(result);

    await act(async () => {
      await result.current.LoginHandler(fakeSubmitEvent);
    });

    expect(readPendingInvite()?.token).toBe('parent-invite-1');
  });
});
