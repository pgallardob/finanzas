import { db } from '../config/database.js';
import { demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord, text } from '../http/handlers.js';
import { fields, insert, softDelete, update } from './repository.js';
import { currentCommunity } from './communityService.js';
import { currentTenantSql } from './unitOccupants.js';
import { occupancyStates, commercialStates } from './unitStatesService.js';

const columns = ['unit_number', 'tower', 'floor', 'owner_rut', 'coefficient', 'active', 'occupancy_status', 'commercial_status'];
const states: Record<string, string[]> = {
  occupancy_status: occupancyStates,
  commercial_status: commercialStates,
};
const selection = `SELECT p.*, to_jsonb(o) AS owners, ${currentTenantSql} AS current_tenant FROM properties p
  LEFT JOIN owners o ON o.rut = p.owner_rut`;
export const getAllProperties = async (includeInactive = false) => {
  const community = await currentCommunity();
  const [migration] = await db.query('SELECT max(version) AS version FROM public.schema_migrations');
  const catalog = migration.version >= 5;
  return db.query(`${selection.replace('SELECT p.*', `SELECT p.*${catalog ? ', EXISTS(SELECT 1 FROM review_fixture_units r WHERE r.property_id=p.id) AS is_test' : ''}`)}
    WHERE ${includeInactive ? '' : 'p.active AND '}p.deleted_at IS NULL ${community ? 'AND p.community_id=$1' : ''}
    ORDER BY ${catalog ? 'p.catalog_order NULLS LAST,' : ''}p.unit_number,p.id`, community ? [community.id] : []);
};
export const getPropertyById = async (id: string) => requireRecord((await db.query(
  `${selection.replace('SELECT p.*','SELECT p.*,p.updated_at::text AS state_version')} WHERE p.id = $1 AND p.deleted_at IS NULL`, [id]))[0], 'Propiedad');
