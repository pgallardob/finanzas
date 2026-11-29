import type { Row } from '../config/database.js';

export interface CertificateCommunityInformation {
  name: string;
  type?: string;
  unit_count?: number;
  issuer?: { rut: string; address: string; city: string } | null;
}
const escapeCard = (value: string) => value.normalize('NFC').replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
function foldCardLine(value: string) {
  const lines: string[] = []; let line = ''; let bytes = 0;
  for (const character of value) {
    const length = Buffer.byteLength(character, 'utf8');
    if (bytes + length > 75) { lines.push(line); line = ' '; bytes = 1; }
    line += character; bytes += length;
  }
  lines.push(line); return lines.join('\r\n');
}
export function certificateCommunityInformation(snapshot: Row): CertificateCommunityInformation {
  return { name: snapshot.community_name, type: snapshot.community_type, unit_count: snapshot.community_unit_count,
    issuer: snapshot.issuer_registered === true ? snapshot.issuer : null };
}
export function certificateCommunityCard(information: CertificateCommunityInformation, reference: string) {
  const name = escapeCard(information.name); const notes = [];
  if (information.type === 'houses') notes.push('Tipo: Condominio de casas');
  if (information.type === 'building') notes.push('Tipo: Edificio');
  if (Number.isSafeInteger(information.unit_count) && information.unit_count! >= 0) notes.push('Unidades registradas: ' + information.unit_count);
  if (information.issuer?.rut) notes.push('RUT de la comunidad: ' + information.issuer.rut);
  notes.push('Documento: ' + reference);
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;;;;', 'FN:' + name, 'ORG:' + name, 'X-ABShowAs:COMPANY'];
  if (information.issuer?.address || information.issuer?.city) lines.push('ADR;TYPE=WORK:;;' + escapeCard(information.issuer.address || '') + ';' + escapeCard(information.issuer.city || '') + ';;;');
  lines.push('NOTE:' + escapeCard(notes.join('\n')), 'END:VCARD');
  return lines.map(foldCardLine).join('\r\n') + '\r\n';
}
