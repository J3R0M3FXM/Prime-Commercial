import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let row;
class EndpointError extends Error { constructor(message, options) { super(message); this.code = options?.code; } }
const db = {
 select() { return { from(){return this;}, where(){return this;}, async get(){return row;} }; },
 insert() { return { values(value){this.row=value;return this;}, onConflictDoUpdate(){return this;}, async run(){row=this.row;} }; },
};
function load(path, deps, names) {
 const raw=readFileSync(path,'utf8');const source=(path.endsWith('/health.js')?raw.slice(raw.indexOf('export default async function')):raw).replace(/^import[\s\S]*?;\n/gm,'').replace('export default async function','async function handler').replaceAll('export ','');
 return new Function(...Object.keys(deps),source+'\nreturn {'+names.join(',')+'};')(...Object.values(deps));
}
const shared=load('tgcloud/lib/auth.js',{db,EndpointError,eq:()=>null,systemSettings:{}},['readStoreStatus','requireStoreOpen','STORE_STATUS_KEY']);
const health=load('tgcloud/endpoints/health.js',{db,EndpointError,systemSettings:{},...shared,requireAdmin:async ctx=>{if(!ctx?.admin)throw new EndpointError('Admin required',{code:'ADMIN_REQUIRED'});}},['handler']).handler;
const admin=(input,ctx)=>health({...input,action:input.action==='status'?'getStoreStatus':input.action==='set'?'setStoreStatus':input.action},ctx);
const publicStatus=()=>health({action:'getStoreStatus'});
assert.deepEqual(await publicStatus(),{acceptingOrders:true});
await shared.requireStoreOpen();
await assert.rejects(admin({action:'set',acceptingOrders:false},{}),{code:'ADMIN_REQUIRED'});
assert.equal(row,undefined,'Non-admin cannot modify status');
for(const acceptingOrders of ['false',0,null,undefined])await assert.rejects(admin({action:'set',acceptingOrders},{admin:true}),{code:'INVALID_INPUT'});
await admin({action:'set',acceptingOrders:false},{admin:true});
assert.deepEqual(await publicStatus(),{acceptingOrders:false});
assert.deepEqual(await admin({action:'status'},{admin:true}),{acceptingOrders:false});
await assert.rejects(shared.requireStoreOpen(),{code:'STORE_CLOSED'});
let writes=0;
const customerDb={select(){return {from(){return this;},where(){return this;},async get(){return {id:'customer',tgUserId:'111'};}};},async get(){return null;},async run(){writes++;throw Error('Unexpected write');}};
const deps={...shared,db:customerDb,EndpointError,eq:()=>null,customers:{},paymentMethods:{},orders:{},findCheckoutOperation:async()=>({ok:false})};
const order=load('tgcloud/endpoints/createOrder.js',deps,['handler']).handler;
const payment=load('tgcloud/endpoints/createPaymentSession.js',deps,['handler']).handler;
const ctx={initData:{user:{id:111}}};
await assert.rejects(payment({},ctx),{code:'STORE_CLOSED'});
await assert.rejects(order({operationKey:'closed-attempt-123456'},ctx),{code:'STORE_CLOSED'});
assert.equal(writes,0,'Closed store rejects payment sessions and new orders before writes');
await admin({action:'set',acceptingOrders:true},{admin:true});
await shared.requireStoreOpen();
assert.deepEqual(await publicStatus(),{acceptingOrders:true});
// Recovery of already completed orders remains available after a closure.
await admin({action:'set',acceptingOrders:false},{admin:true});
const existing=load('tgcloud/endpoints/createOrder.js',{...deps,orders:{},findCheckoutOperation:async()=>({ok:true,status:'complete',operationId:'order1',requestSnapshot:{},responseSnapshot:{orderId:'order1'}}),releaseCustomerCheckoutLock:async()=>{},notifyAdminOrderCreated:async()=>{}},['handler']).handler;
assert.deepEqual(await existing({resume:true,operationKey:'existing-order-123456'},ctx),{orderId:'order1'});
assert.doesNotMatch(readFileSync('tgcloud/endpoints/createPosOrder.js','utf8'),/requireStoreOpen|store-status/,'POS is intentionally unaffected');
console.log('PASS: admin authorization, strict booleans, persisted close/reopen, safe existing-store default, payment/order rejection before writes, completed-order recovery, POS exclusion.');
