import { createHash } from 'node:crypto';
import type { Database, Queryable } from '../scr/config/database.js';
import { emailAddress, usernameAccessReady, usernameValue } from '../scr/auth/usernames.js';

export interface PendingSignupEmailTarget { id: string; username: string; oldEmail: string; newEmail: string }
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const quote = (value: string) => '"' + value.replaceAll('"','""') + '"';
const literal = (value: string) => "'" + value.replaceAll("'","''") + "'";
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const refuse = (reason: string): never => { throw new Error('Pending signup email correction refused: ' + reason); };
const invariant = "md5((to_jsonb(p)-'email'-'updated_at')::text)";

async function protectedState(client: Queryable, id: string) {
  const tables = await client.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='r' AND n.nspname !~ '^pg_'
    AND n.nspname<>'information_schema' ORDER BY n.nspname,c.relname`);
  const selections = tables.map(table => {
    let where = 'true';
    if (table.schema==='public' && table.name==='profiles') where='t.id<>$1::uuid';
    if (table.schema==='public' && table.name==='auth_tokens') where='t.profile_id<>$1::uuid';
    if (table.name==='audit_logs') where="NOT coalesce((t.table_name='profiles' AND t.record_id=$1::text),false)";
    return `SELECT ${literal(table.schema)} AS schema,${literal(table.name)} AS name,count(*)::int AS count,
      md5(coalesce(string_agg(md5(to_jsonb(t)::text),',' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest
      FROM ${quote(table.schema)}.${quote(table.name)} t WHERE ${where}`;
  });
  return client.query(selections.join(' UNION ALL ') + ' ORDER BY schema,name',[id]);
}
async function correctionPlan(client: Queryable, target: PendingSignupEmailTarget) {
  if (!uuid.test(target.id) || usernameValue(target.username)!==target.username
    || emailAddress(target.oldEmail)!==target.oldEmail || emailAddress(target.newEmail)!==target.newEmail
    || target.oldEmail===target.newEmail) refuse('invalid exact identity or addresses');
  if (!await usernameAccessReady(client)) refuse('username-based installation required');
  const [profile] = await client.query(`SELECT id,username,email,role,active,registration_source,requested_role,
    role_request_status,email_verified_at,disabled_at,${invariant} AS invariant,
    md5(to_jsonb(p)::text) AS signature FROM public.profiles p WHERE id=$1 AND username=$2`,[target.id,target.username]);
  if (!profile || profile.role!=='user' || profile.registration_source!=='self' || profile.active
    || profile.email_verified_at || profile.disabled_at || profile.role_request_status!=='pending') refuse('target is not the exact unverified pending signup');
  if (profile.email!==target.oldEmail && profile.email!==target.newEmail) refuse('recipient changed');
  if ((await client.query('SELECT id FROM public.auth_sessions WHERE profile_id=$1 LIMIT 1',[target.id])).length) refuse('unexpected live session');
  if (!(await client.query("SELECT id FROM public.profiles WHERE role='super_admin' AND active AND disabled_at IS NULL LIMIT 1")).length) refuse('no usable superadministrator');
  const [tokens] = await client.query(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(md5(to_jsonb(t)::text),',' ORDER BY md5(to_jsonb(t)::text)),'')) AS signature
    FROM public.auth_tokens t WHERE profile_id=$1`,[target.id]);
  const protectedRows = await protectedState(client,target.id);
  return { alreadyCorrect:profile.email===target.newEmail,profileInvariant:profile.invariant,
    oldTokenCount:tokens.count as number,protectedRows,
    confirmation:hash({target,profile:profile.signature,tokens,protectedRows}) };
}
export function previewPendingSignupEmailCorrection(database: Database, target: PendingSignupEmailTarget) {
  return database.transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    return correctionPlan(client,target);
  });
}
// Offline maintenance only. Public account-edit and verification guards remain
// unchanged; this operator never activates an account or sends a message.
export function applyPendingSignupEmailCorrection(database: Database, target: PendingSignupEmailTarget, expected: string) {
  return database.transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query('LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE');
    await client.query('SELECT id FROM public.profiles WHERE id=$1 AND username=$2 FOR UPDATE',[target.id,target.username]);
    const plan = await correctionPlan(client,target);
    if (plan.alreadyCorrect) return {applied:false,alreadyCorrect:true,invalidatedTokens:0,accountStillUnverified:true};
    if (!/^[a-f0-9]{64}$/.test(expected) || expected!==plan.confirmation) refuse('state changed since preview');
    await client.query("SELECT set_config('app.user_id','',true)");
    const invalidated = await client.query('DELETE FROM public.auth_tokens WHERE profile_id=$1 RETURNING id',[target.id]);
    if (invalidated.length!==plan.oldTokenCount) refuse('token inventory changed');
    const changed = await client.query('UPDATE public.profiles SET email=$3 WHERE id=$1 AND username=$2 AND email=$4 RETURNING id',
      [target.id,target.username,target.newEmail,target.oldEmail]);
    if (changed.length!==1) refuse('exact update not confirmed');
    const [after] = await client.query(`SELECT email,${invariant} AS invariant FROM public.profiles p WHERE id=$1`,[target.id]);
    if (after.email!==target.newEmail || after.invariant!==plan.profileInvariant) refuse('account state or credentials changed');
    if (JSON.stringify(await protectedState(client,target.id))!==JSON.stringify(plan.protectedRows)) refuse('protected records changed');
    return {applied:true,alreadyCorrect:false,invalidatedTokens:invalidated.length,accountStillUnverified:true,protectedRecordsUnchanged:true};
  });
}
