import type { Request, RequestHandler } from "express";
import { HttpError } from "./errors.js";
import { requestOperation } from './operation.js';

export type AppRequest = Request<Record<string, string>>;
export const handle = (work: (req: AppRequest) => Promise<unknown>, status = 200): RequestHandler<Record<string, string>> =>
  async (req, res) => {
    const data = await work(req); const replayed = requestOperation()?.replayed === true;
    if (replayed) res.setHeader('Idempotency-Replayed', 'true');
    res.status(status).json({ success: true, data, ...(replayed ? { idempotencyReplayed: true } : {}) });
  };

export const requireRecord = <T>(value: T | null | undefined, name = 'Registro'): T => {
  if (value == null) throw new HttpError(404, `${name} no encontrado`);
  return value;
};

export function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${field} es obligatorio`);
  return value.trim();
}

export function money(value: unknown, field: string, allowZero = false): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    throw new HttpError(400, `${field} debe ser un monto entero ${allowZero ? 'no negativo' : 'mayor que cero'}`);
  }
  return value;
}

export function date(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${field} debe ser una fecha válida (YYYY-MM-DD)`);
  }
  return value;
}

export function period(value: unknown): string {
  const normalized = typeof value === 'string' && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
  const result = date(normalized, 'Período');
  if (!result.endsWith('-01')) throw new HttpError(400, 'El período debe comenzar el primer día del mes');
  return result;
}
