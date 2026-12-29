interface MailUser {
  name?: string;
}

interface Button {
  label: string;
  url: string;
}

/** What a mail says. Both versions of it, HTML and plain text, are made from this. */
interface MailContent {
  title: string;
  greeting: string;
  /** Paragraphs and buttons, in their order. */
  parts: (string | Button)[];
}

/**
 * Escape user-controlled text before interpolating it into HTML email bodies.
 * Names are attacker-controlled at signup, so without this a name like
 * `<img src=x onerror=...>` would be injected into the email markup. The `&`
 * replacement must run first. Plain-text email bodies do not need this.
 */
const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const YELLOW = '#f9be01';
const MAGENTA = '#e6127d';
const BROWN = '#4b3900';
/** A mail cannot bring the font of the site. These are the ones the site uses without it. */
const FONT = "font-family: 'Trebuchet MS', Arial, sans-serif;";

const toHtmlPart = (part: string | Button): string => {
  if (typeof part === 'string') {
    return `<p style="margin: 0 0 16px;">${escapeHtml(part)}</p>`;
  }
  const url = escapeHtml(part.url);
  return `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 0 auto 12px;">
                <tr>
                  <td bgcolor="${MAGENTA}" style="border-radius: 8px;">
                    <a href="${url}" style="display: inline-block; padding: 14px 28px; border-radius: 8px; background: ${MAGENTA}; color: #ffffff; font-size: 14px; font-weight: bold; text-decoration: none; text-transform: uppercase;">${escapeHtml(part.label)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 24px; font-size: 12px; text-align: center; word-break: break-all;">Or open this link: <a href="${url}" style="color: ${MAGENTA};">${url}</a></p>`;
};

/**
 * Tables and inline styles, because mail programs know little else. All text is on the white panel: a program that
 * darkens mails anyway turns the panel and its text around together, but leaves the yellow page as it is.
 */
