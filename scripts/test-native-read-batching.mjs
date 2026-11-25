import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const source=fs.readFileSync('lib/telegram-serverless-client.ts','utf8');
const section=source.slice(source.indexOf('type NativeRead ='),source.indexOf('function visualPreviewResponse'));
const compiled=ts.transpileModule(section,{compilerOptions:{target:ts.ScriptTarget.ES2022}});
const requests=[];
let failName='';
const client=new Function('readNativeAdminSession','fetch','NATIVE_ADMIN_GATEWAY',`${compiled.outputText};return {callNativeAdminGateway};`)(async()=> 'verified-session',async(url,options)=>{
  const body=JSON.parse(options.body);
  requests.push({url:String(url),body});
  return Response.json({data:body.calls?body.calls.map(call=>call.name===failName?{error:'Provider unavailable',parameters:{code:'FIXTURE_PROVIDER_ERROR'},type:'ENDPOINT_ERROR'}:{data:{name:call.name}}):{saved:true}});
},'https://gateway.test');
const reads=Array.from({length:10},(_,index)=>client.callNativeAdminGateway(index%2?'manageOrders':'manageCouriers',{action:'list'}));
assert.equal((await Promise.all(reads)).length,10);
assert.equal(requests.length,1);
assert.equal(requests[0].body.calls.length,2,'Duplicate effect reads collapse inside the batch');
assert.ok(requests[0].url.endsWith('/v1/rpc-batch'));
await client.callNativeAdminGateway('manageOrders',{action:'cancel',orderId:'real-id'});
assert.ok(requests.at(-1).url.endsWith('/v1/rpc'),'Writes are not batched or retried');
failName='manageOrders';
const results=await Promise.allSettled([client.callNativeAdminGateway('manageOrders',{action:'get'}),client.callNativeAdminGateway('manageCouriers',{action:'list'})]);
assert.equal(results[0].status,'rejected');
assert.equal(results[0].reason.parameters.code,'FIXTURE_PROVIDER_ERROR','Native transport preserves endpoint error parameters');
assert.equal(results[0].reason.type,'ENDPOINT_ERROR');
assert.equal(results[1].status,'fulfilled','One module failure does not discard other results');
console.log('PASS: native read batching, duplicate suppression, independent errors and untouched write path.');
