import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import { db, type Row } from '../config/database.js';
import { communityScope } from '../config/communityScope.js';
import { demand } from '../auth/context.js';
import { HttpError } from '../http/errors.js';

const regular = fileURLToPath(new URL('../../assets/fonts/NotoSans-Regular.ttf',import.meta.url));
const bold = fileURLToPath(new URL('../../assets/fonts/NotoSans-Bold.ttf',import.meta.url));
const font = openSync(regular);
const states: Record<string,string> = { pending:'Pendiente de aprobación',approved:'Aprobado',rejected:'Rechazado' };
const types: Record<string,string> = { residency:'Residencia',debt_status:'Situación de deuda',other:'Otro administrativo' };
const methods: Record<string,string> = { transferencia:'Transferencia',transfer:'Transferencia',bank_transfer:'Transferencia',efectivo:'Efectivo',cash:'Efectivo',deposito:'Depósito',deposit:'Depósito',cheque:'Cheque' };
const methodLabel = (value: unknown) => typeof value==='string' && value ? Object.hasOwn(methods,value) ? methods[value] : value : 'No informado';
const money = (n: number) => '$' + n.toLocaleString('es-CL');
const date = (value: string) => { const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(value); return match ? `${match[3]}-${match[2]}-${match[1]}` : 'No informada'; };
const reference = (id: string) => id.slice(0,8).toUpperCase() + '…' + id.slice(-6).toUpperCase();
const whole = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
type Kind = 'payments' | 'certificates' | 'receipt' | 'confirmation';
export interface Block { title: string; lines: string[]; accent?: boolean }
export const UNIT_ADMINISTRATIVE_FORMAT = 'unit-administrative-professional-v1';
export interface UnitAdministrativeSnapshot {
  community: string; unit: string; owner: string; identifier: string;
  scope: string; registeredAt: string; reference: string;
}

async function snapshot(kind: Kind, id?: string): Promise<{as_of:string;community:string;rows:Row[];account:string}> {
  const actor = demand(kind === 'certificates' ? 'portal.certificates' : 'portal.read');
  const individual=kind==='receipt'||kind==='confirmation';
  if (individual && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id || '')) throw new HttpError(404,'Pago no encontrado');
  const scope = communityScope();
  const projection = kind === 'certificates'
    ? `SELECT c.id,c.title,c.certificate_type,c.created_at,p.unit_number FROM certificates c JOIN own p ON p.id=c.property_id WHERE c.status='issued' AND c.deleted_at IS NULL ORDER BY c.created_at DESC,c.id LIMIT 1001`
    : `SELECT pay.id,pay.property_id,pay.amount,pay.payment_date,pay.method,pay.reference,pay.status,pay.rejection_reason,p.unit_number,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('period',q.period,'concept',q.concept,'amount',d.amount) ORDER BY q.period,d.id),'[]'::jsonb)
          FROM payment_details d JOIN charges q ON q.id=d.charge_id WHERE d.payment_id=pay.id AND q.property_id=pay.property_id) AS details,
        EXISTS(SELECT 1 FROM payment_details d JOIN charges q ON q.id=d.charge_id WHERE d.payment_id=pay.id AND q.property_id<>pay.property_id) AS invalid_allocations
      FROM payments pay JOIN own p ON p.id=pay.property_id WHERE pay.created_by=$1 AND pay.deleted_at IS NULL ${individual ? 'AND pay.id=$3::uuid' : ''} ORDER BY pay.payment_date DESC,pay.id LIMIT 1001`;
  const [row] = await db.query(`WITH own AS (
      SELECT p.id,p.unit_number FROM properties p JOIN profile_properties pp ON pp.property_id=p.id
      WHERE pp.profile_id=$1 AND p.active AND p.deleted_at IS NULL
    ), content AS (${projection})
    SELECT current_date::text AS as_of,coalesce((SELECT name FROM public.communities WHERE ($2::uuid IS NOT NULL AND id=$2::uuid) OR ($2::uuid IS NULL AND is_current)),'Comunidad no configurada') AS community,
      coalesce((SELECT jsonb_agg(to_jsonb(content) ORDER BY ${kind === 'certificates'?'created_at':'payment_date'} DESC,id) FROM content),'[]'::jsonb) AS rows`,
    individual ? [actor.id,scope?.id || null,id] : [actor.id,scope?.id || null]);
  if (!row || !Array.isArray(row.rows)) throw new HttpError(503,'No se pudo verificar el contenido del documento');
  if (row.rows.length > 1000) throw new HttpError(413,'El listado supera 1.000 registros. Solicite un reporte acotado a Administración.');
  if (individual && row.rows.length !== 1) throw new HttpError(404,'Pago no encontrado');
  if (kind==='confirmation' && row.rows[0].status!=='approved') throw new HttpError(409,'La constancia requiere un pago actualmente aprobado.','PAYMENT_NOT_APPROVED');
  if (kind !== 'certificates') for (const pay of row.rows) {
    if (!whole(pay.amount) || !Object.hasOwn(states,pay.status) || pay.invalid_allocations || !Array.isArray(pay.details) || pay.details.some((d:Row) => !whole(d.amount))) throw new HttpError(409,'El pago requiere revisión antes de emitir un comprobante');
    const allocated = pay.details.reduce((sum:number,d:Row) => sum+d.amount,0);
    if (!whole(allocated) || allocated > pay.amount) throw new HttpError(409,'Las asignaciones del pago requieren revisión');
  }
  return { as_of:row.as_of,community:row.community,rows:row.rows,account:actor.full_name };
}

