import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../http/errors.js';
import { insert } from './repository.js';
import { can, demand } from '../auth/context.js';
import { communityScope } from '../config/communityScope.js';
import { db } from '../config/database.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

export const uploadDirectory = () => {
  const base = path.resolve(process.env.UPLOAD_DIR || './uploads'); const scope = communityScope();
  return scope && scope.schema !== 'public' ? path.join(base, 'communities', scope.id) : base;
};
export async function uploadFile(file: Express.Multer.File, folder: unknown) {
  const user = demand('files.upload');
  requireDocumentStorage();
  if (typeof folder !== 'string' || !/^[a-z][a-z0-9-]{0,30}$/.test(folder)) throw new HttpError(400, 'Carpeta no válida');
  const allowed = user.role === 'super_admin'
    || (folder === 'receipts' && (can(user, 'portal.payments') || can(user, 'finance.write')))
    || (['general', 'expenses'].includes(folder) && can(user, 'finance.write'))
    || (['payslips', 'payrolls', 'contracts', 'licenses'].includes(folder) && can(user, 'staff.write'))
    || (folder === 'certificates' && (can(user, 'certificates.manage') || can(user, 'certificates.financial')));
  if (!allowed) throw new HttpError(403, 'No tiene permiso para cargar este tipo de documento');
  const buffer = file.buffer;
  const type = buffer.subarray(0, 5).toString() === '%PDF-' ? { extension: 'pdf', mime: 'application/pdf' }
    : buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? { extension: 'png', mime: 'image/png' }
    : buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255 ? { extension: 'jpg', mime: 'image/jpeg' } : null;
  if (!type || type.mime !== file.mimetype) throw new HttpError(400, 'Solo se permiten archivos PDF, PNG o JPEG válidos');
  if (folder === 'community-logos' && (!['image/png', 'image/jpeg'].includes(type.mime) || buffer.length > 1024 * 1024)) throw new HttpError(400, 'El logo requiere un PNG o JPEG de hasta 1 MB');
  if (['payslips', 'payrolls', 'certificates'].includes(folder) && type.mime !== 'application/pdf') throw new HttpError(400, 'Este documento requiere un PDF válido');
  const operationId = folder === 'receipts' ? creationOperationId('payment-receipts') : folder === 'expenses' ? creationOperationId('expense-receipts') : folder === 'licenses' ? creationOperationId('license-files')
    : ['payslips', 'payrolls'].includes(folder) ? creationOperationId('payslip-files') : folder === 'certificates' ? creationOperationId('certificate-files') : folder === 'community-logos' ? creationOperationId('community-logo-files') : undefined;
  if (operationId) return db.transaction(async client => {
    const relative = `${folder}/${operationId}.${type.extension}`;
    // Reserve the primary key before touching storage. Concurrent retries wait
    // for this transaction and cannot create independent document records.
    const [created] = await client.query(`INSERT INTO files(id,bucket,path,filename,mime_type,size_bytes,uploaded_by)
      VALUES($1,'local',$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [operationId, relative, file.originalname, type.mime, buffer.length, user.id]);
    const saved = created || (await client.query('SELECT * FROM files WHERE id=$1', [operationId]))[0];
    if (!saved || saved.path !== relative || saved.filename !== file.originalname || saved.mime_type !== type.mime
      || saved.size_bytes !== buffer.length || saved.uploaded_by !== user.id) throw new HttpError(409, 'Este intento de carga corresponde a otro comprobante', 'IDEMPOTENCY_CONFLICT');
    const filename = path.join(uploadDirectory(), relative);
    await mkdir(path.dirname(filename), { recursive: true });
    try { await writeFile(filename, buffer, { flag: 'wx' }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (!(await readFile(filename)).equals(buffer)) throw new HttpError(409, 'Este intento de carga corresponde a otro comprobante', 'IDEMPOTENCY_CONFLICT');
    }
    // An interrupted transaction may leave these exact bytes without metadata;
    // a retry can recover them, but must never overwrite a different document.
    const operation = requestOperation(); if (!created && operation) operation.replayed = true;
    return { fileUrl: `/uploads/${relative}`, fileName: saved.filename, fileId: saved.id };
  });
  const relative = `${folder}/${randomUUID()}.${type.extension}`;
  const filename = path.join(uploadDirectory(), relative);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, buffer, { flag: 'wx' });
  try {
    const saved = await insert('files', { bucket: 'local', path: relative, filename: file.originalname,
      mime_type: type.mime, size_bytes: buffer.length, uploaded_by: user.id });
    return { fileUrl: `/uploads/${relative}`, fileName: file.originalname, fileId: saved.id };
  } catch (error) {
    await unlink(filename);
    throw error;
  }
}
