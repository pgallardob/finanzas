import { access } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { db, type Row } from '../config/database.js';
import { can, currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';
import { uploadDirectory } from './uploadService.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

export async function sendPrivateFile(res: Response, file: Row, download = false) {
  requireDocumentStorage();
  if (!/^[a-z][a-z0-9-]{0,30}\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(file.path)) throw new HttpError(404, 'Documento no encontrado');
  const filename = path.join(uploadDirectory(), file.path);
  try { await access(filename); } catch { throw new HttpError(404, 'Documento no encontrado en el almacenamiento local'); }
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "sandbox; frame-ancestors 'none'");
  if (download) res.download(filename, path.basename(file.filename));
  else { res.type(file.mime_type); res.setHeader('Content-Disposition', 'inline'); res.sendFile(filename); }
}
export async function authorizeFile(relative: string) {
  const user = currentUser();
  requireDocumentStorage();
  const file = requireRecord((await db.query('SELECT * FROM files WHERE path = $1', [relative]))[0], 'Documento');
  if (user.role === 'super_admin') return file;
  const folder = file.path.split('/')[0];
  if (['contracts', 'licenses', 'payslips', 'payrolls'].includes(folder) && can(user, 'staff.read')) return file;
  if (['general', 'expenses', 'receipts'].includes(folder) && can(user, 'finance.read')) return file;
  if (folder === 'receipts' && can(user, 'portal.payments') && file.uploaded_by === user.id) {
    const [scope] = await db.query(`SELECT
      NOT EXISTS (SELECT 1 FROM payments WHERE receipt_url = $1) OR EXISTS (
        SELECT 1 FROM payments pay JOIN profile_properties pp ON pp.property_id = pay.property_id
        JOIN properties p ON p.id = pay.property_id WHERE pay.receipt_url = $1 AND pay.created_by = $2
        AND pp.profile_id = $2 AND p.active AND p.deleted_at IS NULL
      ) AS allowed`, [`/uploads/${relative}`, user.id]);
    if (scope.allowed) return file;
  }
  if (folder === 'certificates') {
    if (can(user, 'certificates.read')) {
      const certificates = await db.query('SELECT certificate_type,deleted_at FROM certificates WHERE file_id = $1', [file.id]);
      if (!certificates.length && file.uploaded_by === user.id) return file;
      if (certificates.some(row => !row.deleted_at && (row.certificate_type !== 'debt_status' || can(user, 'certificates.financial')))) return file;
    }
    if (can(user, 'portal.certificates') && (await db.query(`SELECT c.id FROM certificates c
      JOIN profile_properties pp ON pp.property_id = c.property_id JOIN properties p ON p.id = c.property_id
      WHERE c.file_id = $1 AND c.status = 'issued' AND c.deleted_at IS NULL AND pp.profile_id = $2
      AND p.active AND p.deleted_at IS NULL LIMIT 1`, [file.id, user.id])).length) return file;
  }
  throw new HttpError(404, 'Documento no encontrado');
}
