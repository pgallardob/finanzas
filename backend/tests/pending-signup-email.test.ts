import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, startTestApp, TEST_ADMIN } from './helpers.js';
import { startSmtpInbox, emailToken } from './smtp-helper.js';
import type { Database } from '../scr/config/database.js';
import { withDatabase } from '../scr/config/database.js';
import { AuthMailQueue } from '../scr/auth/mailQueue.js';
import { createEmailActions } from '../scr/auth/emailActions.js';
import { randomUUID } from 'node:crypto';
import { previewPendingSignupEmailCorrection, applyPendingSignupEmailCorrection } from '../scripts/correct-pending-signup-email-data.js';

async function fixture() {
  const database=new TestDatabase();await database.setup();const smtp=await startSmtpInbox();const app=await startTestApp(database,{admin:true,mailer:smtp.mailer});
  const username='pending.mail';const oldEmail='holder@wrong.example.invalid';const secret='Pending-mail-fixture-2026';
  const result=await app.request('/api/auth/register','POST',{username,email:oldEmail,full_name:'Pending mailbox fixture',password:secret,requested_role:'user'});assert.equal(result.status,202);await app.drainMail();
  const [profile]=await database.query('SELECT * FROM profiles WHERE username=$1',[username]);const oldToken=emailToken(smtp.messages[0]);
  await database.query("INSERT INTO properties(unit_number) VALUES('Mail fixture unit')");const [unit]=await database.query('SELECT id FROM properties LIMIT 1');
  await database.query("INSERT INTO payments(property_id,amount,created_by) VALUES($1,1000,$2)",[unit.id,app.adminId]);
  const target={id:profile.id,username,oldEmail,newEmail:TEST_ADMIN.email};
  return {database,smtp,app,profile,target,oldToken,close:async()=>{await app.close();await smtp.close();await database.close();}};
}
async function state(database:TestDatabase) {return Promise.all(['profiles','auth_tokens','auth_sessions','profile_communities','profile_properties','roles','role_permissions','properties','payments','audit_logs'].map(table=>database.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)));}

test('an exact pending email correction preserves UUID credentials roles grants and other accounts sharing the new mailbox',async()=>{
  const f=await fixture();try{
    const before=await state(f.database),adminBefore=await f.database.query('SELECT * FROM profiles WHERE id=$1',[f.app.adminId]),plan=await previewPendingSignupEmailCorrection(f.database,f.target);assert.deepEqual(await state(f.database),before);
    const queue=new AuthMailQueue(),actions=createEmailActions(f.smtp.mailer,queue);
    await assert.rejects(withDatabase(f.database,()=>actions.resend({username:f.target.username,email:f.target.oldEmail},randomUUID())),/cuenta cambió/);
    await queue.drain();assert.equal(f.smtp.messages.length,1);assert.deepEqual(await state(f.database),before);
    const result=await applyPendingSignupEmailCorrection(f.database,f.target,plan.confirmation);assert.equal(result.applied,true);assert.equal(result.invalidatedTokens,1);
    const [after]=await f.database.query('SELECT * FROM profiles WHERE id=$1',[f.target.id]);
    assert.equal(after.email,TEST_ADMIN.email);assert.deepEqual({...after,email:f.profile.email,updated_at:f.profile.updated_at},f.profile);
    assert.equal(after.active,false);assert.equal(after.email_verified_at,null);
    assert.deepEqual(await f.database.query('SELECT * FROM profiles WHERE id=$1',[f.app.adminId]),adminBefore);
    assert.equal((await f.app.request('/api/auth/verify-email','POST',{token:f.oldToken})).status,400);
    await withDatabase(f.database,()=>actions.resend({username:f.target.username,email:f.target.newEmail},f.target.id));await queue.drain();assert.equal(f.smtp.messages.length,2);
    assert.equal((await f.app.request('/api/auth/resend-verification','POST',{username:f.target.username})).status,200);await f.app.drainMail();assert.equal(f.smtp.messages.length,2,'Public retries retain the existing cooldown');
    assert.equal(f.smtp.messages[1].to && 'value' in f.smtp.messages[1].to ? f.smtp.messages[1].to.value[0].address : '',TEST_ADMIN.email);
    assert.ok(f.smtp.messages[1].text?.startsWith('Cuenta: '+f.target.username));
    const replay=await applyPendingSignupEmailCorrection(f.database,f.target,plan.confirmation);assert.equal(replay.applied,false);
    assert.equal((await f.database.query('SELECT count(*)::int AS count FROM auth_tokens WHERE profile_id=$1',[f.target.id]))[0].count,1);
    assert.equal((await f.app.request('/api/auth/verify-email','POST',{token:emailToken(f.smtp.messages[1])})).status,200);
    assert.equal((await f.database.query('SELECT active FROM profiles WHERE id=$1',[f.target.id]))[0].active,true);
  }finally{await f.close();}
});
test('wrong identities privileged or verified accounts and stale confirmations cannot correct a different account',async()=>{
  const f=await fixture();try{
    await assert.rejects(previewPendingSignupEmailCorrection(f.database,{...f.target,id:f.app.adminId}));
    await assert.rejects(previewPendingSignupEmailCorrection(f.database,{...f.target,username:'another.user'}));
    await assert.rejects(previewPendingSignupEmailCorrection(f.database,{...f.target,oldEmail:'another@example.invalid'}));
    const plan=await previewPendingSignupEmailCorrection(f.database,f.target);await f.database.query("UPDATE profiles SET full_name='Privately updated name' WHERE id=$1",[f.target.id]);const before=await state(f.database);
    await assert.rejects(applyPendingSignupEmailCorrection(f.database,f.target,plan.confirmation),/state changed/);assert.deepEqual(await state(f.database),before);
    await f.database.query('UPDATE profiles SET email_verified_at=now() WHERE id=$1',[f.target.id]);await assert.rejects(previewPendingSignupEmailCorrection(f.database,f.target),/unverified pending/);
  }finally{await f.close();}
});
test('a late correction failure rolls back both recipient change and old-link invalidation',async()=>{
  const f=await fixture();try{
    const plan=await previewPendingSignupEmailCorrection(f.database,f.target),before=await state(f.database);
    const broken:Database={query:(sql,values)=>f.database.query(sql,values),close:async()=>{},transaction:work=>f.database.transaction(client=>work({query:async(sql,values)=>{
      const rows=await client.query(sql,values);if(sql.startsWith('UPDATE public.profiles SET email'))throw new Error('Isolated late correction failure');return rows as any;
    }}))};
    await assert.rejects(applyPendingSignupEmailCorrection(broken,f.target,plan.confirmation),/Isolated late correction failure/);assert.deepEqual(await state(f.database),before);
    assert.equal(f.smtp.messages.length,1,'The correction operator never sends mail');
  }finally{await f.close();}
});
