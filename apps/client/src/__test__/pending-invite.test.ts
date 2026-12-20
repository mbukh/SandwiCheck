import { clearPendingInvite, readPendingInvite, savePendingInvite } from '@/utils/pending-invite';

describe('pending invite storage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('returns the saved invite token until it is cleared', () => {
    savePendingInvite('invite-abc_123');

    expect(readPendingInvite()).toBe('invite-abc_123');
    // Reading does not consume it: a refresh of the confirm page must still find it.
    expect(readPendingInvite()).toBe('invite-abc_123');

    clearPendingInvite();
    expect(readPendingInvite()).toBeNull();
  });

  it('drops a token older than the invite lifetime', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    savePendingInvite('invite-abc');

    vi.setSystemTime(new Date('2026-01-08T00:00:01Z'));

    expect(readPendingInvite()).toBeNull();
    expect(localStorage.getItem('pendingInvite')).toBeNull();
  });

  it('rejects a stored value that is not a valid invite route param', () => {
    localStorage.setItem('pendingInvite', JSON.stringify({ token: '../evil?x=1', savedAt: Date.now() }));

    expect(readPendingInvite()).toBeNull();
    expect(localStorage.getItem('pendingInvite')).toBeNull();
  });
});
