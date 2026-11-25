import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const secret='backend-runtime-fixture-secret-'.repeat(2);let seen=[];
const source=readFileSync('tgcloud/endpoints/health.js','utf8');
const code=source.slice(source.indexOf('function nativeRead('),source.indexOf('export default async function'));
class EndpointError extends Error{constructor(message,parameters){super(message);this.parameters=parameters;}}
const handlers=Object.fromEntries(['manageOrders','manageProducts','getCatalog','manageWarehouses','manageCouriers','manageCustomers','managePaymentMethods','getPublicCharges','sendPosInvoice','createPosOrder'].map(name=>[name,async(input,ctx)=>{seen.push({name,input,ctx});return {name};}]));
const db={select(){return {from(){return {where(){return {async get(){return {value:'fixture-routing-key'};}};}};}};}};
const nativeRuntime=new Function('nativeHandlers','requireAdmin','setting','EndpointError','db','eq','systemSettings',code+';return nativeRuntime;')(handlers,async ctx=>{if(ctx?.initData?.user?.id!==123)throw new EndpointError('Admin access required',{code:'ADMIN_REQUIRED'});return ctx.initData.user;},async()=>secret,EndpointError,db,()=>null,{});
const ctx={initData:{user:{id:123}}};
async function signed(data){const payload=JSON.stringify({userId:'123',issuedAt:Date.now(),name:'__nativeReadBatch',input:{calls:[{name:'manageOrders',input:{action:'list'}}]},...data});const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const signature=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))).toString('hex');return {payload,signature};}
await assert.rejects(nativeRuntime(await signed(),{}),/Admin access/);
const valid=await signed();await assert.rejects(nativeRuntime({...valid,signature:'0'.repeat(64)},ctx),/signature/);
await assert.rejects(nativeRuntime(await signed({userId:'456'}),ctx),/another account/);
await assert.rejects(nativeRuntime(await signed({issuedAt:Date.now()-61000}),ctx),/expired/);
await assert.rejects(nativeRuntime(await signed({input:{calls:[{name:'manageOrders',input:{action:'delete'}}]}}),ctx),/Invalid read batch/);
assert.equal(seen.length,0,'Invalid signatures, identities and writes in batches cannot reach feature handlers');
const results=await nativeRuntime(valid,ctx);assert.deepEqual(results,[{data:{name:'manageOrders'}}]);assert.equal(seen[0].ctx,ctx,'Batches preserve actual verified Telegram context');
const route={distanceKm:3};await nativeRuntime(await signed({name:'createPosOrder',nativeRoute:route,input:{action:'quote'}}),ctx);assert.deepEqual(seen.at(-1).ctx.nativeRoute,route);assert.equal(seen.at(-1).ctx.initData,ctx.initData);
await assert.rejects(nativeRuntime(await signed({name:'manageCustomers',input:{action:'addCompensation'}}),ctx),/Unsupported native runtime action/,'Ordinary writes use their original deployed endpoints');
console.log('PASS: backend signed runtime rejects invalid authentication, signatures, age, identities and write batches; preserves verified context and trusted route for original handlers.');
