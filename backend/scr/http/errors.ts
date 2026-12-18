import type { ErrorRequestHandler } from "express";
import { MulterError } from "multer";

export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string) { super(message); }
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) { _next(error); return; }
  let status = 500;
  let message = "Error interno del servidor";
  if (error instanceof HttpError) {
    status = error.status;
    message = error.message;
  } else if (error instanceof MulterError) {
    status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = error.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera el límite de 10 MB' : 'Archivo no válido';
  } else if (error?.type === 'entity.parse.failed') {
    status = 400; message = 'El cuerpo debe ser JSON válido';
  } else if (error?.type === 'entity.too.large') {
    status = 413; message = 'El cuerpo de la solicitud es demasiado grande';
  } else if (error?.code === '23505') {
    status = 409; message = 'Ya existe un registro con esos datos';
  } else if (['23502', '23514', '22P02', '22007', '22008', '22003'].includes(error?.code)) {
    status = 400; message = 'Datos no válidos: revise los campos, fechas y montos';
  } else if (error?.code === '23503') {
    status = 409; message = 'El registro relacionado no existe o todavía está en uso';
  } else if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', '28P01', '3D000', '42P01', '42703', '57P01', '53300'].includes(error?.code)
      || /connection.*(timeout|terminated)|timeout.*connection/i.test(error?.message ?? '')) {
    status = 503; message = 'Base de datos no disponible. Revise la conexión y cargue schema.sql.';
  }
  // Never log request bodies, credentials, SQL details or personal data.
  if (status >= 500) console.error('Request failed', { status, code: error?.code ?? error?.name });
  res.status(status).json({ success: false, error: message,
    ...(error instanceof HttpError && error.code ? { code: error.code } : {}) });
};
