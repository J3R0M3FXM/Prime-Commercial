import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
class EndpointError extends Error {constructor(message,options){super(message);this.code=options?.code;}}
const compile=(file,deps,names)=>new Function(...Object.keys(deps),readFileSync(file,'utf8').replace(/^import[^\n]*\n/gm,'').replace('export default async function','async function handler').replaceAll('export ','')+';return {'+names.join(',')+'};')(...Object.values(deps));
const {isCheckoutPaymentType:supportsReceiptCheckout}=compile('tgcloud/lib/auth.js',{db:{},EndpointError,eq(){},systemSettings:{}},['isCheckoutPaymentType']);
const {isCheckoutPaymentType}=compile('tgcloud/lib/checkout-payment-types.js',{supportsReceiptCheckout},['isCheckoutPaymentType']);
assert.equal(isCheckoutPaymentType('paypal'),true);
const database=new DatabaseSync(':memory:');database.exec('CREATE TABLE methods(id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
const put=row=>database.prepare('INSERT OR REPLACE INTO methods VALUES(?,?)').run(row.id,JSON.stringify(row));
const get=id=>{const row=database.prepare('SELECT payload FROM methods WHERE id=?').get(id);return row?JSON.parse(row.payload):undefined;};
let writes=0,race=false;
const matches=(row,p)=>p.kind==='and'?p.parts.every(v=>matches(row,v)):row[p.field]===p.value;
const eq=(field,value)=>({field,value}),and=(...parts)=>({kind:'and',parts});
const schema={id:'id',paymentType:'paymentType',isActive:'isActive',sortOrder:'sortOrder'};
const db={select(){let predicate;return {from(){return this;},where(p){predicate=p;return this;},orderBy(){return this;},async get(){return this.rows()[0];},async all(){return this.rows();},rows(){return database.prepare('SELECT payload FROM methods').all().map(r=>JSON.parse(r.payload)).filter(r=>!predicate||matches(r,predicate));}};},update(){let values,predicate;return {set(v){values=v;return this;},where(p){predicate=p;return this;},returning(){return this;},async run(){if(race){race=false;put({...get('qr'),paymentType:'api'});}const rows=database.prepare('SELECT payload FROM methods').all().map(r=>JSON.parse(r.payload)).filter(r=>matches(r,predicate));for(const row of rows){put({...row,...values});writes++;}return rows.map(row=>({...row,...values}));}};},insert(){let values;return {values(v){values=v;return this;},returning(){return this;},async run(){const row={id:'new',...values};put(row);writes++;return [row];}};}};
const deps={paypalConfig:async()=>({environment:'sandbox'}),db,EndpointError,eq,and,asc:x=>x,paymentMethods:schema,isCheckoutPaymentType,requireAdmin:async ctx=>{if(!ctx?.admin)throw new EndpointError('Admin required',{code:'ADMIN_REQUIRED'});}};
const manage=compile('tgcloud/endpoints/managePaymentMethods.js',deps,['handler']).handler;
put({id:'qr',paymentType:'qr_code',isActive:false,name:'QR'});put({id:'api',paymentType:'api',isActive:true,name:'Legacy',secretKey:'private-test-secret',publicKey:'saved-provider-key'});put({id:'crypto',paymentType:'crypto',isActive:true});put({id:'unknown',paymentType:'other',isActive:true});
await assert.rejects(manage({action:'update',id:'qr',isActive:true},{}),{code:'ADMIN_REQUIRED'});assert.equal(writes,0);
for(const paymentType of ['other','API',''])await assert.rejects(manage({action:'create',name:'Bad',paymentType,isActive:true},{admin:true}),e=>['INVALID_PAYMENT_TYPE','INVALID_INPUT'].includes(e.code));
for(const paymentType of ['api','crypto'])await assert.rejects(manage({action:'create',name:'Unsupported',paymentType,isActive:false},{admin:true}),{code:'PAYMENT_TYPE_UNAVAILABLE'});
for(const id of ['api','crypto','unknown'])await assert.rejects(manage({action:'update',id,isActive:true},{admin:true}),{code:'PAYMENT_TYPE_UNAVAILABLE'});
await manage({action:'update',id:'api',name:'Preserved',paymentLinkUrl:''},{admin:true});assert.equal(get('api').isActive,false);assert.equal(get('api').secretKey,'private-test-secret');assert.equal(get('api').publicKey,'saved-provider-key');
await manage({action:'update',id:'qr',isActive:true},{admin:true});assert.equal(get('qr').isActive,true);
race=true;await assert.rejects(manage({action:'update',id:'qr',isActive:true},{admin:true}),{code:'PAYMENT_METHOD_CHANGED'});assert.equal(get('qr').paymentType,'api');
const publicMethods=compile('tgcloud/endpoints/getPublicPaymentMethods.js',deps,['handler']).handler;assert.deepEqual(await publicMethods(),[],'Legacy active unsupported methods are never published');
put({id:'qr',paymentType:'qr_code',isActive:true});assert.deepEqual((await publicMethods()).map(m=>m.id),['qr']);
for(const paymentType of ['api','crypto','other',undefined]){
 const endpointDb={async get(){return {name:'exists'};},async run(){throw Error('Unexpected schema/payment write');},select(){let table;return {from(t){table=t;return this;},where(){return this;},async get(){return table==='customers'?{id:'customer'}:{id:'method',isActive:true,paymentType};}};}};
 const start=compile('tgcloud/endpoints/createPaymentSession.js',{...deps,db:endpointDb,customers:'customers',requireStoreOpen:async()=>{}},['handler']).handler;
 await assert.rejects(start({request:{},paymentMethodId:'method',operationKey:'x'.repeat(24)},{initData:{user:{id:123}}}),{code:'PAYMENT_METHOD_UNAVAILABLE'});
}
assert.equal(JSON.stringify(await manage({action:'list'},{admin:true})).includes('private-test-secret'),false);
put({id:'paypal-checkout',paymentType:'paypal',isActive:false});await assert.rejects(manage({action:'update',id:'paypal-checkout',isActive:true},{admin:true}),{code:'PAYPAL_CONFIGURATION_REQUIRED'});
database.close();console.log('PASS: real shared payment policy, SQLite mutations, unsupported/unknown activation and creation rejection, legacy secret preservation, type-change race, public filtering, session rejection and admin authorization.');
