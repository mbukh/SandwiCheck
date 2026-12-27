import { DIETARY_PREFERENCE } from '@sandwicheck/shared';
import { updateUserById } from '@/services/api-users';
import { data, stubServer } from './fakeServer';

const jsonResponse = {
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: { get: () => 'application/json' },
  json: async () => ({ success: true, data: [] }),
};

describe('api-users request shapes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('appends each dietary preference as a repeated field and names the file profilePicture', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse);
    vi.stubGlobal('fetch', fetchMock);

    const imageBuffer = new Blob(['png-bytes'], { type: 'image/png' });
    await updateUserById('u1', {
      dietaryPreferences: [DIETARY_PREFERENCE.kosher, DIETARY_PREFERENCE.vegan],
      file: { imageBuffer },
    });

    const body = (fetchMock.mock.calls[0]?.[1] as RequestInit).body as FormData;
    // Repeated keys, not one "kosher,vegan" string — that is what the server's [String] enum expects.
    expect(body.getAll('dietaryPreferences')).toEqual([DIETARY_PREFERENCE.kosher, DIETARY_PREFERENCE.vegan]);
    expect(body.get('profilePicture')).toBeInstanceOf(File);
    expect(body.get('file')).toBeNull();
  });

  it('can send an empty list of dietary preferences, to clear them', async () => {
    const update = vi.fn(() => data({ id: 'u1' }));
    stubServer(() => ({ '/users.update': update }));

    expect(await updateUserById('u1', { dietaryPreferences: [] })).toEqual({ success: true, data: { id: 'u1' } });

    expect(update).toHaveBeenCalledWith(expect.anything(), { userId: 'u1', dietaryPreferences: [] });
  });
});
