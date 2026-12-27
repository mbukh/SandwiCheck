import { act, renderHook } from '@testing-library/react';
import useUser, { type UseUserResult } from '@/hooks/use-user';
import { queryClient, trpc } from '@/services/trpc';
import { data, refusal, stubServer } from './fakeServer';

const getSessionMock = vi.fn();
const signupMock = vi.fn();

vi.mock('@/services/api-auth', () => ({
  signup: () => signupMock(),
  login: async () => ({ success: true }),
  logout: async () => ({ success: true }),
}));

beforeEach(() => {
  getSessionMock.mockReset();
  stubServer(() => ({
    '/session.get': getSessionMock,
    '/session.loginChild': () => data({ id: 'c1' }),
    '/session.switchToParent': () => data({ id: 'u1' }),
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useUser refreshSession failure handling', () => {
  beforeEach(() => {
    localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
  });

  it('clears the loggedIn flag when the session check returns 401', async () => {
    getSessionMock.mockImplementation(() => refusal(401, 'Not authenticated'));

    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });

    expect(localStorage.getItem('loggedIn')).toBeNull();
    expect(result.current.currentUser).toEqual({});
  });

  it('keeps the loggedIn flag on a transient network failure (status 0)', async () => {
    getSessionMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });

    expect(localStorage.getItem('loggedIn')).not.toBeNull();
  });
});

describe('useUser refreshSession success', () => {
  it('moves the loggedIn flag along, as the server does with the session', async () => {
    const lastWeek = Date.now() - 7 * 24 * 60 * 60 * 1000;
    localStorage.setItem('loggedIn', JSON.stringify(lastWeek));
    getSessionMock.mockImplementation(() => data({ activeUser: { id: 'u2' }, actingAsChild: false }));

    const { result } = renderHook(() => useUser());
    await act(async () => {
      await result.current.refreshSession();
    });

    expect(Number(localStorage.getItem('loggedIn'))).toBeGreaterThan(lastWeek + 1000);
  });
});

describe('useUser readiness', () => {
  it('stays ready while signing up, so the page and the form on it are not replaced by a loader', async () => {
    getSessionMock.mockImplementation(() => refusal(401, 'Not authenticated'));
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
  ])('is forgotten when somebody %s, and public data stays', async (when, change) => {
    getSessionMock.mockImplementation(() => data({ activeUser: { id: 'u2' }, actingAsChild: false }));
    const menuKey = trpc.users.byId.queryKey({ userId: 'u1' });
    const galleryKey = trpc.sandwiches.list.queryKey({});
    queryClient.setQueryData(menuKey, { id: 'u1', name: 'Moe', sandwiches: [] } as never);
    queryClient.setQueryData(galleryKey, []);
    const { result } = renderHook(() => useUser());

    await act(async () => {
      await change(result.current);
    });

    expect(result.current.currentUser).toEqual(when === 'logs out' ? {} : { id: 'u2' });
    expect(queryClient.getQueryData(menuKey)).toBeUndefined();
    expect(queryClient.getQueryData(galleryKey)).toEqual([]);
  });
});
