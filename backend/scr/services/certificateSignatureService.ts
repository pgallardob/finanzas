import { db, type Row } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { certificateReady, requireCertificateSchema } from '../config/certificateSchema.js';
import { requireUsersManager, lockUsersManager } from './usersService.js';
import { HttpError } from '../http/errors.js';
import { createHash } from 'node:crypto';
import { certificateSignature, systemSigningMaterial, inspectSigningMaterial } from './certificateSignature.js';
import type { CertificateCommunityInformation } from './certificateCommunityCard.js';
import { readCertificateSigner, writeCertificateSigner, signingEncryptionReady } from './certificateSignatureStore.js';
import { documentStorageEnabled, requireDocumentStorage } from '../config/documentStorage.js';

const binding = (issuer: Row) => [issuer.rut, issuer.responsible_name, issuer.responsible_rut, issuer.responsible_title];
const issuerVersion = (issuer: Row | null) => issuer ? createHash('sha256').update(JSON.stringify(binding(issuer))).digest('hex') : null;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function expectedVersion(input: Row) {
  if (!input || !Object.hasOwn(input, 'expected_version')) throw new HttpError(400, 'Falta la versión consultada de la firma');
  const version = input.expected_version || null;
  if (version !== null && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) throw new HttpError(400, 'Versión de firma no válida');
  return version;
}
function signatureScope() {
  const scope = communityScope(); if (!scope) throw new HttpError(409, 'Seleccione la comunidad para configurar su firma'); return scope.id;
}
export async function certificateSigningAdmin() {
  const actor = requireUsersManager();
  const state = await db.transaction(async client => {
    await lockUsersManager(client, actor.id, false);
    if (!await certificateReady(client)) return { ready: false, issuer: null };
    return { ready: true, issuer: (await client.query('SELECT * FROM certificate_issuers WHERE singleton'))[0] || null };
  });
  const current = state.ready ? await readCertificateSigner(signatureScope()) : { record: null, version: null };
  const record = current.record;
  const certificate = record ? inspectSigningMaterial({ bundle: Buffer.from(record.bundle, 'base64'), passphrase: record.passphrase }, true) : null;
  return { ready: state.ready, encryption_ready: documentStorageEnabled() && signingEncryptionReady(), system_available: true,
    custom_signing_available: documentStorageEnabled(), configured: !!record?.active,
    issuer_ready: !!state.issuer, version: current.version, updated_at: record?.updated_at || null,
    issuer_version: issuerVersion(state.issuer), responsible_name: state.issuer?.responsible_name || '',
    certificate, certificate_valid: !!certificate && Date.parse(certificate.valid_from) <= Date.now() && Date.parse(certificate.valid_until) > Date.now(),
    issuer_matches: !record || !!state.issuer && same(record.issuer_binding, binding(state.issuer)) };
}
export async function saveCertificateSigning(input: Row, file?: Buffer) {
  const actor = requireUsersManager(); const version = expectedVersion(input);
  requireDocumentStorage();
  if (Object.keys(input).some(key => !['expected_version','issuer_version','passphrase','confirmed'].includes(key)) || input.confirmed !== 'true' || typeof input.passphrase !== 'string' || input.passphrase.length > 1024 || !file) throw new HttpError(400, 'Adjunte el certificado y confirme su autorización para firmar automáticamente');
  if (!signingEncryptionReady()) throw new HttpError(503, 'Falta configurar el almacenamiento cifrado de firmas en el servidor.');
  const certificate = inspectSigningMaterial({ bundle: file, passphrase: input.passphrase }); const id = signatureScope();
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id); await requireCertificateSchema(client);
    const issuer = (await client.query('SELECT * FROM certificate_issuers WHERE singleton FOR SHARE'))[0];
    if (!issuer) throw new HttpError(409, 'Complete primero los datos reales del responsable de esta comunidad');
    if (input.issuer_version !== issuerVersion(issuer)) throw new HttpError(409, 'El responsable cambió. Actualice y confirme antes de activar la firma.', 'CERTIFICATE_SIGNING_ISSUER_CHANGED');
    const current = await readCertificateSigner(id); const bundle = file.toString('base64'); const issuerBinding = binding(issuer);
    if (current.record?.active && current.record.bundle === bundle && current.record.passphrase === input.passphrase && same(current.record.issuer_binding, issuerBinding)) return { changed: false, version: current.version, certificate };
    if (version !== current.version) throw new HttpError(409, 'La firma cambió. Actualice y revise antes de guardar.', 'CERTIFICATE_SIGNING_CHANGED');
    const saved = await writeCertificateSigner({ community_id: id, active: true, bundle, passphrase: input.passphrase, issuer_binding: issuerBinding, updated_at: new Date().toISOString(), updated_by: actor.id });
    return { changed: true, version: saved, certificate };
  });
}
export async function disableCertificateSigning(input: Row) {
  const actor = requireUsersManager(); const version = expectedVersion(input); const id = signatureScope();
  requireDocumentStorage();
  if (Object.keys(input).some(key => key !== 'expected_version')) throw new HttpError(400, 'Solicitud de firma no válida');
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id); const current = await readCertificateSigner(id);
    if (!current.record?.active) return { changed: false, version: current.version };
    if (version !== current.version) throw new HttpError(409, 'La firma cambió. Actualice y revise antes de desactivar.', 'CERTIFICATE_SIGNING_CHANGED');
    return { changed: true, version: await writeCertificateSigner({ ...current.record, active: false, updated_at: new Date().toISOString(), updated_by: actor.id }) };
  });
}
export async function signatureForCertificate(issuer: Row, registeredIdentifier: boolean, information: CertificateCommunityInformation) {
  const id = signatureScope();
  if (registeredIdentifier) return certificateSignature(await systemSigningMaterial(id, information.name), true, information);
  const { record } = await readCertificateSigner(id);
  if (!record?.active) return certificateSignature(await systemSigningMaterial(id, information.name), true, information);
  if (!same(record.issuer_binding, binding(issuer))) throw new HttpError(409, 'El responsable cambió. Administración debe autorizar nuevamente la firma de esta comunidad.');
  try { return certificateSignature({ bundle: Buffer.from(record.bundle, 'base64'), passphrase: record.passphrase }, false, information); }
  catch { throw new HttpError(409, 'El certificado de firma necesita revisión. No se emitió un documento sin firmar.'); }
}
