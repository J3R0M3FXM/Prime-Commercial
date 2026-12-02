import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const database = new DatabaseSync(':memory:');
database.exec(`CREATE TABLE customers(id TEXT PRIMARY KEY,store_credits NUMERIC,updated_at INTEGER);
CREATE TABLE point_transactions(id TEXT PRIMARY KEY,user_id TEXT,type TEXT,amount NUMERIC,description TEXT,created_at INTEGER);
INSERT INTO customers VALUES ('customer',10,0);`);
const db = {
  async get(sql, params={}) { return database.prepare(sql).get(params); },
  async run(sql, params={}) {
    if (/CREATE TRIGGER/.test(sql)) { database.exec(sql); return; }
    return database.prepare(sql).run(params);
  },
};
class EndpointError extends Error { constructor(message, options) { super(message); this.code=options.code; } }
const source = readFileSync('tgcloud/endpoints/manageCustomers.js','utf8').split('// ADMIN_COMPENSATION_START')[1].split('// ADMIN_COMPENSATION_END')[0];
const {add,reverse}=new Function('db','EndpointError',source+';return {add:addCompensation,reverse:reverseIssuedCredit};')(db,EndpointError);
const admin={id:123};
const input={id:'customer',amount:12.34,reason:'Damaged item',operationId:'a'.repeat(32)};
await Promise.all([add(input,admin),add(input,admin)]);
assert.equal(database.prepare('SELECT store_credits AS n FROM customers').get().n,22.34);
assert.equal(database.prepare('SELECT count(*) AS n FROM point_transactions').get().n,1);
assert.match(database.prepare('SELECT description FROM point_transactions').get().description,/123.*Damaged item/);
await assert.rejects(add({...input,amount:13},admin),e=>e.code==='OPERATION_ID_CONFLICT');
await assert.rejects(add({...input,reason:'Other'},admin),e=>e.code==='OPERATION_ID_CONFLICT');
await assert.rejects(add(input,{id:456}),e=>e.code==='OPERATION_ID_CONFLICT');
for (const amount of [0,-1,0.001,100001,Infinity,'1e2']) await assert.rejects(add({...input,amount},admin),e=>e.code==='INVALID_AMOUNT');
await assert.rejects(add({...input,reason:' '},admin),e=>e.code==='INVALID_REASON');
await assert.rejects(add({...input,id:'missing',operationId:'b'.repeat(32)},admin),e=>e.code==='CUSTOMER_NOT_FOUND');
// Simulate a storage failure after the balance update; the entire insert must roll back.
database.exec(`CREATE TRIGGER fail_compensation AFTER UPDATE ON customers BEGIN SELECT RAISE(ABORT,'Storage failure'); END;`);
await assert.rejects(add({...input,operationId:'c'.repeat(32)},admin),/Storage failure/);
assert.equal(database.prepare('SELECT store_credits AS n FROM customers').get().n,22.34);
assert.equal(database.prepare('SELECT count(*) AS n FROM point_transactions').get().n,1);
const endpoint=readFileSync('tgcloud/endpoints/manageCustomers.js','utf8');
assert.ok(endpoint.indexOf('const admin = await requireAdmin(ctx)') < endpoint.indexOf("if (action === 'addCompensation')"));

database.exec('DROP TRIGGER fail_compensation');
const reversal={id:'customer',transactionId:'tx-compensation-'+input.operationId,reason:'Issued in error'};
const reversed=await Promise.all([reverse(reversal,admin),reverse(reversal,admin)]);
assert.equal(database.prepare('SELECT store_credits AS n FROM customers').get().n,10);
assert.equal(database.prepare("SELECT count(*) AS n FROM point_transactions WHERE type='store_credit_reversal'").get().n,1);
assert.match(database.prepare("SELECT description FROM point_transactions WHERE type='store_credit_reversal'").get().description,/123.*Issued in error/);
assert.equal((await reverse(reversal,{id:456})).alreadyApplied,true);
await assert.rejects(reverse({...reversal,id:'other'},admin),e=>e.code==='INVALID_REVERSAL');
await assert.rejects(reverse({...reversal,reason:''},admin),e=>e.code==='INVALID_REVERSAL');
await add({...input,amount:20,operationId:'e'.repeat(32)},admin);
database.exec('UPDATE customers SET store_credits=5');
await assert.rejects(reverse({...reversal,transactionId:'tx-compensation-'+'e'.repeat(32)},admin),e=>e.code==='BALANCE_TOO_LOW');
assert.equal(database.prepare("SELECT count(*) AS n FROM point_transactions WHERE type='store_credit_reversal'").get().n,1,'Failed reversal rolls back the ledger');
assert.equal(database.prepare('SELECT store_credits AS n FROM customers').get().n,5);
database.exec(`UPDATE customers SET store_credits=30; CREATE TRIGGER fail_reversal AFTER UPDATE ON customers BEGIN SELECT RAISE(ABORT,'Storage failure'); END;`);
await assert.rejects(reverse({...reversal,transactionId:'tx-compensation-'+'e'.repeat(32)},admin),/Storage failure/);
assert.equal(database.prepare('SELECT store_credits AS n FROM customers').get().n,30);
assert.ok(endpoint.indexOf('const admin = await requireAdmin(ctx)')<endpoint.indexOf("if (action === 'reverseIssuedCredit')"));
console.log('PASS: atomic credit reversal, concurrent retries, original ownership, required reason, insufficient/spent balance and rollback.');
database.close();
console.log('PASS: compensation validation, admin audit, concurrent duplicate protection, request conflicts, missing customer, and atomic rollback.');
