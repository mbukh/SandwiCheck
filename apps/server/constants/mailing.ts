interface MailUser {
  name?: string;
}

/**
 * Escape user-controlled text before interpolating it into HTML email bodies.
 * Names are attacker-controlled at signup, so without this a name like
 * `<img src=x onerror=...>` would be injected into the email markup. The `&`
 * replacement must run first. Plain-text email bodies do not need this.
 */
const escapeHtml = (value?: string): string =>
  (value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export const generateHtmlMessage = ({ user, resetURL }: { user: MailUser; resetURL: string }): string => {
  return `
    <div style="font-family: Arial, sans-serif; font-size: 16px; color: #333;">
        <h2>Password Reset Request</h2>
        <p>Hello ${escapeHtml(user.name)},<br />We received a request to reset your password. Please click the link below to reset your password:</p>
        <p><a href="${resetURL}" style="color: #4a90e2; text-decoration: none;">${resetURL}</a></p>
        <p>If you did not request this password reset, please ignore this email.</p>
    </div>`;
};

export const generateTextMessage = ({ user, resetURL }: { user: MailUser; resetURL: string }): string => {
  return `
    Password Reset Request\n
    Hello ${user.name},\n
    We received a request to reset your password. Please click the link below to reset your password:\n
    ${resetURL}\n
    If you did not request this password reset, please ignore this email.
    `;
};

interface PasswordChangedMail {
  user: MailUser;
  forgotPasswordURL: string;
}

export const generatePasswordChangedHtml = ({ user, forgotPasswordURL }: PasswordChangedMail): string => {
  return `
    <div style="font-family: Arial, sans-serif; font-size: 16px; color: #333;">
        <h2>Your password was changed</h2>
        <p>Hello ${escapeHtml(user.name)},<br />The password of your SandwiCheck account was just changed.</p>
        <p>If it was not you, choose a new one now: <a href="${forgotPasswordURL}" style="color: #4a90e2; text-decoration: none;">${forgotPasswordURL}</a></p>
    </div>`;
};

export const generatePasswordChangedText = ({ user, forgotPasswordURL }: PasswordChangedMail): string => {
  return `
    Your password was changed\n
    Hello ${user.name},\n
    The password of your SandwiCheck account was just changed.\n
    If it was not you, choose a new one now: ${forgotPasswordURL}\n
    `;
};

interface GoogleAddedMail {
  user: MailUser & { parents: unknown[] };
  isPasswordKept: boolean;
}

const getGoogleNews = ({ user, isPasswordKept }: GoogleAddedMail): string =>
  [
    isPasswordKept
      ? 'From now on it works as well as your password.'
      : 'The password from the sign-up was never confirmed, so it does not work. If you want one, use "Forgot password?" on the login page.',
    user.parents.length > 0 && 'A parent has this account in their family, so they can see and change it.',
  ]
    .filter(Boolean)
    .join(' ');

export const generateGoogleAddedHtml = (mail: GoogleAddedMail): string => {
  return `
    <div style="font-family: Arial, sans-serif; font-size: 16px; color: #333;">
        <h2>You can now log in with Google</h2>
        <p>Hello ${escapeHtml(mail.user.name)},<br />The Google account with this email address was just used to log in to your SandwiCheck account. ${getGoogleNews(mail)}</p>
        <p>If it was not you, somebody else can use your Google account. Change its password first.</p>
    </div>`;
};

export const generateGoogleAddedText = (mail: GoogleAddedMail): string => {
  return `
    You can now log in with Google\n
    Hello ${mail.user.name},\n
    The Google account with this email address was just used to log in to your SandwiCheck account. ${getGoogleNews(mail)}\n
    If it was not you, somebody else can use your Google account. Change its password first.\n
    `;
};

export const generateEmailConfirmationHtml = ({
  user,
  confirmationURL,
}: {
  user: MailUser;
  confirmationURL: string;
}): string => {
  return `
    <div style="font-family: Arial, sans-serif; font-size: 16px; color: #333;">
        <h2>Email Confirmation</h2>
        <p>Hello ${escapeHtml(user.name)},<br />Thank you for signing up! Please confirm your email address by clicking the link below:</p>
        <p><a href="${confirmationURL}" style="color: #4a90e2; text-decoration: none;">${confirmationURL}</a></p>
        <p>If you did not create an account, please ignore this email.</p>
    </div>`;
};

export const generateEmailConfirmationText = ({
  user,
  confirmationURL,
}: {
  user: MailUser;
  confirmationURL: string;
}): string => {
  return `
    Email Confirmation\n
    Hello ${user.name},\n
    Thank you for signing up! Please confirm your email address by clicking the link below:\n
    ${confirmationURL}\n
    If you did not create an account, please ignore this email.
    `;
};

export const generateChildActivationHtml = ({
  childName,
  parentName,
  confirmationURL,
  resetURL,
}: {
  childName: string;
  parentName?: string;
  confirmationURL: string;
  resetURL: string;
}): string => {
  const safeParentName = parentName ? escapeHtml(parentName) : undefined;
  const inviterName = safeParentName || 'Your parent';
  const inviterReference = safeParentName || 'your parent';

  return `
    <div style="font-family: Arial, sans-serif; font-size: 16px; color: #333;">
        <h2>Welcome to SandwiCheck!</h2>
        <p>Hi ${escapeHtml(childName)},</p>
        <p>${inviterName} has created a SandwiCheck account for you so you can plan your perfect sandwiches together.</p>
        <p style="margin-top: 24px;"><strong>Step 1: Confirm your email</strong></p>
        <p><a href="${confirmationURL}" style="color: #e6127d; text-decoration: none;">Confirm my email address</a></p>
        <p style="margin-top: 24px;"><strong>Step 2: Choose your password</strong></p>
        <p><a href="${resetURL}" style="color: #4a90e2; text-decoration: none;">Set my SandwiCheck password</a></p>
        <p>If you weren't expecting this invitation, please let ${inviterReference} know or ignore this email.</p>
        <p>See you soon,<br/>The SandwiCheck crew</p>
    </div>`;
};

export const generateChildActivationText = ({
  childName,
  parentName,
  confirmationURL,
  resetURL,
}: {
  childName: string;
  parentName?: string;
  confirmationURL: string;
  resetURL: string;
}): string => {
  const inviterName = parentName || 'Your parent';
  const inviterReference = parentName || 'your parent';

  return `
Welcome to SandwiCheck, ${childName}!

${inviterName} has created a SandwiCheck account for you so you can plan your perfect sandwiches together.

Step 1: Confirm your email:
${confirmationURL}

Step 2: Choose your password:
${resetURL}

If you weren't expecting this invitation, please let ${inviterReference} know or ignore this email.

See you soon,
The SandwiCheck crew
  `;
};
