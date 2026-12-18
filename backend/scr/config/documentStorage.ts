import { HttpError } from '../http/errors.js';

export type DocumentStorageMode = 'full' | 'emit-only';

export function documentStorageMode(env: NodeJS.ProcessEnv = process.env): DocumentStorageMode {
  const mode = env.DOCUMENT_STORAGE_MODE || 'full';
  if (mode !== 'full' && mode !== 'emit-only') throw new HttpError(503, 'El modo de documentos de esta instalación requiere revisión.', 'DOCUMENT_STORAGE_MODE_INVALID');
  return mode;
}

export const documentStorageEnabled = () => documentStorageMode() === 'full';

export function documentCapabilities() {
  const mode = documentStorageMode();
  return { documentStorageMode: mode, fileUploads: mode === 'full', fileArchive: mode === 'full',
    customSigning: mode === 'full', systemSigning: true };
}

export function requireDocumentStorage() {
  if (!documentStorageEnabled()) throw new HttpError(503,
    'Esta instalación solo emite documentos para descargar. No admite adjuntos, archivo de documentos ni certificados de firma propios.',
    'DOCUMENT_STORAGE_DISABLED');
}

export function requireDocumentReference(value: unknown, previous?: unknown) {
  if (value != null && value !== '' && value !== previous) requireDocumentStorage();
}
