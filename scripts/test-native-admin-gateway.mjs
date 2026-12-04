import {runtimeFixture} from './fixtures/native-runtime-env.mjs';
import assert from 'node:assert/strict';
import gateway from '../cloudflare/prime-admin-gateway/src/index.mjs';
import { DatabaseSync } from 'node:sqlite';

const originalFetch = globalThis.fetch;
const fixture=await runtimeFixture();
const calls = [];
const requestTimes = [];
let orderStatus = 'Pending', orderUpdatedAt='2026-11-23';
let throttledReads = 0;
let throttleWrites = false;
let throttlePosQuote = false;
let tomtomFailure = false;
let roadCalls = 0;
globalThis.fetch = async (url, options = {}) => {
  assert.notEqual(options.redirect, 'error', 'Workers support manual/follow redirects only');
  if (String(url).endsWith('/session')) return Response.json({ authenticated: true, identity: { id: '1085949511', role: 'admin' } });
  if (String(url).startsWith('https://api.tomtom.com/')) {
    const target = new URL(url);
    assert.equal(target.searchParams.get('key'), 'test-private-routing-key');
    assert.equal(target.searchParams.has('radius'), false, 'Address search must not be clipped to Metro Manila');
    if (tomtomFailure) return Response.json({}, {status:403});
    if(target.pathname.includes('/routing/')){roadCalls++;return Response.json({routes:[{summary:{lengthInMeters:6000,travelTimeInSeconds:600,trafficDelayInSeconds:0}}]});}
    return Response.json({results:[{position:{lat:16.413,lon:120.597},poi:{name:'Session Road'},address:{freeformAddress:'Session Road, Baguio',municipality:'Baguio',country:'Philippines'}}]});
  }
  assert.ok(!String(url).includes('/manage/'),'Interactive module requests must never use management APIs');
  if (String(url).startsWith('https://app8830494959.tgcloud.ai/api/')) {
    assert.equal(options.headers.Authorization,'TMA '+btoa(fixture.initData));
    requestTimes.push(Date.now());
    const request=JSON.parse(options.body);
    const signed=request.action==='nativeRuntime'?JSON.parse(request.payload):null;
    const endpoint=String(url).split('/').at(-1);
    const name=signed?.name || endpoint;
    const body={module:'endpoints/'+({__nativeReadBatch:'nativeReadBatch',__nativeRoutingConfig:'nativeRoutingConfig',getPosBootstrap:'nativePosBootstrap'}[name]||name),args:signed?.input || request,ctx:{initData:{user:{id:1085949511}},nativeRoute:signed?.nativeRoute}};
    calls.push(body);
    const result = value=>Response.json({ok:true,result:value});
    if(body.module==='endpoints/nativeReadBatch') return result(body.args.calls.map(call=>({data:call.name==='manageOrders'?{orders:[{id:'order-1',status:orderStatus,updatedAt:orderUpdatedAt}]}:{tickets:[]}})));
    if (body.module === 'endpoints/geoapifyAddress') { if(tomtomFailure)return Response.json({ok:false,description:'Address provider failed'},{status:502});return result({results:[{name:'Session Road',lat:16.413,lon:120.597,provider:'PRIME Places'}]}); }
    if (body.module === 'endpoints/nativeRoutingConfig') return result({apiKey:'test-private-routing-key',warehouses:[{id:'origin',name:'Warehouse',latitude:16.4,longitude:120.59,isActive:true,isDefault:true}],couriers:[{id:'banded',name:'Courier',isActive:true,baseFare:10,timeBasedFeePerMinute:2,pricingBands:[{fromKm:0,toKm:5,ratePerKm:20},{fromKm:5,toKm:null,ratePerKm:15}]}]});
    if (throttlePosQuote && body.module === 'endpoints/createPosOrder' && body.args.action === 'quote') { throttlePosQuote = false; return Response.json({ ok: false, description: 'Too many requests: retry after 0' }, { status: 429 }); }
    if ((body.module === 'endpoints/manageOrders' && body.args.action === 'get' && throttledReads-- > 0) || (throttleWrites && body.module === 'endpoints/sendPosInvoice')) return Response.json({ ok: false, description: 'Too many requests: retry after 0' }, { status: 429 });
    if (body.module === 'endpoints/manageOrders') return result({orders:[{id:'order-1',status:orderStatus,updatedAt:orderUpdatedAt}]});
    if (body.module === 'endpoints/manageSupportTickets') return result({tickets:[]});
    return result({success:true,invoice:{reference:'source-reference'}});
  }
  throw new Error('Unexpected request');
};
const env = fixture.env;
async function rpc(body, authorized = true) {
  return gateway.fetch(new Request('https://gateway.test/v1/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorized ? { Authorization: 'Bearer verified-session' } : {}) }, body: JSON.stringify(body) }), env);
}
try {
  const batch = (calls,authorized=true)=>gateway.fetch(new Request('https://gateway.test/v1/rpc-batch',{method:'POST',headers:{'Content-Type':'application/json',...(authorized?{Authorization:'Bearer verified-session'}:{})},body:JSON.stringify({calls})}),env);
  const batchCalls=[{name:'manageOrders',input:{action:'list'}},{name:'manageSupportTickets',input:{action:'list'}}];
  assert.equal((await batch(batchCalls,false)).status,401);
  assert.equal((await batch([{name:'manageOrders',input:{action:'cancel'}}])).status,400);
  assert.equal((await batch([{name:'sendSecretaryBroadcast',input:{action:'list',message:'must not send'}}])).status,400);
  assert.equal((await batch([{name:'__nativeRoutingConfig',input:{action:'get'}}])).status,400);
  const beforeBatch=calls.length;
  const batchResponse=await batch(batchCalls);
  assert.equal(batchResponse.status,200);
  assert.equal((await batchResponse.json()).data.length,2);
  assert.equal(calls.length,beforeBatch+1,'Module fan-out uses one authoritative execution');
  assert.equal(calls.at(-1).module,'endpoints/nativeReadBatch');
  calls.length=0;
  assert.equal((await rpc({name:'health',input:{action:'setStoreStatus',acceptingOrders:false}},false)).status,401);
  for(const action of ['getStoreStatus','setStoreStatus']) {
    assert.equal((await rpc({name:'health',input:{action,acceptingOrders:false}})).status,200);
    assert.equal(calls.at(-1).module,'endpoints/health');
    assert.equal(calls.at(-1).args.action,action);
    assert.equal(calls.at(-1).args.acceptingOrders,false);
  }
  calls.length=0;
  assert.equal((await rpc({ name: 'sendPosInvoice', input: {} }, false)).status, 401);
  assert.equal((await rpc({ name: 'health', input: { action: 'configure' } })).status, 400);
  const response = await rpc({ name: 'sendPosInvoice', input: { action: 'prepare', ctx: { initData: { user: { id: 999 } } } }, sources: { evil: 'untrusted source' } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.invoice.reference, 'source-reference');
  assert.equal(calls[0].ctx.initData.user.id, 1085949511);
  assert.equal(calls[0].sources,undefined,'No source code may be uploaded by interactive requests');
  assert.equal((await rpc({ name: 'sendPosInvoice', input: {} }, true)).status, 200);
  const beforeReads = calls.length;
  const reads = await Promise.all(Array.from({ length: 5 }, () => rpc({ name: 'manageOrders', input: { action: 'list' } })));
  assert.ok(reads.every(result => result.status === 200));
  assert.equal(calls.length, beforeReads + 5, 'Separate requests must own their async work, not share in-flight promises');
  await rpc({ name: 'manageOrders', input: { action: 'list' } });
  assert.equal(calls.length, beforeReads + 5, 'Polling reads use a bounded completed-value cache');
  await rpc({ name: 'sendPosInvoice', input: { action: 'prepare' } });
  await rpc({ name: 'manageOrders', input: { action: 'list' } });
  assert.equal(calls.length, beforeReads + 7, 'Writes invalidate previously cached reads');
  throttledReads = 1;
  assert.equal((await rpc({ name: 'manageOrders', input: { action: 'get', orderId: 'rate-limited-order' } })).status, 200, 'A throttled read retries safely');
  throttleWrites = true;
  const beforeWrite = calls.length;
  assert.equal((await rpc({ name: 'sendPosInvoice', input: { action: 'send' } })).status, 502);
  assert.equal(calls.length, beforeWrite + 1, 'Payment/invoice writes must never be automatically replayed');
  throttleWrites = false;
  throttlePosQuote = true;
  const beforePos = calls.length;
  assert.equal((await rpc({ name: 'createPosOrder', input: { action: 'quote', mode: 'store', items: [] } })).status, 200, 'POS pricing quotes are retryable reads');
  assert.equal(calls.length, beforePos + 2);
  await rpc({ name: 'createPosOrder', input: { action: 'quote', mode: 'store', items: [] } });
  assert.equal(calls.length, beforePos + 2, 'Identical pricing quotes are briefly cached');
  await rpc({ name: 'manageOrders', input: { action: 'list' } });
  const beforeCustomerLookup = calls.length;
  await rpc({ name: 'manageCustomers', input: { action: 'posList' } });
  await rpc({ name: 'manageOrders', input: { action: 'list' } });
  assert.equal(calls.length, beforeCustomerLookup + 1, 'POS customer lookup must not invalidate order caches');
  const beforeMedia=calls.length;
  await rpc({name:'getMediaContent',input:{id:'asset-1',chunkIndex:0}});
  await rpc({name:'getMediaContent',input:{id:'asset-1',chunkIndex:0}});
  await rpc({name:'manageOrders',input:{action:'list'}});
  assert.equal(calls.length,beforeMedia+1,'Image reads must neither invalidate module caches nor repeat identical chunks');
  await rpc({ name: 'getPosBootstrap', input: {}, sources: { 'endpoints/nativePosBootstrap': 'untrusted source' } });
  assert.equal(calls.at(-1).module, 'endpoints/nativePosBootstrap');
  assert.equal(calls.at(-1).sources,undefined);
  assert.equal((await rpc({name:'geoapifyAddress',input:{action:'autocomplete',text:'Session Road'}},false)).status,401);
  assert.equal((await rpc({name:'__nativeRoutingConfig',input:{}})).status,400,'Routing credentials cannot be requested by RPC clients');
  const beforeAddress = calls.length;
  const addressResponse = await rpc({name:'geoapifyAddress',input:{action:'autocomplete',text:'Session Road'}});
  const addressBody = await addressResponse.json();
  assert.equal(addressResponse.status,200);
  assert.equal(addressBody.data.results[0].lat,16.413);
  assert.doesNotMatch(JSON.stringify(addressBody),/test-private-routing-key/);
  await rpc({name:'geoapifyAddress',input:{action:'autocomplete',text:'Session Road Baguio'}});
  assert.equal(calls.length,beforeAddress+2,'Warehouse autocomplete uses the same database-first endpoint as checkout');
  tomtomFailure=true;
  const failedAddress = await rpc({name:'geoapifyAddress',input:{action:'autocomplete',text:'Session Road'}});
  assert.equal(failedAddress.status,502,'Provider failures must not become a silent empty suggestion list');
  assert.match((await failedAddress.json()).error,/provider/);
  tomtomFailure=false;
  const beforeDelivery = calls.length;
  const delivery = await rpc({name:'createPosOrder',input:{action:'deliveryQuote',mode:'delivery',destination:{lat:16.413,lon:120.597}}});
  const deliveryBody = await delivery.json();
  assert.equal(deliveryBody.data.fee,145);
  assert.equal(calls.length,beforeDelivery+1,'First delivery preview loads the private routing configuration once');
  assert.equal(roadCalls,1);
  await rpc({name:'createPosOrder',input:{action:'quote',mode:'delivery',destination:{lat:16.413,lon:120.597},nativeRoute:{distanceKm:99999}}});
  assert.equal(calls.at(-1).ctx.nativeRoute.distanceKm,6,'Only the server-fetched road route may enter the trusted context');
  assert.equal(roadCalls,1,'Billing reuses the fresh road route instead of calling TomTom again');
  const database = fixture.database;
  database.exec('CREATE TABLE projection_notifications(id TEXT PRIMARY KEY,kind TEXT,entity_id TEXT,title TEXT,body TEXT,payload TEXT,created_at INTEGER);CREATE TABLE IF NOT EXISTS native_runtime_config(id TEXT PRIMARY KEY,value TEXT NOT NULL)');

  async function collect() { let promise; gateway.scheduled({}, env, { waitUntil(value) { promise = value; } }); await promise; }
  await collect();
  assert.equal(database.prepare('SELECT count(*) AS count FROM projection_notifications').get().count, 0);
  orderStatus = 'Confirmed';
  await collect(); await collect();
  assert.equal(database.prepare('SELECT count(*) AS count FROM projection_notifications').get().count, 1);

  for(let i=0;i<50;i++){orderUpdatedAt='maintenance-'+i;await collect();}
  assert.equal(database.prepare('SELECT count(*) AS count FROM projection_notifications').get().count,1,'Fifty maintenance updates must not produce fifty alerts');
  const beforeNotifications = calls.length;
  const notificationResponse = await gateway.fetch(new Request('https://gateway.test/v1/notifications', { headers: { Authorization: 'Bearer verified-session' } }), env);
  assert.equal(notificationResponse.status, 200);
  assert.equal((await notificationResponse.json()).data.length, 1);
  assert.equal(calls.length, beforeNotifications, 'Phone notification polling must read the outbox without querying TGCloud');
  const saved=database.prepare('SELECT title,body FROM projection_notifications').get();assert.match(saved.title,/order-1.*Confirmed/);assert.doesNotMatch(saved.body,/requires review/);
  for(let i=0;i<50;i++)database.prepare('INSERT INTO projection_notifications VALUES(?,?,?,?,?,?,?)').run('burst-'+String(i).padStart(2,'0'),'order','burst-order','Order burst · Pending','Pending · Paid. Open Orders.',JSON.stringify({alertPolicy:2}),Date.now()+i);
  database.prepare('INSERT INTO projection_notifications VALUES(?,?,?,?,?,?,?)').run('old-policy','order','legacy','Old','Requires review','{}',Date.now());
  const compact=await (await gateway.fetch(new Request('https://gateway.test/v1/notifications',{headers:{Authorization:'Bearer verified-session'}}),env)).json();
  assert.equal(compact.data.filter(row=>row.entityId==='burst-order').length,1,'One current notification per order');assert.ok(!compact.data.some(row=>row.id==='old-policy'),'Old generic notification backlog is suppressed');

  assert.ok(requestTimes.length>0,'Reads and writes use the deployed runtime without management pacing');
  database.close();
  console.log('PASS: native Admin authentication, operation allowlist, server-owned identity, trusted source execution and result contract.');
} finally { globalThis.fetch = originalFetch; }
