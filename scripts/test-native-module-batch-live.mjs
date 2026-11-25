import assert from 'node:assert/strict';
import gateway from '../cloudflare/prime-admin-gateway/src/index.mjs';

const token=process.env.TGCLOUD_TOKEN;
if(!token)throw new Error('TGCLOUD_TOKEN required.');
const originalFetch=globalThis.fetch;
let executions=0;
globalThis.fetch=async(url,options)=>{
  if(String(url)==='https://auth.codespacelabs.online/session')return Response.json({authenticated:true,identity:{id:'1085949511',role:'admin'}});
  if(String(url).endsWith('/manage/run'))executions++;
  return originalFetch(url,options);
};
try {
  const calls=['manageOrders','manageSupportTickets','manageCouriers','manageWarehouses','managePaymentMethods','manageMediaAssets'].map(name=>({name,input:{action:'list'}}));
  const start=performance.now();
  const response=await gateway.fetch(new Request('https://local-validation.test/v1/rpc-batch',{method:'POST',headers:{Authorization:'Bearer local-validation-only','Content-Type':'application/json'},body:JSON.stringify({calls})}),{TGCLOUD_TOKEN:token,ADMIN_TELEGRAM_USER_IDS:'1085949511'});
  const body=await response.json();
  assert.equal(response.status,200,body.error);
  assert.equal(body.data.length,calls.length);
  body.data.forEach((result,index)=>assert.equal(result.error,undefined,`${calls[index].name}: ${result.error}`));
  assert.ok(body.data[0].data.orders);
  assert.ok(body.data[1].data.tickets);
  assert.ok(Array.isArray(body.data[2].data));
  console.log(JSON.stringify({passed:true,modules:calls.length,executions,elapsedMs:Math.round(performance.now()-start)}));
  console.log('Read-only live authoritative data; local authentication mocked. No customer data logged or modified.');
} finally {globalThis.fetch=originalFetch;}
