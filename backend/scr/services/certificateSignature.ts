import { createPrivateKey, generateKeyPair, randomBytes, randomUUID, sign, verify, X509Certificate } from 'node:crypto';
import forge from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { P12Signer } from '@signpdf/signer-p12';
import { SignPdf } from '@signpdf/signpdf';
import { HttpError } from '../http/errors.js';
import { certificateCommunityCard, type CertificateCommunityInformation } from './certificateCommunityCard.js';

export interface SigningMaterial { bundle: Buffer; passphrase: string }
export interface CertificateSignerInfo { name: string; fingerprint: string; valid_from: string; valid_until: string }
export interface CertificateSignature {
  kind: 'unsigned' | 'system' | 'certificate';
  reference: string;
  qr: string;
  signed_at: string;
  signer: CertificateSignerInfo | null;
  seal?: (bytes: Buffer) => Promise<Buffer>;
}
export function inspectSigningMaterial(material: SigningMaterial, allowExpired = false): CertificateSignerInfo {
  try {
    if (!material.bundle.length || material.bundle.length > 1024 * 1024 || material.passphrase.length > 1024) throw new Error('Invalid size');
    const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(material.bundle.toString('binary')), material.passphrase);
    const keys = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []).filter(bag => bag.key);
    if ((p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []).length) throw new Error('Protected private-key bag required');
    if (keys.length !== 1) throw new Error('One RSA key required');
    const key = keys[0].key as forge.pki.rsa.PrivateKey;
    if (!key.n || key.n.bitLength() < 2048 || key.n.bitLength() > 8192) throw new Error('Unsupported RSA key');
    const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map(bag => bag.cert).filter((cert): cert is forge.pki.Certificate => !!cert);
    if (certs.length > 10) throw new Error('Too many certificates');
    if (certs.some(cert => !(cert.publicKey as forge.pki.rsa.PublicKey).n)) throw new Error('Unsupported certificate chain');
    const matches = certs.filter(cert => { const pub = cert.publicKey as forge.pki.rsa.PublicKey; return pub.n?.compareTo(key.n) === 0 && pub.e.compareTo(key.e) === 0; });
    if (matches.length !== 1) throw new Error('No unique matching certificate');
    const cert = matches[0]; const usage = cert.getExtension('keyUsage') as { digitalSignature?: boolean; nonRepudiation?: boolean } | undefined;
    if (usage && !usage.digitalSignature && !usage.nonRepudiation) throw new Error('Signing usage required');
    if ((cert.getExtension('basicConstraints') as { cA?: boolean } | undefined)?.cA) throw new Error('A personal signing certificate is required');
    const now = Date.now();
    if (!allowExpired && (cert.validity.notBefore.getTime() > now || cert.validity.notAfter.getTime() <= now)) throw new Error('Certificate outside validity');
    const name = String(cert.subject.getField('CN')?.value || 'Titular del certificado');
    if (name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('Unsupported subject');
    const x509 = new X509Certificate(forge.pki.certificateToPem(cert));
    const challenge = Buffer.from('certificate-key-validation-v1');
    if (!verify('sha256', challenge, x509.publicKey, sign('sha256', challenge, createPrivateKey(forge.pki.privateKeyToPem(key))))) throw new Error('Private key validation failed');
    return { name, fingerprint: x509.fingerprint256.replace(/:/g, '').toLowerCase(), valid_from: cert.validity.notBefore.toISOString(), valid_until: cert.validity.notAfter.toISOString() };
  } catch { throw new HttpError(400, 'Use un PKCS#12 RSA de 2048 a 8192 bits, vigente, autorizado para firma y con su contraseña correcta.'); }
}

const systemMaterials = new Map<string, Promise<SigningMaterial>>();
export async function systemSigningMaterial(communityId: string, communityName = ''): Promise<SigningMaterial> {
  const identity = JSON.stringify([communityId, communityName]);
  if (!systemMaterials.has(identity)) {
    if (systemMaterials.size >= 128) systemMaterials.delete(systemMaterials.keys().next().value!);
    const work = (async () => {
      const keys = await new Promise<{ privateKey: string; publicKey: string }>((resolve, reject) => {
        generateKeyPair('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } }, (error, publicKey, privateKey) => error ? reject(error) : resolve({ privateKey, publicKey }));
      });
      const key = forge.pki.privateKeyFromPem(keys.privateKey); const cert = forge.pki.createCertificate();
      cert.publicKey = forge.pki.publicKeyFromPem(keys.publicKey); cert.serialNumber = '01' + randomBytes(15).toString('hex');
      cert.validity.notBefore = new Date(Date.now() - 60000); cert.validity.notAfter = new Date(Date.now() + 7 * 86400000);
      const attrs: forge.pki.CertificateField[] = [{ name: 'commonName', value: 'Sistema de certificados' }, { name: 'organizationalUnitName', value: communityId }];
      // Forge expects an ASN.1 value type; its declaration incorrectly names Class here.
      if (communityName) attrs.push({ name: 'organizationName', value: communityName, valueTagClass: forge.asn1.Type.UTF8 as unknown as forge.asn1.Class });
      cert.setSubject(attrs); cert.setIssuer(attrs); cert.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true }]);
      cert.sign(key, forge.md.sha256.create());
      const passphrase = randomBytes(32).toString('base64url');
      const bundle = Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(key, [cert], passphrase, { algorithm: 'aes256', count: 10000 })).getBytes(), 'binary');
      return { bundle, passphrase };
    })();
    systemMaterials.set(identity, work); void work.catch(() => { if (systemMaterials.get(identity) === work) systemMaterials.delete(identity); });
  }
  const material = await systemMaterials.get(identity)!;
  try { inspectSigningMaterial(material); } catch { systemMaterials.delete(identity); return systemSigningMaterial(communityId, communityName); }
  return material;
}
export function certificateSignature(material: SigningMaterial | null, system: boolean, information: CertificateCommunityInformation): CertificateSignature {
  const signer = material ? inspectSigningMaterial(material) : null;
  const reference = randomUUID(); const signedAt = new Date(); const kind = signer ? system ? 'system' : 'certificate' : 'unsigned';
  const result: CertificateSignature = { kind, reference, signed_at: signedAt.toISOString(), signer,
    qr: certificateCommunityCard(information, reference) };
  if (material) result.seal = async bytes => {
    try {
      inspectSigningMaterial(material);
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
      pdf.setKeywords([`certificate-reference:${reference}`, `signing-mode:${kind}`, `signer-sha256:${signer!.fingerprint}`]);
      pdflibAddPlaceholder({ pdfDoc: pdf, reason: system ? 'Emision electronica del sistema de certificados.' : 'Emision automatica autorizada para esta comunidad.',
        contactInfo: '', name: signer!.name, location: '', signingTime: signedAt, signatureLength: 32768, widgetRect: [0, 0, 0, 0] });
      const unsigned = await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
      return await new SignPdf().sign(unsigned, new P12Signer(material.bundle, { passphrase: material.passphrase }), signedAt);
    } catch { throw new HttpError(503, 'No se pudo completar la firma electrónica. No se entregó un documento sin firmar.'); }
  };
  return result;
}
