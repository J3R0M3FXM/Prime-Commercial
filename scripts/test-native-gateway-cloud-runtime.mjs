import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('CLOUDFLARE_API_TOKEN is required for the isolated Workers runtime test.');
const sourceIndex = process.argv.indexOf('--source');
const sourcePath = sourceIndex >= 0 ? process.argv[sourceIndex+1] : 'cloudflare/prime-admin-gateway/src/index.mjs';
const expectFailure = process.argv.includes('--expect-failure');
const account = 'd05650641a3e7b523f9dce2638ecea18';
const script = 'prime-admin-lifecycle-' + Date.now().toString(36);
const auditKey = randomUUID();
const apiBase = `https://api.cloudflare.com/client/v4/accounts/${account}/workers`;
async function api(method,path,body) {
  const response = await fetch(apiBase+path,{method,headers:{Authorization:`Bearer ${token}`,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(`Isolated Worker API failed (${response.status}, ${result.errors?.[0]?.code || 'unknown'}).`);
  return result.result;
}
const isolates = new Set();
let deployed = false;
try {
  const subdomain = (await api('GET','/subdomain')).subdomain;
  const metadata = {main_module:'index.mjs',compatibility_date:'2026-11-22',compatibility_flags:['handle_cross_request_promise_resolution'],bindings:[{type:'plain_text',name:'AUDIT_KEY',text:auditKey}]};
  const form = new FormData();
  form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}),'metadata.json');
  form.append('index.mjs',new Blob([readFileSync('scripts/fixtures/native-gateway-runtime.mjs')],{type:'application/javascript+module'}),'index.mjs');
  form.append('gateway.mjs',new Blob([readFileSync(sourcePath)],{type:'application/javascript+module'}),'gateway.mjs');
  for (const name of ['runtime.mjs','scheduled-management.mjs']) form.append(name,new Blob([readFileSync('cloudflare/prime-admin-gateway/src/'+name)],{type:'application/javascript+module'}),name);
  form.append('delivery-fee.mjs',new Blob([readFileSync('tgcloud/lib/delivery-fee.js')],{type:'application/javascript+module'}),'delivery-fee.mjs');
  await api('PUT',`/scripts/${script}`,form);
  deployed = true;
  await api('POST',`/scripts/${script}/subdomain`,{enabled:true,previews_enabled:false});
  const base = `https://${script}.${subdomain}.workers.dev`;
  async function request(name,input={},options={}) {
    for (let attempt=0;attempt<6;attempt++) {
    const response = await fetch(base+(options.abandon?'/audit/abandon':options.scheduled?'/audit/scheduled':'/v1/rpc'),{method:'POST',headers:{'x-audit-key':auditKey,Authorization:'Bearer fixture-session','Content-Type':'application/json'},body:JSON.stringify({name,input}),signal:options.signal||AbortSignal.timeout(20000)});
    if (response.headers.get('x-audit-isolate')) isolates.add(response.headers.get('x-audit-isolate'));
    const text = await response.text();
    if (response.status===404 && text.startsWith('<!DOCTYPE html>') && attempt<5) {await new Promise(resolve=>setTimeout(resolve,1000));continue;}
    return {status:response.status,text};
    }
  }
  let ready;
  for (let attempt=0;attempt<12;attempt++) {
    ready = await request('getTelegramSession');
    if (ready.status===200) break;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  assert.equal(ready.status,200,'Isolated runtime must be reachable');
  const results = [];
  results.push(await request('manageOrders',{action:'get',id:'sequential-1'}));
  results.push(await request('getPosBootstrap'));
  results.push(await request('createPosOrder',{action:'quote',marker:'sequential-2'}));
  results.push(...await Promise.all(Array.from({length:6},(_,index)=>request('manageOrders',{action:'get',id:'parallel-'+index}))));
  results.push(...await Promise.all([request('geoapifyAddress',{action:'autocomplete',text:'Fixture Street'}),request('geoapifyAddress',{action:'autocomplete',text:'Fixture City'})]));
  results.push(await request('createPosOrder',{action:'deliveryQuote',mode:'delivery',destination:{lat:16.413,lon:120.597}}));
  results.push(await request('createPosOrder',{action:'quote',mode:'delivery',destination:{lat:16.413,lon:120.597}}));
  results.push(...await Promise.all([request('',{},{scheduled:true}),request('getPublicOrderQueue',{marker:'cron-overlap'})]));
  const failed = await request('manageOrders',{action:'get',forceFailure:true});
  assert.equal(failed.status,502,'Controlled upstream failure must be visible');
  results.push(await request('manageOrders',{action:'get',id:'after-upstream-failure'}));
  await request('',{},{abandon:true});
  results.push(await request('manageOrders',{action:'get',id:'after-abandoned-request'}));
  await request('createPosOrder',{action:'quote',marker:'cancelled'},{signal:AbortSignal.timeout(25)}).catch(()=>undefined);
  results.push(await request('getPosBootstrap',{marker:'after-client-disconnect'}));
  const failures = results.filter(result=>result.status!==200);
  if (expectFailure) {
    assert.ok(failures.some(result=>/promise|request.*ended|never settle/i.test(result.text)),'Baseline must reproduce the cross-request promise failure');
    console.log(`PASS: pre-fix failure reproduced in Cloudflare Workers (${failures.length} failing responses).`);
  } else {
    assert.deepEqual(failures.map(result=>({status:result.status,error:result.text.slice(0,250)})),[]);
    assert.ok(isolates.size>0);
    console.log(`PASS: ${results.length} Workers runtime responses, sequential and concurrent requests, cold routing config, scheduled overlap, failed upstream recovery and disconnected-client recovery; observed ${isolates.size} isolate(s).`);
  }
} finally {
  if (deployed) {await api('DELETE',`/scripts/${script}`);console.log('Isolated audit Worker deleted; no production database or credentials used by the fixture.');}
}
