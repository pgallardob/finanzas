import '../scr/config/database.js';
import { createSmtpMailer } from '../scr/auth/mailer.js';

let configurationAccepted = false;
try {
  const mailer = createSmtpMailer();
  configurationAccepted = mailer.configured;
  await mailer.verify();
  console.log('SMTP connection, TLS and authentication verified. No email was sent; sender acceptance and inbox delivery still require a delivery test.');
} catch (error) {
  const detail = error as { code?: unknown; responseCode?: unknown };
  const code = typeof detail?.code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(detail.code) ? detail.code : 'UNKNOWN';
  console.error('SMTP check failed. Verify SMTP_HOST/PORT/SECURE/USER/PASS, MAIL_FROM and APP_BASE_URL privately in backend/.env.', {
    configurationAccepted, code,
    smtpResponseCode: typeof detail?.responseCode === 'number' ? detail.responseCode : null,
    productionMode: process.env.NODE_ENV === 'production',
  });
  process.exitCode = 1;
}
