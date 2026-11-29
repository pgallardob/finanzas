import { controlDb as db } from '../config/database.js';
import { communityScope, dataTable } from '../config/communityScope.js';
import { HttpError } from '../http/errors.js';
import { usernameSelection } from '../auth/usernames.js';
import { isolationVersion } from './communityAccessService.js';
import { requireUsersManager } from './usersService.js';
import { accountUuid, readPageQuery, searchSql, searchValue } from './usersReadOptions.js';
import { occupancyStates, commercialStates } from './unitStatesService.js';

export async function getAssignmentOptions(query: Record<string, unknown>) {
  requireUsersManager();
  const options = readPageQuery(query, ['tower', 'floor', 'profile_id', 'state'], 12);
  const state=options.string('state',32);
  if(!['','active','inactive','unassigned_owner',...occupancyStates,...commercialStates].includes(state))throw new HttpError(400,'Estado de unidad no válido');
  const profile = options.string('profile_id', 36);
  if (profile && !accountUuid(profile)) throw new HttpError(400, 'Cuenta no válida');
  const floor = options.string('floor', 6);
  if (floor && (!/^-?[0-9]+$/.test(floor) || Math.abs(Number(floor)) > 10000)) throw new HttpError(400, 'Piso no válido');
  const version = await isolationVersion();
  const scope = communityScope();
  if (version >= 6 && !scope) throw new HttpError(409, 'Seleccione la comunidad para consultar unidades', 'COMMUNITY_SELECTION_REQUIRED');
  const properties = dataTable('properties'), owners = dataTable('owners'), assignments = dataTable('profile_properties');
  const tenantHistory = dataTable('tenant_history'), tenants = dataTable('tenants');
  const values: unknown[] = [searchValue(options.search), searchValue(options.string('tower', 80)), floor ? Number(floor) : null,
    profile || null, scope?.id || null, options.page_size, (options.page - 1) * options.page_size,state];
  const authorized = version >= 6 ? `EXISTS(SELECT 1 FROM public.profile_communities pc WHERE pc.profile_id=a.id AND pc.community_id=$5 AND pc.active)` : 'true';
  const [result] = await db.query(`WITH matching AS (
    SELECT p.id FROM ${properties} p LEFT JOIN ${owners} o ON o.rut=p.owner_rut
    WHERE p.deleted_at IS NULL ${scope ? 'AND p.community_id=$5::uuid' : 'AND $5::uuid IS NULL'}
      AND ($1='' OR position($1 IN ${searchSql("concat_ws(' ',p.unit_number,p.tower,o.full_name,p.owner_rut)")})>0)
      AND ($2='' OR position($2 IN ${searchSql("coalesce(p.tower,'')")})>0)
      AND ($3::integer IS NULL OR p.floor=$3)
      AND ($8='' OR $8='active' AND p.active OR $8='inactive' AND NOT p.active
        OR $8='unassigned_owner' AND p.active AND p.owner_rut IS NULL OR p.occupancy_status=$8 OR p.commercial_status=$8)
  ), page AS (
    SELECT p.* FROM ${properties} p WHERE p.id IN(SELECT id FROM matching)
    ORDER BY ${version >= 5 ? 'p.catalog_order NULLS LAST,' : ''}p.unit_number,p.id LIMIT $6 OFFSET $7
  ), enriched AS (
    SELECT p.*,to_jsonb(o) AS owners,
      (SELECT jsonb_build_object('rut',t.rut,'full_name',t.full_name) FROM ${tenantHistory} h JOIN ${tenants} t ON t.rut=h.tenant_rut
        WHERE h.property_id=p.id AND h.active AND h.end_date IS NULL AND t.active AND t.deleted_at IS NULL LIMIT 1) AS current_tenant,
      (SELECT count(*)::integer FROM ${assignments} pp JOIN public.profiles a ON a.id=pp.profile_id
        WHERE pp.property_id=p.id AND a.role<>'super_admin' AND a.id IS DISTINCT FROM $4::uuid) AS other_account_count,
      coalesce((SELECT jsonb_agg(to_jsonb(link) ORDER BY link.full_name,link.id) FROM (
        SELECT a.id,a.full_name,${usernameSelection('a')} AS username,a.active,a.disabled_at,${authorized} AS community_authorized
        FROM ${assignments} pp JOIN public.profiles a ON a.id=pp.profile_id
        WHERE pp.property_id=p.id AND a.role<>'super_admin' AND a.id IS DISTINCT FROM $4::uuid
        ORDER BY a.full_name,a.id LIMIT 5) link),'[]'::jsonb) AS other_accounts
    FROM page p LEFT JOIN ${owners} o ON o.rut=p.owner_rut
  ) SELECT (SELECT count(*)::integer FROM matching) AS total,
    coalesce(jsonb_agg(to_jsonb(enriched) ORDER BY ${version >= 5 ? 'catalog_order NULLS LAST,' : ''}unit_number,id) FILTER(WHERE id IS NOT NULL),'[]'::jsonb) AS items FROM enriched`, values);
  return { ...result, page: options.page, page_size: options.page_size };
}
