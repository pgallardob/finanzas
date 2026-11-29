import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../http/errors.js';

// OWASP-listed scrypt setting: 32 MiB, three passes. Limit simultaneous work.
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
let active = 0;
const waiting: Array<() => void> = [];
async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (active >= 2) {
    if (waiting.length >= 16) throw new HttpError(429, 'Demasiados intentos; vuelva a intentar en unos minutos');
    await new Promise<void>(resolve => waiting.push(resolve));
  } else active++;
  try {
    return await new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, options,
      (error, key) => error ? reject(error) : resolve(key)));
  } finally {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
}
export function validatePassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128 || Buffer.byteLength(value, 'utf8') > 1024) {
    throw new HttpError(400, 'La contraseña debe tener entre 12 y 128 caracteres');
  }
  return value;
}
export async function hashPassword(value: unknown): Promise<string> {
  const password = validatePassword(value);
  const salt = randomBytes(16);
  return `scrypt$32768$8$3$${salt.toString('hex')}$${(await derive(password, salt)).toString('hex')}`;
}
const dummyHash = hashPassword(randomBytes(32).toString('hex'));
export async function verifyPassword(value: unknown, stored?: string | null): Promise<boolean> {
  if (typeof value !== 'string' || value.length > 128 || Buffer.byteLength(value, 'utf8') > 1024) return false;
  const hash = stored || await dummyHash;
  const match = /^scrypt\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(hash);
  if (!match) { await verifyPassword(value, await dummyHash); return false; }
  const actual = await derive(value, Buffer.from(match[1], 'hex'));
  return timingSafeEqual(actual, Buffer.from(match[2], 'hex')) && !!stored;
}