export function renderAdministrativePdf(title: string, data: Row, blocks: Block[], highlights: string[] = []): Promise<Buffer> {
  const text = [title,data.community,data.account,...highlights,...blocks.flatMap(b => [b.title,...b.lines])].join(' ');
  if (text.length > 1500000) throw new HttpError(413,'El documento excede el tamaño permitido');
  if (!('hasGlyphForCodePoint' in font) || [...text].some(c => !font.hasGlyphForCodePoint(c.codePointAt(0)!))) throw new HttpError(409,'La tipografía no permite representar todos los datos del documento');
  return new Promise((resolve,reject) => {
    const doc = new PDFDocument({ size:'A4',margin:44,bufferPages:true,info:{ Title:title,Author:data.community,Subject:data.subject || 'Documento administrativo de la cuenta' } });
    const chunks:Buffer[]=[]; doc.on('data',chunk=>chunks.push(Buffer.from(chunk))); doc.on('error',reject); doc.on('end',()=>resolve(Buffer.concat(chunks)));
    try {
      doc.registerFont('Body',regular).registerFont('Strong',bold);
      const width = doc.page.width-88; const bottom = doc.page.height-100;
      const header = () => {
        doc.rect(0,0,doc.page.width,12).fill('#1e3a8a');
        doc.roundedRect(44,35,42,42,9).fill('#eff6ff'); doc.font('Strong').fontSize(13).fillColor('#1e3a8a').text('AC',49,46,{width:32,align:'center'});
        doc.font('Strong').fontSize(13).fillColor('#172554').text(data.community,101,35,{width:width-60});
        doc.font('Body').fontSize(8.5).fillColor('#64748b').text(data.subtitle || 'ADMINISTRACIÓN DE LA COMUNIDAD · MI CUENTA',101,doc.y+4,{width:width-60});
        const y = Math.max(105,doc.y+24); doc.font('Strong').fontSize(21).fillColor('#172554').text(title,44,y,{width});
        doc.font('Body').fontSize(9).fillColor('#475569').text(`${data.dateLabel || 'Fecha de emisión'}: ${date(data.as_of)}`,44,doc.y+10,{width});
        if(data.account)doc.text('Cuenta: '+data.account,44,doc.y+4,{width});
        else if(data.reference)doc.text('Referencia interna abreviada: '+reference(data.reference),44,doc.y+4,{width});
        doc.y+=18;
      };
      header();
      if (highlights.length) {
        doc.font('Strong').fontSize(11);const heights=highlights.map(line=>doc.heightOfString(line,{width:width-26})+5);const height=heights.reduce((sum,n)=>sum+n,0)+28;
        const y=doc.y;doc.roundedRect(44,y,width,height,8).fill('#eff6ff');doc.fillColor('#1e3a8a');let lineY=y+14;
        for (const [i,line] of highlights.entries()){doc.text(line,57,lineY,{width:width-26});lineY+=heights[i];}doc.y=y+height+14;
      }
      for (const block of blocks) {
        doc.font('Strong').fontSize(10);const titleHeight=doc.heightOfString(block.title,{width:width-26});doc.font('Body');
        const content=block.lines.join('\n');
        const height=doc.heightOfString(content,{width:width-26,lineGap:3})+titleHeight+30;
        if (height > bottom-200) throw new HttpError(413,'Un registro es demasiado extenso para emitirlo sin recortar datos');
        if (doc.y+height>bottom) {doc.addPage();header();}
        const y=doc.y;doc.roundedRect(44,y,width,height,7).lineWidth(.65).fillAndStroke(block.accent?'#f8fafc':'#ffffff','#dbe3ef');
        doc.font('Strong').fontSize(10).fillColor('#1e3a8a').text(block.title,57,y+11,{width:width-26});
        doc.font('Body').fontSize(10).fillColor('#1f2937').text(content,57,y+19+titleHeight,{width:width-26,lineGap:3});doc.y=y+height+12;
      }
      const pages=doc.bufferedPageRange();
      for(let i=0;i<pages.count;i++){
        doc.switchToPage(i);const y=doc.page.height-71;doc.moveTo(44,y-10).lineTo(doc.page.width-44,y-10).strokeColor('#cbd5e1').stroke();
        doc.font('Body').fontSize(7.5).fillColor('#64748b').text(data.footer || 'Administrador Condominio · Documento privado de la cuenta',44,y,{width:390});
        doc.text(`Página ${i+1} de ${pages.count}`,440,y,{width:doc.page.width-484,align:'right'});
      }
      doc.end();
    } catch(error){reject(error);try{doc.end();}catch{/* Do not return an incomplete document. */}}
  });
}

