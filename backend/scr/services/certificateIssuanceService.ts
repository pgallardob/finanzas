import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { db, type Queryable, type Row } from '../config/database.js';
import { certificateReady, requireCertificateSchema } from '../config/certificateSchema.js';
import { communityScope } from '../config/communityScope.js';
import { can, currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord, text } from '../http/handlers.js';
import { lockUsersManager, requireUsersManager } from './usersService.js';
import { uploadDirectory } from './uploadService.js';
import { renderCertificatePdf } from './certificatePdf.js';
import { signatureForCertificate } from './certificateSignatureService.js';
import { certificateCommunityInformation } from './certificateCommunityCard.js';
import { paymentSelection, paymentSnapshotDetails } from './paymentsService.js';
import { documentStorageEnabled, requireDocumentReference, requireDocumentStorage } from '../config/documentStorage.js';

async function issuedPdf(type: string, snapshot: Row, logo?: Buffer) {
  const signature = await signatureForCertificate(snapshot.issuer, snapshot.review === true, certificateCommunityInformation(snapshot));
  const bytes = await renderCertificatePdf(type, snapshot, logo, signature);
  return signature.seal ? signature.seal(bytes) : bytes;
}

export const certificateTemplates = [{ code: 'residency', label: 'Certificado de residencia' }, { code: 'debt_status', label: 'Certificado de situación de deuda' }];
export const certificateTemplateVersion = 'cl-certificates-2026-11-v1';
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const version = (value: unknown) => value == null ? null : createHash('sha256').update(JSON.stringify(value)).digest('hex');
function field(value: unknown, label: string, maximum = 200) {
  const result = text(value, label).normalize('NFC');
  if (result.length > maximum || /[\x00-\x1f\x7f]/.test(result)) throw new HttpError(400, label + ' contiene caracteres o longitud no admitidos');
  return result;
}
export function certificateRut(value: unknown, label = 'RUT') {
  const normalized = field(value, label, 20).replace(/[.\s-]/g, '').toUpperCase();
  if (!/^[1-9]\d{0,7}[0-9K]$/.test(normalized)) throw new HttpError(400, label + ' no válido');
  const body = normalized.slice(0, -1); const digit = normalized.slice(-1); let sum = 0; let factor = 2;
  for (const number of [...body].reverse()) { sum += Number(number) * factor; factor = factor === 7 ? 2 : factor + 1; }
  const check = 11 - sum % 11; const expected = check === 11 ? '0' : check === 10 ? 'K' : String(check);
  if (digit !== expected) throw new HttpError(400, label + ' tiene un dígito verificador incorrecto');
  return body.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + digit;
}
function access() {
  const actor = currentUser();
  if (!can(actor, 'portal.certificates') && !can(actor, 'certificates.read')) throw new HttpError(403, 'No tiene permiso para solicitar certificados');
  return actor;
}
const templatesFor = (actor: ReturnType<typeof currentUser>) => certificateTemplates.filter(template => template.code !== 'debt_status' || can(actor, 'portal.certificates') || can(actor, 'certificates.financial'));
const normalizedRutSql = (value: string) => `regexp_replace(upper(${value}),'[.[:space:]-]','','g')`;
const eligibility = `cp.active AND cr.active AND cr.verified_at>=pp.created_at AND p.occupancy_status IS DISTINCT FROM 'vacant' AND (
  cr.relationship='resident' OR (cr.relationship='owner' AND p.occupancy_status='owner_occupied' AND EXISTS(
    SELECT 1 FROM owners o WHERE o.rut=p.owner_rut AND o.active AND o.deleted_at IS NULL AND ${normalizedRutSql('o.rut')}=${normalizedRutSql('cp.rut')}))
  OR (cr.relationship='tenant' AND EXISTS(SELECT 1 FROM tenant_history h JOIN tenants t ON t.rut=h.tenant_rut
    WHERE h.property_id=p.id AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL AND t.status<>'inactivo'
      AND ${normalizedRutSql('t.rut')}=${normalizedRutSql('cp.rut')})))`;
