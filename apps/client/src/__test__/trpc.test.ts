import { api, toResult } from '@/services/trpc';
import { refusal } from './fakeServer';

const answerWith = (answer: () => Response | Promise<Response>): void => {
  vi.stubGlobal('fetch', vi.fn(answer));
};
const load = (): Promise<unknown> => toResult(api.session.get.query());

describe('what a failed call says', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is the text and status of the server', async () => {
    answerWith(() => refusal(403, 'Not authorized to access this resource'));

    expect(await load()).toEqual({
      success: false,
      error: { status: 403, message: 'Not authorized to access this resource' },
    });
  });

  it('is also understood when a limit answers before tRPC does', async () => {
    const error = { status: 429, message: 'Too many requests. Please try again later.' };
    answerWith(() => Response.json({ success: false, error }, { status: 429 }));

    expect(await load()).toEqual({ success: false, error });
  });

  it('is readable when a proxy answers with a page', async () => {
    answerWith(() => new Response('<html>Bad gateway</html>', { status: 502 }));

    expect(await load()).toEqual({
      success: false,
      error: { status: 502, message: 'The server has a problem. Please try again in a few minutes.' },
    });
  });

  it('is about the connection when there is no answer', async () => {
    answerWith(() => Promise.reject(new TypeError('Failed to fetch')));

    expect(await load()).toEqual({
      success: false,
      error: { status: 0, message: 'No connection to the server. Check your internet and try again.' },
    });
  });
});
