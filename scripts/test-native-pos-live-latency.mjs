import assert from 'node:assert/strict';
import {calculateDeliveryFee} from '../tgcloud/lib/delivery-fee.js';

const session=process.env.NATIVE_ADMIN_SESSION;
if(!session)throw new Error('NATIVE_ADMIN_SESSION from the authenticated APK is required for live read-only validation.');
const base='https://prime-admin-gateway.jerome-businessplatform.workers.dev';
const timings={};
async function rpc(label,name,input){const start=performance.now();const response=await fetch(base+'/v1/rpc',{method:'POST',headers:{Authorization:`Bearer ${session}`,'Content-Type':'application/json'},body:JSON.stringify({name,input}),signal:AbortSignal.timeout(60000)});const body=await response.json();timings[label]=Math.round(performance.now()-start);if(!response.ok)throw new Error(String(body.error||'Live read failed'));return body.data;}

try{
 const address=await rpc('firstAddressMs','geoapifyAddress',{action:'autocomplete',text:'Session Road Baguio'});
 assert.ok(address.results.length);
 await rpc('secondAddressMs','geoapifyAddress',{action:'autocomplete',text:'SM City Baguio'});
 const destination={lat:address.results[0].lat,lon:address.results[0].lon};
 const delivery=await rpc('deliveryFeeMs','createPosOrder',{action:'deliveryQuote',mode:'delivery',destination});
 const data=await rpc('bootstrapMs','getPosBootstrap',{});
 const variants=row=>row.bundleConfig?.variants||[];
 const product=data.products.find(row=>variants(row).length?variants(row).some(option=>Number(option.stock)>0):Number(row.stock)>0);
 assert.ok(product);const variant=variants(product).find(row=>Number(row.stock)>0);
 const customer=data.customers.find(row=>!row.isBanned);
 const bill=await rpc('linkedCustomerBillMs','createPosOrder',{action:'quote',mode:'delivery',destination,courierId:delivery.courier.id,customerId:customer?.id||'',deliveryPaymentMethod:'upon_checkout',deliveryFee:99999,items:[{productId:product.id,variantId:variant?.id||'default',quantity:1}],chargeIds:[],manualCharges:[],discountMode:'none',storeCreditsUsed:0});
 assert.equal(bill.delivery.routeTransport,'admin-gateway','Authoritative pricing must accept only the gateway route context and avoid repeated SDK routing');
 assert.equal(bill.delivery.warehouse.id,delivery.warehouse.id);
 const courier=data.couriers.find(row=>row.id===delivery.courier.id);
 assert.equal(bill.deliveryFee,calculateDeliveryFee(courier,bill.delivery.distanceKm,bill.delivery.routeTimeMinutes));
 assert.notEqual(bill.deliveryFee,99999);
 console.log('PASS: live TomTom, private durable configuration, warehouse route, saved-band fee and linked-customer authoritative bill. Timings (ms):',JSON.stringify(timings));
 console.log('No sales, reservations or payment changes created. Production gateway and native authentication are live.');
}catch(error){throw error;}
