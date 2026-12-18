import { db, type Queryable, type Row } from '../config/database.js';
import { demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord, text } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { currentTenantSql } from './unitOccupants.js';
import { archivePerson } from './personArchivesService.js';

const columns = ['rut', 'full_name', 'email', 'phone', 'address', 'active'];
const selection = `SELECT o.*, coalesce((SELECT jsonb_agg(jsonb_build_object(
  'id', p.id, 'unit_number', p.unit_number, 'active', p.active,
  'occupancy_status', to_jsonb(p)->>'occupancy_status', 'commercial_status', to_jsonb(p)->>'commercial_status',
  'current_tenant', ${currentTenantSql}) ORDER BY coalesce((to_jsonb(p)->>'catalog_order')::integer,2147483647),p.unit_number,p.id)
  FROM properties p WHERE p.owner_rut = o.rut AND p.deleted_at IS NULL), '[]'::jsonb) AS properties
  FROM owners o WHERE o.deleted_at IS NULL`;

function ownerFields(input: Row, creating = false) {
  const data = fields(input, columns);
  if (creating || data.rut !== undefined) data.rut = text(data.rut, 'RUT');
  if (creating || data.full_name !== undefined) data.full_name = text(data.full_name, 'Nombre');
  if (data.active !== undefined && typeof data.active !== 'boolean') throw new HttpError(400, 'Estado de propietario no válido');
  for (const key of ['email', 'phone', 'address']) {
    if (data[key] != null && typeof data[key] !== 'string') throw new HttpError(400, 'Datos de contacto no válidos');
  }
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new HttpError(400, 'Correo electrónico no válido');
  return data;
}

function propertyIds(input: Row): string[] | undefined {
  if (input.property_ids === undefined) return undefined;
  demand('properties.write');
  const ids = input.property_ids;
  if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => typeof id !== 'string'
    || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))) {
    throw new HttpError(400, 'La selección de unidades no es válida');
  }
  return [...new Set(ids.map(id => id.toLowerCase()))];
}

async function assignProperties(client: Queryable, rut: string, ids: string[]) {
  // Lock both the current and requested active units in a stable order.
  const units = await client.query(`SELECT id, unit_number, owner_rut FROM properties
    WHERE active AND deleted_at IS NULL AND (owner_rut = $1 OR id = ANY($2::uuid[])) ORDER BY id FOR UPDATE`, [rut, ids]);
  const selected = units.filter(unit => ids.includes(unit.id));
  if (selected.length !== ids.length) throw new HttpError(400, 'Una o más unidades no existen o están inactivas');
  if (selected.some(unit => unit.owner_rut && unit.owner_rut !== rut)) {
    throw new HttpError(409, 'Una unidad seleccionada ya pertenece a otro propietario. Revise su asignación en Unidades.');
  }
  // Omitted inactive-unit relationships are deliberately preserved.
  await client.query(`UPDATE properties SET owner_rut = NULL WHERE owner_rut = $1
    AND active AND deleted_at IS NULL AND NOT (id = ANY($2::uuid[]))`, [rut, ids]);
  await client.query('UPDATE properties SET owner_rut = $1 WHERE id = ANY($2::uuid[]) AND owner_rut IS DISTINCT FROM $1', [rut, ids]);
}

async function selectedOwner(client: Queryable, rut: string) {
  return requireRecord((await client.query(`${selection} AND o.rut = $1`, [rut]))[0], 'Propietario');
}

export const getAllOwners = () => db.query(`${selection} ORDER BY o.full_name, o.rut`);
export const getOwnerByRut = (rut: string) => selectedOwner(db, rut);
export async function createOwner(input: Row) {
  const data = ownerFields(input, true);
  const ids = propertyIds(input);
  return db.transaction(async client => {
    const owner = await insert('owners', data, client);
    if (ids !== undefined) await assignProperties(client, owner.rut, ids);
    return [await selectedOwner(client, owner.rut)];
  });
}

export async function updateOwner(rut: string, input: Row) {
  const data = ownerFields(input);
  const ids = propertyIds(input);
  if (!Object.keys(data).length && ids === undefined) throw new HttpError(400, 'No hay campos para actualizar');
  return db.transaction(async client => {
    const current = requireRecord((await client.query('SELECT * FROM owners WHERE rut = $1 AND deleted_at IS NULL FOR UPDATE', [rut]))[0], 'Propietario');
    const owner = Object.keys(data).length ? await update('owners', 'rut', rut, data, client) : current;
    if (ids !== undefined) await assignProperties(client, owner.rut, ids);
    return [await selectedOwner(client, owner.rut)];
  });
}

export async function deleteOwner(rut: string, reason?: unknown) {
  const [version] = await db.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (version.version >= 5) return archivePerson('owner', rut, reason);
  return db.transaction(async client => {
    requireRecord((await client.query('SELECT rut FROM owners WHERE rut = $1 AND deleted_at IS NULL FOR UPDATE', [rut]))[0], 'Propietario');
    if ((await client.query('SELECT id FROM properties WHERE owner_rut = $1 AND deleted_at IS NULL LIMIT 1', [rut])).length) {
      throw new HttpError(409, 'Desasigne las unidades antes de eliminar al propietario. También puede marcar el contacto como inactivo.');
    }
    return [await softDelete('owners', 'rut', rut, { active: false }, client)];
  });
}
