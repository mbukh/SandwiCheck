import { describe, expect, it } from 'vitest';
import {
  generateChildActivationHtml,
  generateChildActivationText,
  generateEmailConfirmationHtml,
  generateGoogleAddedHtml,
  generateHtmlMessage,
  generatePasswordChangedHtml,
  generateTextMessage,
} from '../mailing.ts';

const XSS = '<img src=x onerror=alert(1)>';

describe('email template HTML escaping', () => {
  it('escapes user.name in the password-reset email', () => {
    const html = generateHtmlMessage({ user: { name: XSS }, resetURL: 'https://app/reset/abc' });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes user.name in the confirmation email', () => {
    const html = generateEmailConfirmationHtml({ user: { name: XSS }, confirmationURL: 'https://app/c/abc' });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
  });

  it('escapes childName and parentName in the child-activation email', () => {
    const html = generateChildActivationHtml({
      childName: XSS,
      parentName: '<b>evil</b>',
      confirmationURL: 'https://app/c/abc',
      resetURL: 'https://app/reset/abc',
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>evil</b>');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;b&gt;evil&lt;/b&gt;');
  });

  it('escapes user.name in the mails that only tell news', () => {
    const user = { name: XSS, parents: [] };
    for (const html of [
      generatePasswordChangedHtml({ user, forgotPasswordURL: 'https://app/forgot-password' }),
      generateGoogleAddedHtml({ user, isPasswordKept: true }),
    ]) {
      expect(html).not.toContain('<img src=x');
      expect(html).toContain('&lt;img');
    }
  });

  it('leaves the legitimate URL untouched', () => {
    const url = 'https://app/reset/abc-123';
    const html = generateHtmlMessage({ user: { name: 'Alice' }, resetURL: url });
    expect(html).toContain(`href="${url}"`);
  });
});

describe('email content', () => {
  const invite = {
    childName: 'Dana',
    confirmationURL: 'https://app/confirm-email/abc',
    resetURL: 'https://app/reset-password/def',
  };

  it('shows every link as a button and in full, for programs without buttons', () => {
    const html = generateChildActivationHtml(invite);
    for (const url of [invite.confirmationURL, invite.resetURL]) {
      expect(html.split(`href="${url}"`)).toHaveLength(3);
      expect(html).toContain(`>${url}</a>`);
    }
  });

  it('says the same in plain text, in the same order and without any markup', () => {
    const text = generateChildActivationText(invite);
    expect(text.indexOf(invite.confirmationURL)).toBeGreaterThan(text.indexOf('Hi Dana,'));
    expect(text.indexOf(invite.resetURL)).toBeGreaterThan(text.indexOf(invite.confirmationURL));
    expect(text).toContain('Your parent has created');
    expect(text).not.toMatch(/<\w|style=|&#39;/);
  });

  it('greets a user without a name', () => {
    expect(generateTextMessage({ user: {}, resetURL: 'https://app/reset/abc' })).toContain('\n\nHello,\n\n');
  });
});
