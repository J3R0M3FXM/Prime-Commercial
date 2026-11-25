import assert from 'node:assert/strict';
import gateway from '../cloudflare/prime-admin-gateway/src/index.mjs';
import {calculateDeliveryFee} from '../tgcloud/lib/delivery-fee.js';

const cfToken=process.env.CLOUDFLARE_API_TOKEN,tgToken=process.env.TGCLOUD_TOKEN;
if(!cfToken||!tgToken)throw new Error('Cloudflare and TGCloud tokens are required for live read-only validation.');
const originalFetch=globalThis.fetch;
let executions=0;
globalThis.fetch=async(url,options)=>{
  if(String(url)==='https://auth.codespacelabs.online/session')return Response.json({authenticated:true,identity:{id:'1085949511',role:'admin'}});
  if(String(url).endsWith('/manage/run'))executions++;
  return originalFetch(url,options);
};
const database={prepare(sql){let params=[];return {bind(...values){params=values;return this;},async first(){return (await query(sql,params))[0];},async run(){await query(sql,params);return {};}};}};
async function query(sql,params){
  const response=await originalFetch('https://api.cloudflare.com/client/v4/accounts/d05650641a3e7b523f9dce2638ecea18/d1/database/f66d5793-3c53-4645-9965-f80c8bc832fb/query',{method:'POST',headers:{Authorization:`Bearer ${cfToken}`,'Content-Type':'application/json'},body:JSON.stringify({sql,params})});
  const body=await response.json();if(!response.ok||!body.success)throw new Error('Private configuration cache query failed.');return body.result[0].results;
}
const env={TGCLOUD_TOKEN:tgToken,ADMIN_TELEGRAM_USER_IDS:'1085949511',ADMIN_DB:database};
const timings={};
async function rpc(label,name,input){const start=performance.now();const response=await gateway.fetch(new Request('https://local-validation.test/v1/rpc',{method:'POST',headers:{Authorization:'Bearer local-validation-only','Content-Type':'application/json'},body:JSON.stringify({name,input})}),env);const body=await response.json();timings[label]=Math.round(performance.now()-start);if(!response.ok)throw new Error(String(body.error||'Live read failed'));return body.data;}
try{
 const address=await rpc('firstAddressMs','geoapifyAddress',{action:'autocomplete',text:'Session Road Baguio'});
 assert.ok(address.results.length);
 await rpc('secondAddressMs','geoapifyAddress',{action:'autocomplete',text:'SM City Baguio'});
 const destination={lat:address.results[0].lat,lon:address.results[0].lon};
 const delivery=await rpc('deliveryFeeMs','createPosOrder',{action:'deliveryQuote',mode:'delivery',destination});
 assert.equal(executions,0,'Address suggestions and fee calculation must not wait for TGCloud management execution');
 const data=await rpc('bootstrapMs','getPosBootstrap',{});
 const variants=row=>row.bundleConfig?.variants||[];
 const product=data.products.find(row=>variants(row).length?variants(row).some(option=>Number(option.stock)>0):Number(row.stock)>0);
 assert.ok(product);const variant=variants(product).find(row=>Number(row.stock)>0);
 const customer=data.customers.find(row=>!row.isBanned&&/caloi/i.test(String(row.tgUsername||row.tgName||'')))||data.customers.find(row=>!row.isBanned);
 const bill=await rpc('linkedCustomerBillMs','createPosOrder',{action:'quote',mode:'delivery',destination,courierId:delivery.courier.id,customerId:customer?.id||'',deliveryPaymentMethod:'upon_checkout',deliveryFee:99999,items:[{productId:product.id,variantId:variant?.id||'default',quantity:1}],chargeIds:[],manualCharges:[],discountMode:'none',storeCreditsUsed:0});
 assert.equal(bill.delivery.routeTransport,'admin-gateway','Authoritative pricing must accept only the gateway route context and avoid repeated SDK routing');
 assert.equal(bill.delivery.warehouse.id,delivery.warehouse.id);
 const courier=data.couriers.find(row=>row.id===delivery.courier.id);
 assert.equal(bill.deliveryFee,calculateDeliveryFee(courier,bill.delivery.distanceKm,bill.delivery.routeTimeMinutes));
 assert.notEqual(bill.deliveryFee,99999);
 console.log('PASS: live TomTom, private durable configuration, warehouse route, saved-band fee and linked-customer authoritative bill. Timings (ms):',JSON.stringify(timings));
 console.log('No sales, reservations or payment changes created. Local session verification mocked; provider, configuration and backend reads were live.');
}finally{globalThis.fetch=originalFetch;}
