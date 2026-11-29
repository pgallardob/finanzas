import type { Queryable } from '../config/database.js';
import { HttpError } from '../http/errors.js';

export async function requireAssignedProperty(client: Queryable, profileId: string, propertyId: string, lock = true) {
  const rows = await client.query(`SELECT pp.property_id FROM profile_properties pp JOIN properties p ON p.id = pp.property_id
    JOIN public.profiles u ON u.id = pp.profile_id
    WHERE pp.profile_id = $1 AND pp.property_id = $2 AND p.active AND p.deleted_at IS NULL AND u.active
    ${lock ? 'FOR KEY SHARE OF pp' : ''}`, [profileId, propertyId]);
  if (!rows.length) throw new HttpError(404, 'Propiedad no encontrada');
}
