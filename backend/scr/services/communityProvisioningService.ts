import { readFile } from 'node:fs/promises';
import { controlDb } from '../config/database.js';
import { trustedSchema } from '../config/communityScope.js';
import { currentUser } from '../auth/context.js';
import { HttpError } from '../http/errors.js';
import { requireRecord } from '../http/handlers.js';
import { communityLayout } from './communityService.js';
import { isolationVersion, schemaForCommunity } from './communityAccessService.js';
import { LABOR_TABLES } from '../config/laborSchema.js';
import { CERTIFICATE_TABLES } from '../config/certificateSchema.js';

export const BUSINESS_TABLES = ['owners','properties','profile_properties','tenants','tenant_history','review_fixture_units','person_archives',
  'charges','payments','payment_details','providers','expense_categories','expenses','employees','employee_contracts','employee_licenses',
  'payslips','audit_logs','monthly_closures','files','certificates', ...LABOR_TABLES, ...CERTIFICATE_TABLES];

// Use the application's canonical structure, NEVER another community's data,
// customized defaults, triggers or operative configuration as a template.
function businessDefinition(source: string, table: string, schema: string) {
  const definition = new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]+?\\n\\);`).exec(source)?.[0];
  if (!definition) throw new Error(`Missing canonical business definition: ${table}`);
  return definition.replace(`CREATE TABLE IF NOT EXISTS ${table}`, `CREATE TABLE ${schema}."${table}"`)
    .replace(/REFERENCES\s+(?:public\.)?([a-z_]+)/g, (_match, target: string) => {
      if (BUSINESS_TABLES.includes(target)) return `REFERENCES ${schema}."${target}"`;
      if (['profiles','communities'].includes(target)) return `REFERENCES public."${target}"`;
      throw new Error('Unexpected canonical cross-schema reference');
    });
}

export async function prepareCommunity(id: string) {
  const actor = currentUser();
  if (actor.role !== 'super_admin') throw new HttpError(403, 'Solo el superadmin prepara comunidades independientes');
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new HttpError(400, 'Comunidad no válida');
  const source = await readFile(new URL('../../../schema.sql', import.meta.url), 'utf8');
  return controlDb.transaction(async client => {
    const version = await isolationVersion(client);
    if (version < 6) throw new HttpError(503, 'Falta la actualización de aislamiento de comunidades');
    const tables = BUSINESS_TABLES.filter(table => (version >= 7 || !LABOR_TABLES.includes(table)) && (version >= 8 || !CERTIFICATE_TABLES.includes(table)));
    await client.query('LOCK TABLE public.communities IN SHARE ROW EXCLUSIVE MODE');
    const row = requireRecord((await client.query('SELECT * FROM public.communities WHERE id=$1 FOR UPDATE', [id]))[0], 'Comunidad');
    if (row.isolation_ready) return { community: { id: row.id, name: row.name }, operationReady: true, prepared: false };
    if (row.is_current || (await client.query('SELECT id FROM public.properties WHERE community_id=$1 LIMIT 1', [id])).length) throw new HttpError(409, 'Este conjunto existente requiere una migración revisada, no una copia automática');
    const layout = communityLayout(row); const schema = schemaForCommunity(id); const quoted = trustedSchema(schema);
    if ((await client.query('SELECT to_regnamespace($1) AS existing', [schema]))[0].existing) throw new HttpError(409, 'El espacio de datos ya existe y requiere revisión; no se reutilizará');
    await client.query(`CREATE SCHEMA ${quoted}`);
    await client.query('UPDATE public.communities SET data_schema=$1 WHERE id=$2', [schema, id]);
    for (const table of tables) await client.query(businessDefinition(source, table, quoted));
    await client.query(`ALTER TABLE ${quoted}.properties
      ADD COLUMN occupancy_status text CHECK (occupancy_status IN ('owner_occupied','rented','vacant')),
      ADD COLUMN commercial_status text CHECK (commercial_status IN ('for_rent','for_rent_and_sale','for_sale','not_listed'${version >= 10 ? ",'available','sold'" : ''})),
      ADD COLUMN community_id uuid NOT NULL REFERENCES public.communities(id) CHECK (community_id='${id}'::uuid),
      ADD COLUMN unit_key text NOT NULL, ADD COLUMN catalog_order integer`);
    for (const match of source.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS ([a-z_]+)\s+ON ([a-z_]+)\s*\([\s\S]+?;/g)) {
      if (!tables.includes(match[2]) || match[1] === 'properties_active_unit_unique') continue;
      await client.query(match[0].replace(`INDEX IF NOT EXISTS ${match[1]}`, `INDEX "${match[1]}"`).replace(new RegExp(`ON ${match[2]}\\s*\\(`), `ON ${quoted}."${match[2]}" (`));
    }
    const timestamped = tables.filter(table => !['profile_properties','review_fixture_units','person_archives','payment_details','audit_logs','files'].includes(table));
    for (const table of timestamped) await client.query(`CREATE TRIGGER update_timestamp BEFORE UPDATE ON ${quoted}."${table}" FOR EACH ROW EXECUTE FUNCTION public.set_community_updated_at()`);
    for (const table of [...timestamped,'payment_details','profile_properties']) await client.query(`CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON ${quoted}."${table}" FOR EACH ROW EXECUTE FUNCTION public.record_community_audit_change()`);
    await client.query(`CREATE TRIGGER guard_community_unit BEFORE INSERT OR UPDATE ON ${quoted}.properties FOR EACH ROW EXECUTE FUNCTION public.guard_isolated_community_unit()`);
    const view = /CREATE OR REPLACE VIEW charge_balances AS\s*([\s\S]+?);/.exec(source)?.[1];
    if (!view) throw new Error('Missing canonical charge balance definition');
    await client.query("SELECT set_config('search_path',$1,true)", [`pg_catalog, ${quoted}, pg_temp`]);
    await client.query(`CREATE VIEW ${quoted}.charge_balances AS ${view}`);
    // These are independent application lookup labels, not copied category rows.
    await client.query(`INSERT INTO ${quoted}.expense_categories(name) SELECT unnest($1::text[])`, [['Mantenimiento','Servicios','Seguridad','Limpieza','Jardinería','Reparaciones','Administración','Otros']]);
    await client.query(`INSERT INTO ${quoted}.properties(community_id,unit_key,unit_number)
      SELECT $1,s.key,s.label FROM jsonb_to_recordset($2::jsonb) AS s(key text,label text)`, [id, JSON.stringify(layout.units)]);
    await client.query("SELECT set_config('search_path','pg_catalog, public, pg_temp',true)");
    await client.query('UPDATE public.communities SET isolation_ready=true WHERE id=$1', [id]);
    await client.query(`INSERT INTO public.audit_logs(user_id,action,table_name,record_id,new_data)
      VALUES ($1,'PREPARE','communities',$2,$3)`, [actor.id, id, JSON.stringify({ isolation_ready: true, units: layout.unit_count })]);
    return { community: { id, name: row.name }, operationReady: true, prepared: true };
  });
}
