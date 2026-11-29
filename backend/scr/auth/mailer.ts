import nodemailer from 'nodemailer';
import { HttpError } from '../http/errors.js';

export interface AuthMail { to: string; subject: string; text: string; html?: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }> }
export interface AuthMailer {
  readonly configured: boolean;
  readonly baseUrl: string;
  verify(): Promise<void>;
  send(message: AuthMail): Promise<void>;
}
const unavailable = () => new HttpError(503, 'El servicio de correo no está configurado. Solicite ayuda al administrador.');
export function requireMail(mailer: AuthMailer) {
  if (!mailer.configured) throw unavailable();
}

export function createSmtpMailer(env: NodeJS.ProcessEnv = process.env): AuthMailer {
  try {
    const host = env.SMTP_HOST?.trim();
    const from = env.MAIL_FROM?.trim();
    const port = Number(env.SMTP_PORT || 587);
    const local = ['127.0.0.1', 'localhost', '::1'].includes(host || '') && env.NODE_ENV !== 'production';
    const secure = env.SMTP_SECURE === undefined ? port === 465 : env.SMTP_SECURE === 'true';
    const url = new URL(env.APP_BASE_URL || (env.NODE_ENV !== 'production' ? 'http://127.0.0.1:3001' : ''));
    const localUrl = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && env.NODE_ENV !== 'production';
    if (!host || !from || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)
      || !Number.isInteger(port) || port < 1 || port > 65535
      || (!local && (!env.SMTP_USER || !env.SMTP_PASS))
      || (env.SMTP_SECURE !== undefined && !['true', 'false'].includes(env.SMTP_SECURE))
      || (!localUrl && url.protocol !== 'https:') || !['http:', 'https:'].includes(url.protocol)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw unavailable();
    const transport = nodemailer.createTransport({
      host, port, secure, requireTLS: !local && !secure,
      ...(env.SMTP_USER && env.SMTP_PASS ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
      tls: { rejectUnauthorized: true }, connectionTimeout: 5000, greetingTimeout: 5000,
      socketTimeout: 10000, dnsTimeout: 5000, logger: false, debug: false,
      disableFileAccess: true, disableUrlAccess: true,
    });
    return {
      configured: true, baseUrl: url.origin,
      async verify() { await transport.verify(); },
      async send(message) {
        const result = await transport.sendMail({ from: { name: 'Administrador Condominio', address: from }, ...message });
        if (!result.accepted?.length || result.rejected?.length) throw new Error('MAIL_RECIPIENT_REJECTED');
      },
    };
  } catch {
    return { configured: false, baseUrl: '', verify: async () => { throw unavailable(); }, send: async () => { throw unavailable(); } };
  }
}
