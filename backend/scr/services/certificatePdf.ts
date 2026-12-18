import PDFDocument from 'pdfkit';
import { openSync } from 'fontkit';
import { fileURLToPath } from 'node:url';
import type { Row } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import QRCode from 'qrcode';
import { certificateSignature, type CertificateSignature } from './certificateSignature.js';
import { certificateCommunityInformation } from './certificateCommunityCard.js';

const regularPath = fileURLToPath(new URL('../../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const boldPath = fileURLToPath(new URL('../../assets/fonts/NotoSans-Bold.ttf', import.meta.url));
const unicodeFont = openSync(regularPath);

const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const dateLabel = (value: string) => { const [year, month, day] = value.split('-').map(Number); return `${day} de ${months[month - 1]} de ${year}`; };
const pesos = (value: number) => '$' + new Intl.NumberFormat('es-CL').format(value) + ' pesos chilenos';
function defaultLogo(doc: PDFKit.PDFDocument, x: number, y: number) {
  doc.save().translate(x, y).scale(0.3);
  doc.roundedRect(8, 8, 240, 240, 56).fill('#eff6ff');
  doc.lineWidth(12).lineCap('round').lineJoin('round').path('M40 128L86 90L132 128').stroke('#1e40af');
  doc.lineWidth(10).path('M52 128V192H120V128').fillAndStroke('#ffffff', '#1e40af'); doc.rect(78, 156, 20, 36).fill('#1e40af');
  doc.roundedRect(128, 60, 64, 132, 8).fill('#1e40af');
  for (const left of [145, 169]) for (const top of [82, 112, 142]) doc.rect(left, top, 12, 14).fill('#ffffff');
  doc.rect(154, 172, 14, 20).fill('#dbeafe'); doc.lineWidth(8).moveTo(211, 192).lineTo(211, 152).stroke('#166534');
  doc.circle(211, 142, 19).fill('#16a34a'); doc.lineWidth(10).moveTo(40, 200).lineTo(220, 200).stroke('#166534'); doc.restore();
}
function signatureBlock(doc: PDFKit.PDFDocument, data: Row, signature: CertificateSignature) {
  if (doc.y > 570) doc.addPage();
  const start = Math.max(doc.y + 12, 548); const signed = signature.kind !== 'unsigned';
  doc.font('NotoSans-Bold').fontSize(11).fillColor('#172554').text(signature.kind === 'system' ? 'FIRMA DEL SISTEMA' : signed ? 'FIRMA ELECTRÓNICA' : 'FIRMA PENDIENTE DE CONFIGURAR', 48, start, { width: 499 });
  const top = Math.ceil((doc.y + 8) * 2) / 2;
  const matrix = QRCode.create(signature.qr, { errorCorrectionLevel: Buffer.byteLength(signature.qr, 'utf8') > 2100 ? 'L' : 'M' }).modules;
  // Half-point modules avoid blurred finder patterns at common PDF raster scales.
  const cell = Math.max(0.5, Math.min(2, Math.floor(120 / (matrix.size + 8) * 2) / 2)); const size = cell * (matrix.size + 8);
  doc.save().rect(48, top, size, size).fill('#ffffff').fillColor('#000000');
  for (let row = 0; row < matrix.size; row++) for (let column = 0; column < matrix.size; column++) if (matrix.get(row, column)) doc.rect(48 + (column + 4) * cell, top + (row + 4) * cell, cell, cell);
  doc.fill().restore();
  doc.font('NotoSans').fontSize(8.5).fillColor('#334155');
  const line = (value: string) => { doc.text(value, 172, doc.y, { width: 375, lineGap: 2 }); doc.moveDown(0.25); };
  doc.y = top;
  if (signature.kind === 'system') line('Certificado autofirmado del sistema.');
  else { line(data.issuer.responsible_name); line('RUT: ' + data.issuer.responsible_rut + ' · ' + data.issuer.responsible_title); }
  if (signature.signer) line('Titular del certificado: ' + signature.signer.name);
  line('Código: ' + signature.reference);
  if (signed) {
    line('Firmado: ' + signature.signed_at);
    doc.fontSize(7.5); line('Huella SHA-256: ' + signature.signer!.fingerprint.slice(0, 32) + '\n' + signature.signer!.fingerprint.slice(32)); doc.fontSize(8.5);
    line('Escanee el QR para consultar los datos de la comunidad. Compruebe la firma en el PDF original.');
  } else line('Documento pendiente de firma. El QR contiene los datos registrados de la comunidad.');
  const end = Math.max(doc.y, top + size);
  doc.font('NotoSans-Bold').fontSize(9).fillColor('#1e3a8a').text(data.community_name, 48, end + 12, { width: 499, align: 'center' });
}
export function renderCertificatePdf(type: string, data: Row, logo?: Buffer, signature = certificateSignature(null, false, certificateCommunityInformation(data))): Promise<Buffer> {
  const dynamicText = [data.community_name, data.unit_number, data.person.full_name, data.person.rut, signature.signer?.name || '', ...Object.values(data.issuer).filter(value => typeof value === 'string')].join(' ');
  if (!('hasGlyphForCodePoint' in unicodeFont) || [...dynamicText].some(character => !unicodeFont.hasGlyphForCodePoint(character.codePointAt(0)!))) throw new HttpError(409, 'Los datos requieren una tipografía adicional. No se emitió un documento con caracteres omitidos.');
  return new Promise((resolve, reject) => {
    const title = type === 'residency' ? 'CERTIFICADO DE RESIDENCIA' : 'CERTIFICADO DE SITUACIÓN DE DEUDA';
    const doc = new PDFDocument({ size: 'A4', margin: 48, compress: false, bufferPages: true, info: {
      Title: title, Author: data.community_name,
      Subject: signature.kind !== 'unsigned' ? 'Documento con firma electrónica incrustada' : 'Documento pendiente de firma'
    } });
    const chunks: Buffer[] = []; doc.on('data', chunk => chunks.push(chunk)); doc.on('error', reject); doc.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      doc.registerFont('NotoSans', regularPath); doc.registerFont('NotoSans-Bold', boldPath);
      doc.rect(0,0,doc.page.width,12).fill('#1e3a8a');
      if (logo) doc.image(logo, 48, 43, { fit: [78, 78], align: 'center', valign: 'center' }); else defaultLogo(doc, 46, 42);
      doc.font('NotoSans-Bold').fontSize(14).fillColor('#1e3a8a').text(data.community_name, 140, 53, { width: 405 });
      doc.font('NotoSans').fontSize(10).fillColor('#334155').text('RUT: ' + data.issuer.rut, { width: 405 }).text('Dirección: ' + data.issuer.address, { width: 405 });
      const start = Math.max(143, doc.y + 22); doc.moveTo(48, start - 12).lineTo(547, start - 12).lineWidth(2).stroke('#93c5fd');
      doc.font('NotoSans-Bold').fontSize(16).fillColor('#172554').text(title, 48, start, { width: 499, align: 'center' });
      doc.moveDown(1.4).font('NotoSans').fontSize(11).fillColor('#111827');
      const paragraph = (value: string) => { doc.text(value, 48, doc.y, { width: 499, align: 'justify', lineGap: 4 }); doc.moveDown(0.85); };
      const person = `${data.person.full_name}, ${data.review === true ? 'identificador registrado N.º' : 'cédula de identidad / RUT N.º'} ${data.person.rut}`;
      if (type === 'residency') {
        paragraph(data.review === true
          ? `Según los registros de ${data.community_name}, ${person}, figura como residente de la unidad ${data.unit_number}. Dirección de comunidad: ${data.issuer.address}.`
          : `Por medio del presente documento, la Administración de ${data.community_name} certifica que don/doña ${person}, reside en la unidad ${data.unit_number}, perteneciente a esta comunidad, ubicada en ${data.issuer.address}.`);
        paragraph('Se extiende el presente certificado según los antecedentes registrados de la comunidad.');
      } else {
        paragraph(`La Administración de ${data.community_name}, a petición de don/doña ${person}, informa que la unidad ${data.unit_number}, ubicada en ${data.issuer.address}, presenta la siguiente situación según los registros del sistema al ${dateLabel(data.as_of)}:`);
        const balanceY=doc.y;
        doc.roundedRect(48,balanceY-6,499,79,8).fill('#eff6ff');
        doc.font('NotoSans-Bold').fillColor('#1e3a8a').text('Saldo pendiente registrado: ' + pesos(data.pending),60,balanceY,{width:475}); doc.moveDown(0.5);
        doc.font('NotoSans').fillColor('#334155').text('Del saldo anterior, monto vencido: ' + pesos(data.overdue),60,doc.y,{width:475}); doc.moveDown(0.5);
        doc.text('Del saldo anterior, aún no vencido: ' + pesos(data.pending - data.overdue),60,doc.y,{width:475}); doc.moveDown(1);
        if (data.pending === 0) paragraph('A la fecha de corte indicada, la unidad no registra saldo pendiente en el sistema.');
        paragraph('Se consideran los abonos asignados a cobros mediante pagos aprobados y no eliminados registrados al momento de la consulta. El monto vencido forma parte del saldo pendiente, no se suma nuevamente a él. Este documento informa la situación de la unidad y no atribuye una obligación personal al solicitante por su calidad de residente o arrendatario.');
      }
      paragraph('Se deja constancia de que este certificado se emite a petición expresa del interesado, según los datos registrados al momento de la solicitud.');
      paragraph(data.issuer_registered === true ? `En ${data.issuer.city}, a ${dateLabel(data.as_of)}.` : `Fecha de emisión: ${dateLabel(data.as_of)}.`);
      signatureBlock(doc, data, signature);
      const pages=doc.bufferedPageRange();
      for(let index=0;index<pages.count;index++){
        doc.switchToPage(index);const footer=doc.page.height-64;
        doc.moveTo(48,footer-10).lineTo(547,footer-10).lineWidth(.6).stroke('#cbd5e1');
        doc.font('NotoSans').fontSize(7.5).fillColor('#64748b').text('ADMINISTRACIÓN DE LA COMUNIDAD',48,footer,{width:360,lineBreak:false});
        doc.text(`Página ${index+1} de ${pages.count}`,430,footer,{width:117,align:'right',lineBreak:false});
      }
      doc.end();
    } catch (error) { reject(error); try { doc.end(); } catch { /* The failed stream is not returned to a caller. */ } }
  });
}
