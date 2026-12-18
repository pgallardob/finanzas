import { db, type Queryable, type Row } from '../config/database.js';
import { laborReady, requireLabor } from '../config/laborSchema.js';
import { currentUser } from '../auth/context.js';
import { date, requireRecord, text } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { insert, update } from './repository.js';
import { normalizeContractDraft, CONTRACT_TEMPLATE_VERSION } from './employeeContractTemplates.js';
import { requireDocumentStorage } from '../config/documentStorage.js';

export const getLaborCapabilities = async () => ({ ready: await laborReady(), templateVersion: CONTRACT_TEMPLATE_VERSION });
const stable = (value: any): string => JSON.stringify(value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, JSON.parse(stable(value[key]))])) : value);
function operation(resource: 'employee-contract-drafts' | 'employee-vacations') {
  const id = creationOperationId(resource); if (!id) throw new HttpError(400, 'Falta la clave de operación', 'IDEMPOTENCY_KEY_REQUIRED'); return id;
}
function replay(existing: Row, data: Row, keys: string[]) {
  if (existing.deleted_at) throw new HttpError(409, 'Este intento ya fue registrado y cancelado. No se creó otro.', 'IDEMPOTENCY_ARCHIVED');
  if (keys.some(key => stable(existing[key] ?? null) !== stable(data[key] ?? null))) throw new HttpError(409, 'Este intento ya corresponde a otros datos. Revise el historial.', 'IDEMPOTENCY_CONFLICT');
  const context = requestOperation(); if (context) context.replayed = true; return existing;
}
async function insertOnce(client: Queryable, table: 'employee_contract_drafts' | 'employee_vacations' | 'employee_licenses', data: Row, comparison: string[]) {
  const columns = Object.keys(data);
  const [saved] = await client.query(`INSERT INTO "${table}" (${columns.map(key => `"${key}"`).join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT(id) DO NOTHING RETURNING *`, Object.values(data));
  if (saved) return saved;
  return replay(requireRecord((await client.query(`SELECT * FROM "${table}" WHERE id=$1 FOR UPDATE`, [data.id]))[0]), data, comparison);
}
export const getContractDrafts = (rut: string) => db.transaction(async client => {
  await requireLabor(client); return client.query('SELECT * FROM employee_contract_drafts WHERE employee_rut=$1 AND deleted_at IS NULL ORDER BY created_at DESC,id', [rut]);
});
export const getContractDraft = (id: string) => db.transaction(async client => {
  await requireLabor(client); return requireRecord((await client.query('SELECT * FROM employee_contract_drafts WHERE id=$1 AND deleted_at IS NULL', [id]))[0], 'Borrador');
});
export const createContractDraft = (rut: string, input: Row) => db.transaction(async client => {
  await requireLabor(client); const id = operation('employee-contract-drafts');
  const person = requireRecord((await client.query('SELECT * FROM employees WHERE rut=$1 FOR UPDATE', [rut]))[0], 'Empleado');
  const data = { ...normalizeContractDraft(input, person), employee_rut: rut };
  const [existing] = await client.query('SELECT * FROM employee_contract_drafts WHERE id=$1 FOR UPDATE', [id]);
  const keys = ['employee_rut', 'contract_type', 'terms', 'template_version']; if (existing) return replay(existing, data, keys);
  if (person.deleted_at) throw new HttpError(409, 'La ficha del empleado fue dada de baja');
  return insertOnce(client, 'employee_contract_drafts', { id, ...data, created_by: currentUser().id }, keys);
});

