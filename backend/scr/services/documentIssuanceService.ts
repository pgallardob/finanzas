import { db, type Row } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { can, currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { lookupCertificateRut, requestCertificateRut, normalizeDocumentRut, registeredRutFacts, registeredRutSubject } from './certificateIssuanceService.js';
import { renderFinanceRecord } from './financeDocumentService.js';
import { expenseSelection } from './expensesService.js';

const definitions = [
  {code:'residency',label:'Certificado de residencia',signed:true},
  {code:'debt_status',label:'Certificado de situación de deuda',signed:true},
  {code:'payment_receipt',label:'Comprobante de registro de pago',signed:false},
  {code:'payment_confirmation',label:'Constancia de pago aprobado',signed:false},
  {code:'expense_receipt',label:'Comprobante de registro de egreso',signed:false}
];
const uuid=(value:unknown):value is string=>typeof value==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
function allowedTypes() {
  const actor=currentUser();
  if(!can(actor,'certificates.read')&&!can(actor,'portal.certificates'))throw new HttpError(403,'No tiene permiso para solicitar documentos.');
  return definitions.filter(item=>item.code==='residency' || item.code==='debt_status' && (can(actor,'portal.certificates')||can(actor,'certificates.financial'))
    || item.code.startsWith('payment_') && (can(actor,'finance.read')||can(actor,'portal.read')) || item.code==='expense_receipt' && can(actor,'finance.read'));
}
export const documentCatalog = async () => ({types:allowedTypes()});
function parse(input:Row, emission=false) {
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!(emission?['rut','type','target_id']:['rut','type']).includes(key)))throw new HttpError(400,'Solicitud de documento no válida.');
  const type=allowedTypes().find(item=>item.code===input.type);
  if(!type){if(definitions.some(item=>item.code===input.type))throw new HttpError(403,'No tiene permiso para este tipo de documento.');throw new HttpError(400,'Seleccione un tipo de documento.');}
  if(emission&&!uuid(input.target_id))throw new HttpError(400,'Seleccione una unidad o movimiento válido.');
  return {rut:normalizeDocumentRut(input.rut),type};
}
const empty=(status:string,type:Row)=>({status,type:type.code,label:type.label,signed:type.signed,person:null,targets:[]});
function validatePayments(rows:Row[]) {
  if(rows.some(row=>!uuid(row.id)||!Number.isSafeInteger(row.amount)||row.amount<1||!['pending','approved','rejected'].includes(row.status)))throw new HttpError(409,'Los pagos requieren revisión antes de emitir el documento.');
  if(rows.length>1000)throw new HttpError(413,'Hay más de 1.000 movimientos. Solicite un rango acotado a Administración.');
}
async function expenseRows(rut:string,id?:string) {
  return db.query(`SELECT matched.*,(SELECT name FROM public.communities WHERE id=$2::uuid) AS document_community FROM (
    ${expenseSelection} AND regexp_replace(upper(e.provider_rut),'[.[:space:]-]','','g')=$1
    ${id?'AND e.id=$3::uuid':''}) matched ORDER BY matched.expense_date DESC,matched.id LIMIT 1001`,
  [rut.replace(/[.\s-]/g,''),communityScope()?.id,...(id?[id]:[])]);
}
export async function resolveDocument(input:Row) {
  const {rut,type}=parse(input);
  if(type.signed){const result=await lookupCertificateRut({rut});return {...empty(result.status,type),person:result.person,preview:'preview' in result && result.preview,
    unavailable_reason:'unavailable_reason' in result?result.unavailable_reason:null,logo_url:result.logo_url,
    community_name:result.community_name,targets:result.documents.filter((item:Row)=>item.type===type.code).map((item:Row)=>({id:item.property_id,label:item.unit_number,unit_reference:item.unit_reference})),
    status:result.status==='ready'&&!result.documents.some((item:Row)=>item.type===type.code)?'review_required':result.status};}
  if(type.code==='expense_receipt'){
    const rows=await expenseRows(rut);if(rows.length>1000)throw new HttpError(413,'Hay más de 1.000 egresos. Solicite una consulta acotada.');
    return {...empty(rows.length?'ready':'not_found',type),person:rows.length?{full_name:rows[0].providers?.name||'Proveedor registrado',rut}:null,
      targets:rows.map(row=>({id:row.id,label:`${String(row.expense_date).slice(0,10)} · $${row.amount.toLocaleString('es-CL')} · ${row.description||'Egreso registrado'} · ${row.id.slice(0,8)}`}))};
  }
  return db.transaction(async client=>{
    const rows=await registeredRutFacts(client,rut,undefined,undefined,{financial:true});const subject=registeredRutSubject(rows,rut);
    if(subject.status!=='ready')return empty(subject.status,type);
    const records=new Map<string,Row>();
    for(const row of rows){if(!row.can_finance)continue;for(const pay of row.payment_records||[])records.set(pay.id,{...pay,unit_number:row.unit_number,unit_reference:row.unit_reference});}
    validatePayments([...records.values()]);
    const chosen=[...records.values()].filter(pay=>type.code!=='payment_confirmation'||pay.status==='approved');
    return {...empty(chosen.length?'ready':'not_found',type),person:subject.person,community_name:rows[0]?.community_name,
      targets:chosen.map(pay=>({id:pay.id,label:`${pay.unit_number} · ${String(pay.payment_date).slice(0,10)} · $${pay.amount.toLocaleString('es-CL')} · ${pay.id.slice(0,8)}`,unit_reference:pay.unit_reference}))};
  });
}
export async function requestDocument(input:Row) {
  const {rut,type}=parse(input,true);const actor=currentUser();
  if(type.signed)return requestCertificateRut({rut,type:type.code,property_id:input.target_id});
  if(type.code==='expense_receipt'){
    const [row]=await expenseRows(rut,input.target_id);if(!row)throw new HttpError(404,'Egreso no disponible para este RUT.');
    return renderFinanceRecord('expense',row,{community:row.document_community,account:actor.full_name});
  }
  const snapshot=await db.transaction(async client=>{
    // Subject, scope, payment and balances come from one MVCC statement.
    const rows=await registeredRutFacts(client,rut,undefined,undefined,{financial:true,paymentId:input.target_id});const subject=registeredRutSubject(rows,rut);
    if(subject.status==='review_required')throw new HttpError(409,'La identidad registrada requiere revisión.');
    const row=rows.find(row=>row.can_finance && row.payment_record && subject.units.some(unit=>unit.id===row.id&&unit.financial));
    if(subject.status!=='ready'||!row)throw new HttpError(404,'Pago no disponible para este RUT y esta cuenta.');
    return {payment:row.payment_record,subject:subject.person!,community:row.community_name};
  });
  return renderFinanceRecord(type.code==='payment_confirmation'?'payment_confirmation':'payment',snapshot.payment,
    {community:snapshot.community,account:actor.full_name,showOwner:can(actor,'finance.read'),subject:{full_name:snapshot.subject.full_name,rut}});
}
