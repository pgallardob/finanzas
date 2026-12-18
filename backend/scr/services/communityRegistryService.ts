import { controlDb as db, type Row } from '../config/database.js';
import { trustedSchema } from '../config/communityScope.js';
import { currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';
import { communityLayout, currentCommunity, ensureCommunityNameAvailable } from './communityService.js';

function superAdmin() {
  const actor = currentUser();
  if (actor.role !== 'super_admin') throw new HttpError(403, 'Solo el superadmin puede administrar el registro de comunidades');
  return actor;
}

export async function listCommunities() {
  superAdmin();
  const [migration] = await db.query('SELECT max(version) AS version FROM schema_migrations');
  if (migration.version < 5) return { schemaReady: false, communities: [] };
  let communities = await db.query(`SELECT c.*,
    (SELECT count(*)::integer FROM properties p WHERE p.community_id=c.id) AS physical_units
    FROM communities c ORDER BY c.is_current DESC,lower(c.name),c.id`);
  if (migration.version >= 6) {
    communities = await Promise.all(communities.map(async row => {
      const { data_schema, ...visible } = row;
      const [stock] = row.isolation_ready && data_schema ? await db.query(`SELECT count(*)::integer AS count FROM ${trustedSchema(data_schema)}.properties`) : [{ count: 0 }];
      return { ...visible, physical_units: stock.count };
    }));
  }
  return { schemaReady: true, isolationReady: migration.version >= 6, communities };
}

export async function saveRegisteredCommunity(input: Row, id?: string) {
  const actor = superAdmin();
  const plan = communityLayout(input);
  if (['id', 'is_current', 'created_by', 'assignments','data_schema','isolation_ready'].some(key => input[key] !== undefined)) {
    throw new HttpError(400, 'El registro no cambia la comunidad en uso ni asigna unidades existentes');
  }
  if (id && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(400, 'Identificador de comunidad no válido');
  return db.transaction(async client => {
    const [migration] = await client.query('SELECT max(version) AS version FROM schema_migrations');
    if (migration.version < 5) throw new HttpError(503, 'Falta aplicar la actualización del catálogo de comunidad');
    await client.query('LOCK TABLE communities IN SHARE ROW EXCLUSIVE MODE');
    if (!await currentCommunity(client)) throw new HttpError(409, 'Configure primero la comunidad en uso antes de registrar otras');
    const previous = id ? requireRecord((await client.query('SELECT * FROM communities WHERE id=$1 FOR UPDATE', [id]))[0], 'Comunidad') : null;
    if (previous?.is_current || previous?.isolation_ready || (id && (await client.query('SELECT id FROM properties WHERE community_id=$1 LIMIT 1', [id])).length)) {
      throw new HttpError(409, 'Esta comunidad tiene operación o inventario; use su configuración operativa, no el registro');
    }
    await ensureCommunityNameAvailable(client, plan.name, id);
    const values = [plan.name, plan.type, plan.building_name, plan.unit_count, JSON.stringify(plan.floor_counts)];
    const [community] = previous
      ? await client.query(`UPDATE communities SET name=$1,type=$2,building_name=$3,unit_count=$4,floor_counts=$5,updated_at=now()
          WHERE id=$6 RETURNING *`, [...values, id])
      : await client.query(`INSERT INTO communities(name,type,building_name,unit_count,floor_counts,is_current,created_by)
          VALUES ($1,$2,$3,$4,$5,false,$6) RETURNING *`, [...values, actor.id]);
    // Registration deliberately has no inventory or financial side effects.
    await client.query(`INSERT INTO audit_logs(user_id,action,table_name,record_id,old_data,new_data)
      VALUES ($1,$2,'communities',$3,$4,$5)`, [actor.id, previous ? 'UPDATE' : 'INSERT', community.id,
    previous ? JSON.stringify(previous) : null, JSON.stringify(community)]);
    return { community, operationReady: false, physicalUnitsCreated: 0 };
  });
}