function period(input: Row) {
  const start = date(input.start_date, 'Inicio'); const end = date(input.end_date, 'Término');
  if (end < start) throw new HttpError(400, 'El término no puede ser anterior al inicio'); return { start, end };
}
async function unavailability(client: Queryable, person: Row, start: string, end: string) {
  if (!person.active || person.deleted_at || !['activo', 'licencia'].includes(person.status)) return 'La ficha no está activa';
  if (person.start_date && person.start_date > start || person.end_date && person.end_date < end || person.termination_date && person.termination_date < end) return 'Fuera de las fechas de contratación informadas';
  if ((await client.query(`SELECT id FROM employee_licenses WHERE employee_rut=$1 AND status='active' AND deleted_at IS NULL AND start_date<=$3::date AND end_date>=$2::date LIMIT 1`, [person.rut, start, end])).length) return 'Tiene una licencia en el período';
  if ((await client.query(`SELECT id FROM employee_vacations WHERE (employee_rut=$1 OR replacement_rut=$1) AND status='scheduled' AND deleted_at IS NULL AND start_date<=$3::date AND end_date>=$2::date LIMIT 1`, [person.rut, start, end])).length) return 'Tiene vacaciones o un reemplazo asignado en el período';
  return '';
}
export const getReplacements = (rut: string, query: Row) => db.transaction(async client => {
  await requireLabor(client); const { start, end } = period(query);
  requireRecord((await client.query('SELECT rut FROM employees WHERE rut=$1', [rut]))[0], 'Empleado');
  const people = await client.query(`SELECT e.rut,e.full_name,e.position,CASE
    WHEN NOT e.active OR e.status NOT IN ('activo','licencia') THEN 'La ficha no está activa'
    WHEN e.start_date>$2::date OR e.end_date<$3::date OR e.termination_date<$3::date THEN 'Fuera de las fechas de contratación informadas'
    WHEN EXISTS(SELECT 1 FROM employee_licenses l WHERE l.employee_rut=e.rut AND l.status='active' AND l.deleted_at IS NULL AND l.start_date<=$3::date AND l.end_date>=$2::date) THEN 'Tiene una licencia en el período'
    WHEN EXISTS(SELECT 1 FROM employee_vacations v WHERE (v.employee_rut=e.rut OR v.replacement_rut=e.rut) AND v.status='scheduled' AND v.deleted_at IS NULL AND v.start_date<=$3::date AND v.end_date>=$2::date) THEN 'Tiene vacaciones o un reemplazo asignado en el período'
    ELSE '' END AS reason FROM employees e WHERE e.rut<>$1 AND e.deleted_at IS NULL ORDER BY e.full_name,e.rut`, [rut, start, end]);
  return people.map(person => ({ ...person, eligible: !person.reason }));
});
export const getVacations = (rut: string) => db.transaction(async client => {
  await requireLabor(client);
  return client.query(`SELECT v.*,e.full_name AS employee_name,r.full_name AS replacement_name,r.position AS replacement_position,
    (NOT e.active OR NOT r.active OR EXISTS(SELECT 1 FROM employee_licenses l WHERE l.employee_rut IN (v.employee_rut,v.replacement_rut)
      AND l.status='active' AND l.deleted_at IS NULL AND l.start_date<=v.end_date AND l.end_date>=v.start_date)) AS review_required
    FROM employee_vacations v JOIN employees e ON e.rut=v.employee_rut JOIN employees r ON r.rut=v.replacement_rut
    WHERE v.employee_rut=$1 ORDER BY v.start_date DESC,v.id`, [rut]);
});
export const createVacation = (rut: string, input: Row) => db.transaction(async client => {
  await requireLabor(client); const id = operation('employee-vacations'); const { start, end } = period(input);
  const replacement = text(input.replacement_rut, 'Reemplazante'); if (rut === replacement) throw new HttpError(400, 'El empleado no puede reemplazarse a sí mismo');
  const data = { employee_rut: rut, replacement_rut: replacement, start_date: start, end_date: end, notes: input.notes == null || input.notes === '' ? null : text(input.notes, 'Observación') };
  if (data.notes && data.notes.length > 3000) throw new HttpError(400, 'La observación supera el largo permitido');
  // All scheduling writers lock the same natural keys in the same order.
  const people = await client.query('SELECT * FROM employees WHERE rut=ANY($1::text[]) ORDER BY rut FOR UPDATE', [[rut, replacement].sort()]);
  const employee = requireRecord(people.find(p => p.rut === rut), 'Empleado'); const colleague = requireRecord(people.find(p => p.rut === replacement), 'Reemplazante');
  const [existing] = await client.query('SELECT * FROM employee_vacations WHERE id=$1 FOR UPDATE', [id]);
  const keys = ['employee_rut', 'replacement_rut', 'start_date', 'end_date', 'notes']; if (existing) return replay(existing, data, keys);
  const reason = await unavailability(client, employee, start, end) || await unavailability(client, colleague, start, end);
  if (reason) throw new HttpError(409, reason, 'EMPLOYEE_UNAVAILABLE');
  return insertOnce(client, 'employee_vacations', { id, ...data, created_by: currentUser().id }, keys);
});
export const cancelVacation = (id: string) => db.transaction(async client => {
  await requireLabor(client); const row = requireRecord((await client.query('SELECT * FROM employee_vacations WHERE id=$1', [id]))[0], 'Vacaciones');
  await client.query('SELECT rut FROM employees WHERE rut=ANY($1::text[]) ORDER BY rut FOR UPDATE', [[row.employee_rut, row.replacement_rut].sort()]);
  const current = requireRecord((await client.query('SELECT * FROM employee_vacations WHERE id=$1 FOR UPDATE', [id]))[0]);
  if (current.deleted_at) return current;
  return update('employee_vacations', 'id', id, { status: 'cancelled', deleted_at: new Date().toISOString() }, client);
});

export async function validateLicenseFile(client: Queryable, url: unknown) {
  requireDocumentStorage();
  if (typeof url !== 'string' || !/^\/uploads\/licenses\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(url)) throw new HttpError(400, 'Cargue el documento de licencia ya emitido');
  if (!(await client.query('SELECT id FROM files WHERE path=$1', [url.slice('/uploads/'.length)])).length) throw new HttpError(400, 'La licencia no está disponible en esta comunidad');
}
export async function createPreparedLicense(client: Queryable, rut: string, data: Row) {
  data.file_type = data.file_type || (String(data.file_url || '').endsWith('.png') ? 'png' : String(data.file_url || '').endsWith('.jpg') ? 'jpg' : 'pdf');
  const id = creationOperationId('employee-licenses');
  if (await laborReady(client) && !id) throw new HttpError(400, 'Falta la clave de operación', 'IDEMPOTENCY_KEY_REQUIRED');
  if (id) {
    const [existing] = await client.query('SELECT * FROM employee_licenses WHERE id=$1 FOR UPDATE', [id]);
    if (existing) return replay(existing, { ...data, employee_rut: rut }, ['employee_rut', 'license_type', 'start_date', 'end_date', 'notes', 'file_url', 'file_name', 'file_type']);
  }
  requireDocumentStorage();
  if (await laborReady(client) || data.file_url != null) await validateLicenseFile(client, data.file_url);
  if (id) return insertOnce(client, 'employee_licenses', { ...data, id, employee_rut: rut }, ['employee_rut', 'license_type', 'start_date', 'end_date', 'notes', 'file_url', 'file_name', 'file_type']);
  return insert('employee_licenses', { ...data, employee_rut: rut }, client);
}
