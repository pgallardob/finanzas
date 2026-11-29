import { createHash } from 'node:crypto';
import type { Database, Queryable } from './database.js';

const quote = (value: string) => '"' + value.replaceAll('"','""') + '"';
const literal = (value: string) => "'" + value.replaceAll("'","''") + "'";
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const refuse = (reason: string): never => { throw new Error('Unit-state upgrade refused: ' + reason); };
async function rowsFingerprint(client: Queryable) {
  const tables = await client.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='r' AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY n.nspname,c.relname`);
  return client.query(tables.map(table => `SELECT ${literal(table.schema)} AS schema,${literal(table.name)} AS name,count(*)::integer AS count,
    md5(coalesce(string_agg(md5(to_jsonb(t)::text),',' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest FROM ${quote(table.schema)}.${quote(table.name)} t
    ${table.schema==='public'&&table.name==='schema_migrations'?'WHERE t.version<10':''}`).join(' UNION ALL ')+' ORDER BY schema,name');
}
export async function unitStateUpgradePlan(client: Queryable) {
  const version=Number((await client.query('SELECT max(version) AS version FROM public.schema_migrations'))[0]?.version);
  if(![9,10].includes(version))refuse('expected schema 9 or 10');
  const constraints=await client.query(`SELECT n.nspname AS schema,c.relname AS name,k.conname,k.convalidated,pg_get_constraintdef(k.oid) AS definition
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_constraint k ON k.conrelid=c.oid
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='commercial_status' AND a.attnum=ANY(k.conkey)
    WHERE c.relname='properties' AND k.contype='c' AND (n.nspname='public' OR EXISTS(
      SELECT 1 FROM public.communities x WHERE x.isolation_ready AND x.data_schema=n.nspname AND n.nspname='community_'||replace(x.id::text,'-','')))
    ORDER BY n.nspname,k.conname`);
  const expected=['for_rent','for_rent_and_sale','for_sale','not_listed',...(version===10?['available','sold']:[])].sort();
  if(!constraints.length)refuse('missing managed constraints');
  const communities=await client.query('SELECT id,is_current,data_schema FROM public.communities WHERE isolation_ready');
  const schemas=new Set(['public']);
  for(const community of communities){
    const valid=community.data_schema==='public'?community.is_current:community.data_schema==='community_'+String(community.id).replaceAll('-','');
    if(!valid)refuse('unrecognized community schema');schemas.add(community.data_schema);
  }
  if(constraints.length!==schemas.size||constraints.some(row=>!schemas.has(row.schema)))refuse('incomplete community constraint inventory');
  for(const row of constraints){
    const values=[...String(row.definition).matchAll(/'([^']+)'/g)].map(match=>match[1]).sort();
    if(row.conname!=='properties_commercial_status_check'||!row.convalidated||JSON.stringify(values)!==JSON.stringify(expected))refuse('unexpected commercial constraint');
  }
  const protectedRows=await rowsFingerprint(client);
  return { version, alreadyApplied:version===10, schemas:constraints.map(row=>row.schema), tables:protectedRows.length,
    protectedDigest:hash(protectedRows), confirmation:hash({version,constraints,protectedRows}) };
}
export async function upgradeUnitStateCatalog(database: Database, source: string, confirmation?: string) {
  return database.transaction(async client=>{
    await client.query("SET LOCAL lock_timeout='5s'");
    if(!confirmation){await client.query('SET TRANSACTION READ ONLY');return {...await unitStateUpgradePlan(client),changed:false};}
    const tables=await client.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind='r' AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY n.nspname,c.relname`);
    await client.query('LOCK TABLE '+tables.map(row=>quote(row.schema)+'.'+quote(row.name)).join(',')+' IN SHARE MODE');
    const before=await unitStateUpgradePlan(client);if(before.alreadyApplied)return {...before,changed:false};
    if(confirmation!==before.confirmation)refuse('preview changed; obtain a fresh confirmation');
    const block=/-- BEGIN EXTENDED UNIT STATES UPGRADE\r?\n([\s\S]+?)-- END EXTENDED UNIT STATES UPGRADE/.exec(source)?.[1];
    if(!block)throw new Error('Unit-state upgrade refused: missing reviewed upgrade block');await client.query(block);
    const after=await unitStateUpgradePlan(client);
    if(!after.alreadyApplied||after.protectedDigest!==before.protectedDigest)refuse('protected rows changed');
    return {...after,changed:true,protectedRecordsUnchanged:true};
  });
}
