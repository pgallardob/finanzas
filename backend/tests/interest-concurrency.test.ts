import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestDatabase, startTestApp } from './helpers.js';
import { withDatabase, type Queryable, type Row } from '../scr/config/database.js';
import { applyInterest, updateCharge } from '../scr/services/chargesService.js';
import { approvePayment } from '../scr/services/paymentsService.js';

class InterestDatabase extends TestDatabase {
  afterLookup?: { id: string; run: () => Promise<unknown> };
  failRefresh = false;
  override async query<T extends Row = Row>(sql: string, values: unknown[] = []): Promise<T[]> {
    const rows = await super.query<T>(sql, values);
    const hook = this.afterLookup;
    if (hook && sql.includes('FROM charge_balances c') && values[0] === hook.id) {
      this.afterLookup = undefined;
      await hook.run();
    }
    return rows;
  }
  override transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    return super.transaction(client => work({
      query: async <R extends Row = Row>(sql: string, values: unknown[] = []): Promise<R[]> => {
        if (this.failRefresh && sql.startsWith('UPDATE charges c SET status')) throw new Error('Isolated interest refresh failure');
        return client.query<R>(sql, values);
      },
    }));
  }
}

async function fixture(interest = 0, paid = 10000) {
  const database = new InterestDatabase();
  let app: Awaited<ReturnType<typeof startTestApp>> | undefined;
  try {
    await database.setup(); app = await startTestApp(database, { admin: true });
    const configured = await app.request('/api/community', 'PUT', { name: 'Atomic interest fixture', type: 'houses', unit_count: 1 });
    assert.equal(configured.status, 200);
    const community = configured.body.data.community.id; const unit = configured.body.data.units[0].id;
    const create = async (url: string, data: Row) => {
      const response = await app!.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Community-ID': community }, body: JSON.stringify(data) });
      const body = await response.json(); assert.equal(response.status, 201, JSON.stringify(body)); return body.data;
    };
    const charge = await create('/api/charges', { property_id: unit, period: '2020-01', amount: 10000, interest, due_date: '2020-01-31' });
    const payment = await create('/api/payments', { property_id: unit, amount: paid, details: [{ charge_id: charge.id, amount: paid }] });
    const state = () => database.query('SELECT amount,interest,balance,paid_amount,effective_status FROM charge_balances WHERE id=$1', [charge.id]);
    const snapshot = () => Promise.all(['charges', 'payments', 'payment_details', 'audit_logs'].map(table => database.query(`SELECT to_jsonb(t) AS record FROM ${table} t ORDER BY to_jsonb(t)::text`)));
    return { database, app, charge, payment, state, snapshot, close: async () => { await app!.close(); await database.close(); } };
  } catch (error) { await app?.close(); await database.close(); throw error; }
}

test('a payment approved after the interest lookup cannot reopen an observed fully paid charge', async () => {
  const f = await fixture(); let afterApproval: unknown;
  try {
    f.database.afterLookup = { id: f.charge.id, run: async () => {
      await approvePayment(f.payment.id);
      assert.equal((await f.state())[0].balance, 0);
      afterApproval = await f.snapshot();
    } };
    await assert.rejects(withDatabase(f.database, () => applyInterest(f.charge.id, 0.02)), (error: any) => error.status === 409);
    assert.equal(f.database.afterLookup, undefined, 'The approval interleaving must actually run');
    assert.deepEqual(await f.snapshot(), afterApproval);
    const [saved] = await f.state(); assert.equal(saved.balance, 0); assert.equal(saved.interest, 0); assert.equal(saved.effective_status, 'paid');
  } finally { await f.close(); }
});

test('interest committed before payment approval produces the correct remaining balance', async () => {
  const f = await fixture();
  try {
    const updated = await withDatabase(f.database, () => applyInterest(f.charge.id, 0.02));
    assert.equal(updated.interest, 200); assert.equal(updated.balance, 10200);
    await withDatabase(f.database, () => approvePayment(f.payment.id));
    const [saved] = await f.state(); assert.equal(saved.paid_amount, 10000); assert.equal(saved.balance, 200); assert.equal(saved.effective_status, 'partial');
  } finally { await f.close(); }
});

test('interest uses the fresh principal after an edit between lookup and the locked write', async () => {
  const f = await fixture();
  try {
    f.database.afterLookup = { id: f.charge.id, run: () => updateCharge(f.charge.id, { amount: 20000 }) };
    const saved = await withDatabase(f.database, () => applyInterest(f.charge.id, 0.02));
    assert.equal(f.database.afterLookup, undefined); assert.equal(saved.amount, 20000); assert.equal(saved.interest, 400); assert.equal(saved.balance, 20400);
  } finally { await f.close(); }
});

test('a due date changed before the locked check prevents obsolete interest from being applied', async () => {
  const f = await fixture();
  try {
    f.database.afterLookup = { id: f.charge.id, run: () => updateCharge(f.charge.id, { due_date: '2099-01-31' }) };
    await assert.rejects(withDatabase(f.database, () => applyInterest(f.charge.id, 0.02)), (error: any) => error.status === 409);
    assert.equal(f.database.afterLookup, undefined); assert.equal((await f.state())[0].interest, 0);
  } finally { await f.close(); }
});

test('interest updates retain rate validation and never reduce a charge below approved allocations', async () => {
  const f = await fixture(1000, 10500);
  try {
    await withDatabase(f.database, () => approvePayment(f.payment.id));
    const before = await f.snapshot();
    for (const rate of [-1, 2, NaN, Infinity, '0.02']) await assert.rejects(withDatabase(f.database, () => applyInterest(f.charge.id, rate as number)), (error: any) => error.status === 400);
    await assert.rejects(withDatabase(f.database, () => applyInterest(f.charge.id, 0.02)), (error: any) => error.status === 409);
    assert.deepEqual(await f.snapshot(), before);
  } finally { await f.close(); }
});

test('failure while refreshing interest status rolls back the charge and its audit together', async () => {
  const f = await fixture();
  try {
    const before = await f.snapshot(); f.database.failRefresh = true;
    await assert.rejects(withDatabase(f.database, () => applyInterest(f.charge.id, 0.02)), /Isolated interest refresh failure/);
    f.database.failRefresh = false; assert.deepEqual(await f.snapshot(), before);
  } finally { f.database.failRefresh = false; await f.close(); }
});
