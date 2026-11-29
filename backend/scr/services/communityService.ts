import { db, controlDb, type Queryable, type Row } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { text } from '../http/handlers.js';

export interface CatalogUnit { key: string; label: string; order: number }
export function communityLayout(input: Row) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere una configuración');
  const name = text(input.name, 'Nombre de comunidad');
  if (name.length > 120) throw new HttpError(400, 'El nombre es demasiado largo');
  if (!['houses', 'building'].includes(input.type)) throw new HttpError(400, 'Seleccione el tipo de comunidad');
  const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
  let floors: number[] = [];
  let count = input.unit_count;
  let building: string | null = null;
  if (input.type === 'building') {
    building = text(input.building_name, 'Identificador del edificio');
    if (building.length > 80) throw new HttpError(400, 'El identificador del edificio es demasiado largo');
    if (!Array.isArray(input.floor_counts) || !input.floor_counts.length || input.floor_counts.length > 200 || !input.floor_counts.every(positive)) {
      throw new HttpError(400, 'Ingrese departamentos para cada piso físico');
    }
    floors = input.floor_counts;
    count = floors.reduce((sum, value) => sum + value, 0);
  }
  if (!positive(count) || count > 10000) throw new HttpError(400, 'Ingrese entre 1 y 10000 unidades');
  const units: CatalogUnit[] = [];
  if (input.type === 'houses') {
    for (let number = 1; number <= count; number++) units.push({ key: `house:${number}`, label: String(number), order: number });
  } else floors.forEach((departments, floor) => {
    for (let number = 1; number <= departments; number++) units.push({ key: `floor:${floor + 1}:department:${number}`,
      label: `Edificio ${building} · Piso ${floor + 1} · Departamento ${number}`, order: units.length + 1 });
  });
  return { name, type: input.type as string, building_name: building, unit_count: count as number, floor_counts: floors, units };
}

export async function currentCommunity(client: Queryable = controlDb) {
  const [migration] = await client.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (migration.version < 5) return null;
  const scope = communityScope();
  return (await client.query(`SELECT * FROM public.communities WHERE ${scope ? 'id=$1' : 'is_current'}`, scope ? [scope.id] : []))[0] || null;
}

export async function ensureCommunityNameAvailable(client: Queryable, name: string, id?: string) {
  const duplicate = await client.query(`SELECT id FROM public.communities WHERE lower(btrim(name))=lower(btrim($1))
    AND ($2::uuid IS NULL OR id<>$2::uuid) LIMIT 1`, [name, id ?? null]);
  if (duplicate.length) throw new HttpError(409, 'Ya existe una comunidad con ese nombre');
}

export async function getCommunity() {
  const [migration] = await controlDb.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (migration.version < 5) return { schemaReady: false, configured: false, community: null, legacy_units: [] };
  const community = await currentCommunity();
  const legacy = await db.query(`SELECT p.id,p.unit_number,p.active,o.full_name AS owner_name,
    EXISTS(SELECT 1 FROM review_fixture_units r WHERE r.property_id = p.id) AS is_test
    FROM properties p LEFT JOIN owners o ON o.rut = p.owner_rut
    WHERE p.deleted_at IS NULL AND p.community_id IS NULL ORDER BY p.unit_number,p.id`);
  return { schemaReady: true, configured: !!community, community: visibleCommunity(community), legacy_units: legacy };
}

function visibleCommunity(row: Row | null) {
  if (!row) return null;
  const { data_schema: _schema, ...visible } = row; return visible;
}

async function anyReferences(client: Queryable, units: Row[]) {
  if (!units.length) return false;
  const [used] = await client.query(`SELECT EXISTS(SELECT 1 FROM properties p WHERE p.id=ANY($1::uuid[]) AND (
    p.owner_rut IS NOT NULL OR p.occupancy_status IN ('owner_occupied','rented')
    OR EXISTS(SELECT 1 FROM charges WHERE property_id=p.id) OR EXISTS(SELECT 1 FROM payments WHERE property_id=p.id)
    OR EXISTS(SELECT 1 FROM profile_properties WHERE property_id=p.id) OR EXISTS(SELECT 1 FROM certificates WHERE property_id=p.id)
    OR EXISTS(SELECT 1 FROM tenant_history WHERE property_id=p.id)
    OR EXISTS(SELECT 1 FROM tenants WHERE lower(btrim(property_number))=lower(btrim(p.unit_number)))
  )) AS linked`, [units.map(unit => unit.id)]);
  return used.linked;
}

