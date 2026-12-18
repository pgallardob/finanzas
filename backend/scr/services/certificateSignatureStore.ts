import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../http/errors.js';
import { documentStorageEnabled, requireDocumentStorage } from '../config/documentStorage.js';

export interface StoredCertificateSigner {
  community_id: string;
  active: boolean;
  bundle: string;
  passphrase: string;
  issuer_binding: string[];
  updated_at: string;
  updated_by: string;
}
const defaultRoot = fileURLToPath(new URL('../../private/certificate-signatures/', import.meta.url));
export const signingEncryptionReady = () => /^[a-f0-9]{64}$/i.test(process.env.CERTIFICATE_SIGNING_MASTER_KEY || '');
function encryptionKey() {
  if (!signingEncryptionReady()) throw new HttpError(503, 'Falta configurar el almacenamiento cifrado de firmas en el servidor.');
  return Buffer.from(process.env.CERTIFICATE_SIGNING_MASTER_KEY!, 'hex');
}
function storageFile(communityId: string) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(communityId)) throw new HttpError(409, 'Seleccione una comunidad autorizada');
  const root = path.resolve(process.env.CERTIFICATE_SIGNING_DIRECTORY || defaultRoot);
  const publicRoots = [fileURLToPath(new URL('../../../frontend/', import.meta.url)), path.resolve(process.env.UPLOAD_DIR || fileURLToPath(new URL('../../uploads/', import.meta.url)))];
  if (publicRoots.some(base => { const relative = path.relative(base, root); return !relative || (!relative.startsWith('..') && !path.isAbsolute(relative)); })) throw new HttpError(503, 'La carpeta de firmas debe estar fuera de los archivos públicos y cargas.');
  return path.join(root, communityId.toLowerCase() + '.json.enc');
}
export async function readCertificateSigner(communityId: string) {
  if (!documentStorageEnabled()) return { record: null, version: null };
  let raw: Buffer;
  try { raw = await readFile(storageFile(communityId)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { record: null, version: null }; throw error; }
  try {
    if (raw.length > 2 * 1024 * 1024) throw new Error('Oversized encrypted record');
    const envelope = JSON.parse(raw.toString());
    if (envelope.version !== 1 || !/^[a-f0-9]{24}$/.test(envelope.iv) || !/^[a-f0-9]{32}$/.test(envelope.tag) || typeof envelope.data !== 'string') throw new Error('Invalid encrypted envelope');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(envelope.iv, 'hex'), { authTagLength: 16 });
    decipher.setAAD(Buffer.from('certificate-signer-v1:' + communityId)); decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const record: StoredCertificateSigner = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString());
    if (record.community_id !== communityId || typeof record.active !== 'boolean' || typeof record.bundle !== 'string' || typeof record.passphrase !== 'string' || !Array.isArray(record.issuer_binding)) throw new Error('Invalid record');
    return { record, version: createHash('sha256').update(raw).digest('hex') };
  } catch { throw new HttpError(503, 'No se pudo abrir la configuración protegida de firma. Administración debe revisarla.'); }
}
export async function writeCertificateSigner(record: StoredCertificateSigner) {
  requireDocumentStorage();
  const file = storageFile(record.community_id); const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv); cipher.setAAD(Buffer.from('certificate-signer-v1:' + record.community_id));
  const data = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
  const raw = Buffer.from(JSON.stringify({ version: 1, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('base64') }));
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(raw); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, file);
  } finally { await unlink(temporary).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }); }
  return createHash('sha256').update(raw).digest('hex');
}
