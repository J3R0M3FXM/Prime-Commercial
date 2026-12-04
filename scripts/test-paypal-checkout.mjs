import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const sql=new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE system_settings(key TEXT PRIMARY KEY,value TEXT,updated_at INTEGER);
CREATE TABLE customers(id TEXT PRIMARY KEY,is_banned INTEGER);
CREATE TABLE orders(id TEXT PRIMARY KEY,customer_id TEXT,tg_user_id TEXT,payment_method_id TEXT,payable_now REAL,payment_deadline_at INTEGER,status TEXT,payment_status TEXT,order_number TEXT,confirmed_paid_amount REAL,payment_received_amount REAL,payment_method_name TEXT,staff_edit_version INTEGER DEFAULT 0,requires_manual_review INTEGER DEFAULT 1,review_status TEXT,updated_at INTEGER);
INSERT INTO customers VALUES('customer',0);INSERT INTO orders(id,customer_id,tg_user_id,payment_method_id,payable_now,payment_deadline_at,status,payment_status,order_number) VALUES('order','customer','123','paypal-checkout',123.45,9999999999,'Pending','Unpaid','PR-TEST');`);
const db={async all(q,p={}){return sql.prepare(q).all(p);},async get(q,p={}){return sql.prepare(q).get(p);},async run(q,p={}){const r=sql.prepare(q).run(p);return {rowsAffected:Number(r.changes)};}};
class EndpointError extends Error {constructor(message,o){super(message);this.code=o?.code;}}
let captures=0,creates=0,rejectToken=false,mismatch=false,cancelDuringLookup=false;
let remote={id:'PP-ORDER',status:'CREATED',purchase_units:[{custom_id:'order',invoice_id:'order',amount:{currency_code:'PHP',value:'123.45'}}],links:[{rel:'payer-action',href:'https://www.sandbox.paypal.com/checkoutnow?token=PP-ORDER'}]};
const fetch=async(url,options={})=>{
 assert.ok(!url.includes('private-secret'));
 if(url.endsWith('/oauth2/token')){assert.ok(options.headers.Authorization.startsWith('Basic '));assert.equal(Buffer.from(options.headers.Authorization.slice(6),'base64').toString().split(':').length,2);return {ok:!rejectToken,json:async()=>rejectToken?{}:{access_token:'private-token'}};}
 assert.equal(options.headers.Authorization,'Bearer private-token');
 if(options.method==='POST'&&url.endsWith('/v2/checkout/orders')){creates++;const body=JSON.parse(options.body);assert.equal(body.purchase_units[0].amount.value,'123.45');assert.equal(body.purchase_units[0].amount.currency_code,'PHP');assert.ok(options.headers['PayPal-Request-Id']);return {ok:true,json:async()=>remote};}
 if(options.method==='POST'&&url.endsWith('/capture')){captures++;assert.equal(options.headers['PayPal-Request-Id'],'cap-PP-ORDER');remote.status='COMPLETED';remote.purchase_units[0].payments={captures:[{id:'CAPTURE-1',status:'COMPLETED',amount:{currency_code:'PHP',value:'123.45'}}]};return {ok:true,json:async()=>remote};}
 if(cancelDuringLookup){cancelDuringLookup=false;sql.exec("UPDATE orders SET status='Cancelled' WHERE id='order'");}
 const copy=structuredClone(remote);if(mismatch)copy.purchase_units[0].amount.value='1.00';return {ok:true,json:async()=>copy};
};
const compile=(file,deps,names)=>new Function(...Object.keys(deps),readFileSync(file,'utf8').replace(/^import[\s\S]*?;\n/gm,'').replace(/export default async function(?: handlePayPal)?/,'async function handler').replaceAll('export ','')+';'+(names.includes('handler')?'const handlePayPal=handler;':'')+'return {'+names.join(',')+'};')(...Object.values(deps));
const helpers=compile('tgcloud/lib/paypal.js',{db,EndpointError,fetch},['paypalConfig','paypalToken','paypalRequest','verifiedPayPalCapture']);
const handler=compile('tgcloud/endpoints/paypalCheckout.js',{db,EndpointError,...helpers,requireAdmin:async ctx=>{if(!ctx.admin)throw new EndpointError('Admin required',{code:'ADMIN_REQUIRED'});}},['handler']).handler;
const ctx={initData:{user:{id:123}}};
await assert.rejects(handler({action:'configure',clientId:'x'.repeat(30),secret:'y'.repeat(30),environment:'sandbox'},ctx),{code:'ADMIN_REQUIRED'});
await db.run('INSERT INTO system_settings VALUES(:key,:value,0)',{':key':'paypal_checkout_config',':value':JSON.stringify({clientId:'private-client',secret:'private-secret',environment:'sandbox'})});
await assert.rejects(handler({action:'create',orderId:'order'},{initData:{user:{id:999}}}),{code:'ORDER_NOT_FOUND'});
await assert.rejects(handler({action:'create',orderId:'order'},{}),{code:'AUTH_REQUIRED'});
const first=await handler({action:'create',orderId:'order',amount:1},ctx);assert.equal(first.approvalUrl,remote.links[0].href);assert.ok(!JSON.stringify(first).includes('private-'));
await handler({action:'create',orderId:'order'},ctx);assert.equal(creates,1,'Repeated create returns the persisted approval instead of another payment');
let result=await handler({action:'verify',orderId:'order'},ctx);assert.equal(result.paid,false);assert.equal(captures,0);
remote.status='APPROVED';mismatch=true;await assert.rejects(handler({action:'verify',orderId:'order'},ctx),{code:'PAYPAL_PAYMENT_MISMATCH'});assert.equal(captures,0);
mismatch=false;await db.run("UPDATE orders SET status='Cancelled' WHERE id='order'");await assert.rejects(handler({action:'verify',orderId:'order'},ctx),{code:'ORDER_NOT_PAYABLE'});assert.equal(captures,0);
await db.run("UPDATE orders SET status='Pending' WHERE id='order'");cancelDuringLookup=true;await assert.rejects(handler({action:'verify',orderId:'order'},ctx),{code:'ORDER_NOT_PAYABLE'});assert.equal(captures,0);await db.run("UPDATE orders SET status='Pending' WHERE id='order'");result=await handler({action:'verify',orderId:'order'},ctx);assert.equal(result.paid,true);assert.equal(captures,1);
let saved=await db.get("SELECT * FROM orders WHERE id='order'");assert.equal(saved.payment_status,'Paid');assert.equal(saved.status,'Confirmed');assert.equal(saved.confirmed_paid_amount,123.45);
await handler({action:'verify',orderId:'order'},ctx);assert.equal(captures,1,'Duplicate confirmation never captures again');
const a={paypal_order_id:'PP-ORDER',order_id:'order',amount_cents:12345};assert.equal(helpers.verifiedPayPalCapture(remote,a).id,'CAPTURE-1');for(const change of [{...remote,status:'APPROVED'},{...remote,id:'OTHER'}])assert.equal(helpers.verifiedPayPalCapture(change,a),null);
const refunded=structuredClone(remote);refunded.purchase_units[0].payments.captures[0].status='REFUNDED';assert.equal(helpers.verifiedPayPalCapture(refunded,a),null);
rejectToken=true;await assert.rejects(helpers.paypalToken({clientId:'x',secret:'y',environment:'live'}),{code:'PAYPAL_AUTH_FAILED'});
console.log('PASS: PayPal ownership, canonical PHP amount, idempotent create/capture, pending/mismatch/cancellation rejection, server verification, paid persistence and secret-safe output.');

// Exercise the real order endpoint's provider session gate before any reservation.
let providerSession={id:'session',customerId:'customer',operationKey:'k'.repeat(24),paymentMethodId:'paypal-checkout',status:'paypal_pending',expiresAt:9999999999,requestSnapshot:JSON.stringify({items:[{productId:'sku',quantity:1}]})};
let savedRequest;
const orderDb={select(){return {from(){return this;},where(){return this;},async get(){return {id:'customer',tgUserId:'123'};}};},async get(q){if(q.includes('FROM payment_sessions'))return providerSession;if(q.includes("payment_type='paypal'"))return {id:'paypal-checkout'};return null;}};
const orderHandler=compile('tgcloud/endpoints/createOrder.js',{db:orderDb,EndpointError,eq:()=>null,customers:{},orders:{},requireStoreOpen:async()=>{},findCheckoutOperation:async()=>({ok:false}),beginCheckoutOperation:async ({requestSnapshot})=>{savedRequest=requestSnapshot;throw new EndpointError('Gate passed',{code:'TEST_GATE_PASSED'});}},['handler']).handler;
await assert.rejects(orderHandler({operationKey:'k'.repeat(24),paymentSessionId:'session'},ctx),{code:'TEST_GATE_PASSED'});assert.equal(savedRequest.paymentProvider,'paypal');assert.equal(savedRequest.paymentProofData,'');
providerSession={...providerSession,status:'awaiting_proof'};await assert.rejects(orderHandler({operationKey:'k'.repeat(24),paymentSessionId:'session',paymentProvider:'paypal'},ctx),{code:'PAYMENT_PROOF_REQUIRED'});
console.log('PASS: only a server-created PayPal session bypasses receipt proof; forged provider input is rejected.');
// Render the actual customer payment control: external approval then verified return.
const {JSDOM}=await import('jsdom');const {build}=await import('rolldown');const {createRequire}=await import('node:module');const {pathToFileURL}=await import('node:url');
const require=createRequire(import.meta.url),dom=new JSDOM('<div id="paypal-root"></div>',{url:'https://example.test'});
for(const key of ['window','document','navigator','HTMLElement','Event'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const opened=[],uiCalls=[];let uiPaid=false,uiConfirmed=0;
window.Telegram={WebApp:{openLink:url=>opened.push(url)}};
globalThis.__paypalRpc=async(input)=>{uiCalls.push(input);return input.action==='create'?{approvalUrl:'https://www.paypal.com/checkoutnow?token=fixture'}:{paid:uiPaid,status:uiPaid?'COMPLETED':'CREATED',orderStatus:'Confirmed'};};
const bundle=await build({input:'app/components/paypal-checkout.tsx',write:false,platform:'node',tsconfig:false,transform:{jsx:{runtime:'automatic'}},plugins:[{name:'paypal-ui-fixture',resolveId(id){if(id==='react'||id.startsWith('react/'))return {id:pathToFileURL(require.resolve(id)).href,external:true};if(id==='@/lib/telegram-serverless-client')return '\0paypal-client';},load(id){if(id==='\0paypal-client')return 'export async function callServerless(name,input){return globalThis.__paypalRpc(input);}';}}],output:{format:'esm'}});
const UI=(await import('data:text/javascript;base64,'+Buffer.from(bundle.output[0].code).toString('base64'))).default;
const {act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('paypal-root'));
await act(async()=>root.render(createElement(UI,{orderId:'order',onPaid:()=>uiConfirmed++})));
await act(async()=>[...document.querySelectorAll('button')].find(x=>x.textContent==='Pay with PayPal').click());assert.deepEqual(opened,['https://www.paypal.com/checkoutnow?token=fixture']);assert.deepEqual(uiCalls.find(x=>x.action==='create'),{action:'create',orderId:'order'});
uiPaid=true;await act(async()=>[...document.querySelectorAll('button')].find(x=>x.textContent==='Check Payment').click());assert.equal(uiConfirmed,1);assert.match(document.body.textContent,/PayPal payment verified/);await act(async()=>root.unmount());dom.window.close();delete globalThis.__paypalRpc;
console.log('PASS: real PayPal control opens secure Telegram approval, sends no client amount, verifies return and displays confirmed payment.');
sql.exec('CREATE TABLE checkout_operations(customer_id TEXT,request_key TEXT,status TEXT)');
const sessionDb={...db,select(){let table;return {from(value){table=value;return this;},where(){return this;},async get(){return table==='customers'?{id:'customer',tgUserId:'123'}:{id:'paypal-checkout',isActive:true,paymentType:'paypal'};}};}};
const sessionPolicy=compile('tgcloud/lib/checkout-payment-types.js',{supportsReceiptCheckout:()=>false},['isCheckoutPaymentType']);
const createSession=compile('tgcloud/endpoints/createPaymentSession.js',{db:sessionDb,EndpointError,eq:()=>null,customers:'customers',paymentMethods:'payment_methods',requireStoreOpen:async()=>{},...sessionPolicy},['handler']).handler;
const sessionInput={request:{items:[{productId:'sku',quantity:1}]},paymentMethodId:'paypal-checkout',operationKey:'session'.repeat(5)};
const startedSession=await createSession(sessionInput,ctx);assert.equal(startedSession.status,'paypal_pending');assert.equal((await createSession(sessionInput,ctx)).paymentSessionId,startedSession.paymentSessionId);
console.log('PASS: real PayPal payment session starts without a receipt and preserves its retry identity.');
sql.exec('CREATE TABLE payment_methods(id TEXT PRIMARY KEY,name TEXT,payment_type TEXT,sort_order INTEGER,is_active INTEGER,created_at INTEGER,updated_at INTEGER)');
rejectToken=false;const configured=await handler({action:'configure',clientId:'a'.repeat(30),secret:'b'.repeat(30),environment:'sandbox'},{admin:true});assert.equal(configured.active,false);assert.equal((await db.get("SELECT is_active FROM payment_methods WHERE id='paypal-checkout'")).is_active,0,'Sandbox checkout must not be offered to customers');assert.ok(!JSON.stringify(configured).includes('b'.repeat(30)));
rejectToken=true;await assert.rejects(handler({action:'configure',clientId:'c'.repeat(30),secret:'d'.repeat(30),environment:'live'},{admin:true}),{code:'PAYPAL_AUTH_FAILED'});assert.equal((await db.get("SELECT is_active FROM payment_methods WHERE id='paypal-checkout'")).is_active,0);
console.log('PASS: admin-only configuration, secret-safe status, sandbox stays inactive and rejected credentials cannot activate checkout.');
rejectToken=false;
sql.exec("CREATE TABLE order_workflow(order_id TEXT PRIMARY KEY,edit_state TEXT DEFAULT '',cancellation_requested INTEGER DEFAULT 0,refund_method TEXT DEFAULT 'credits',refund_credited_cents INTEGER DEFAULT 0,external_refund_state TEXT DEFAULT '',updated_at INTEGER);INSERT INTO order_workflow(order_id) VALUES('order');UPDATE orders SET status='Cancelled',payment_status='Unpaid' WHERE id='order'");
const late=await handler({action:'verify',orderId:'order'},ctx);assert.equal(late.paid,true);saved=await db.get("SELECT * FROM orders WHERE id='order'");assert.equal(saved.status,'Cancelled');assert.equal(saved.requires_manual_review,1);assert.match(saved.review_status,/Refund Review Required/);const refund=await db.get("SELECT * FROM order_workflow WHERE order_id='order'");assert.equal(refund.refund_method,'original');assert.equal(refund.external_refund_state,'pending');assert.equal(captures,1,'A previously completed late capture is reconciled without charging again');
console.log('PASS: late captured payments preserve cancellation and flag an original-provider refund for staff review.');
await assert.rejects(handler({action:'reconcile'},ctx),{code:'ADMIN_REQUIRED'});
sql.exec("UPDATE orders SET status='Pending',payment_status='Unpaid' WHERE id='order';UPDATE customers SET is_banned=1 WHERE id='customer'");
const recovered=await handler({action:'reconcile'},{admin:true});assert.equal(recovered.checked,1);assert.equal(recovered.paid,1);assert.equal(recovered.deferred,0);saved=await db.get("SELECT * FROM orders WHERE id='order'");assert.equal(saved.payment_status,'Paid');assert.equal(saved.status,'Pending');assert.equal(saved.requires_manual_review,1,'A banned account cannot be auto-confirmed');assert.equal(captures,1);
console.log('PASS: scheduled reconciliation is admin-only and recovers captured funds without another charge or bypassing a customer ban.');
