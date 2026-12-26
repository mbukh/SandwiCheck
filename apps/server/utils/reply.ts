import type { Context } from 'hono';

/** The JSON every successful request is answered with. */
export const reply = (
  c: Context,
  body: { data?: unknown; message?: string; count?: number },
  status: 200 | 201 = 200,
): Response => c.body(JSON.stringify({ success: true, ...body }), status, { 'Content-Type': 'application/json' });
