import gateway from './gateway.mjs';

const isolate = Math.random().toString(36).slice(2);
globalThis.fetch = async (target, options = {}) => {
  const url = String(target);
  await new Promise(resolve => setTimeout(resolve, 80));
  if (url.endsWith('/session')) return Response.json({authenticated:true,identity:{id:'1085949511',role:'admin'}});
  if (url.includes('/manage/')) throw new Error('Interactive management API request blocked');
  if (url.includes('/api/')) {
    const raw=JSON.parse(options.body);
    const signed=raw.action==='nativeRuntime'?JSON.parse(raw.payload):null;
    const args=signed?.input || raw;
    const name=signed?.name || new URL(url).pathname.split('/').pop();
    if (args.forceFailure) return Response.json({ok:false,description:'Fixture upstream failure'},{status:503});
    const result = name==='__nativeReadBatch' ? args.calls.map(call=>({data:call.name==='manageSupportTickets'?{tickets:[]}:{orders:[]}})) : name==='__nativeRoutingConfig' ? {apiKey:'fixture-private-key',warehouses:[{id:'origin',latitude:16.4,longitude:120.59,isDefault:true,isActive:true}],couriers:[{id:'rider',baseFare:10,exceedingKmFee:5,isActive:true}]} : name==='getPosBootstrap' ? {products:[],customers:[],couriers:[],tenders:[],charges:[],invoices:[],errors:[]} : name==='manageSupportTickets' ? {tickets:[]} : {orders:[],totalAmount:100};
    return Response.json({ok:true,result});
  }
  if (url.startsWith('https://api.tomtom.com/routing/')) return Response.json({routes:[{summary:{lengthInMeters:6000,travelTimeInSeconds:600,trafficDelayInSeconds:0}}]});
  if (url.startsWith('https://api.tomtom.com/')) return Response.json({results:[{position:{lat:16.4,lon:120.6},address:{freeformAddress:'Fixture Address'}}]});
  throw new Error('Fixture blocked unexpected outbound request');
};

export default {
  async fetch(request, env) {
    if (request.headers.get('x-audit-key') !== env.AUDIT_KEY) return new Response('Forbidden',{status:403});
    const secret='isolated-cloud-runtime-fixture-secret';
    const userId='1085949511';
    const key=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret)),'AES-GCM',false,['encrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(userId)},key,new TextEncoder().encode('isolated-fixture-init-data'));
    const credential={user_id:userId,encrypted_credential:JSON.stringify({iv:Array.from(iv),data:Array.from(new Uint8Array(data))}),expires_at:Date.now()+600000};
    const database = {prepare(sql){return {bind(){return this;},async first(){return sql.includes('native_runtime_credentials')?credential:null;},async run(){return {};},async all(){return {results:sql.includes('native_runtime_credentials')?[credential]:[]};}};}};
    const fixtureEnv = {NATIVE_RUNTIME_SECRET:secret,ADMIN_TELEGRAM_USER_IDS:userId,ADMIN_DB:database};
    let response;
    if (new URL(request.url).pathname === '/audit/abandon') {
      const pending = gateway.fetch(new Request(new URL('/v1/rpc',request.url),{method:'POST',headers:request.headers,body:JSON.stringify({name:'createPosOrder',input:{action:'quote',marker:'abandoned-request'}})}),fixtureEnv);
      pending.catch(()=>undefined);
      await new Promise(resolve=>setTimeout(resolve,100));
      response = Response.json({abandoned:true});
    } else if (new URL(request.url).pathname === '/audit/scheduled') {
      const tasks = [];
      gateway.scheduled({},fixtureEnv,{waitUntil(value){tasks.push(value);}});
      await Promise.all(tasks);
      response = Response.json({ok:true});
    } else response = await gateway.fetch(request,fixtureEnv);
    const output = new Response(response.body,response);
    output.headers.set('x-audit-isolate',isolate);
    return output;
  },
};
