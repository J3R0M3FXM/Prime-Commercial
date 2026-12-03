import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import gateway from '../cloudflare/prime-admin-gateway/src/index.mjs';
import {runtimeFixture} from './fixtures/native-runtime-env.mjs';
const original=globalThis.fetch;const {env,database}=await runtimeFixture();let mode='denied',executions=0;
globalThis.fetch=async url=>{
 if(String(url).endsWith('/session')){
  if(mode==='denied')return Response.json({authenticated:false},{status:401});
  if(mode==='blocked')return new Response('<html>Blocked</html>',{status:403});
  if(mode==='down')throw new Error('Failed to fetch');
  if(mode==='invalid')return Response.json({unexpected:true});
  return Response.json({authenticated:true,identity:{id:'1085949511',role:'admin'}});
 }
 executions++;return Response.json({ok:true,result:{success:true}});
};
try{
 const rpc=()=>gateway.fetch(new Request('https://fixture.test/v1/rpc',{method:'POST',headers:{Authorization:'Bearer fixture-session','Content-Type':'application/json'},body:JSON.stringify({name:'manageCustomers',input:{action:'addCompensation',amount:100,reason:'Fixture'}})}),env);
 let response=await rpc();assert.equal(response.status,401);assert.equal((await response.json()).code,'NATIVE_AUTH_REQUIRED');
 for(mode of ['blocked','down','invalid']){response=await rpc();assert.equal(response.status,503,mode);assert.equal((await response.json()).code,'NATIVE_AUTH_UNAVAILABLE');}
 assert.equal(executions,0,'Denied/unavailable login must never invoke the credit handler');
 mode='valid';response=await rpc();assert.equal(response.status,200);assert.equal(executions,1,'Restored sign-in permits exactly one requested write');
 for(const file of ['lib/asset-library.ts','lib/r2-media-client.ts','app/components/admin/sms-bridge-panel.tsx']){
  const source=readFileSync(file,'utf8');assert.match(source,/response.status===401 && Capacitor.isNativePlatform\(\)/);assert.match(source,/prime-native-auth-required/);
 }
 console.log('PASS: expired/rejected login is distinct from provider downtime; denied requests cannot issue credits; restored login dispatches once; Assets, Media and SMS Admin gateways share sign-in recovery.');
}finally{globalThis.fetch=original;database.close();}
