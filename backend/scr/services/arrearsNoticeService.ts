import { createHash } from 'node:crypto';
import { db, controlDb, type Queryable, type Row } from '../config/database.js';
import { communityScope, dataTable } from '../config/communityScope.js';
import { demand } from '../auth/context.js';
import { emailAddress } from '../auth/usernames.js';
import type { AuthMailer } from '../auth/mailer.js';
import { HttpError } from '../http/errors.js';
import { creationOperationId, requestOperation } from '../http/operation.js';
import { lockProperty } from './finance.js';
import { renderAdministrativePdf, type Block } from './portalDocumentService.js';

const action = 'ARREARS_NOTICE'; const resource = 'arrears_notifications';
const money = (value: number) => '$' + value.toLocaleString('es-CL');
const date = (value: unknown) => String(value || '').slice(0,10).split('-').reverse().join('-');
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]!);

async function snapshot(id: string, client: Queryable = db): Promise<Row> {
  demand('finance.read'); const scope = communityScope();
  if (!scope) throw new HttpError(409,'Seleccione una comunidad para preparar la notificación');
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(404,'Unidad no encontrada');
  const [row] = await client.query(`SELECT p.id AS property_id,p.unit_number,p.owner_rut,o.full_name AS owner_name,o.email AS owner_email,o.phone AS owner_phone,
    current_date::text AS as_of,current_timestamp::text AS generated_at,
    (SELECT name FROM public.communities WHERE id=$2::uuid) AS community,
    coalesce((SELECT jsonb_agg(to_jsonb(c)||jsonb_build_object('days_overdue',(current_date-c.due_date)::int) ORDER BY c.due_date,c.id)
      FROM charge_balances c WHERE c.property_id=p.id AND c.balance>0 AND c.due_date<current_date),'[]'::jsonb) AS charges,
    (SELECT count(*)::int FROM payments pay WHERE pay.property_id=p.id AND pay.deleted_at IS NULL AND pay.status='pending') AS pending_count,
    coalesce((SELECT sum(amount)::bigint FROM payments pay WHERE pay.property_id=p.id AND pay.deleted_at IS NULL AND pay.status='pending'),0)::bigint AS pending_amount,
    coalesce((SELECT sum(pay.amount-coalesce((SELECT sum(d.amount) FROM payment_details d WHERE d.payment_id=pay.id),0)) FROM payments pay
      WHERE pay.property_id=p.id AND pay.deleted_at IS NULL AND pay.status='approved'),0)::bigint AS unallocated_credit,
    EXISTS(SELECT 1 FROM payments pay WHERE pay.property_id=p.id AND pay.deleted_at IS NULL AND (
      coalesce((SELECT sum(d.amount) FROM payment_details d WHERE d.payment_id=pay.id),0)>pay.amount OR
      EXISTS(SELECT 1 FROM payment_details d JOIN charges c ON c.id=d.charge_id WHERE d.payment_id=pay.id AND c.property_id<>pay.property_id))) AS invalid_allocations
    FROM properties p LEFT JOIN owners o ON o.rut=p.owner_rut WHERE p.id=$1`,[id,scope.id]);
  if (!row) throw new HttpError(404,'Unidad no encontrada');
  if (typeof row.community!=='string' || !row.community.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.as_of || '')) throw new HttpError(503,'No se pudo verificar el contexto del aviso');
  if (!Array.isArray(row.charges) || row.charges.length>1000) throw new HttpError(413,'El detalle supera el límite de una notificación completa');
  if (row.invalid_allocations || !whole(row.pending_amount) || !whole(row.unallocated_credit)
    || row.charges.some((charge: Row) => ['amount','interest','late_fee','total','paid_amount','balance','days_overdue'].some(key => !whole(charge[key])))) {
    throw new HttpError(409,'La cuenta requiere revisión antes de emitir una notificación');
  }
  const total = row.charges.reduce((sum: number,charge: Row) => sum+charge.balance,0);
  if (!whole(total)) throw new HttpError(409,'No se pudo verificar el saldo vencido');
  let recipient = ''; try { emailAddress(row.owner_email); recipient=String(row.owner_email).trim(); if (/[<>,;]/.test(recipient)) recipient=''; } catch { /* Missing contact is explained in the preview. */ }
  const reviewEmail = recipient.toLowerCase().endsWith('.invalid');
  const version = hash({ scope:scope.id,community:row.community,unit:row.unit_number,owner:row.owner_name,rut:row.owner_rut,
    recipient,phone:row.owner_phone,as_of:row.as_of,charges:row.charges,pending_count:row.pending_count,pending_amount:row.pending_amount,credit:row.unallocated_credit });
  return { ...row,total_debt:total,months_overdue:new Set(row.charges.map((charge: Row) => charge.period)).size,
    days_overdue:row.charges.length ? Math.max(...row.charges.map((charge: Row) => charge.days_overdue)) : 0,recipient,review_email:reviewEmail,version };
}
function blocks(data: Row): Block[] {
  return [
    { title:'Unidad y destinatario registrado',lines:[`Unidad: ${data.unit_number}`,`Propietario legal registrado: ${data.owner_name || 'No informado'}`,
      `RUT: ${data.owner_rut || 'No informado'}`,`Correo registrado: ${data.owner_email || 'No informado'}`,`Teléfono: ${data.owner_phone || 'No informado'}`] },
    { title:'Resumen de deuda vencida',accent:true,lines:[`Saldo vencido: ${money(data.total_debt)}`,`Períodos vencidos: ${data.months_overdue}`,`Mayor atraso: ${data.days_overdue} días`,
      `Pagos pendientes de revisión: ${data.pending_count} por ${money(data.pending_amount)}`,`Anticipos aprobados sin asignar: ${money(data.unallocated_credit)}`] },
    ...data.charges.map((charge: Row) => ({ title:'Detalle de cobro · '+String(charge.period).slice(0,7),lines:[
      `Concepto: ${charge.concept || 'Gasto común'}`,`Estado: ${charge.paid_amount>0?'Parcial con saldo vencido':'Vencido'}`,`Monto base: ${money(charge.amount)}`,`Interés registrado: ${money(charge.interest)}`,
      `Recargo registrado: ${money(charge.late_fee)}`,`Total del cobro: ${money(charge.total)}`,`Abonos aprobados: ${money(charge.paid_amount)}`,
      `Saldo vencido: ${money(charge.balance)}`,`Vencimiento: ${date(charge.due_date)} · Atraso: ${charge.days_overdue} días`,`Identificador: ${charge.id}`] })),
    { title:'Información importante',lines:[
      'El saldo considera únicamente abonos aprobados y no eliminados al corte indicado. Los pagos pendientes y anticipos sin imputar no se descuentan automáticamente.',
      'Si ya realizó un pago, remita su comprobante a Administración para su revisión. Este aviso no ejecuta cargos ni transferencias bancarias y no sustituye una certificación legal.',
      `Consulta preparada: ${data.generated_at}. Comuníquese con Administración por sus canales habituales para coordinar su pago.`] }
  ];
}
function content(data: Row) {
  const title = 'Aviso de deuda vencida'; const sections = blocks(data);
  const text = [data.community,title,`Fecha de corte: ${date(data.as_of)}`,...sections.flatMap(block => [block.title,...block.lines])].join('\n\n');
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:24px;background:#f1f5f9;font:15px Arial,sans-serif;color:#1e293b"><div style="max-width:720px;margin:auto;background:white;border:1px solid #dbe3ef;border-radius:12px;overflow:hidden">
    <div style="padding:28px;background:#172554;color:white"><p style="margin:0 0 8px">ADMINISTRACIÓN DE LA COMUNIDAD</p><h1 style="margin:0 0 12px;font-size:26px">${escape(title)}</h1><p>${escape(data.community)} · Corte ${escape(date(data.as_of))}</p></div>
    <div style="padding:24px"><p style="padding:18px;background:#eff6ff;color:#1e3a8a;font-size:22px;font-weight:bold">Saldo vencido: ${escape(money(data.total_debt))}</p>
    ${sections.map(block => `<section style="padding:16px 0;border-bottom:1px solid #dbe3ef"><h2 style="font-size:17px;color:#1e3a8a">${escape(block.title)}</h2>${block.lines.map(line => `<p style="margin:8px 0;line-height:1.6">${escape(line)}</p>`).join('')}</section>`).join('')}
    <p style="font-size:12px;color:#64748b">Administrador Condominio · Aviso administrativo privado</p></div></div></body></html>`;
  if (text.length>1500000 || html.length>2000000) throw new HttpError(413,'El aviso completo excede el tamaño permitido');
  return { title,text,html,sections };
}
async function pdf(data: Row) {
  return { bytes:await renderAdministrativePdf('Aviso de deuda vencida',{ community:data.community,as_of:data.as_of,
    subtitle:'ADMINISTRACIÓN FINANCIERA · AVISO DE COBRANZA',footer:'Administrador Condominio · Aviso administrativo privado' },blocks(data),
  [`Unidad: ${data.unit_number}`,`Saldo vencido: ${money(data.total_debt)}`]),filename:'aviso-de-deuda-vencida.pdf' };
}
function deliveryReason(data: Row, mailer: AuthMailer) {
  if (!data.charges.length) return 'La unidad no registra deuda vencida en esta consulta.';
  if (!data.recipient) return 'El propietario no tiene un correo válido registrado. Solicite su revisión a Administración.';
  if (data.review_email) return 'El contacto utiliza un correo ficticio de revisión (.invalid). Registre un contacto real antes de enviar.';
  if (!mailer.configured) return 'El servicio de correo de esta instalación no está configurado.';
  return '';
}
export async function getArrearsNotice(id: string, mailer: AuthMailer) {
  const data = await snapshot(id); const body = content(data); const reason = deliveryReason(data,mailer);
  return { ...data,html:body.html,text:body.text,can_send:!reason,delivery_reason:reason };
}
export async function arrearsNoticePdf(id: string, expected?: string) {
  const data = await snapshot(id);
  if (expected && data.version!==expected) throw new HttpError(409,'Cambió el aviso. Actualice su vista previa.','NOTICE_CHANGED');
  return pdf(data);
}
function operationId() {
  const id = creationOperationId('arrears-notifications');
  if (!id) throw new HttpError(400,'Falta la clave de este intento de notificación','IDEMPOTENCY_KEY_REQUIRED');
  return id;
}
function publicStatus(row?: Row) {
  const status = row?.new_data?.status || 'none';
  return { status,accepted:status==='sent'?true:status==='failed'||status==='none'?false:null,retry_safe:status==='failed',version:row?.new_data?.version || null,
    accepted_at:row?.new_data?.accepted_at || null,message:status==='sent' ? 'Notificación aceptada por el servicio de correo. La entrega al buzón no está confirmada.'
      : status==='failed' ? row?.new_data?.reason==='NOTICE_CHANGED'
        ? 'Cambió el saldo o contacto mientras se verificaba el correo. No se envió el aviso; prepare una vista previa nueva.'
        : 'No se pudo preparar el aviso o verificar el servicio de correo. No se inició el envío.'
        : status==='sending' || status==='uncertain' ? 'El resultado del envío no está confirmado. No inicie otro aviso sin revisar este intento.' : '' };
}
async function findOperation(client: Queryable, id: string, property: string, actor: string, lock = false) {
  const [row] = await client.query(`SELECT * FROM audit_logs WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id]);
  if (row && (row.action!==action || row.table_name!==resource || row.record_id!==property || row.user_id!==actor)) throw new HttpError(409,'Este intento corresponde a otra notificación','IDEMPOTENCY_CONFLICT');
  return row;
}
export async function arrearsNotificationStatus(property: string) {
  const actor = demand('finance.read'); return publicStatus(await findOperation(db,operationId(),property,actor.id));
}
export async function sendArrearsNotice(property: string, input: Row, mailer: AuthMailer) {
  const actor = demand('finance.write'); const id = operationId();
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(property)) throw new HttpError(404,'Unidad no encontrada');
  if (!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).some(key => key!=='expected_version') || !/^[a-f0-9]{64}$/.test(input.expected_version || '')) {
    throw new HttpError(400,'Revise la vista previa antes de confirmar la notificación');
  }
  const reserved = await db.transaction(async client => {
    await lockProperty(client,property);
    const existing = await findOperation(client,id,property,actor.id,true);
    if (existing) {
      if (existing.new_data?.version!==input.expected_version) throw new HttpError(409,'Este intento pertenece a otra versión del aviso','IDEMPOTENCY_CONFLICT');
      if (requestOperation()) requestOperation()!.replayed=true;
      return { existing };
    }
    const data = await snapshot(property,client);
    if (data.version!==input.expected_version) throw new HttpError(409,'Cambió el saldo o contacto desde la vista previa. Actualice antes de enviar.','NOTICE_CHANGED');
    const reason = deliveryReason(data,mailer); if (reason) throw new HttpError(409,reason,'NOTICE_NOT_SENDABLE');
    const recent = await client.query(`SELECT id FROM audit_logs WHERE action=$1 AND table_name=$2 AND record_id=$3
      AND created_at>now()-interval '1 minute' AND new_data->>'status' IN ('sending','sent','uncertain') LIMIT 1`,[action,resource,property]);
    if (recent.length) throw new HttpError(429,'Ya existe un envío reciente para esta unidad. Revise su resultado antes de repetirlo.','NOTICE_RECENT');
    await client.query(`INSERT INTO audit_logs(id,user_id,action,table_name,record_id,new_data) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [id,actor.id,action,resource,property,JSON.stringify({ status:'sending',version:data.version,recipient_ref:hash(data.recipient),as_of:data.as_of })]);
    return { data };
  });
  if ('existing' in reserved) return { ...publicStatus(reserved.existing),replayed:true };
  const data = reserved.data!; const audit = dataTable('audit_logs'); let started = false;
  const mark = async (status: string, reason?: string) => {
    // This is acknowledgement of the already-authorized operation, not another
    // user command. It remains possible if the actor's session expires in SMTP.
    await controlDb.query(`UPDATE ${audit} SET new_data=new_data||$2::jsonb WHERE id=$1 AND user_id=$3
      AND action=$4 AND table_name=$5 AND record_id=$6 AND new_data->>'status'='sending'`,
    [id,JSON.stringify({ status,...(reason?{reason}:{}),...(status==='sent'?{accepted_at:new Date().toISOString()}: {}) }),actor.id,action,resource,property]);
  };
  try {
    const document = await pdf(data); const body = content(data);
    await mailer.verify();
    const current = await snapshot(property);
    if (current.version!==data.version) await mark('failed','NOTICE_CHANGED');
    else {
      started=true;
      await mailer.send({ to:data.recipient,subject:`Aviso de deuda vencida · ${String(data.community).replace(/\s+/g,' ')} · ${String(data.unit_number).replace(/\s+/g,' ')}`,
        text:body.text,html:body.html,attachments:[{filename:document.filename,content:document.bytes,contentType:'application/pdf'}] });
      await mark('sent');
    }
  } catch {
    try { await mark(started?'uncertain':'failed'); } catch { throw new HttpError(503,'No se pudo confirmar el resultado. Revise este mismo intento; no vuelva a enviar.','NOTICE_OUTCOME_UNCERTAIN'); }
  }
  const row = (await controlDb.query(`SELECT * FROM ${audit} WHERE id=$1 AND user_id=$2`,[id,actor.id]))[0];
  if (!row) throw new HttpError(503,'No se pudo confirmar este envío; no inicie otro aviso.','NOTICE_OUTCOME_UNCERTAIN');
  return publicStatus(row);
}
