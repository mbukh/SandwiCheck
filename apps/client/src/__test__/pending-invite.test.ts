import {
  clearPendingInvite,
  pendingInviteTokenFor,
  readPendingInvite,
  savePendingInvite,
} from '@/utils/pending-invite';

describe('pending invite storage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('returns the saved invite token until it is cleared', () => {
    savePendingInvite('invite-abc_123', 'Kid@Example.com ');

    expect(readPendingInvite()).toEqual(expect.objectContaining({ token: 'invite-abc_123', email: 'kid@example.com' }));
    // Reading does not consume it: a refresh of the confirm page must still find it.
    expect(readPendingInvite()?.token).toBe('invite-abc_123');

    clearPendingInvite();
    expect(readPendingInvite()).toBeNull();
  });

  it('drops a token older than the invite lifetime', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    savePendingInvite('invite-abc', 'kid@example.com');

    vi.setSystemTime(new Date('2026-01-08T00:00:01Z'));

    expect(readPendingInvite()).toBeNull();
    expect(localStorage.getItem('pendingInvite')).toBeNull();
  });

  it('rejects a stored value that is not a valid invite route param', () => {
    localStorage.setItem(
      'pendingInvite',
      JSON.stringify({ token: '../evil?x=1', email: 'kid@example.com', savedAt: Date.now() }),
    );

    expect(readPendingInvite()).toBeNull();
    expect(localStorage.getItem('pendingInvite')).toBeNull();
  });

  it('rejects a stored invite that is not tied to an email', () => {
    localStorage.setItem('pendingInvite', JSON.stringify({ token: 'invite-abc', savedAt: Date.now() }));

    expect(readPendingInvite()).toBeNull();
  });

  it('hands the token only to the account it was saved for', () => {
    savePendingInvite('invite-abc', 'kid@example.com');
    const invite = readPendingInvite();

    expect(pendingInviteTokenFor(invite, 'KID@example.com')).toBe('invite-abc');
    expect(pendingInviteTokenFor(invite, 'sibling@example.com')).toBeNull();
    expect(pendingInviteTokenFor(invite)).toBeNull();
    expect(pendingInviteTokenFor(null, 'kid@example.com')).toBeNull();
  });
});
