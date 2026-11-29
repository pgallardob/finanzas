import { db } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { getPaymentById } from './paymentsService.js';
import { getExpenseById } from './expensesService.js';
import { renderAdministrativePdf, type Block } from './portalDocumentService.js';
import type { Row } from '../config/database.js';

const money = (value: number) => '$' + value.toLocaleString('es-CL');
const date = (value: unknown) => String(value || '').slice(0,10).split('-').reverse().join('-');
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const methods: Record<string,string> = { transferencia:'Transferencia',transfer:'Transferencia',bank_transfer:'Transferencia',efectivo:'Efectivo',cash:'Efectivo',deposito:'Depósito',deposit:'Depósito',cheque:'Cheque' };
const methodLabel = (value: unknown) => typeof value==='string' && value ? Object.hasOwn(methods,value) ? methods[value] : value : 'No informado';

type FinanceDocumentKind = 'payment' | 'expense' | 'payment_confirmation';
interface DocumentContext { community: string; account: string; showOwner?: boolean; subject?: { full_name: string; rut: string } }
export async function financeDocument(kind: FinanceDocumentKind, id: string) {
  const actor = demand('finance.read');
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(404, 'Movimiento no encontrado');
  const row = kind === 'expense' ? await getExpenseById(id) : await getPaymentById(id);
  const community = communityScope()?.name || (await db.query('SELECT name FROM public.communities WHERE is_current'))[0]?.name || 'Comunidad sin configurar';
  return renderFinanceRecord(kind,row,{community,account:actor.full_name});
}

// Callers supply an authorized snapshot; rendering never changes business data
// or infers who ordered a bank transfer from the current property owner.
export async function renderFinanceRecord(kind: FinanceDocumentKind, row: Row, context: DocumentContext) {
  if (!whole(row.amount)) throw new HttpError(409, 'El movimiento requiere revisión antes de emitirlo');
  const confirmation = kind === 'payment_confirmation';
  if (confirmation && row.status!=='approved') throw new HttpError(409,'La constancia requiere un pago actualmente aprobado.','PAYMENT_NOT_APPROVED');
  const blocks: Block[] = []; let state: string; let title: string;
  if (kind !== 'expense') {
    const labels: Record<string,string> = { pending: 'Pendiente de aprobación', approved: 'Aprobado', rejected: 'Rechazado' };
    if (!Object.hasOwn(labels,row.status) || !Array.isArray(row.payment_details) || row.payment_details.some((item: any) => !whole(item.amount) || item.charges?.property_id !== row.property_id
      || ['amount','interest','late_fee','total'].some(key=>!whole(item.charges[key])))) throw new HttpError(409, 'Las asignaciones del pago requieren revisión');
    const assigned = row.payment_details.reduce((sum: number,item: any) => sum + item.amount,0);
    if (!whole(assigned) || assigned > row.amount) throw new HttpError(409, 'El monto asignado no es verificable');
    title = confirmation ? 'Constancia de pago aprobado' : 'Comprobante de registro de pago'; state = labels[row.status];
    blocks.push({ title: 'Unidad del pago', lines: [`Unidad: ${row.properties?.unit_number || 'Referencia histórica'}`,
      ...(context.showOwner===false?[]:[`Propietario registrado: ${row.properties?.owners?.full_name || 'No informado'}`, `RUT del propietario: ${row.properties?.owner_rut || 'No informado'}`])] });
    if (context.subject) blocks.push({title:'Solicitante del documento',lines:[`Nombre registrado: ${context.subject.full_name}`,`RUT: ${context.subject.rut}`]});
    if (confirmation) blocks.push({title:'Constancia administrativa',accent:true,lines:[
      `Según los registros de ${context.community}, el pago individualizado se encuentra aprobado al corte indicado.`,
      'La constancia respalda su aprobación registrada; no identifica al ordenante bancario ni afirma que la persona solicitante sea quien efectuó la transferencia.' ]});
    blocks.push({ title: 'Datos del movimiento', lines: [`Fecha de pago declarada: ${date(row.payment_date)}`, `Medio declarado: ${methodLabel(row.method)}`,
      `Referencia: ${row.reference || 'No informada'}`, `Registrado por: ${row.recorded_by || 'Cuenta histórica'}`, `Identificador: ${row.id}`] });
    blocks.push({ title: 'Distribución del importe', accent: true, lines: [`Asignación registrada a cobros: ${money(assigned)}`,
      `Abono efectivo aprobado: ${money(row.status === 'approved' ? assigned : 0)}`, `Anticipo sin asignar: ${money(row.amount-assigned)}`] });
    for (const item of row.payment_details) {
      const current = row.available_charges?.find((charge: any)=>charge.id===item.charge_id);
      blocks.push({ title: 'Cobro asociado · ' + String(item.charges.period).slice(0,7), lines: [
        `Concepto: ${item.charges.concept || 'Gasto común'}`,`Monto base: ${money(item.charges.amount)} · Interés: ${money(item.charges.interest)} · Recargo: ${money(item.charges.late_fee)}`,
        `Total del cobro: ${money(item.charges.total)}`,`Vencimiento: ${date(item.charges.due_date)}`,`Asignación de este pago: ${money(item.amount)}`,
        whole(current?.balance)?`Saldo del cobro al corte: ${money(current.balance)}`:'Saldo actual no disponible en la referencia histórica.' ] });
    }
    if (row.rejection_reason) blocks.push({ title: 'Motivo del rechazo', lines: [row.rejection_reason] });
  } else {
    const labels: Record<string,string> = { pending: 'Pendiente de aprobación', approved: 'Aprobado', paid: 'Pagado según registro' };
    if (!Object.hasOwn(labels,row.status)) throw new HttpError(409, 'El estado del egreso requiere revisión');
    title = 'Comprobante de registro de egreso'; state = labels[row.status];
    blocks.push({ title: 'Proveedor y concepto', lines: [`Proveedor: ${row.providers?.name || 'No informado'}`, `RUT del proveedor: ${row.provider_rut || 'No informado'}`,
      `Categoría: ${row.expense_categories?.name || 'No informada'}`, `Descripción: ${row.description || 'No informada'}`] });
    blocks.push({ title: 'Datos del movimiento', lines: [`Fecha declarada: ${date(row.expense_date)}`, `Registrado por: ${row.recorded_by || 'Cuenta histórica'}`, `Identificador: ${row.id}`] });
  }
  blocks.push({ title: 'Alcance del documento', lines: [
    'Este documento registra información de la aplicación; no reemplaza el comprobante bancario original ni acredita una transferencia ejecutada por el sistema.',
    'Solo los abonos de pagos aprobados y no eliminados descuentan deuda. Los anticipos no se imputan automáticamente a otros cobros.'
  ] });
  const bytes = await renderAdministrativePdf(title,{ community:context.community, account: context.account, as_of: row.as_of,
    subtitle: 'ADMINISTRACIÓN FINANCIERA · REGISTRO DE MOVIMIENTO', footer: 'Administrador Condominio · Documento financiero privado' },
  blocks,[`Monto registrado: ${money(row.amount)}`, `Estado del registro: ${state}`]);
  return { bytes, filename: confirmation ? 'constancia-de-pago-aprobado.pdf' : kind === 'payment' ? 'comprobante-de-registro-de-pago.pdf' : 'comprobante-de-registro-de-egreso.pdf' };
}
