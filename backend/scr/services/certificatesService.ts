import { db, type Row } from '../config/database.js';
import { can, currentUser, demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord, text } from '../http/handlers.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

const selection = `SELECT c.*, p.unit_number, f.filename FROM certificates c JOIN properties p ON p.id = c.property_id
  JOIN files f ON f.id = c.file_id WHERE c.deleted_at IS NULL`;
function mayManage(type: string) {
  const user = currentUser();
  if (!can(user, type === 'debt_status' ? 'certificates.financial' : 'certificates.manage')) {
    throw new HttpError(403, 'No tiene permiso para este tipo de certificado');
  }
  return user;
}
export const getCertificates = () => {
  const user = demand('certificates.read');
  return db.query(`${selection} ${can(user, 'certificates.financial') ? '' : "AND c.certificate_type <> 'debt_status'"} ORDER BY c.created_at DESC, c.id`);
};
export async function createCertificate(input: Row) {
  const type = text(input?.certificate_type, 'Tipo de certificado');
  if (!['residency', 'debt_status', 'other'].includes(type)) throw new HttpError(400, 'Tipo de certificado no válido');
  const user = mayManage(type);
  const title = text(input?.title, 'Título');
  if (title.length > 200) throw new HttpError(400, 'El título no puede superar 200 caracteres');
  const property = text(input?.property_id, 'Unidad');
  const fileId = text(input?.file_id, 'Archivo');
  const id = creationOperationId('certificates');
  const replay = (existing: Row | undefined) => {
    if (!existing || existing.created_by !== user.id || existing.property_id !== property || existing.file_id !== fileId
      || existing.title !== title || existing.certificate_type !== type) throw new HttpError(409, 'Este intento corresponde a otro certificado. Revise los datos y el documento originales.', 'IDEMPOTENCY_CONFLICT');
    if (existing.deleted_at || existing.status !== 'issued') throw new HttpError(409, 'El certificado de este intento fue revocado o archivado. No se publicó otro.', 'IDEMPOTENCY_ARCHIVED');
    const operation = requestOperation(); if (operation) operation.replayed = true;
    return existing;
  };
  return db.transaction(async client => {
    if (id) {
      const [existing] = await client.query('SELECT * FROM certificates WHERE id=$1 FOR UPDATE', [id]);
      if (existing) return replay(existing);
    }
    requireDocumentStorage();
    requireRecord((await client.query('SELECT id FROM properties WHERE id = $1 AND active AND deleted_at IS NULL FOR KEY SHARE', [property]))[0], 'Propiedad');
    const file = requireRecord((await client.query('SELECT * FROM files WHERE id = $1 FOR KEY SHARE', [fileId]))[0], 'Archivo');
    if (file.bucket !== 'local' || file.mime_type !== 'application/pdf' || !/^certificates\/[a-f0-9-]{36}\.pdf$/.test(file.path)
      || (user.role !== 'super_admin' && file.uploaded_by !== user.id)) throw new HttpError(400, 'Use un PDF de certificados cargado desde su cuenta');
    if (id) {
      const [created] = await client.query(`INSERT INTO certificates(id,property_id,file_id,title,certificate_type,created_by)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING *`, [id, property, fileId, title, type, user.id]);
      return created || replay((await client.query('SELECT * FROM certificates WHERE id=$1 FOR UPDATE', [id]))[0]);
    }
    const [certificate] = await client.query(`INSERT INTO certificates(property_id, file_id, title, certificate_type, created_by)
      VALUES ($1, $2, $3, $4, $5) RETURNING *`, [property, fileId, title, type, user.id]);
    return certificate;
  });
}
export async function revokeCertificate(id: string) {
  return db.transaction(async client => {
    const certificate = requireRecord((await client.query('SELECT * FROM certificates WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Certificado');
    const user = mayManage(certificate.certificate_type);
    if (certificate.status === 'revoked') return true;
    await client.query("UPDATE certificates SET status = 'revoked', revoked_at = now(), revoked_by = $1 WHERE id = $2", [user.id, id]);
    return true;
  });
}
export async function certificateFile(id: string, resident = false) {
  const user = currentUser();
  if (!resident) demand('certificates.read');
  else demand('portal.certificates');
  requireDocumentStorage();
  const [row] = await db.query(`SELECT f.* FROM certificates c JOIN files f ON f.id = c.file_id
    WHERE c.id = $1 AND c.deleted_at IS NULL ${resident ? `AND c.status = 'issued'
      AND EXISTS (SELECT 1 FROM profile_properties pp JOIN properties p ON p.id = pp.property_id
        WHERE pp.profile_id = $2 AND pp.property_id = c.property_id AND p.active AND p.deleted_at IS NULL)`
      : can(user, 'certificates.financial') ? '' : "AND c.certificate_type <> 'debt_status'"}`,
  resident ? [id, user.id] : [id]);
  return requireRecord(row, 'Certificado');
}
