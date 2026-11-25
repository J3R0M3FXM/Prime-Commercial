import gateway from './gateway.mjs';

const isolate = Math.random().toString(36).slice(2);
globalThis.fetch = async (target, options = {}) => {
  const url = String(target);
  await new Promise(resolve => setTimeout(resolve, 80));
  if (url.endsWith('/session')) return Response.json({authenticated:true,identity:{id:'1085949511',role:'admin'}});
  if (url.endsWith('/manage/get')) return Response.json({ok:true,result:{canonical_modules:Object.fromEntries(['manageOrders','manageSupportTickets','getPublicOrderQueue','createPosOrder'].map(name=>['endpoints/'+name,'fixture source']))}});
  if (url.endsWith('/manage/run')) {
    const input = JSON.parse(options.body);
    if (input.args.forceFailure) return Response.json({ok:false,description:'Fixture upstream failure'},{status:503});
    const result = input.module.endsWith('/nativeReadBatch') ? input.args.calls.map(call=>({data:call.name==='manageSupportTickets'?{tickets:[]}:{orders:[]}})) : input.module.endsWith('/nativeRoutingConfig') ? {apiKey:'fixture-private-key',warehouses:[{id:'origin',latitude:16.4,longitude:120.59,isDefault:true,isActive:true}],couriers:[{id:'rider',baseFare:10,exceedingKmFee:5,isActive:true}]} : input.module.endsWith('/nativePosBootstrap') ? {products:[],customers:[],couriers:[],tenders:[],charges:[],invoices:[],errors:[]} : input.module.endsWith('/manageSupportTickets') ? {tickets:[]} : {orders:[],totalAmount:100};
    return Response.json({ok:true,result:{result}});
  }
  if (url.startsWith('https://api.tomtom.com/routing/')) return Response.json({routes:[{summary:{lengthInMeters:6000,travelTimeInSeconds:600,trafficDelayInSeconds:0}}]});
  if (url.startsWith('https://api.tomtom.com/')) return Response.json({results:[{position:{lat:16.4,lon:120.6},address:{freeformAddress:'Fixture Address'}}]});
  throw new Error('Fixture blocked unexpected outbound request');
};

export default {
  async fetch(request, env) {
    if (request.headers.get('x-audit-key') !== env.AUDIT_KEY) return new Response('Forbidden',{status:403});
    const database = {prepare(){return {bind(){return this;},async first(){return null;},async run(){return {};},async all(){return {results:[]};}};}};
    const fixtureEnv = {TGCLOUD_TOKEN:'app8830494959:fixture-token',ADMIN_TELEGRAM_USER_IDS:'1085949511',ADMIN_DB:database};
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
