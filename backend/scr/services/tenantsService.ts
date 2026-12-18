import { db, type Row } from '../config/database.js';
import { requireRecord, text, date } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import { fields, insert, softDelete, update } from './repository.js';
import { currentCommunity } from './communityService.js';
import { archivePerson } from './personArchivesService.js';

const columns = ['rut', 'full_name', 'phone', 'email', 'property_number', 'family_group', 'status', 'active'];
const selection = `SELECT t.*,(SELECT h.property_id FROM tenant_history h WHERE h.tenant_rut=t.rut AND h.active AND h.end_date IS NULL ORDER BY h.start_date DESC,h.id LIMIT 1) AS property_id,
  (SELECT h.start_date FROM tenant_history h WHERE h.tenant_rut=t.rut AND h.active AND h.end_date IS NULL ORDER BY h.start_date DESC,h.id LIMIT 1) AS start_date FROM tenants t`;
export const getAllTenants = () => db.query(`${selection} WHERE t.deleted_at IS NULL ORDER BY t.full_name,t.rut`);
export const getTenantByRut = async (rut: string) => requireRecord((await db.query(`${selection} WHERE t.rut=$1 AND t.deleted_at IS NULL`, [rut]))[0], 'Arrendatario');

async function saveTenant(input: Row, rut?: string) {
  const data = fields(input, columns);
  if (!rut || data.rut !== undefined) data.rut = text(data.rut, 'RUT');
  if (!rut || data.full_name !== undefined) data.full_name = text(data.full_name, 'Nombre');
  if (data.active !== undefined && typeof data.active !== 'boolean') throw new HttpError(400, 'Estado de contacto no válido');
  if (data.family_group !== undefined && (!Number.isInteger(data.family_group) || data.family_group < 1)) throw new HttpError(400, 'Grupo familiar no válido');
  for (const field of ['email', 'phone']) if (data[field] != null && typeof data[field] !== 'string') throw new HttpError(400, 'Datos de contacto no válidos');
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new HttpError(400, 'Correo electrónico no válido');
  if (data.active === false || data.status === 'inactivo') { data.active = false; data.status = 'inactivo'; }
  if (input.property_id !== undefined && input.property_id !== null && (typeof input.property_id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.property_id))) throw new HttpError(400, 'Seleccione una unidad válida');
  return db.transaction(async client => {
    const existing = rut ? requireRecord((await client.query('SELECT * FROM tenants WHERE rut=$1 AND deleted_at IS NULL FOR UPDATE', [rut]))[0], 'Arrendatario') : null;
    const community = await currentCommunity(client);
    const hasUnit = input.property_id !== undefined;
    if (community && !hasUnit && data.property_number !== undefined && data.property_number !== existing?.property_number) throw new HttpError(400, 'La unidad debe elegirse del catálogo');
    let unit: Row | null = null;
    if (hasUnit && input.property_id) {
      const previous = existing ? await client.query('SELECT property_id FROM tenant_history WHERE tenant_rut=$1 AND active AND end_date IS NULL', [existing.rut]) : [];
      await client.query('SELECT id FROM properties WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[input.property_id, ...previous.map(row => row.property_id)]]);
      unit = requireRecord((await client.query(`SELECT p.* FROM properties p WHERE p.id=$1 AND p.deleted_at IS NULL AND
        (p.active OR EXISTS(SELECT 1 FROM tenant_history h WHERE h.property_id=p.id AND h.tenant_rut=$2 AND h.active AND h.end_date IS NULL)) FOR UPDATE`, [input.property_id, existing?.rut || '']))[0], 'Unidad');
      if (community && unit.community_id !== community.id) throw new HttpError(400, 'La unidad no pertenece a la comunidad actual');
      const occupied = await client.query('SELECT tenant_rut FROM tenant_history WHERE property_id=$1 AND active AND end_date IS NULL FOR UPDATE', [unit.id]);
      if (occupied.some(row => row.tenant_rut !== (existing?.rut || data.rut))) throw new HttpError(409, 'La unidad ya tiene otro arrendatario vigente');
      data.property_number = unit.unit_number;
      if (data.active !== false && data.status !== 'inactivo') data.status = 'arrendada';
    } else if (hasUnit) data.property_number = null;
    const tenant = existing ? await update('tenants', 'rut', rut!, data, client) : await insert('tenants', data, client);
    if (hasUnit || tenant.active === false || tenant.status === 'inactivo') {
      const nextId = tenant.active && tenant.status !== 'inactivo' ? unit?.id : null;
      const histories = await client.query('SELECT * FROM tenant_history WHERE tenant_rut=$1 AND active AND end_date IS NULL FOR UPDATE', [tenant.rut]);
      if (histories.length > 1 && nextId && histories.some(history => history.property_id !== nextId)) throw new HttpError(409, 'El contacto tiene varias ocupaciones; finalícelas individualmente antes de reasignarlo');
      for (const history of histories) if (history.property_id !== nextId) {
        await client.query('UPDATE tenant_history SET active=false,end_date=CASE WHEN start_date<=current_date THEN current_date ELSE NULL END WHERE id=$1', [history.id]);
        const [other] = await client.query('SELECT count(*)::integer AS count FROM tenant_history WHERE property_id=$1 AND active AND end_date IS NULL', [history.property_id]);
        if (!other.count) await client.query("UPDATE properties SET occupancy_status='vacant' WHERE id=$1 AND occupancy_status='rented'", [history.property_id]);
      }
      if (nextId && !histories.some(history => history.property_id === nextId)) {
        if (input.start_date !== undefined) {
          const start = date(input.start_date, 'Inicio de ocupación');
          const [today] = await client.query('SELECT current_date::text AS value');
          if (start > today.value) throw new HttpError(400, 'La ocupación vigente no puede comenzar en una fecha futura');
        }
        await client.query('INSERT INTO tenant_history(property_id,tenant_rut,start_date) VALUES ($1,$2,coalesce($3::date,current_date))', [nextId, tenant.rut, input.start_date ?? null]);
      }
      if (nextId) await client.query("UPDATE properties SET occupancy_status='rented' WHERE id=$1", [nextId]);
    }
    return [tenant];
  });
}
export const createTenant = (input: Row) => saveTenant(input);
export const updateTenant = (rut: string, input: Row) => saveTenant(input, rut);
export async function deleteTenant(rut: string, reason?: unknown) {
  const [version] = await db.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (version.version >= 5) return archivePerson('tenant', rut, reason);
  return [await softDelete('tenants', 'rut', rut, { active: false, status: 'inactivo' })];
}