async function saveProperty(input: Record<string, unknown>, id?: string) {
  const data = fields(input, columns);
  if(input.expected_state_version!==undefined&&(typeof input.expected_state_version!=='string'||input.expected_state_version.length>80))throw new HttpError(400,'Versión de estado no válida');
  if (!id || data.unit_number !== undefined) data.unit_number = text(data.unit_number, 'Número de unidad');
  if (data.active !== undefined && typeof data.active !== 'boolean') throw new HttpError(400, 'Estado administrativo no válido');
  if (data.owner_rut != null) data.owner_rut = text(data.owner_rut, 'RUT de propietario');
  for (const [key, allowed] of Object.entries(states)) {
    if (data[key] != null && !allowed.includes(data[key])) throw new HttpError(400, 'Estado de unidad no válido');
  }
  return db.transaction(async client => {
    if (Object.keys(states).some(key => data[key] !== undefined)) {
      const [migration] = await client.query('SELECT max(version) AS version FROM public.schema_migrations');
      if (migration.version < 4) throw new HttpError(503, 'Falta autorizar y aplicar la actualización de estados de unidades. No se guardaron cambios.');
      if (['available','sold'].includes(String(data.commercial_status)) && migration.version < 10) throw new HttpError(503, 'Falta habilitar el catálogo ampliado de estados. No se guardaron cambios.', 'UNIT_STATE_UPGRADE_REQUIRED');
    }
    const community = await currentCommunity(client);
    const before = id ? requireRecord((await client.query('SELECT id,unit_number FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]))[0], 'Unidad') : null;
    const legalOwner = data.owner_rut ? (await client.query('SELECT rut,deleted_at FROM owners WHERE rut=$1 FOR KEY SHARE', [data.owner_rut]))[0] : null;
    let tenantReferences: { rut: string }[] = [];
    if (before && data.unit_number !== undefined && data.unit_number !== before.unit_number) {
      tenantReferences = await client.query(`SELECT rut FROM tenants WHERE deleted_at IS NULL
        AND lower(btrim(property_number))=lower(btrim($1)) ORDER BY rut FOR UPDATE`, [before.unit_number]);
      if (tenantReferences.length) demand('tenants.write');
    }
    const current = id ? requireRecord((await client.query('SELECT *,updated_at::text AS state_version FROM properties WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Unidad') : null;
    if(input.expected_state_version!==undefined&&input.expected_state_version!==current?.state_version)throw new HttpError(409,'La unidad cambió. Cierre y consulte de nuevo antes de guardar.','UNIT_STATE_CHANGED');
    if (before && current!.unit_number !== before.unit_number) throw new HttpError(409, 'La unidad cambió durante la operación. Recargue y vuelva a intentar.');
    if (community && (!current || current.community_id !== community.id)) throw new HttpError(409, 'Seleccione una unidad del catálogo configurado; no se pueden crear identificadores libres');
    if (community && data.unit_number !== undefined && data.unit_number !== current?.unit_number) throw new HttpError(409, 'El identificador pertenece al catálogo y solo se modifica desde la configuración de comunidad');
    if (data.owner_rut && (!legalOwner || (data.owner_rut !== current?.owner_rut && legalOwner.deleted_at))) {
      throw new HttpError(409, 'Seleccione un propietario registrado que no esté eliminado');
    }
    if (current && data.occupancy_status !== undefined && data.occupancy_status !== 'rented') {
      const live = await client.query(`SELECT h.id FROM tenant_history h JOIN tenants t ON t.rut=h.tenant_rut
        WHERE h.property_id=$1 AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL`, [current.id]);
      if (live.length) throw new HttpError(409, 'La unidad tiene un arrendatario vigente. Finalice esa ocupación antes de cambiarla.');
    }
    if (current && data.unit_number !== undefined && data.unit_number !== current.unit_number) {
      if (tenantReferences.length) {
        const [matches] = await client.query(`SELECT count(*)::integer AS count FROM properties
          WHERE deleted_at IS NULL AND lower(btrim(unit_number)) = lower(btrim($1))`, [current.unit_number]);
        if (matches.count !== 1) throw new HttpError(409, 'El identificador tiene referencias de arrendatarios ambiguas. Revise sus vinculaciones antes de cambiarlo.');
      }
    }
    const row = id ? await update('properties', 'id', id, data, client) : await insert('properties', data, client);
    if (tenantReferences.length) {
      await client.query('UPDATE tenants SET property_number = $1 WHERE rut = ANY($2::text[])', [row.unit_number, tenantReferences.map(tenant => tenant.rut)]);
    }
    return [row];
  });
}
export const createProperty = (input: Record<string, unknown>) => saveProperty(input);
export const updateProperty = (id: string, input: Record<string, unknown>) => saveProperty(input, id);
export const deleteProperty = (id: string) => db.transaction(async client => {
  const unit = requireRecord((await client.query('SELECT * FROM properties WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]))[0], 'Unidad');
  if (unit.community_id) throw new HttpError(409, 'La unidad pertenece al catálogo físico. Puede desactivarla sin eliminar su posición.');
  const [usage] = await client.query(`SELECT
    EXISTS(SELECT 1 FROM charges WHERE property_id = $1)
    OR EXISTS(SELECT 1 FROM payments WHERE property_id = $1)
    OR EXISTS(SELECT 1 FROM profile_properties WHERE property_id = $1)
    OR EXISTS(SELECT 1 FROM tenant_history WHERE property_id = $1)
    OR EXISTS(SELECT 1 FROM certificates WHERE property_id = $1)
    OR EXISTS(SELECT 1 FROM tenants WHERE lower(btrim(property_number)) = lower(btrim($2))) AS linked`, [id, unit.unit_number]);
  if (usage.linked) throw new HttpError(409, 'La unidad tiene registros históricos o asignaciones y no se puede eliminar. Puede marcarla inactiva conservando su información.');
  return [await softDelete('properties', 'id', id, { active: false }, client)];
});