// Presentation of a recorded snapshot, never a legal identity/ownership check.
export function renderUnitAdministrativePdf(snapshot: UnitAdministrativeSnapshot) {
  return renderAdministrativePdf('Antecedentes de unidad',{
    community:snapshot.community,as_of:snapshot.registeredAt,account:'',reference:snapshot.reference,
    subject:UNIT_ADMINISTRATIVE_FORMAT,subtitle:'DOCUMENTO ADMINISTRATIVO · ANTECEDENTES REGISTRADOS',
    dateLabel:'Fecha de registro',footer:'Administrador Condominio · Documento administrativo interno'
  },[
    {title:'Propietario registrado',lines:[`Propietario registrado: ${snapshot.owner}`,`Identificador registrado: ${snapshot.identifier}`],accent:true},
    {title:'Alcance del documento',lines:[snapshot.scope]}
  ],[`Unidad: ${snapshot.unit}`]);
}

export async function portalDocument(kind: Kind, id?: string) {
  const data=await snapshot(kind,id); const blocks:Block[]=[]; let title: string; let highlights:string[]=[];
  if(kind === 'receipt'||kind==='confirmation'){
    const pay=data.rows[0]; const allocated=pay.details.reduce((sum:number,d:Row)=>sum+d.amount,0);
    title=kind==='confirmation'?'Constancia de pago aprobado':'Comprobante de registro de pago';highlights=[`Monto informado: ${money(pay.amount)}`,`Estado del registro: ${states[pay.status]}`];
    if(kind==='confirmation')blocks.push({title:'Constancia administrativa',lines:[`Según los registros de ${data.community}, el pago individualizado se encuentra aprobado al corte indicado.`,
      'Esta constancia respalda la aprobación registrada, no identifica al ordenante bancario ni certifica una transferencia ejecutada por la aplicación.'],accent:true});
    blocks.push({title:'Datos del pago',lines:[`Unidad: ${pay.unit_number}`,`Fecha informada: ${date(pay.payment_date)}`,`Medio: ${methodLabel(pay.method)}`,`Referencia: ${pay.reference || 'No informada'}`,`Referencia interna abreviada: ${reference(pay.id)}`]});
    blocks.push({title:'Asignación informada',lines:[`Abonos indicados a cobros: ${money(allocated)}`,`Monto sin asignar: ${money(pay.amount-allocated)}`,...pay.details.map((d:Row)=>`${String(d.period).slice(0,7)} · ${d.concept || 'Gasto común'}: ${money(d.amount)}`)],accent:true});
    if(pay.rejection_reason)blocks.push({title:'Observación',lines:[pay.rejection_reason]});
    blocks.push({title:'Alcance del comprobante',lines:['Registra el pago informado en la aplicación. No ejecuta transferencias ni reemplaza el comprobante bancario original.','Solo los abonos de pagos aprobados y no eliminados descuentan deuda. Un estado pendiente o rechazado no acredita aprobación.']});
  }else if(kind === 'payments'){
    title='Pagos informados por mi cuenta';const totals:Record<string,number>={approved:0,pending:0,rejected:0};
    for(const pay of data.rows)totals[pay.status]+=pay.amount;
    if(!Object.values(totals).every(whole))throw new HttpError(409,'No se pudieron verificar los totales del reporte');
    highlights=[`${data.rows.length} pagos informados`,`Aprobados: ${money(totals.approved)} · Pendientes: ${money(totals.pending)} · Rechazados: ${money(totals.rejected)}`];
    for(const pay of data.rows)blocks.push({title:`Unidad ${pay.unit_number} · ${states[pay.status]}`,lines:[`${date(pay.payment_date)} · ${money(pay.amount)} · ${methodLabel(pay.method)}`,`Referencia: ${pay.reference || reference(pay.id)}`,...(pay.rejection_reason?[`Observación: ${pay.rejection_reason}`]:[])]});
  }else{
    title='Documentos publicados para mis unidades';highlights=[`${data.rows.length} documentos publicados`];
    for(const certificate of data.rows)blocks.push({title:certificate.title,lines:[`Unidad: ${certificate.unit_number}`,`Tipo: ${types[certificate.certificate_type] || 'Documento administrativo'}`,`Publicado: ${date(String(certificate.created_at))}`,`Referencia interna abreviada: ${reference(certificate.id)}`]});
  }
  if(!blocks.length)blocks.push({title:'Consulta sin registros',lines:['No existen registros disponibles dentro del alcance autorizado de esta cuenta.']});
  return { bytes:await renderAdministrativePdf(title,data,blocks,highlights),filename:kind==='confirmation'?'constancia-de-pago-aprobado.pdf':kind === 'receipt'?'comprobante-de-registro-de-pago.pdf':kind === 'payments'?'mis-pagos-informados.pdf':'mis-documentos-publicados.pdf' };
}
