import { act, renderHook } from '@testing-library/react';
import useUser, { type UseUserResult } from '@/hooks/use-user';
import { queryClient, trpc } from '@/services/trpc';

const getSessionMock = vi.fn();
const signupMock = vi.fn();

vi.mock('@/services/api-auth', () => ({
  getSession: () => getSessionMock(),
  signup: () => signupMock(),
  login: async () => ({ success: true }),
  logout: async () => ({ success: true }),
  loginChild: async () => ({ success: true }),
  switchToParent: async () => ({ success: true }),
}));

describe('useUser refreshSession failure handling', () => {
  beforeEach(() => {
    getSessionMock.mockReset();
    localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
  });

  it('clears the loggedIn flag when the session check returns 401', async () => {
    getSessionMock.mockResolvedValue({ success: false, error: { status: 401, message: 'Not authenticated' } });

    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });

    expect(localStorage.getItem('loggedIn')).toBeNull();
    expect(result.current.currentUser).toEqual({});
  });

  it('keeps the loggedIn flag on a transient network failure (status 0)', async () => {
    getSessionMock.mockResolvedValue({ success: false, error: { status: 0, message: 'Network error' } });

    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });

    expect(localStorage.getItem('loggedIn')).not.toBeNull();
  });
});

describe('useUser readiness', () => {
  it('stays ready while signing up, so the page and the form on it are not replaced by a loader', async () => {
    getSessionMock.mockResolvedValue({ success: false, error: { status: 401, message: 'Not authenticated' } });
    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });
    expect(result.current.isCurrentUserReady).toBe(true);

    let answer!: (value: unknown) => void;
    signupMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    let signup!: Promise<unknown>;
    act(() => {
      signup = result.current.signUp({ name: 'New Parent', email: 'a@b.co', password: 'secret1', role: 'parent' });
    });
    expect(result.current.isCurrentUserReady).toBe(true);

    await act(async () => {
      answer({ success: true, data: { requiresEmailConfirmation: true } });
      await signup;
    });
    expect(result.current.isCurrentUserReady).toBe(true);
  });
});

describe('what is known about a person', () => {
  it.each<[string, (user: UseUserResult) => Promise<unknown>]>([
    ['logs in', (user) => user.logIn({ email: 'a@b.co', password: 'secret1' })],
    ['logs out', (user) => user.logOut()],
    ['switches to a child', (user) => user.loginChild({ childId: 'c1' })],
    ['switches back from a child', (user) => user.switchToParent()],
  ])('is forgotten when somebody %s, and public data stays', async (_when, change) => {
    getSessionMock.mockResolvedValue({ success: true, data: { activeUser: { id: 'u2' }, actingAsChild: false } });
    const menuKey = trpc.users.byId.queryKey({ userId: 'u1' });
    const galleryKey = trpc.sandwiches.list.queryKey({});
    queryClient.setQueryData(menuKey, { id: 'u1', name: 'Moe', sandwiches: [] } as never);
    queryClient.setQueryData(galleryKey, []);
    const { result } = renderHook(() => useUser());

    await act(async () => {
      await change(result.current);
    });

    expect(queryClient.getQueryData(menuKey)).toBeUndefined();
    expect(queryClient.getQueryData(galleryKey)).toEqual([]);
  });
});
