import { date, money, text } from '../http/handlers.js';
import { HttpError } from '../http/errors.js';
import type { Row } from '../config/database.js';

export const CONTRACT_TEMPLATE_VERSION = 'cl-2026-11-v1';
const required = ['employer_name', 'employer_rut', 'employer_address', 'representative_name', 'representative_rut',
  'worker_nationality', 'worker_address', 'city', 'functions', 'workplace', 'payment_terms'];
const escape = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function rut(value: unknown) {
  const original = text(value, 'RUT'); const cleaned = original.replace(/[.\s-]/g, '').toUpperCase();
  if (!/^\d{7,8}[0-9K]$/.test(cleaned)) throw new HttpError(400, 'Revise el RUT del empleador, representante y trabajador');
  const body = cleaned.slice(0, -1); let sum = 0; let factor = 2;
  for (const digit of [...body].reverse()) { sum += Number(digit) * factor; factor = factor === 7 ? 2 : factor + 1; }
  const n = 11 - sum % 11; const expected = n === 11 ? '0' : n === 10 ? 'K' : String(n);
  if (cleaned.at(-1) !== expected) throw new HttpError(400, 'El dígito verificador de un RUT del borrador no es válido');
  return original;
}
export function normalizeContractDraft(input: Row, employee: Row) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere un objeto JSON');
  const type = input.contract_type;
  if (!['indefinido', 'plazo_fijo', 'honorarios'].includes(type)) throw new HttpError(400, 'Seleccione un tipo de contrato válido');
  const source = input.terms;
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new HttpError(400, 'Complete las condiciones del documento');
  const terms: Row = {};
  for (const field of required) { terms[field] = text(source[field], field); if (terms[field].length > 3000) throw new HttpError(400, 'Una condición del documento supera el largo permitido'); }
  terms.worker_name = text(employee.full_name, 'Nombre de la ficha'); terms.worker_rut = rut(employee.rut);
  for (const field of ['employer_email', 'worker_email']) {
    terms[field] = typeof source[field] === 'string' ? source[field].trim() : '';
    if (terms[field] && (terms[field].length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(terms[field]))) throw new HttpError(400, 'Revise los correos informados para el documento');
  }
  terms.employer_rut = rut(terms.employer_rut); terms.representative_rut = rut(terms.representative_rut);
  for (const field of ['worker_birth_date', 'document_date', 'employment_start_date', 'start_date']) terms[field] = date(source[field], field);
  if (terms.worker_birth_date >= terms.employment_start_date || terms.worker_birth_date >= terms.document_date) throw new HttpError(400, 'Revise las fechas de nacimiento e ingreso');
  terms.amount = money(source.amount, type === 'honorarios' ? 'Honorarios brutos' : 'Remuneración bruta');
  terms.additional_terms = source.additional_terms == null || typeof source.additional_terms === 'string' && !source.additional_terms.trim() ? '' : text(source.additional_terms, 'Otros acuerdos');
  if (terms.additional_terms.length > 5000) throw new HttpError(400, 'Otros acuerdos supera el largo permitido');
  terms.end_date = source.end_date ? date(source.end_date, 'Término') : null;
  if (terms.end_date && terms.end_date < terms.start_date) throw new HttpError(400, 'El término no puede ser anterior al inicio');
  if (type === 'plazo_fijo') {
    if (!terms.end_date) throw new HttpError(400, 'El contrato a plazo fijo requiere fecha de término');
    const maximum = new Date(terms.start_date + 'T00:00:00Z'); maximum.setUTCFullYear(maximum.getUTCFullYear() + 1); maximum.setUTCDate(maximum.getUTCDate() - 1);
    if (terms.end_date > maximum.toISOString().slice(0, 10)) throw new HttpError(400, 'Este modelo general admite hasta un año; los casos especiales requieren revisión laboral');
  }
  if (type === 'indefinido') terms.end_date = null;
  if (type === 'honorarios') {
    if (source.independent_acknowledgement !== true) throw new HttpError(400, 'Confirme que se trata de servicios independientes, no una relación de subordinación');
    terms.independent_acknowledgement = true;
  } else {
    if (!['ordinary', 'part_time'].includes(source.schedule_kind)) throw new HttpError(400, 'Seleccione la jornada ordinaria o parcial');
    const hours = source.weekly_hours;
    const effectiveDate = terms.start_date > terms.document_date ? terms.start_date : terms.document_date;
    const limit = source.schedule_kind === 'part_time' ? 30 : effectiveDate >= '2028-04-26' ? 40 : effectiveDate >= '2026-04-26' ? 42 : effectiveDate >= '2024-04-26' ? 44 : 45;
    if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0 || hours > limit) throw new HttpError(400, `La jornada de este modelo no puede superar ${limit} horas semanales`);
    terms.schedule_kind = source.schedule_kind; terms.weekly_hours = hours; terms.schedule_description = text(source.schedule_description, 'Distribución de jornada y colación');
    if (terms.schedule_description.length > 3000) throw new HttpError(400, 'La distribución de jornada supera el largo permitido');
  }
  return { contract_type: type, terms, template_version: CONTRACT_TEMPLATE_VERSION };
}

