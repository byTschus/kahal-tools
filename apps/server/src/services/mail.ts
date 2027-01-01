import { tr } from '../lib/i18n.js';
import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.js';

/** E-Mail-Versand über SMTP (Zugangsdaten in der .env: SMTP_HOST, SMTP_USER, …) */

export const mailEnabled = () => Boolean(config.smtp.host && config.smtp.from);

let transporter: Transporter | null = null;

function transport() {
  transporter ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
  return transporter;
}

export async function sendMail(mail: {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}) {
  if (!mailEnabled()) throw new Error(tr('E-Mail-Versand ist nicht eingerichtet (SMTP_HOST in der .env fehlt)'));
  await transport().sendMail({ from: config.smtp.from, ...mail });
}