const ownFrom = `FROM properties p JOIN profile_properties pp ON pp.property_id=p.id AND pp.profile_id=$1
  LEFT JOIN certificate_people cp ON cp.profile_id=pp.profile_id LEFT JOIN certificate_residences cr ON cr.profile_id=pp.profile_id AND cr.property_id=p.id`;
const ownWhere = 'WHERE p.active AND p.deleted_at IS NULL';
async function issuerRow(client: Queryable) { return (await client.query('SELECT i.*,i.xmin::text AS revision FROM certificate_issuers i WHERE singleton'))[0] || null; }
async function personRow(client: Queryable, profileId: string) {
  const person = (await client.query('SELECT cp.*,cp.xmin::text AS revision FROM certificate_people cp WHERE profile_id=$1', [profileId]))[0] || null;
  const residences = await client.query('SELECT r.*,r.xmin::text AS revision FROM certificate_residences r WHERE profile_id=$1 ORDER BY property_id', [profileId]);
  return { person, residences, version: version(person ? [person, residences] : null) };
}
export async function issuanceOptions() {
  const actor = access();
  return db.transaction(async client => {
    if (!await certificateReady(client)) return { ready: false, templates: templatesFor(actor), person: null, units: [], issuer_configured: false };
    const issuer = await issuerRow(client); const { person } = await personRow(client, actor.id);
    const units = person?.active ? await client.query(`SELECT p.id,p.unit_number,cr.relationship,coalesce((${eligibility}),false) AS residency_allowed ${ownFrom} ${ownWhere} ORDER BY p.catalog_order,p.unit_number,p.id`, [actor.id]) : [];
    return { ready: true, templates: templatesFor(actor), template_version: certificateTemplateVersion, issuer_configured: !!issuer,
      logo_url: documentStorageEnabled() && issuer?.logo_file_id ? '/api/certificate-issuance/logo?community_id=' + communityScope()?.id : null,
      person: person?.active ? { full_name: person.full_name, rut: person.rut } : null, units };
  });
}
export async function certificateLogo() {
  access();
  requireDocumentStorage();
  const file = await db.transaction(async client => {
    await requireCertificateSchema(client);
    return requireRecord((await client.query('SELECT f.* FROM certificate_issuers i JOIN files f ON f.id=i.logo_file_id WHERE i.singleton'))[0], 'Logo');
  });
  if (!/^community-logos\/[a-f0-9-]{36}\.(png|jpg)$/.test(file.path) || !['image/png', 'image/jpeg'].includes(file.mime_type) || file.bucket !== 'local') throw new HttpError(404, 'Logo no encontrado');
  let bytes: Buffer; try { bytes = await readFile(path.join(uploadDirectory(), file.path)); } catch { throw new HttpError(404, 'Logo no encontrado'); }
  return { bytes, mime: file.mime_type };
}
export async function issuanceAdmin() {
  const actor = requireUsersManager();
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id, false); await requireCertificateSchema(client);
    const issuer = await issuerRow(client);
    const people = await client.query(`SELECT p.id,p.full_name,p.email,cp.full_name AS verified_name,cp.rut,cp.active AS verified_active,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',pr.id,'unit_number',pr.unit_number) ORDER BY pr.catalog_order,pr.id)
        FROM profile_properties pp JOIN properties pr ON pr.id=pp.property_id WHERE pp.profile_id=p.id AND pr.active AND pr.deleted_at IS NULL),'[]'::jsonb) AS properties
      FROM public.profiles p LEFT JOIN certificate_people cp ON cp.profile_id=p.id WHERE p.active AND p.disabled_at IS NULL
      AND (p.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.profile_id=p.id AND pc.community_id=$1 AND pc.active))
      ORDER BY lower(p.full_name),p.id`, [communityScope()?.id]);
    const ids = people.map(row => row.id);
    const identities = await client.query('SELECT cp.*,cp.xmin::text AS revision FROM certificate_people cp WHERE profile_id=ANY($1::uuid[])', [ids]);
    const residences = await client.query('SELECT r.*,r.xmin::text AS revision FROM certificate_residences r WHERE profile_id=ANY($1::uuid[]) ORDER BY property_id', [ids]);
    const models = people.map(row => {
      const person = identities.find(identity => identity.profile_id === row.id) || null;
      const links = residences.filter(link => link.profile_id === row.id);
      return { ...row, person, residences: links, version: version(person ? [person, links] : null) };
    });
    return { issuer, issuer_version: version(issuer), people: models };
  });
}
export async function saveCertificateIssuer(input: Row) {
  const actor = requireUsersManager();
  const data = { rut: certificateRut(input?.rut, 'RUT de comunidad'), address: field(input?.address, 'Dirección', 300), city: field(input?.city, 'Comuna / ciudad', 120),
    responsible_name: field(input?.responsible_name, 'Nombre del responsable'), responsible_rut: certificateRut(input?.responsible_rut, 'RUT del responsable'),
    responsible_title: field(input?.responsible_title, 'Cargo', 120), logo_file_id: input?.logo_file_id || null };
  if (data.logo_file_id !== null && !uuid(data.logo_file_id)) throw new HttpError(400, 'Logo no válido');
  if (!Object.hasOwn(input, 'expected_version')) throw new HttpError(400, 'Falta la versión consultada de la configuración');
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id); await requireCertificateSchema(client);
    const current = await issuerRow(client);
    if (current && Object.entries(data).every(([key, value]) => current[key] === value)) return { issuer: current, version: version(current), changed: false };
    if (input.expected_version !== version(current)) throw new HttpError(409, 'La configuración cambió. Actualice y revise antes de guardar.', 'CERTIFICATE_CONFIGURATION_CHANGED');
    requireDocumentReference(data.logo_file_id, current?.logo_file_id);
    if (data.logo_file_id && documentStorageEnabled()) {
      const file = requireRecord((await client.query('SELECT * FROM files WHERE id=$1 FOR SHARE', [data.logo_file_id]))[0], 'Logo');
      if (!/^community-logos\/[a-f0-9-]{36}\.(png|jpg)$/.test(file.path) || !['image/png','image/jpeg'].includes(file.mime_type) || file.bucket !== 'local' || file.size_bytes > 1024 * 1024) throw new HttpError(400, 'Use un logo PNG o JPEG de hasta 1 MB cargado en esta comunidad');
    }
    const keys = Object.keys(data); const values = Object.values(data);
    await client.query(`INSERT INTO certificate_issuers(${keys.join(',')},updated_by) VALUES(${values.map((_, index) => '$' + (index + 1)).join(',')},$${values.length + 1})
      ON CONFLICT(singleton) DO UPDATE SET ${keys.map(key => key + '=excluded.' + key).join(',')},updated_by=excluded.updated_by`, [...values, actor.id]);
    const saved = await issuerRow(client); return { issuer: saved, version: version(saved), changed: true };
  });
}
export async function saveCertificatePerson(profileId: string, input: Row) {
  const actor = requireUsersManager();
  if (!uuid(profileId) || !input || input.confirmed !== true || !Object.hasOwn(input, 'expected_version') || typeof input.active !== 'boolean') throw new HttpError(400, 'Confirme expresamente la identidad y residencia con su versión consultada');
  const fullName = field(input.full_name, 'Nombre legal del residente'); const rut = certificateRut(input.rut, 'RUT del residente');
  const desired = input.residences;
  if (!Array.isArray(desired) || desired.length > 500 || desired.some(row => !uuid(row?.property_id) || !['owner','tenant','resident'].includes(row.relationship))
    || new Set(desired.map(row => row.property_id)).size !== desired.length || (!input.active && desired.length)) throw new HttpError(400, 'Residencias verificadas no válidas');
  return db.transaction(async client => {
    await lockUsersManager(client, actor.id); await requireCertificateSchema(client);
    requireRecord((await client.query(`SELECT p.id FROM public.profiles p WHERE p.id=$1 AND p.active AND p.disabled_at IS NULL
      AND (p.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.profile_id=p.id AND pc.community_id=$2 AND pc.active)) FOR SHARE`, [profileId, communityScope()?.id]))[0], 'Cuenta autorizada');
    const current = await personRow(client, profileId);
    const assignments = await client.query(`SELECT p.*,pp.created_at::text AS assignment_stamp,EXISTS(SELECT 1 FROM certificate_residences r
      WHERE r.profile_id=pp.profile_id AND r.property_id=p.id AND r.active AND r.verified_at>=pp.created_at) AS certificate_current FROM profile_properties pp JOIN properties p ON p.id=pp.property_id
      WHERE pp.profile_id=$1 AND p.active AND p.deleted_at IS NULL FOR SHARE OF p,pp`, [profileId]);
    for (const residence of desired) {
      const unit = assignments.find(row => row.id === residence.property_id);
      if (!unit || unit.occupancy_status === 'vacant') throw new HttpError(400, 'Verifique una unidad habitada y actualmente autorizada para esa cuenta. No se asignan accesos desde este formulario.');
      if (residence.relationship === 'owner') {
        const [owner] = await client.query(`SELECT rut FROM owners WHERE rut=$1 AND active AND deleted_at IS NULL AND ${normalizedRutSql('rut')}=${normalizedRutSql('$2::text')}`, [unit.owner_rut, rut]);
        if (!owner || unit.occupancy_status !== 'owner_occupied') throw new HttpError(400, 'No hay un propietario residente registrado que coincida con ese RUT');
      }
      if (residence.relationship === 'tenant' && !(await client.query(`SELECT h.id FROM tenant_history h JOIN tenants t ON t.rut=h.tenant_rut
        WHERE h.property_id=$1 AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL AND t.status<>'inactivo' AND ${normalizedRutSql('t.rut')}=${normalizedRutSql('$2::text')}`, [unit.id, rut])).length) throw new HttpError(400, 'No hay un arriendo vigente registrado que coincida con ese RUT');
    }
    const sameIdentity = current.person && current.person.full_name === fullName && current.person.rut === rut && current.person.active === input.active;
    const activeRows = current.residences.filter(row => row.active);
    const sameResidences = activeRows.length === desired.length && desired.every(row => activeRows.some(saved => saved.property_id === row.property_id && saved.relationship === row.relationship
      && assignments.find(unit => unit.id === row.property_id)!.certificate_current === true));
    if (sameIdentity && sameResidences) return { ...current, changed: false };
    if (input.expected_version !== current.version) throw new HttpError(409, 'La verificación cambió. Actualice y revise antes de guardar.', 'CERTIFICATE_PERSON_CHANGED');
    if (!sameIdentity) await client.query(`INSERT INTO certificate_people(profile_id,full_name,rut,active,verified_by) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(profile_id) DO UPDATE SET full_name=excluded.full_name,rut=excluded.rut,active=excluded.active,verified_by=excluded.verified_by,verified_at=now()`, [profileId, fullName, rut, input.active, actor.id]);
    await client.query('UPDATE certificate_residences SET active=false,verified_by=$3 WHERE profile_id=$1 AND active AND NOT(property_id=ANY($2::uuid[]))', [profileId, desired.map(row => row.property_id), actor.id]);
    for (const residence of desired) await client.query(`INSERT INTO certificate_residences(profile_id,property_id,relationship,verified_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(profile_id,property_id) DO UPDATE SET active=true,relationship=excluded.relationship,verified_by=excluded.verified_by,verified_at=now()
      WHERE NOT certificate_residences.active OR certificate_residences.relationship<>excluded.relationship OR $5 OR certificate_residences.verified_at<$6::timestamptz`,
    [profileId, residence.property_id, residence.relationship, actor.id, !sameIdentity, assignments.find(unit => unit.id === residence.property_id)!.assignment_stamp]);
    return { ...await personRow(client, profileId), changed: true };
  });
}
export async function certificateDownload(type: string, propertyId: string) {
  const actor = access();
  if (!uuid(propertyId) || !certificateTemplates.some(template => template.code === type)) throw new HttpError(400, 'Seleccione el tipo y una unidad verificada');
  if (!templatesFor(actor).some(template => template.code === type)) throw new HttpError(403, 'No tiene permiso para solicitar este tipo de certificado');
  const snapshot = await db.transaction(async client => {
    await requireCertificateSchema(client);
    const balances = type === 'debt_status' ? `coalesce((SELECT sum(b.balance)::bigint FROM charge_balances b WHERE b.property_id=p.id),0)::bigint AS pending,
      coalesce((SELECT sum(b.balance)::bigint FROM charge_balances b WHERE b.property_id=p.id AND b.due_date<current_date),0)::bigint AS overdue` : '0::bigint AS pending,0::bigint AS overdue';
    // A single statement takes one coherent MVCC snapshot for identity, issuer,
    // current residence, amounts and the canonical database cut-off date.
    const row = requireRecord((await client.query(`SELECT p.id,p.unit_number,(${eligibility}) AS eligible,to_jsonb(cp) AS person,to_jsonb(i) AS issuer,
      c.name AS community_name,c.type AS community_type,c.unit_count AS community_unit_count,(i.singleton IS TRUE) AS issuer_registered,current_date::text AS as_of,lf.path AS logo_path,lf.mime_type AS logo_mime,
      ${balances}
      ${ownFrom} LEFT JOIN certificate_issuers i ON i.singleton LEFT JOIN files lf ON lf.id=i.logo_file_id
      JOIN public.communities c ON c.id=$3 ${ownWhere} AND p.id=$2`, [actor.id, propertyId, communityScope()?.id]))[0], 'Unidad autorizada');
    if (!row.person?.active || (type === 'residency' && !row.eligible)) throw new HttpError(409, 'La Administración debe verificar su identidad y, para residencia, dónde vive actualmente.', 'CERTIFICATE_RESIDENCE_REQUIRED');
    if (!row.issuer) throw new HttpError(409, 'La Administración debe completar los datos de emisión de esta comunidad.', 'CERTIFICATE_ISSUER_REQUIRED');
    for (const key of ['pending','overdue']) if (!Number.isSafeInteger(row[key]) || row[key] < 0) throw new HttpError(503, 'No se pudo verificar el saldo registrado. No se emitió el certificado.');
    if (row.overdue > row.pending) throw new HttpError(503, 'Los saldos no son coherentes. No se emitió el certificado.');
    return row;
  });
  let logo: Buffer | undefined;
  if (documentStorageEnabled() && snapshot.issuer.logo_file_id) {
    if (!/^community-logos\/[a-f0-9-]{36}\.(png|jpg)$/.test(snapshot.logo_path || '') || !['image/png','image/jpeg'].includes(snapshot.logo_mime)) throw new HttpError(409, 'El logo configurado no es válido');
    try { logo = await readFile(path.join(uploadDirectory(), snapshot.logo_path)); } catch { throw new HttpError(409, 'No se encontró el logo configurado. La Administración debe revisarlo.'); }
  }
  return { bytes: await issuedPdf(type, snapshot, logo), filename: type === 'residency' ? 'certificado-de-residencia.pdf' : 'certificado-de-situacion-de-deuda.pdf' };
}

