import { db, type Queryable, type Row } from "../config/database.js";
import { HttpError } from "../http/errors.js";
import { requireRecord } from "../http/handlers.js";

// Table/column identifiers come only from service-owned constants, never input.
const identifier = (name: string) => {
  if (!/^[a-z_]+$/.test(name)) throw new Error('Invalid repository identifier');
  return `"${name}"`;
};

export function fields(input: Row, allowed: readonly string[]): Row {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Se requiere un objeto JSON');
  const output: Row = {};
  for (const key of allowed) {
    if (input[key] !== undefined) {
      const value = typeof input[key] === 'string' ? input[key].trim() : input[key];
      output[key] = value === '' && /(_date|_url|_id|_rut)$/.test(key) ? null : value;
    }
  }
  return output;
}

export async function insert(table: string, data: Row, client: Queryable = db): Promise<Row> {
  const keys = Object.keys(data);
  if (!keys.length) throw new HttpError(400, 'No hay campos para guardar');
  const rows = await client.query(`INSERT INTO ${identifier(table)} (${keys.map(identifier).join(', ')})
    VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, Object.values(data));
  return rows[0];
}

export async function update(table: string, key: string, id: string, data: Row, client: Queryable = db): Promise<Row> {
  const keys = Object.keys(data);
  if (!keys.length) throw new HttpError(400, 'No hay campos para actualizar');
  const rows = await client.query(`UPDATE ${identifier(table)} SET ${keys.map((name, i) => `${identifier(name)} = $${i + 1}`).join(', ')}
    WHERE ${identifier(key)} = $${keys.length + 1} AND deleted_at IS NULL RETURNING *`, [...Object.values(data), id]);
  return requireRecord(rows[0]);
}

export async function softDelete(table: string, key: string, id: string, extra: Row = {}, client: Queryable = db) {
  return update(table, key, id, { ...extra, deleted_at: new Date().toISOString() }, client);
}

export const ACTIVE = 'active = true AND deleted_at IS NULL';
