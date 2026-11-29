import { db } from '../config/database.js';
import { HttpError } from '../http/errors.js';
import { currentCommunity } from './communityService.js';
import { chargeById } from './finance.js';

export async function checkCommonChargeProperty(id: unknown) {
  const community = await currentCommunity();
  if (!community) return;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(400, 'Seleccione una unidad válida');
  if (!(await db.query('SELECT id FROM properties WHERE id=$1 AND community_id=$2', [id, community.id])).length) {
    throw new HttpError(409, 'La unidad no pertenece a la comunidad actual');
  }
}

export async function checkCommonCharge(id: string) {
  const charge = await chargeById(id);
  await checkCommonChargeProperty(charge.property_id);
}

export async function selectedCommonChargeProperties(input: unknown): Promise<string[] | undefined> {
  const community = await currentCommunity();
  if (input === undefined && !community) return undefined;
  if (!Array.isArray(input) || !input.length || input.length > 10000 || input.some(id => typeof id !== 'string'
    || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))) throw new HttpError(400, 'Seleccione explícitamente las unidades a cobrar');
  const ids = input.map(id => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'La selección de unidades contiene duplicados');
  if (community) {
    const units = await db.query('SELECT id FROM properties WHERE id=ANY($1::uuid[]) AND community_id=$2', [ids, community.id]);
    if (units.length !== ids.length) throw new HttpError(409, 'La selección contiene unidades ajenas a la comunidad actual');
  }
  return ids;
}

export function explicitInterestRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new HttpError(400, 'Ingrese explícitamente una tasa de interés válida; no hay una tasa predeterminada');
  }
  return value;
}