const toHtml = ({ title, greeting, parts }: MailContent): string => {
  const siteUrl = process.env.CLIENT_URL;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light only">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin: 0; padding: 0; background: ${YELLOW};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${YELLOW}" style="background: ${YELLOW};">
      <tr>
        <td align="center" style="padding: 24px 12px; ${FONT} color: ${BROWN};">
          <img src="${siteUrl}/assets/images/favicons/apple-icon-180x180.png" width="72" height="72" alt="SandwiCheck" style="display: block; margin: 0 0 16px; border: 0; font-weight: bold;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width: 520px; border-radius: 8px; background: #ffffff;">
            <tr>
              <td style="padding: 28px 24px 0; ${FONT} color: ${BROWN}; font-size: 16px; line-height: 1.5;">
              <h1 style="margin: 0 0 20px; color: ${MAGENTA}; font-size: 20px; line-height: 1.2; text-align: center; text-transform: uppercase;">${escapeHtml(title)}</h1>
              <p style="margin: 0 0 16px;">${escapeHtml(greeting)}</p>
              ${parts.map(toHtmlPart).join('\n              ')}
              <p style="margin: 24px 0 16px; font-size: 12px; text-align: center;"><a href="${siteUrl}" style="color: ${MAGENTA};">Open SandwiCheck</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

const toText = ({ title, greeting, parts }: MailContent): string =>
  [title, greeting, ...parts.map((part) => (typeof part === 'string' ? part : `${part.label}:\n${part.url}`))].join(
    '\n\n',
  );

const greet = ({ name }: MailUser): string => (name ? `Hello ${name},` : 'Hello,');

interface PasswordResetMail {
  user: MailUser;
  resetURL: string;
}

const getPasswordResetContent = ({ user, resetURL }: PasswordResetMail): MailContent => ({
  title: 'Reset your password',
  greeting: greet(user),
  parts: [
    'We received a request to reset the password of your SandwiCheck account.',
    { label: 'Choose a new password', url: resetURL },
    'If you did not request this, please ignore this email. Your password stays as it is.',
  ],
});

export const generateHtmlMessage = (mail: PasswordResetMail): string => toHtml(getPasswordResetContent(mail));
export const generateTextMessage = (mail: PasswordResetMail): string => toText(getPasswordResetContent(mail));

interface PasswordChangedMail {
  user: MailUser;
  forgotPasswordURL: string;
}

const getPasswordChangedContent = ({ user, forgotPasswordURL }: PasswordChangedMail): MailContent => ({
  title: 'Your password was changed',
  greeting: greet(user),
  parts: [
    'The password of your SandwiCheck account was just changed. If it was you, there is nothing to do.',
    'If it was not you, choose a new one now:',
    { label: 'Choose a new password', url: forgotPasswordURL },
  ],
});

export const generatePasswordChangedHtml = (mail: PasswordChangedMail): string =>
  toHtml(getPasswordChangedContent(mail));
export const generatePasswordChangedText = (mail: PasswordChangedMail): string =>
  toText(getPasswordChangedContent(mail));

interface GoogleAddedMail {
  user: MailUser & { parents: unknown[] };
  isPasswordKept: boolean;
}

const getGoogleAddedContent = ({ user, isPasswordKept }: GoogleAddedMail): MailContent => ({
  title: 'You can now log in with Google',
  greeting: greet(user),
  parts: [
    'The Google account with this email address was just used to log in to your SandwiCheck account.',
    [
      isPasswordKept
        ? 'From now on it works as well as your password.'
        : 'The password from the sign-up was never confirmed, so it does not work. If you want one, use "Forgot password?" on the login page.',
      user.parents.length > 0 && 'A parent has this account in their family, so they can see and change it.',
    ]
      .filter(Boolean)
      .join(' '),
    'If it was not you, somebody else can use your Google account. Change its password first.',
  ],
});

export const generateGoogleAddedHtml = (mail: GoogleAddedMail): string => toHtml(getGoogleAddedContent(mail));
export const generateGoogleAddedText = (mail: GoogleAddedMail): string => toText(getGoogleAddedContent(mail));

interface EmailConfirmationMail {
  user: MailUser;
  confirmationURL: string;
}

/** Goes out after a sign-up and after a change of the email address: the words must be true for both. */
const getEmailConfirmationContent = ({ user, confirmationURL }: EmailConfirmationMail): MailContent => ({
  title: 'Confirm your email',
  greeting: greet(user),
  parts: [
    'Please confirm that this email address is yours, so you can use it with SandwiCheck.',
    { label: 'Confirm my email', url: confirmationURL },
    'If you did not ask for this, please ignore this email.',
  ],
});

export const generateEmailConfirmationHtml = (mail: EmailConfirmationMail): string =>
  toHtml(getEmailConfirmationContent(mail));
export const generateEmailConfirmationText = (mail: EmailConfirmationMail): string =>
  toText(getEmailConfirmationContent(mail));

interface ChildActivationMail {
  childName: string;
  parentName?: string;
  confirmationURL: string;
  resetURL: string;
}

const getChildActivationContent = ({
  childName,
  parentName,
  confirmationURL,
  resetURL,
}: ChildActivationMail): MailContent => ({
  title: 'Welcome to SandwiCheck!',
  greeting: `Hi ${childName},`,
  parts: [
    `${parentName || 'Your parent'} has created a SandwiCheck account for you so you can plan your perfect sandwiches together.`,
    'Step 1: confirm that this email address is yours.',
    { label: 'Confirm my email', url: confirmationURL },
    'Step 2: choose your password.',
    { label: 'Set my password', url: resetURL },
    `If you weren't expecting this invitation, please let ${parentName || 'your parent'} know or ignore this email.`,
  ],
});

export const generateChildActivationHtml = (mail: ChildActivationMail): string =>
  toHtml(getChildActivationContent(mail));
export const generateChildActivationText = (mail: ChildActivationMail): string =>
  toText(getChildActivationContent(mail));
