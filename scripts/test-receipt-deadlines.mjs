import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const sqlite=new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,customer_id TEXT,status TEXT,payment_status TEXT,control_state TEXT,review_status TEXT,payment_proof_image TEXT,updated_at INTEGER,total_amount REAL,subtotal REAL,staff_discount_amount REAL,discount_amount REAL,points_discount REAL,charges_breakdown TEXT,delivery_fee REAL,promo_shipping_subsidy REAL,payable_on_delivery REAL,store_credits_used REAL,payment_received_amount REAL,confirmed_paid_amount REAL,order_number TEXT,tracking_url TEXT,referral_points_status TEXT);
CREATE TABLE customers(id TEXT PRIMARY KEY,store_credits REAL,store_credits_operation_id TEXT,received_transfer_balance REAL,updated_at INTEGER);
CREATE TABLE point_transactions(id TEXT PRIMARY KEY,user_id TEXT,type TEXT,amount REAL,order_id TEXT,description TEXT,created_at INTEGER);
CREATE TABLE inventory_reservations(order_id TEXT,status TEXT,updated_at INTEGER);
CREATE TABLE promo_claims(order_id TEXT,status TEXT,updated_at INTEGER);`);
sqlite.exec('ALTER TABLE orders ADD COLUMN received_transfer_used REAL');
sqlite.exec('ALTER TABLE orders ADD COLUMN tg_user_id TEXT');
const notifications=[];
const db={
  async all(sql,params={}) { return sqlite.prepare(sql).all(params); },
  async get(sql,params={}) { return sqlite.prepare(sql).get(params); },
  async run(sql,params={}) {
    if(/^CREATE /i.test(sql.trim())) { sqlite.exec(sql); return {rowsAffected:0}; }
    const statement=sqlite.prepare(sql);
    // Telegram db.run returns rowsAffected even for statements with RETURNING.
    if(/RETURNING/i.test(sql)){const rows=statement.all(params);return {rowsAffected:rows.length,rows};}
    return {rowsAffected:Number(statement.run(params).changes)};
  },
};
class EndpointError extends Error {constructor(message,{code}){super(message);this.code=code;}}
const source=readFileSync('tgcloud/lib/order-workflow.js','utf8').replace(/^import[^\n]*\n/gm,'').replace(/export /g,'');
const workflow=new Function('db','EndpointError','notifyOrderStatusChanged',source+'\nreturn {ensureOrderWorkflow,applyWorkflowAction,attachWorkflow};')(db,EndpointError,async order=>notifications.push(order));
sqlite.exec(`CREATE TABLE order_receipt_deadlines(order_id TEXT PRIMARY KEY,expires_at INTEGER);
CREATE TRIGGER trg_workflow_receipt_guard_v1 BEFORE UPDATE OF payment_proof_image ON orders BEGIN SELECT RAISE(ABORT,'old deadline'); END;`);
await workflow.ensureOrderWorkflow();
await workflow.ensureOrderWorkflow();
function create(id) {
  sqlite.prepare(`INSERT INTO orders(id,customer_id,status,payment_status,control_state,payment_proof_image,total_amount,subtotal,referral_points_status) VALUES(?, 'customer','Pending','Failed','held','old-receipt',100,100,'pending')`).run(id);
  sqlite.prepare(`INSERT INTO order_workflow(order_id,original_bill,receipt_failures,updated_at) VALUES(?,100,1,unixepoch())`).run(id);
  sqlite.prepare(`INSERT INTO inventory_reservations VALUES(?,'reserved',unixepoch())`).run(id);
  sqlite.prepare(`INSERT INTO promo_claims VALUES(?,'held',unixepoch())`).run(id);
  return {id,status:'Pending',paymentStatus:'Failed',controlState:'held',payableNow:100};
}
const first=create('legacy');
sqlite.exec("INSERT INTO order_receipt_deadlines VALUES('legacy',unixepoch()-86400)");
assert.equal((await workflow.attachWorkflow(first)).canResubmit,false);
assert.throws(()=>sqlite.exec("UPDATE orders SET payment_proof_image='early' WHERE id='legacy'"),/Only one staff-requested/);
const requested=await workflow.applyWorkflowAction(first,'resubmit');
assert.equal('resubmitExpiresAt' in requested,false);
assert.equal((await workflow.attachWorkflow(first)).canResubmit,true);
sqlite.exec("UPDATE orders SET payment_proof_image='late',payment_status='Pending Review' WHERE id='legacy'");
assert.equal((await workflow.attachWorkflow(first)).canResubmit,false);
assert.equal(sqlite.prepare("SELECT status FROM orders WHERE id='legacy'").get().status,'Pending');
const uploaded=create('uploaded');
await workflow.applyWorkflowAction(uploaded,'resubmit');
sqlite.prepare("UPDATE orders SET payment_proof_image='replacement',payment_status='Pending Review' WHERE id=?").run(uploaded.id);
assert.equal(sqlite.prepare('SELECT replacement_uploaded FROM order_workflow WHERE order_id=?').get(uploaded.id).replacement_uploaded,1);
assert.throws(()=>sqlite.prepare("UPDATE orders SET payment_proof_image='third-receipt' WHERE id=?").run(uploaded.id),/Only one staff-requested/);
assert.equal(sqlite.prepare("SELECT count(*) n FROM order_receipt_deadlines WHERE order_id='uploaded'").get().n,0);
sqlite.close();
console.log('PASS: late replacements accepted once after a staff request, legacy guard retired');
