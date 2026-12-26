import { createFetchApi } from '@/utils/fetch-api';

const jsonResponse = {
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: { get: () => 'application/json' },
  text: async () => JSON.stringify({ success: true, data: [] }),
};

describe('fetch-api query parameter serialization', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('joins array params into a single comma-separated key (the server keeps the last of repeated keys)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse);
    vi.stubGlobal('fetch', fetchMock);

    const api = createFetchApi('http://api.test');
    await api.get('/sandwiches', { params: { dietaryPreferences: ['kosher', 'vegan'], page: 1 } });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    // "," is URL-encoded as %2C; the server decodes it back before normalizeListParam
    expect(url).toContain('dietaryPreferences=kosher%2Cvegan');
    // The repeated-key form would be truncated to its last value by the server
    expect(url.match(/dietaryPreferences=/g)).toHaveLength(1);
    expect(url).toContain('page=1');
  });

  it('omits empty array params entirely', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse);
    vi.stubGlobal('fetch', fetchMock);

    const api = createFetchApi('http://api.test');
    await api.get('/sandwiches', { params: { dietaryPreferences: [], page: 2 } });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).not.toContain('dietaryPreferences');
    expect(url).toContain('page=2');
  });
});

describe('fetch-api DELETE body', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serializes a DELETE body as JSON with a Content-Type header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse);
    vi.stubGlobal('fetch', fetchMock);

    const api = createFetchApi('http://api.test');
    await api.delete('/users/u1/week-menu/monday', { sandwichId: 's1' });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('DELETE');
    expect(init.body).toBe(JSON.stringify({ sandwichId: 's1' }));
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('sends no body for a DELETE called with only a URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse);
    vi.stubGlobal('fetch', fetchMock);

    const api = createFetchApi('http://api.test');
    await api.delete('/users/u1');

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
  });
});

describe('fetch-api failures', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the status when an error page claims to be JSON but is not', async () => {
    const response = new Response('Bad gateway', { status: 502, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(createFetchApi('http://api.test').get('/sandwiches')).rejects.toMatchObject({
      response: { status: 502, data: { error: { status: 502, message: 'Bad gateway' } } },
    });
  });

  it('explains a lost connection in plain words', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(createFetchApi('http://api.test').get('/sandwiches')).rejects.toMatchObject({
      response: { status: 0, data: { error: { message: expect.stringContaining('No connection') } } },
    });
  });
});
