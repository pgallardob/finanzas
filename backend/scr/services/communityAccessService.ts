import { controlDb, type Queryable } from '../config/database.js';
import { communityScope, trustedSchema } from '../config/communityScope.js';
import { currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';

export const schemaForCommunity = (id: string) => `community_${id.toLowerCase().replace(/-/g, '')}`;
export async function isolationVersion(client: Queryable = controlDb) {
  return Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version || 0);
}
export async function availableCommunities(version?: number) {
  const user = currentUser();
  if ((version ?? await isolationVersion()) < 6) return { isolationReady: false, communities: [], pendingCommunities: [] };
  const rows = await controlDb.query(`SELECT c.id,c.name,c.type,c.unit_count,
    (c.isolation_ready AND c.data_schema IS NOT NULL) AS operation_ready FROM public.communities c
    ${user.role === 'super_admin' ? '' : `WHERE c.isolation_ready AND c.data_schema IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.community_id=c.id AND pc.profile_id=$1 AND pc.active)`}
    ORDER BY lower(c.name),c.id`, user.role === 'super_admin' ? [] : [user.id]);
  const visible = (row: typeof rows[number]) => ({ id: row.id, name: row.name, type: row.type, unit_count: row.unit_count });
  return { isolationReady: true, communities: rows.filter(row => row.operation_ready).map(visible),
    pendingCommunities: user.role === 'super_admin' ? rows.filter(row => !row.operation_ready).map(visible) : [] };
}
export async function authorizedCommunity(id: string) {
  const user = currentUser();
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(400, 'Comunidad no válida');
  const [row] = await controlDb.query(`SELECT c.id,c.name,c.data_schema,c.is_current FROM public.communities c
    WHERE c.id=$1 AND c.isolation_ready AND c.data_schema IS NOT NULL
    ${user.role === 'super_admin' ? '' : 'AND EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.community_id=c.id AND pc.profile_id=$2 AND pc.active)'}`,
  user.role === 'super_admin' ? [id] : [id, user.id]);
  if (!row) throw new HttpError(403, 'No tiene acceso a esta comunidad', 'COMMUNITY_ACCESS_DENIED');
  trustedSchema(row.data_schema);
  if (row.data_schema === 'public' ? !row.is_current : row.data_schema !== schemaForCommunity(row.id)) throw new HttpError(503, 'Configuración de aislamiento no válida');
  return { id: row.id as string, name: row.name as string, schema: row.data_schema as string };
}
export const selectedCommunityId = () => communityScope()?.id;
