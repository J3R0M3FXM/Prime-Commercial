import {readFileSync} from 'node:fs';

const cfToken=process.env.CLOUDFLARE_API_TOKEN;
const tgToken=process.env.TGCLOUD_TOKEN;
if(!cfToken||!tgToken)throw new Error('Cloudflare and TGCloud deployment tokens are required.');
const base='https://cloud.telegram.org/app8830494959/manage';
async function tg(path,input) {
  for(let attempt=0;attempt<4;attempt++) {
    const response=await fetch(base+path,{method:input?'POST':'GET',headers:{Authorization:`Bearer ${tgToken}`,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined});
    const body=await response.json();
    if(response.status===429||/too many requests/i.test(body.description||'')) {const seconds=Number(body.description?.match(/retry after\s+(\d+)/i)?.[1]||5);await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));continue;}
    if(!response.ok||!body.ok)throw new Error('Authoritative routing configuration could not be read.');
    return body.result;
  }
  throw new Error('Authoritative routing configuration remains throttled.');
}
const sources=(await tg('/get')).canonical_modules;
const source=readFileSync('cloudflare/prime-admin-gateway/src/index.mjs','utf8').match(/const ROUTING_CONFIG_SOURCE = `([\s\S]*?)`;/)?.[1];
if(!source)throw new Error('Trusted routing configuration source is missing.');
const value=(await tg('/run',{module:'endpoints/nativeRoutingConfig',sources:{...sources,'endpoints/nativeRoutingConfig':source},args:{},ctx:{initData:{user:{id:1085949511}}}})).result;
if(!value?.apiKey||!Array.isArray(value.warehouses)||!Array.isArray(value.couriers))throw new Error('Authoritative routing configuration is incomplete.');
const snapshot={...value,expiresAt:Date.now()+900000,loadedAt:Date.now()};
async function query(sql,params=[]) {
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/d05650641a3e7b523f9dce2638ecea18/d1/database/f66d5793-3c53-4645-9965-f80c8bc832fb/query',{method:'POST',headers:{Authorization:`Bearer ${cfToken}`,'Content-Type':'application/json'},body:JSON.stringify({sql,params})});
  const body=await response.json();if(!response.ok||!body.success)throw new Error('Private routing cache update failed.');
}
await query(readFileSync('cloudflare/prime-admin-gateway/migrations/0002_runtime_config.sql','utf8'));
await query('INSERT OR REPLACE INTO native_runtime_config(id,value) VALUES(?,?)',['routing',JSON.stringify(snapshot)]);
console.log('Private routing cache primed from authoritative settings; warehouse and courier configurations retained. No secret returned to clients.');