// These reserved identifiers belong to the existing review fixture, not legal identities.
const isReviewIdentifier = (value: string) => /^(?:PRUEBA-PROP-00[12]|PRUEBA-ARR-003)$/.test(value);
const reviewUnitSql = ` AND EXISTS(SELECT 1 FROM review_fixture_units rf JOIN owners ro ON ro.rut=p.owner_rut
  WHERE rf.property_id=p.id AND ro.active AND ro.deleted_at IS NULL AND ro.rut IN ('PRUEBA-PROP-001','PRUEBA-PROP-002')
    AND ro.address LIKE '[DATOS DE PRUEBA - REVISION]%'
    AND ((rf.fixture_key='review-unit-1' AND $2::text='PRUEBA-PROP-001')
      OR (rf.fixture_key IN ('review-unit-2','review-unit-3') AND $2::text='PRUEBA-PROP-002')
      OR (rf.fixture_key='review-unit-3' AND $2::text='PRUEBA-ARR-003')))`;
function rutInput(input: Row, download = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !(download ? ['rut','type','property_id'] : ['rut']).includes(key))) throw new HttpError(400, 'Solicitud de certificado no válida');
  const value = field(input.rut, 'RUT', 20).toUpperCase();
  return isReviewIdentifier(value) ? value : certificateRut(value);
}
export const normalizeDocumentRut = (value: unknown) => rutInput({rut:value});
export async function registeredRutFacts(client: Queryable, rut: string, type?: string, propertyId?: string,
  documents: { financial?: boolean; paymentId?: string } = {}) {
  const actor = access(); await requireCertificateSchema(client);
  const review = isReviewIdentifier(rut);
  const matching = (column: string) => review ? `${column}=$2::text` : `${normalizedRutSql(column)}=${normalizedRutSql('$2::text')}`;
  const ownDebt = can(actor, 'portal.certificates') || can(actor, 'certificates.financial');
  const delegatedResidence = can(actor, 'certificates.manage'); const delegatedDebt = can(actor, 'certificates.financial');
  const staffFinancial = !!documents.financial && can(actor,'finance.read');
  const ownFinancial = !!documents.financial && (can(actor,'portal.read') || staffFinancial);
  const branches = [`SELECT p.id,p.unit_number,cp.full_name,0 AS source_rank,coalesce((${eligibility}),false) AS residency_allowed,true AS can_residency,${ownDebt} AS can_debt
    ,${ownFinancial} AS can_finance
    ${ownFrom} ${ownWhere} AND cp.active AND NOT ${review} AND ${matching('cp.rut')}`];
  if ((delegatedResidence || delegatedDebt || staffFinancial) && can(actor, 'owners.read')) branches.push(`SELECT p.id,p.unit_number,o.full_name,30 AS source_rank,
    (p.occupancy_status='owner_occupied') AS residency_allowed,${delegatedResidence} AS can_residency,${delegatedDebt} AS can_debt,${staffFinancial} AS can_finance
    FROM owners o JOIN properties p ON p.owner_rut=o.rut WHERE o.active AND o.deleted_at IS NULL AND p.active AND p.deleted_at IS NULL
      AND ${matching('o.rut')}${review ? reviewUnitSql : ''}`);
  if ((delegatedResidence || delegatedDebt || staffFinancial) && can(actor, 'tenants.read')) branches.push(`SELECT p.id,p.unit_number,t.full_name,20 AS source_rank,
    (p.occupancy_status IS DISTINCT FROM 'vacant') AS residency_allowed,${delegatedResidence} AS can_residency,${delegatedDebt} AS can_debt,${staffFinancial} AS can_finance
    FROM tenants t JOIN tenant_history h ON h.tenant_rut=t.rut JOIN properties p ON p.id=h.property_id
    WHERE t.active AND t.deleted_at IS NULL AND t.status<>'inactivo' AND h.active AND h.end_date IS NULL AND h.start_date<=current_date
      AND p.active AND p.deleted_at IS NULL AND ${matching('t.rut')}${review ? reviewUnitSql : ''}`);
  if (actor.role === 'super_admin' && !review) branches.push(`SELECT p.id,p.unit_number,cp.full_name,10 AS source_rank,
    coalesce((${eligibility}),false) AS residency_allowed,true AS can_residency,true AS can_debt,${staffFinancial} AS can_finance
    ${ownFrom.replace('pp.profile_id=$1', 'pp.profile_id<>$1')} JOIN public.profiles subject ON subject.id=cp.profile_id
    ${ownWhere} AND cp.active AND subject.active AND subject.disabled_at IS NULL AND ${normalizedRutSql('cp.rut')}=${normalizedRutSql('$2::text')}
      AND (subject.role='super_admin' OR EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.profile_id=subject.id AND pc.community_id=$3 AND pc.active))`);
  const balances = type === 'debt_status' ? `coalesce((SELECT sum(b.balance)::bigint FROM charge_balances b WHERE b.property_id=d.id),0)::bigint AS pending,
    coalesce((SELECT sum(b.balance)::bigint FROM charge_balances b WHERE b.property_id=d.id AND b.due_date<current_date),0)::bigint AS overdue` : '0::bigint AS pending,0::bigint AS overdue';
  const payment = documents.paymentId ? `,CASE WHEN d.can_finance THEN (SELECT to_jsonb(snapshot) FROM (
    ${paymentSelection(paymentSnapshotDetails)} AND pay.property_id=d.id AND pay.id=$5::uuid AND (${staffFinancial} OR pay.created_by=$1)) snapshot) END AS payment_record`
    : documents.financial ? `,CASE WHEN d.can_finance THEN coalesce((SELECT jsonb_agg(to_jsonb(snapshot) ORDER BY snapshot.payment_date DESC,snapshot.id) FROM (
      SELECT pay.id,pay.payment_date,pay.amount,pay.status FROM payments pay WHERE pay.property_id=d.id AND pay.deleted_at IS NULL
      AND (${staffFinancial} OR pay.created_by=$1) ORDER BY pay.payment_date DESC,pay.id LIMIT 1001) snapshot),'[]'::jsonb) ELSE '[]'::jsonb END AS payment_records` : '';
  const values = [actor.id,rut,communityScope()?.id,propertyId || null,...(documents.paymentId?[documents.paymentId]:[])];
  return client.query(`WITH candidates AS (${branches.join(' UNION ALL ')}) SELECT d.*,(SELECT jsonb_build_object('id',u.id,'unit_number',u.unit_number,'active',u.active,'occupancy_status',u.occupancy_status,'commercial_status',u.commercial_status) FROM properties u WHERE u.id=d.id) AS unit_reference,c.name AS community_name,c.type AS community_type,c.unit_count AS community_unit_count,(i.singleton IS TRUE) AS issuer_registered,to_jsonb(i) AS issuer,current_date::text AS as_of,${review} AS review,
    lf.path AS logo_path,lf.mime_type AS logo_mime,${balances}${payment} FROM public.communities c LEFT JOIN certificate_issuers i ON i.singleton
    LEFT JOIN files lf ON lf.id=i.logo_file_id LEFT JOIN candidates d ON true WHERE c.id=$3 AND ($4::uuid IS NULL OR d.id=$4)
    ORDER BY d.unit_number,d.source_rank,d.id`, values);
}
export function registeredRutSubject(rows: Row[], rut: string): { status: string; person: Row | null; units: Row[] } {
  const subjects=rows.filter(row=>typeof row.full_name==='string' && row.full_name.trim());
  if (!subjects.length) return {status:'not_found',person:null,units:[]};
  const verified=subjects.filter(row=>row.source_rank<20);const source=verified.length?verified:subjects;
  const names=new Set(source.map(row=>row.full_name.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es-CL')));
  if (names.size!==1) return {status:'review_required',person:null,units:[]};
  const units=new Map<string,Row>();
  for(const row of subjects){if(!units.has(row.id))units.set(row.id,{id:row.id,unit_number:row.unit_number,residency:false,debt_status:false,financial:false});
    const unit=units.get(row.id)!;unit.residency ||= !!row.can_residency && !!row.residency_allowed;unit.debt_status ||= !!row.can_debt;unit.financial ||= !!row.can_finance;}
  return {status:'ready',person:{full_name:source[0].full_name,rut},units:[...units.values()]};
}
function rutResult(rows: Row[], rut: string) {
  const base = { person: null as Row | null, documents: [] as Row[], community_name: rows[0]?.community_name || '', logo_url: null as string | null, preview: rows[0]?.review === true };
  if (documentStorageEnabled() && rows[0]?.issuer?.logo_file_id) base.logo_url = '/api/certificate-issuance/logo?community_id=' + communityScope()?.id;
  if (rows.length && !rows[0].issuer && !base.preview) return { ...base, status: 'unavailable', unavailable_reason:'issuer' };
  const subjects = rows.filter(row => typeof row.full_name === 'string' && row.full_name.trim());
  if (!subjects.length) return { ...base, status: 'not_found' };
  // A verified identity outranks a contact label, never a name/email guess.
  // Incompatible names at the same trust level require registry correction.
  const verified = subjects.filter(row => row.source_rank < 20); const source = verified.length ? verified : subjects;
  const names = new Set(source.map(row => row.full_name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleUpperCase('es-CL')));
  if (names.size !== 1) return { ...base, status: 'review_required' };
  const units = new Map<string, Row>();
  for (const row of subjects) {
    if (!units.has(row.id)) units.set(row.id, { id: row.id, unit_number: row.unit_number,unit_reference:row.unit_reference, residency: false, debt_status: false });
    const unit = units.get(row.id)!; unit.residency ||= !!row.can_residency && !!row.residency_allowed; unit.debt_status ||= !!row.can_debt;
  }
  const documents = [];
  for (const unit of units.values()) for (const template of certificateTemplates) if (unit[template.code]) documents.push({ type: template.code, label: template.label, property_id: unit.id, unit_number: unit.unit_number,unit_reference:unit.unit_reference });
  if (!documents.length) return { ...base, status: 'review_required' };
  return { ...base, status: 'ready', person: { full_name: source[0].full_name, rut }, documents };
}
export async function lookupCertificateRut(input: Row) {
  access(); const rut = rutInput(input);
  return db.transaction(async client => {
    if (!await certificateReady(client)) return { status: 'unavailable', unavailable_reason:'capability', person: null, documents: [], community_name: '', logo_url: null };
    return rutResult(await registeredRutFacts(client, rut), rut);
  });
}
export async function requestCertificateRut(input: Row) {
  const actor = access(); const rut = rutInput(input, true); const type = input.type;
  if (!uuid(input.property_id) || !certificateTemplates.some(template => template.code === type)) throw new HttpError(400, 'Seleccione uno de los certificados disponibles');
  if (type === 'debt_status' && !can(actor, 'portal.certificates') && !can(actor, 'certificates.financial')) throw new HttpError(403, 'No tiene permiso para solicitar este tipo de certificado');
  const snapshot = await db.transaction(async client => {
    const rows = await registeredRutFacts(client, rut, type, input.property_id); const result = rutResult(rows, rut);
    if (result.status === 'unavailable') throw new HttpError(409, 'El servicio no está disponible: faltan datos de la comunidad que debe completar Administración.', 'CERTIFICATE_ISSUER_REQUIRED');
    if (result.status === 'not_found') throw new HttpError(404, 'No se encontró un certificado disponible para esta solicitud');
    if (result.status !== 'ready' || !result.documents.some(document => document.type === type && document.property_id === input.property_id)) throw new HttpError(409, 'Los datos de este certificado necesitan revisión de Administración.', 'CERTIFICATE_RESIDENCE_REQUIRED');
    const row = rows.find(row => row.id === input.property_id)!;
    if (!Number.isSafeInteger(row.pending) || !Number.isSafeInteger(row.overdue) || row.pending < 0 || row.overdue < 0 || row.overdue > row.pending) throw new HttpError(503, 'No se pudo verificar la situación registrada. No se emitió el certificado.');
    return { ...row, person: result.person, issuer: row.issuer || (result.preview ? {
      rut: 'Pendiente de registro', address: 'Pendiente de registro', city: 'Pendiente de registro',
      responsible_name: 'Pendiente de registro', responsible_rut: 'Pendiente de registro', responsible_title: 'Pendiente de registro'
    } : null) } as Row;
  });
  let logo: Buffer | undefined;
  if (documentStorageEnabled() && snapshot.issuer.logo_file_id) {
    if (!/^community-logos\/[a-f0-9-]{36}\.(png|jpg)$/.test(snapshot.logo_path || '') || !['image/png','image/jpeg'].includes(snapshot.logo_mime)) throw new HttpError(409, 'Administración debe revisar el logo de la comunidad');
    try { logo = await readFile(path.join(uploadDirectory(), snapshot.logo_path)); } catch { throw new HttpError(409, 'Administración debe revisar el logo de la comunidad'); }
  }
  const filename = type === 'residency' ? 'certificado-de-residencia.pdf' : 'certificado-de-situacion-de-deuda.pdf';
  return { bytes: await issuedPdf(type, snapshot, logo), filename };
}
