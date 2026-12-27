/** Loaded into the tested server before its own code: answers its calls to other services, so none leaves this machine. */
import { createHash } from 'node:crypto';

const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex').toUpperCase();
const LEAKED = sha1('correct-horse-leaked');
const NO_ANSWER = sha1('leak-check-is-down');

const answerLeaks = (url: URL): Response => {
  const prefix = url.pathname.split('/').pop() ?? '';
  if (NO_ANSWER.startsWith(prefix)) {
    return new Response('', { status: 503 });
  }
  // A made-up hash has the count 0. The hash of the tested password must not count as leaked because of it.
  const padding = `${sha1('padding-password').slice(5)}:0`;
  return new Response([padding, ...(LEAKED.startsWith(prefix) ? [`${LEAKED.slice(5)}:42`] : [])].join('\r\n'));
};

globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'api.pwnedpasswords.com') {
    return answerLeaks(url);
  }
  throw new Error(`The tests do not know ${url.hostname}`);
};
