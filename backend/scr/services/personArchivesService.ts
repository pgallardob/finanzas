import { db, type Row } from '../config/database.js';
import { demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';
import { softDelete } from './repository.js';

export async function getPersonArchives(type: 'owner' | 'tenant') {
  demand(type === 'owner' ? 'owners.read' : 'tenants.read');
  const [version] = await db.query('SELECT max(version) AS version FROM public.schema_migrations');
  if (version.version < 5) return [];
  return db.query('SELECT * FROM person_archives WHERE person_type=$1 ORDER BY archived_at DESC,id', [type]);
}

export async function archivePerson(type: 'owner' | 'tenant', key: string, reason?: unknown) {
  const actor = demand(type === 'owner' ? 'owners.write' : 'tenants.write');
  if (reason != null && (typeof reason !== 'string' || reason.length > 1000)) throw new HttpError(400, 'Motivo de baja no válido');
  const table = type === 'owner' ? 'owners' : 'tenants';
  return db.transaction(async client => {
    const person = requireRecord((await client.query(`SELECT * FROM ${table} WHERE rut=$1 AND deleted_at IS NULL FOR UPDATE`, [key]))[0], 'Persona');
    const history = type === 'tenant' ? await client.query('SELECT * FROM tenant_history WHERE tenant_rut=$1 ORDER BY start_date,id', [key]) : [];
    const units = type === 'owner'
      ? await client.query(`SELECT p.id,p.unit_number,p.owner_rut,p.occupancy_status,p.commercial_status,p.active,
          o.full_name AS owner_name FROM properties p LEFT JOIN owners o ON o.rut=p.owner_rut WHERE p.owner_rut=$1 AND p.deleted_at IS NULL ORDER BY p.id FOR UPDATE OF p`, [key])
      : await client.query(`SELECT p.id,p.unit_number,p.owner_rut,p.occupancy_status,p.commercial_status,p.active,o.full_name AS owner_name
          FROM properties p LEFT JOIN owners o ON o.rut=p.owner_rut WHERE p.deleted_at IS NULL AND
          (p.id=ANY($1::uuid[]) OR lower(btrim(p.unit_number))=lower(btrim($2))) ORDER BY p.id FOR UPDATE OF p`, [history.map(row => row.property_id), person.property_number || '']);
    const [archive] = await client.query(`INSERT INTO person_archives(person_type,person_key,snapshot,reason,archived_by)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`, [type, key, JSON.stringify({ person, units, history }), typeof reason === 'string' ? reason.trim() || null : null, actor.id]);
    if (type === 'tenant') {
      await client.query(`UPDATE tenant_history SET active=false,end_date=CASE WHEN start_date<=current_date THEN coalesce(end_date,current_date) ELSE end_date END
        WHERE tenant_rut=$1 AND active`, [key]);
    }
    const removed = await softDelete(table, 'rut', key, type === 'owner' ? { active: false } : { active: false, status: 'inactivo' }, client);
    for (const unit of units) {
      const [other] = await client.query(`SELECT EXISTS(SELECT 1 FROM tenant_history h JOIN tenants t ON t.rut=h.tenant_rut
        WHERE h.property_id=$1 AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL) AS occupied`, [unit.id]);
      if (other.occupied) continue;
      if (type === 'owner' && unit.occupancy_status === 'owner_occupied') {
        await client.query("UPDATE properties SET occupancy_status='vacant' WHERE id=$1", [unit.id]);
      } else if (type === 'tenant' && unit.occupancy_status === 'rented') {
        const hadCurrent = history.some(row => row.property_id === unit.id && row.active && !row.end_date);
        const [legacy] = await client.query(`SELECT count(*)::integer AS count FROM tenants WHERE active AND status<>'inactivo' AND deleted_at IS NULL
          AND lower(btrim(property_number))=lower(btrim($1))`, [unit.unit_number]);
        const legacyCurrent = !history.length && person.active && person.status !== 'inactivo' && units.length === 1 && legacy.count === 0;
        if (hadCurrent || legacyCurrent) await client.query("UPDATE properties SET occupancy_status='vacant' WHERE id=$1", [unit.id]);
      }
    }
    // Legal owner keys, physical units, accounts and financial rows are retained.
    return [{ ...removed, archive_id: archive.id, access_review_required: true }];
  });
}
