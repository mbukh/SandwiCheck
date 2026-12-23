import { act, renderHook } from '@testing-library/react';
import useUser from '@/hooks/use-user';

const getSessionMock = vi.fn();
const signupMock = vi.fn();

vi.mock('@/services/api-auth', () => ({
  getSession: () => getSessionMock(),
  signup: () => signupMock(),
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
