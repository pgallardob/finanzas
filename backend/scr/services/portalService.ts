import { db, type Row } from '../config/database.js';
import { demand } from '../auth/context.js';
import { createPayment } from './paymentsService.js';

export const getMyProperties = () => {
  const user = demand('portal.read');
  return db.query(`SELECT p.id, p.unit_number,p.active,to_jsonb(p)->>'occupancy_status' AS occupancy_status,to_jsonb(p)->>'commercial_status' AS commercial_status FROM profile_properties pp JOIN properties p ON p.id = pp.property_id
    WHERE pp.profile_id = $1 AND p.active AND p.deleted_at IS NULL ORDER BY p.unit_number`, [user.id]);
};
export const getMyCharges = () => {
  const user = demand('portal.read');
  return db.query(`SELECT c.id, c.property_id, p.unit_number, c.period, c.concept, c.amount, c.interest, c.late_fee,
    c.total, c.paid_amount, c.balance, c.effective_status AS status, c.due_date FROM charge_balances c
    JOIN properties p ON p.id = c.property_id JOIN profile_properties pp ON pp.property_id = p.id
    WHERE pp.profile_id = $1 AND p.active AND p.deleted_at IS NULL ORDER BY c.period DESC, c.id`, [user.id]);
};
export const getMyPayments = () => {
  const user = demand('portal.read');
  return db.query(`SELECT pay.id, pay.property_id, p.unit_number, pay.amount, pay.payment_date, pay.method, pay.reference,
    pay.status, pay.rejection_reason, pay.receipt_url FROM payments pay
    JOIN properties p ON p.id = pay.property_id JOIN profile_properties pp ON pp.property_id = p.id
    WHERE pp.profile_id = $1 AND pay.created_by = $1 AND pay.deleted_at IS NULL AND p.active AND p.deleted_at IS NULL
    ORDER BY pay.payment_date DESC, pay.id`, [user.id]);
};
export const submitMyPayment = (input: Row) => {
  const user = demand('portal.payments');
  return createPayment(input, input?.details ?? [], user.id);
};
export const getMyCertificates = () => {
  const user = demand('portal.certificates');
  return db.query(`SELECT c.id, c.property_id, p.unit_number, c.title, c.certificate_type, c.created_at
    FROM certificates c JOIN properties p ON p.id = c.property_id JOIN profile_properties pp ON pp.property_id = p.id
    WHERE pp.profile_id = $1 AND p.active AND p.deleted_at IS NULL AND c.status = 'issued' AND c.deleted_at IS NULL
    ORDER BY c.created_at DESC, c.id`, [user.id]);
};
