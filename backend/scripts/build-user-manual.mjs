import PDFDocument from 'pdfkit';
import { openSync } from 'fontkit';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chapters, explainControl, explainField, manualControlLabel, manualEdition } from '../../docs/manual/user-manual-content.mjs';
import { manualUiInventory } from './manual-ui.mjs';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const colors = { ink: '#17334B', navy: '#102D44', teal: '#087F8C', light: '#EDF6F8', gray: '#526575', rule: '#DCE6ED', amber: '#FFF4D9', amberInk: '#775311', white: '#FFFFFF' };
const margin = 46;
const printable = value => String(value).replaceAll('→', ' > ').replaceAll('←', ' < ').replaceAll('−', '-');

export async function buildUserManual() {
  const inventory = await manualUiInventory(projectRoot);
  const screens = new Map(inventory.map(page => [page.page, page]));
  const covered = new Set();
  for (const entry of chapters) {
    if (!entry.page) continue;
    if (covered.has(entry.page) || !screens.has(entry.page)) throw new Error(`Invalid manual page mapping: ${entry.page}`);
    covered.add(entry.page);
    for (const control of screens.get(entry.page).controls) if (!explainControl(control, entry)) throw new Error(`Missing manual control: ${entry.page} / ${control.id || control.label}`);
    for (const field of screens.get(entry.page).fields) if (!explainField(field, entry)) throw new Error(`Missing manual field: ${entry.page} / ${field.id}`);
  }
  if (covered.size !== screens.size) throw new Error('The manual must document every application screen.');

  const doc = new PDFDocument({ size: 'A4', margins: { top: margin, left: margin, right: margin, bottom: 54 }, bufferPages: true,
    info: { Title: `${manualEdition.product} — ${manualEdition.title}`, Author: manualEdition.product,
      Subject: `${manualEdition.subtitle}. ${manualEdition.edition}. Esquema ${manualEdition.schema}.`,
      Keywords: 'manual de uso, comunidades, pagos, módulos, botones, casos de uso',
      CreationDate: new Date(manualEdition.date), ModDate: new Date(manualEdition.date) }, lang: 'es-CL', displayTitle: true });
  doc.registerFont('Body', path.join(projectRoot, 'backend/assets/fonts/NotoSans-Regular.ttf'));
  doc.registerFont('Bold', path.join(projectRoot, 'backend/assets/fonts/NotoSans-Bold.ttf'));
  const fonts = { Body: openSync(path.join(projectRoot, 'backend/assets/fonts/NotoSans-Regular.ttf')), Bold: openSync(path.join(projectRoot, 'backend/assets/fonts/NotoSans-Bold.ttf')) };
  const verifiedGlyphs = { Body: new Set(), Bold: new Set() };
  const chunks = [];
  const completed = new Promise((resolve, reject) => { doc.on('data', chunk => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const width = doc.page.width - margin * 2;
  const bottom = doc.page.height - 61;
  let y = 78;
  let active = { title: 'Manual de uso', group: 'GUÍA DE OPERACIÓN' };
  const pageTitles = [];
  const positions = [];

  function text(value, x, top, options = {}) {
    value = printable(value);
    const { size = 10.2, bold = false, color = colors.ink, ...rest } = options;
    const font = bold ? 'Bold' : 'Body';
    for (const character of String(value)) {
      if (/\s/.test(character) || verifiedGlyphs[font].has(character)) continue;
      if (!fonts[font].hasGlyphForCodePoint(character.codePointAt(0))) throw new Error(`Manual font cannot represent U+${character.codePointAt(0).toString(16).toUpperCase()}`);
      verifiedGlyphs[font].add(character);
    }
    doc.font(bold ? 'Bold' : 'Body').fontSize(size).fillColor(color).text(String(value), x, top, { width, lineGap: 2.3, ...rest });
  }
  function height(value, available = width, size = 10.2, bold = false) {
    return doc.font(bold ? 'Bold' : 'Body').fontSize(size).heightOfString(printable(value), { width: available, lineGap: 2.3 });
  }
  function header() {
    pageTitles[doc.bufferedPageRange().count - 1] = active.title;
    doc.save().rect(0, 0, doc.page.width, 6).fill(colors.teal).restore();
    text(manualEdition.product, margin, 27, { size: 9, bold: true, color: colors.teal, width: width * .65 });
    text(active.group, margin, 28, { size: 7.5, color: colors.gray, width, align: 'right' });
    doc.moveTo(margin, 51).lineTo(margin + width, 51).lineWidth(.5).strokeColor(colors.rule).stroke();
  }
  function nextPage() { doc.addPage(); header(); y = 73; }
  function need(space) {
    if (space > bottom - 73) throw new Error(`A manual block is too tall: ${active.title}`);
    if (y + space > bottom) nextPage();
  }
  function paragraph(value, options = {}) {
    const size = options.size || 10.2; const h = height(value, width, size, options.bold);
    need(h + 10); text(value, margin, y, { size, ...options }); y += h + 10;
  }
  function heading(value) {
    const h = height(value, width, 12.5, true); need(h + 48);
    text(value, margin, y, { size: 12.5, bold: true, color: colors.teal }); y += h + 9;
  }
  function callout(value) {
    const h = height(value, width - 28, 10) + 26; need(h + 12);
    doc.roundedRect(margin, y, width, h, 6).fill(colors.amber);
    doc.rect(margin, y + 6, 3, h - 12).fill(colors.amberInk);
    text(value, margin + 14, y + 12, { size: 10, width: width - 28, color: colors.amberInk }); y += h + 12;
  }
  function table(rows, label) {
    if (!rows?.length) return;
    heading(label);
    const first = 147; let rowIndex = 0;
    for (const row of rows) {
      const [rawName, description] = row; const name = manualControlLabel(rawName);
      const h = Math.max(height(name, first - 20, 9.6, true), height(description, width - first - 22, 9.6)) + 19;
      need(h + 3);
      doc.rect(margin, y, width, h).fill(rowIndex++ % 2 ? '#F5F8FA' : colors.white);
      doc.moveTo(margin, y + h).lineTo(margin + width, y + h).lineWidth(.35).strokeColor(colors.rule).stroke();
      text(name, margin + 8, y + 8, { size: 9.6, bold: true, width: first - 20 });
      text(description, margin + first, y + 8, { size: 9.6, width: width - first - 13 });
      y += h;
    }
    y += 16;
  }
  function flow(steps) {
    heading('Esquema del recorrido');
    const gap = 15; const box = (width - gap * (steps.length - 1)) / steps.length;
    const boxHeight = Math.max(69, ...steps.map(step => height(step, box - 15, 9, true) + 37));
    need(boxHeight + 20);
    for (let index = 0; index < steps.length; index++) {
      const x = margin + index * (box + gap);
      doc.roundedRect(x, y, box, boxHeight, 6).fill(index === steps.length - 1 ? colors.teal : colors.light);
      const color = index === steps.length - 1 ? colors.white : colors.ink;
      text(String(index + 1).padStart(2, '0'), x + 9, y + 8, { size: 8, bold: true, color: index === steps.length - 1 ? colors.white : colors.teal, width: box - 18 });
      text(steps[index], x + 8, y + 27, { size: 9, bold: true, color, width: box - 15 });
      if (index < steps.length - 1) {
        const arrowX = x + box + 3; const arrowY = y + boxHeight / 2;
        doc.moveTo(arrowX, arrowY).lineTo(arrowX + 9, arrowY).lineWidth(1).strokeColor(colors.teal).stroke();
        doc.moveTo(arrowX + 5, arrowY - 3).lineTo(arrowX + 9, arrowY).lineTo(arrowX + 5, arrowY + 3).stroke();
      }
    }
    y += boxHeight + 20;
  }
  function useCase(value, secondary = false) {
    heading(`${secondary ? 'Otro caso' : 'Caso de uso'}: ${value.title}`);
    if (value.scenario) paragraph(value.scenario, { color: colors.gray });
    value.steps.forEach((step, index) => paragraph(`${index + 1}. ${step}`));
    if (value.result) paragraph(`Resultado esperado: ${value.result}`, { bold: true, size: 10 });
  }

  // Cover artwork is vector-based and contains no screenshots or customer data.
  doc.rect(0, 0, doc.page.width, doc.page.height).fill(colors.navy);
  doc.rect(0, 0, 15, doc.page.height).fill(colors.teal);
  text(manualEdition.product.toUpperCase(), 57, 61, { size: 11, bold: true, color: '#9CE1E5', width: 470 });
  text('Manual\nde uso', 55, 137, { size: 48, bold: true, color: colors.white, width: 480, lineGap: 1 });
  text(manualEdition.subtitle, 58, 292, { size: 16, color: '#DCECF4', width: 450 });
  text(`${inventory.length} pantallas · ${chapters.length} capítulos\nCampos, botones, casos prácticos y diagramas`, 58, 357, { size: 11.5, color: '#B8D0DE', width: 455 });
  for (let column = 0; column < 5; column++) for (let row = 0; row < 3; row++) {
    const x = 60 + column * 94; const top = 470 + row * 52;
    doc.roundedRect(x, top, 78, 38, 5).fill((column + row) % 3 ? '#1F4964' : '#087F8C');
    doc.rect(x + 12, top + 11, 14, 15).fill((column + row) % 3 ? '#40718D' : '#81CAD1');
    doc.rect(x + 35, top + 13, 27, 3).fill('#8CB5CB'); doc.rect(x + 35, top + 22, 19, 3).fill('#8CB5CB');
  }
  text(manualEdition.edition, 58, 691, { size: 12, bold: true, color: colors.white, width: 470 });
  text('Edición de uso: modalidad gratuita y funciones de compatibilidad claramente diferenciadas.', 58, 722, { size: 10.3, color: '#B8D0DE', width: 460 });
  pageTitles[0] = 'Portada';

  const contentsPages = Math.ceil(chapters.length / 20);
  const contentsPageIndexes = [];
  active = { title: 'Índice navegable', group: 'ÍNDICE' };
  for (let index = 0; index < contentsPages; index++) { nextPage(); contentsPageIndexes.push(doc.bufferedPageRange().count - 1); }

  for (const [index, entry] of chapters.entries()) {
    active = entry; nextPage();
    const currentPage = doc.bufferedPageRange().count;
    positions.push({ entry, page: currentPage });
    doc.addNamedDestination(entry.id, 'XYZ', margin, y, null);
    doc.outline.addItem(`${String(index + 1).padStart(2, '0')}  ${entry.title}`);
    text(String(index + 1).padStart(2, '0'), margin, y, { size: 29, bold: true, color: colors.teal, width: 54 });
    const titleHeight = height(entry.title, width - 67, 21, true);
    text(entry.title, margin + 67, y + 1, { size: 21, bold: true, width: width - 67 }); y += Math.max(titleHeight, 42) + 20;
    paragraph(`Para quién: ${entry.audience}`, { size: 9.3, color: colors.gray });
    paragraph(entry.purpose, { bold: true });
    flow(entry.flow);
    for (const warning of entry.cautions || []) callout(warning);
    for (const note of entry.notes || []) paragraph(note);
    const ui = entry.page ? screens.get(entry.page) : null;
    if (ui?.fields.length || entry.extraFields?.length) {
      const fields = (ui?.fields || []).map(field => { const explanation = explainField(field, entry); return [explanation.label.replace(/\s*\*$/, ''), explanation.description]; });
      table([...fields, ...entry.extraFields || []], 'Campos y selecciones: qué completar');
    }
    const seen = new Set();
    const controls = (ui?.controls || []).map(control => [manualControlLabel(control.label), explainControl(control, entry)]).filter(row => {
      const key = row.join('\0'); if (seen.has(key)) return false; seen.add(key); return true;
    });
    table([...controls, ...entry.extraActions || []], 'Botones, enlaces y acciones: qué hace cada uno');
    table(entry.rows, entry.rowsTitle || 'Cómo interpretar la información');
    useCase(entry.useCase);
    for (const value of entry.additionalCases || []) useCase(value, true);
  }

  active = { title: 'Índice navegable', group: 'ÍNDICE' };
  for (const [index, pageIndex] of contentsPageIndexes.entries()) {
    doc.switchToPage(pageIndex); y = 76;
    text('Encuentre su tarea', margin, y, { size: 24, bold: true }); y += 45;
    text('Seleccione un capítulo o utilice los marcadores del lector PDF. Ctrl+F busca nombres de botones.', margin, y, { size: 10, color: colors.gray }); y += 49;
    for (const [offset, position] of positions.slice(index * 20, (index + 1) * 20).entries()) {
      const top = y; const h = Math.max(23, height(position.entry.title, width - 72, 10) + 8);
      text(String(index * 20 + offset + 1).padStart(2, '0'), margin, top, { size: 9, bold: true, color: colors.teal, width: 26 });
      text(position.entry.title, margin + 31, top, { size: 10, width: width - 72, goTo: position.entry.id });
      text(String(position.page), margin, top, { size: 10, bold: true, color: colors.teal, align: 'right' });
      doc.goTo(margin, top, width, h, position.entry.id); y += h + 3;
    }
    callout('Los controles marcados como modalidad completa no están habilitados por esta guía en el servicio gratuito. Los ejemplos son ficticios.');
  }

  const range = doc.bufferedPageRange();
  for (let index = 1; index < range.count; index++) {
    doc.switchToPage(index); doc.page.margins.bottom = 0;
    const top = doc.page.height - 38;
    doc.moveTo(margin, top - 8).lineTo(margin + width, top - 8).lineWidth(.5).strokeColor(colors.rule).stroke();
    const title = pageTitles[index].length > 70 ? pageTitles[index].slice(0, 67) + '…' : pageTitles[index];
    text(title, margin, top, { size: 7.5, color: colors.gray, width: width - 75, lineBreak: false });
    text(`${index + 1} / ${range.count}`, margin, top, { size: 8, color: colors.gray, align: 'right', lineBreak: false });
  }
  doc.end();
  const bytes = await completed;
  return { bytes, pages: range.count, chapters: chapters.length, screens: inventory.length,
    controls: inventory.reduce((sum, page) => sum + page.controls.length, 0), fields: inventory.reduce((sum, page) => sum + page.fields.length, 0) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await buildUserManual();
    const target = path.join(projectRoot, 'frontend/manual/condominio-manual-de-uso.pdf');
    await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, result.bytes);
    console.log(JSON.stringify({ file: 'frontend/manual/condominio-manual-de-uso.pdf', bytes: result.bytes.length,
      pages: result.pages, chapters: result.chapters, screens: result.screens, controls: result.controls, fields: result.fields }));
  } catch (error) { console.error('User manual build failed:', error.message); process.exitCode = 1; }
}
