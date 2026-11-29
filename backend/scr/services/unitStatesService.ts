import { db } from '../config/database.js';
import { can, currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { currentCommunity } from './communityService.js';

export const occupancyStates = ['owner_occupied', 'rented', 'vacant'];
export const commercialStates = ['available', 'for_rent', 'for_rent_and_sale', 'for_sale', 'not_listed', 'sold'];
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function getUnitStates(query: Record<string, unknown>) {
  const user = currentUser();
  if (Object.keys(query).some(key => !['ids', 'unit_numbers', 'community_id'].includes(key))) throw new HttpError(400, 'Filtro de estados no válido');
  let ids: string[] = [], numbers: unknown = [];
  if (query.ids !== undefined) {
    if (typeof query.ids !== 'string' || query.ids.length > 4000) throw new HttpError(400, 'Referencias de unidades no válidas');
    ids = query.ids.split(',');
    if (ids.some(id => !uuid.test(id))) throw new HttpError(400, 'Referencia de unidad no válida');
  }
  if (query.unit_numbers !== undefined) {
    if (typeof query.unit_numbers !== 'string' || query.unit_numbers.length > 8000) throw new HttpError(400, 'Identificadores de unidades no válidos');
    try { numbers = JSON.parse(query.unit_numbers); } catch { throw new HttpError(400, 'Identificadores de unidades no válidos'); }
  }
  if (!Array.isArray(numbers) || numbers.some(value => typeof value !== 'string' || !value || value.includes('\0') || value.length > 200)
    || ids.length + numbers.length < 1 || ids.length + numbers.length > 100) throw new HttpError(400, 'Consulte entre una y cien referencias concretas');
  const resident = user.role === 'user';
  const reader = !resident && ['properties.read', 'owners.read', 'tenants.read', 'finance.read', 'users.manage'].some(permission => can(user, permission));
  const certificates = !resident && can(user, 'certificates.read');
  if(resident&&!can(user,'portal.read')&&!can(user,'portal.certificates'))throw new HttpError(403,'No tiene permiso para consultar estados de unidades');
  if (!reader && !resident && !certificates) throw new HttpError(403, 'No tiene permiso para consultar estados de unidades');
  const community = await currentCommunity();
  const rows = await db.query(`SELECT p.id,p.unit_number,p.active,to_jsonb(p)->>'occupancy_status' AS occupancy_status,
    to_jsonb(p)->>'commercial_status' AS commercial_status,(p.owner_rut IS NOT NULL) AS owner_registered,p.updated_at
    FROM properties p WHERE p.deleted_at IS NULL AND $4::uuid IS NOT NULL AND ($3::text IS NULL OR to_jsonb(p)->>'community_id'=$3::text)
    AND (p.id=ANY($1::uuid[]) OR (p.unit_number=ANY($2::text[]) AND
      (SELECT count(*) FROM properties duplicate WHERE duplicate.unit_number=p.unit_number AND duplicate.deleted_at IS NULL
        AND ($3::text IS NULL OR to_jsonb(duplicate)->>'community_id'=$3::text))=1))
    ${resident ? 'AND EXISTS(SELECT 1 FROM profile_properties pp WHERE pp.property_id=p.id AND pp.profile_id=$4)' : reader ? ''
      : `AND (EXISTS(SELECT 1 FROM profile_properties own WHERE own.property_id=p.id AND own.profile_id=$4)
        OR EXISTS(SELECT 1 FROM certificates c WHERE c.property_id=p.id AND c.deleted_at IS NULL
          ${can(user, 'certificates.financial') ? '' : "AND c.certificate_type<>'debt_status'"}))`}
    ORDER BY p.unit_number,p.id`, [ids, numbers, community?.id || null, user.id]);
  return { units: rows };
}
