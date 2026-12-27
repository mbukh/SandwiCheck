import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { queryClient } from '@/services/trpc';

/** Gets the address, and the input of a tRPC call or the body of any other request. */
export type Answer = (url: URL, input: unknown) => unknown;

/** What the server sends for a tRPC call. */
export const data = (value: unknown): Response => Response.json({ result: { data: value } });
export const refusal = (status: number, message: string): Response =>
  Response.json({ error: { code: -32_603, message, data: { status, message } } }, { status });

/** Answers requests by the end of their path, e.g. `/sandwiches.list`. */
export const stubServer = (getAnswers: () => Record<string, Answer>): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string, init?: RequestInit) => {
      const url = new URL(address, 'http://api.test');
      const path = url.pathname.replace(/\/$/, '');
      const answer = Object.entries(getAnswers()).find(([key]) => path.endsWith(key))?.[1];
      const input = typeof init?.body === 'string' ? init.body : url.searchParams.get('input');
      return answer ? answer(url, input ? JSON.parse(input) : undefined) : refusal(404, 'Not found');
    }),
  );
};

export const WithQueries = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
