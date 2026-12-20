import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';

const mailPort = Number(process.env.MAIL_PORT) || 1025;
const mailHost = process.env.MAIL_HOST || 'localhost';
const isSecure = mailPort === 465;
// STARTTLS ports: 587, and 2525 for hosts (e.g. Linode) that block 587.
const isTLS = [587, 2525].includes(mailPort);

interface SendEmailOptions {
  to: string;
  subject: string;
  text?: string;
  html?: string;
}

const sendEmail = async (options: SendEmailOptions): Promise<void> => {
  /*
   * Build transport config - auth only if username is provided (e.g. Brevo)
   * Mailpit doesn't require authentication
   */
  const transportConfig: SMTPTransport.Options = {
    host: mailHost,
    port: mailPort,
    secure: isSecure && !isTLS,
    requireTLS: isTLS,
  };

  // Add auth only if MAIL_USERNAME is provided (e.g. Brevo)
  if (process.env.MAIL_USERNAME) {
    transportConfig.auth = { user: process.env.MAIL_USERNAME, pass: process.env.MAIL_PASSWORD || '' };
  }

  const transporter = nodemailer.createTransport(transportConfig);

  const mailOptions = {
    from: process.env.EMAIL_FROM,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
  };

  await transporter.sendMail(mailOptions);
};

export default sendEmail;