export async function saveCommunity(input: Row) {
  const actor = currentUser();
  if (actor.role !== 'super_admin') throw new HttpError(403, 'Solo el superadmin puede configurar la comunidad');
  const plan = communityLayout(input);
  if (['id','data_schema','isolation_ready','is_current','created_by','created_at','updated_at'].some(key => input[key] !== undefined)) throw new HttpError(400, 'No se permite copiar o cambiar identificadores de otra comunidad');
  const assignments = input.assignments ?? [];
  if (!Array.isArray(assignments)) throw new HttpError(400, 'Vinculación de unidades no válida');
  return db.transaction(async client => {
    const [migration] = await client.query('SELECT max(version) AS version FROM public.schema_migrations');
    if (migration.version < 5) throw new HttpError(503, 'Falta aplicar la actualización del catálogo de comunidad');
    await client.query('LOCK TABLE public.communities IN SHARE ROW EXCLUSIVE MODE');
    const tenantRows = await client.query('SELECT rut,property_number FROM tenants WHERE deleted_at IS NULL ORDER BY rut FOR UPDATE');
    const existing = await client.query('SELECT * FROM properties WHERE deleted_at IS NULL ORDER BY id FOR UPDATE');
    const legacy = existing.filter(unit => !unit.community_id);
    const keys = new Set(plan.units.map(unit => unit.key));
    if (assignments.length !== legacy.length || new Set(assignments.map(item => item?.property_id)).size !== legacy.length
      || assignments.some(item => !legacy.some(unit => unit.id === item?.property_id) || !keys.has(item?.unit_key))
      || new Set(assignments.map(item => item.unit_key)).size !== assignments.length) {
      throw new HttpError(400, 'Vincule cada unidad registrada a una posición distinta del catálogo');
    }
    const current = await currentCommunity(client);
    await ensureCommunityNameAvailable(client, plan.name, current?.id);
    if (current && existing.some(unit => unit.community_id && unit.community_id !== current.id)) {
      throw new HttpError(409, 'La operación simultánea de varias comunidades aún no está habilitada');
    }
    const excess = existing.filter(unit => unit.community_id && !keys.has(unit.unit_key));
    if (await anyReferences(client, excess)) throw new HttpError(409, 'La reducción afectaría unidades con propietario, ocupación o historial; no se guardaron cambios');
    let community: Row;
    if (current) [community] = await client.query(`UPDATE public.communities SET name=$1,type=$2,building_name=$3,unit_count=$4,floor_counts=$5,updated_at=now()
      WHERE id=$6 RETURNING *`, [plan.name, plan.type, plan.building_name, plan.unit_count, JSON.stringify(plan.floor_counts), current.id]);
    else [community] = await client.query(`INSERT INTO public.communities(name,type,building_name,unit_count,floor_counts,created_by)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [plan.name, plan.type, plan.building_name, plan.unit_count, JSON.stringify(plan.floor_counts), actor.id]);
    if (migration.version >= 6 && !community.data_schema) {
      [community] = await client.query("UPDATE public.communities SET data_schema='public',isolation_ready=true WHERE id=$1 AND is_current RETURNING *", [community.id]);
    }
    if (excess.length) await client.query('UPDATE properties SET active=false,deleted_at=now() WHERE id=ANY($1::uuid[])', [excess.map(unit => unit.id)]);
    const changes: Row[] = [];
    const tenantChanges: Row[] = [];
    const slots = new Map(plan.units.map(unit => [unit.key, unit]));
    const mapping = new Map(assignments.map(item => [item.property_id, item.unit_key]));
    const oldLabelCounts = new Map<string, number>();
    for (const unit of existing) {
      const label = unit.unit_number.trim().toLowerCase(); oldLabelCounts.set(label, (oldLabelCounts.get(label) || 0) + 1);
    }
    for (const unit of existing.filter(unit => !excess.includes(unit))) {
      const key = unit.community_id ? unit.unit_key : mapping.get(unit.id);
      const target = slots.get(key)!;
      if (unit.community_id === community.id && unit.unit_key === key && unit.unit_number === target.label && unit.catalog_order === target.order) continue;
      if (unit.unit_number !== target.label) {
        const label = unit.unit_number.trim().toLowerCase();
        const tenants = tenantRows.filter(tenant => tenant.property_number?.trim().toLowerCase() === label);
        if (tenants.length && oldLabelCounts.get(label) !== 1) {
          throw new HttpError(409, 'Hay referencias de arrendatarios ambiguas; revise sus vinculaciones antes de configurar');
        }
        tenantChanges.push(...tenants.map(tenant => ({ rut: tenant.rut, label: target.label })));
      }
      changes.push({ id: unit.id, key });
    }
    if (tenantChanges.length) await client.query(`UPDATE tenants t SET property_number=changes.label
      FROM jsonb_to_recordset($1::jsonb) AS changes(rut text,label text) WHERE t.rut=changes.rut`, [JSON.stringify(tenantChanges)]);
    if (changes.length) await client.query(`UPDATE properties p SET community_id=$1,unit_key=changes.key
      FROM jsonb_to_recordset($2::jsonb) AS changes(id uuid,key text) WHERE p.id=changes.id`, [community.id, JSON.stringify(changes)]);
    // Bulk preparation avoids one network round-trip per new unit.
    await client.query(`INSERT INTO properties(community_id,unit_key,unit_number)
      SELECT $1,slot.key,slot.label FROM jsonb_to_recordset($2::jsonb) AS slot(key text,label text)
      WHERE NOT EXISTS(SELECT 1 FROM properties p WHERE p.community_id=$1 AND p.unit_key=slot.key)`,
    [community.id, JSON.stringify(plan.units)]);
    const archived = await client.query('SELECT * FROM properties WHERE community_id=$1 AND deleted_at IS NOT NULL AND unit_key=ANY($2::text[]) FOR UPDATE', [community.id, [...keys]]);
    if (await anyReferences(client, archived)) throw new HttpError(409, 'Una posición archivada tiene historial y no puede restaurarse automáticamente');
    if (archived.length) await client.query('UPDATE properties SET active=true,deleted_at=NULL WHERE id=ANY($1::uuid[])', [archived.map(unit => unit.id)]);
    await client.query(`INSERT INTO audit_logs(user_id,action,table_name,record_id,old_data,new_data)
      VALUES ($1,$2,'communities',$3,$4,$5)`, [actor.id, current ? 'UPDATE' : 'INSERT', community.id, current ? JSON.stringify(current) : null, JSON.stringify(community)]);
    return getCommunityWithClient(client, community);
  });
}

async function getCommunityWithClient(client: Queryable, community: Row) {
  const units = await client.query('SELECT id,unit_number,unit_key,active FROM properties WHERE community_id=$1 AND deleted_at IS NULL ORDER BY catalog_order', [community.id]);
  return { configured: true, schemaReady: true, community: visibleCommunity(community), units };
}
