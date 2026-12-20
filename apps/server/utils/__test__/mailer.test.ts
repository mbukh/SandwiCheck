import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sendMail = vi.fn().mockResolvedValue({});
const createTransport = vi.fn((_options: SMTPTransport.Options) => ({ sendMail }));
vi.mock('nodemailer', () => ({ default: { createTransport } }));

// mailer.ts reads MAIL_PORT at import time, so each case imports a fresh module.
const transportFor = async (port: string): Promise<SMTPTransport.Options | undefined> => {
  vi.resetModules();
  vi.stubEnv('MAIL_PORT', port);
  const { default: sendEmail } = await import('../mailer.ts');
  await sendEmail({ to: 'a@example.com', subject: 's', text: 't' });
  return createTransport.mock.lastCall?.[0];
};

describe('sendEmail transport security by port', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    createTransport.mockClear();
  });

  it.each([
    ['587', { secure: false, requireTLS: true }],
    ['2525', { secure: false, requireTLS: true }],
    ['465', { secure: true, requireTLS: false }],
    ['1025', { secure: false, requireTLS: false }],
  ])('port %s', async (port, expected) => {
    expect(await transportFor(port)).toMatchObject({ port: Number(port), ...expected });
  });
});