export function renderContractDraft(draft: Row) {
  if (draft.template_version !== CONTRACT_TEMPLATE_VERSION) throw new HttpError(409, 'No está disponible la versión de esta plantilla');
  const t = draft.terms; const independent = draft.contract_type === 'honorarios';
  const title = independent ? 'Borrador de prestación de servicios a honorarios' : draft.contract_type === 'plazo_fijo' ? 'Borrador de contrato de trabajo a plazo fijo' : 'Borrador de contrato de trabajo indefinido';
  const moneyText = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(t.amount);
  const paragraph = (label: string, value: unknown) => `<p><strong>${escape(label)}</strong> ${escape(value)}</p>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
    <style>@page{size:A4;margin:22mm}body{font:12pt/1.5 Arial,sans-serif;color:#111;max-width:850px;margin:24px auto;padding:0 16px}p{white-space:pre-wrap;overflow-wrap:anywhere}h1{font-size:18pt;text-align:center}.warning{padding:12px;border:2px solid #9a3412;color:#7c2d12}.signatures{display:flex;gap:40px;margin-top:70px}.signatures p{flex:1;border-top:1px solid #555;padding-top:8px;text-align:center}footer{margin-top:32px;font-size:9pt;color:#555}@media print{body{margin:0;padding:0}.warning{color:#111}}</style></head><body>
    <h1>${escape(title)}</h1><p class="warning"><strong>BORRADOR SIN FIRMA.</strong> Requiere revisar condiciones reales y normativa aplicable antes de su firma. No acredita registro ante la Dirección del Trabajo ni aprobación jurídica.</p>
    ${paragraph('Lugar y fecha:', `${t.city}, ${t.document_date}`)}
    <h2>Comparecencia</h2>${paragraph(independent ? 'Contratante:' : 'Empleador:', `${t.employer_name}, RUT ${t.employer_rut}, domicilio ${t.employer_address}, representado por ${t.representative_name}, RUT ${t.representative_rut}.`)}
    ${paragraph(independent ? 'Prestador de servicios:' : 'Trabajador/a:', `${t.worker_name}, RUT ${t.worker_rut}, nacionalidad ${t.worker_nationality}, nacimiento ${t.worker_birth_date}, domicilio ${t.worker_address}.`)}
    ${paragraph('Correo informado del empleador:', t.employer_email || 'No informado')}${paragraph('Correo informado del trabajador:', t.worker_email || 'No informado')}
    <h2>Servicios y vigencia</h2>${paragraph('Funciones / servicios acordados:', t.functions)}${paragraph('Lugar de prestación:', t.workplace)}
    ${paragraph('Inicio de la relación informado:', t.employment_start_date)}${paragraph('Vigencia de este documento:', `${t.start_date}${t.end_date ? ' a ' + t.end_date : independent ? ', según los servicios acordados' : ', de duración indefinida'}`)}
    <h2>${independent ? 'Honorarios' : 'Remuneración y jornada'}</h2>${paragraph(independent ? 'Honorarios brutos pactados:' : 'Remuneración bruta pactada:', moneyText)}${paragraph('Forma y período de pago:', t.payment_terms)}
    ${independent ? '<p>Las partes deben verificar que los servicios se prestan realmente con independencia. La denominación a honorarios no excluye una relación laboral cuando en los hechos existen subordinación y dependencia. Este documento no calcula retenciones ni supone una renuncia a derechos irrenunciables.</p>'
      : paragraph('Jornada semanal pactada:', `${t.weekly_hours} horas — ${t.schedule_kind === 'part_time' ? 'jornada parcial' : 'jornada ordinaria'}`) + paragraph('Distribución, horario y colación:', t.schedule_description) + '<p>Se aplicarán las normas laborales y previsionales pertinentes, incluidos descansos, feriado y derechos irrenunciables. Este modelo no certifica regímenes excepcionales de turnos ni calcula cotizaciones, gratificaciones o saldos de vacaciones.</p>'}
    <h2>Otros acuerdos para revisión</h2>${paragraph('', t.additional_terms || 'Sin acuerdos adicionales informados.')}
    <p>Las condiciones de este borrador deben ser confirmadas por las partes. La generación no termina otro contrato, modifica la ficha salarial, emite una liquidación ni reemplaza un documento firmado.</p>
    <div class="signatures"><p>${independent ? 'Contratante / representante' : 'Empleador / representante'}<br>Firma pendiente</p><p>${independent ? 'Prestador de servicios' : 'Trabajador/a'}<br>Firma pendiente</p></div>
    <footer>Plantilla ${escape(draft.template_version)} — referencia interna ${escape(draft.id)}. Base documental: Código del Trabajo y modelos referenciales de la Dirección del Trabajo. Utilice la impresión del navegador para guardar una copia PDF; esta copia continúa siendo un borrador sin firma.</footer></body></html>`;
}
