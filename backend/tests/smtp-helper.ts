import { SMTPServer } from 'smtp-server';
import { simpleParser, type ParsedMail } from 'mailparser';
import type { AddressInfo } from 'node:net';
import { createSmtpMailer } from '../scr/auth/mailer.js';

// Real SMTP/TCP stand-in: the application uses the actual Nodemailer transport.
// Loopback plaintext is explicit and never permitted for a remote SMTP server.
export async function startSmtpInbox(options: { reject?: boolean; hang?: boolean } = {}) {
  const messages: ParsedMail[] = [];
  let connections = 0;
  const server = new SMTPServer({
    disabledCommands: ['STARTTLS', 'AUTH'], authOptional: true, logger: false,
    hidePIPELINING: false, size: 1024 * 1024,
    onConnect(_session, callback) { connections++; if (!options.hang) callback(); },
    onRcptTo(_address, _session, callback) {
      callback(options.reject ? Object.assign(new Error('Test recipient rejected'), { responseCode: 550 }) : undefined);
    },
    onData(stream, _session, callback) {
      const chunks: Buffer[] = [];
      stream.on('data', chunk => chunks.push(Buffer.from(chunk)));
      stream.on('end', () => {
        void simpleParser(Buffer.concat(chunks)).then(message => { messages.push(message); callback(); }, callback);
      });
    },
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject); server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.server.address() as AddressInfo).port;
  const mailer = createSmtpMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: 'false',
    MAIL_FROM: 'no-reply@example.invalid', APP_BASE_URL: 'http://127.0.0.1:3001', NODE_ENV: 'test' });
  return { messages, port, mailer, get connections() { return connections; }, close: () => new Promise<void>(resolve => server.close(resolve)) };
}

export function actionLink(message: ParsedMail) {
  const match = /https?:\/\/[^\s]+#token=[\w-]{43}/.exec(message.text || '');
  if (!match) throw new Error('The test email did not contain an action link');
  return new URL(match[0]);
}
export const emailToken = (message: ParsedMail) => new URLSearchParams(actionLink(message).hash.slice(1)).get('token')!;
