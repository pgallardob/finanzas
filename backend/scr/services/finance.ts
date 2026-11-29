import { db, type Queryable, type Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';

export const propertyJson = `CASE WHEN p.id IS NULL THEN NULL ELSE
  to_jsonb(p) || jsonb_build_object('owners', to_jsonb(o)) END`;
export const chargeSelection = `SELECT c.*, current_date::text AS as_of, c.effective_status AS status, ${propertyJson} AS properties
  FROM charge_balances c LEFT JOIN properties p ON p.id = c.property_id
  LEFT JOIN owners o ON o.rut = p.owner_rut`;

// All payment and charge writes for a property take this lock first. This
// serializes approvals so two clients cannot spend the same remaining balance.
export async function lockProperty(client: Queryable, propertyId: string, requireActive = false) {
  const property = requireRecord((await client.query('SELECT * FROM properties WHERE id = $1 FOR UPDATE', [propertyId]))[0], 'Propiedad');
  if (requireActive && (!property.active || property.deleted_at)) throw new HttpError(409, 'La propiedad no está activa');
  return property;
}

export async function refreshCharges(client: Queryable, propertyId: string) {
  await client.query(`UPDATE charges c SET status = b.effective_status FROM charge_balances b
    WHERE c.id = b.id AND c.property_id = $1 AND c.status <> b.effective_status`, [propertyId]);
}

export async function chargeById(id: string, client: Queryable = db): Promise<Row> {
  return requireRecord((await client.query(`${chargeSelection} WHERE c.id = $1`, [id]))[0], 'Cobro');
}
