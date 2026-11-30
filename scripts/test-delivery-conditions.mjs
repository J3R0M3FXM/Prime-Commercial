import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const sqlite=new DatabaseSync(':memory:');let upstreamCalls=0,quotaCalls=0,weatherCalls=0,failWeather=false,failRoads=false;
const now=Date.now(),stamp=ms=>new Date(ms).toISOString(),localStamp=ms=>new Date(ms+8*3600000).toISOString().slice(0,19).replace('T',' ');
const ring=[[14.4,120.8],[14.8,120.8],[14.8,121.2],[14.4,121.2]];
const alert={event:'RAINFALL',identifier:'rain',headline:'Rain warning',issued_date:localStamp(now-60000),valid_date:localStamp(now+3600000),published_by:'PAGASA',max_severity:'red',provinces:[{municipality:'Manila',province:'Metro Manila',psgc_code:'1',type:'affecting',shape:JSON.stringify([ring])}]};
const weather={success:true,data:{alert_data:[{event:'NOTE',headline:'<script>bad()</script>'},alert,{...alert,identifier:'expired',valid_date:localStamp(now-1000)},{...alert,identifier:'projected',provinces:[{shape:'[[[774417,608010],[774500,608010],[774500,608100]]]'}]}]}};
const route=[[14.5,121],[14.6,121]];
const road={alert_id:'flood',type:'WEATHERHAZARD',subtype:'HAZARD_WEATHER_FLOOD',latitude:14.55,longitude:121.0001,street:'Test road',publish_datetime_utc:stamp(now-120000)};
const roads={data:[road,{...road,alert_id:'far',longitude:121.2},{...road,alert_id:'police',type:'POLICE',subtype:'NO_SUBTYPE'},{...road,alert_id:'closure',type:'ROAD_CLOSED',subtype:'NO_SUBTYPE',publish_datetime_utc:stamp(now-7200000).replace('Z','+00:00')}]};
const db={async run(sql,p={}){const r=sqlite.prepare(sql).run(p);return {rowsAffected:Number(r.changes)};},async get(sql,p={}){return sqlite.prepare(sql).get(p);},select(){return {from(){return this;},where(){return this;},async get(){return {value:{apiKey:'server-private-key'}};}};}};
const fetch=async(url,options)=>{
 if(url.startsWith('https://panahon.gov.ph/')){weatherCalls++;if(failWeather)throw Error('offline');assert.equal(options.headers.Accept,'application/json');return {ok:true,json:async()=>weather};}
 assert.equal(options.headers['X-API-Key'],'server-private-key');
 if(url.includes('/usage?')){quotaCalls++;return {ok:true,json:async()=>({data:{status:'active',quotas:[{remaining:2,reset_at:stamp(now+86400000)}]}})};}
 upstreamCalls++;if(failRoads)throw Error('upstream failure');assert.match(url,/max_alerts=200/);return {ok:true,json:async()=>roads};
};
const source=readFileSync('tgcloud/lib/delivery.js','utf8').replace(/^import[^\n]*\n/gm,'').replace(/export /g,'');
const api=new Function('db','fetch','eq','systemSettings',source+';return {matchPagasaAdvisories,advisoryPolygons,matchWazeReports,roadReportDistanceMeters,getDeliveryConditions,reserveWazeLookup};')(db,fetch,()=>null,{value:'value',key:'key'});
let result=api.matchPagasaAdvisories(weather,[{scope:'destination',lat:14.55,lon:121}],now);
assert.equal(result.alerts.length,1);assert.equal(result.alerts[0].level,'affecting','Do not promote an entire bulletin to its maximum severity');assert.equal(result.limited,true);assert.ok(!JSON.stringify(result).includes('bad()'));
assert.deepEqual(api.advisoryPolygons([ring.map(([lat,lon])=>[lon,lat])]),[[ring]],'Both WGS84 coordinate orders normalize');
assert.equal(api.advisoryPolygons([[[774417,608010],[774500,608010],[774500,608100]]]),null,'Unknown projected coordinates cannot be treated as latitude/longitude');
const hole=[[14.52,120.98],[14.58,120.98],[14.58,121.02],[14.52,121.02]];
assert.equal(api.matchPagasaAdvisories({success:true,data:{alert_data:[{...alert,provinces:[{type:'red',shape:[ring,hole]}]}]}},[{scope:'destination',lat:14.55,lon:121}],now).alerts.length,0,'Polygon holes do not match');
assert.equal(api.matchPagasaAdvisories({success:true,data:{alert_data:[{...alert,event:'FLOOD'}]}},[{scope:'destination',lat:14.55,lon:121}],now).alerts[0].event,'FLOOD','Flood bulletins use the same location and expiry checks');
assert.ok(api.roadReportDistanceMeters([14.55,121.0001],route)<20);
result=api.matchWazeReports(roads,route,now);assert.deepEqual(result.reports.map(r=>r.id),['flood','closure']);assert.equal(result.reports[1].reportedAt,now-7200000,'UTC offset timestamps remain valid');
assert.equal(api.matchWazeReports(roads,[],now).reports.length,3,'Without a road route, retain area scope, not a straight-line route claim');
const quote={warehouse:{lat:14.5,lon:121},_routePoints:route};
result=await api.getDeliveryConditions(quote,14.6,121);assert.equal(result.weather.status,'available');assert.equal(result.roads.status,'available');assert.equal(result.roads.scope,'route');assert.equal(result.roads.reports.length,2);assert.equal(upstreamCalls,1);assert.equal(quotaCalls,1);
assert.ok(!JSON.stringify(result).includes('server-private-key'));
await api.getDeliveryConditions(quote,14.6,121);assert.equal(upstreamCalls,1,'Area cache shares a provider call across customers');assert.equal(weatherCalls,1);
const key=sqlite.prepare("SELECT cache_key FROM delivery_conditions_cache WHERE cache_key LIKE 'waze-budget:%'").get().cache_key;
assert.equal(JSON.parse(sqlite.prepare('SELECT value_json FROM delivery_conditions_cache WHERE cache_key=?').get(key).value_json).remaining,1);
await Promise.allSettled([api.reserveWazeLookup('server-private-key'),api.reserveWazeLookup('server-private-key')]);
assert.equal(JSON.parse(sqlite.prepare('SELECT value_json FROM delivery_conditions_cache WHERE cache_key=?').get(key).value_json).remaining,0,'Atomic budget never goes below zero');
const area=await api.getDeliveryConditions({warehouse:{lat:14.7,lon:121.3}},14.8,121.3);assert.equal(area.roads.status,'unavailable');assert.equal(upstreamCalls,1,'Exhausted budget prevents a data request');assert.equal(area.roads.scope,'area');
sqlite.prepare("UPDATE delivery_conditions_cache SET expires_at=0,lease_until=0 WHERE cache_key='pagasa' OR cache_key LIKE 'waze:%'").run();failWeather=true;failRoads=true;
result=await api.getDeliveryConditions(quote,14.6,121);assert.equal(result.weather.status,'stale');assert.equal(result.roads.status,'stale','Previously saved reports are labelled stale during outage');assert.equal(result.roads.checkedAt>0,true);
// The conditions action requires the already customer-bound server quote before providers run.
let reads=0;class EndpointError extends Error{constructor(m,o){super(m);this.code=o.code;}}
const endpoint=readFileSync('tgcloud/endpoints/getDeliveryQuote.js','utf8').replace(/^import[^\n]*\n/gm,'').replace('export default async function','async function handler');
const pricingCalls=[];
const handler=new Function('EndpointError','readDeliveryQuote','getDeliveryConditions','quoteDelivery','saveDeliveryQuote',endpoint+';return handler;')(EndpointError,async(id,user,lat,lon)=>{reads++;if(id!=='bound'||user!=='123'||lat!==14.6||lon!==121)throw new EndpointError('Invalid quote',{code:'DELIVERY_QUOTE_EXPIRED'});return quote;},async()=>({ok:true}),async(...args)=>{pricingCalls.push(args);return {fee:20,couriers:[{id:'one',fee:20},{id:'two',fee:30}]};},async q=>q);
const input={action:'conditions',deliveryQuoteId:'bound',courierId:'rider',destinationLat:14.6,destinationLon:121};
await assert.rejects(()=>handler(input,{}),e=>e.code==='AUTH_REQUIRED');assert.equal(reads,0);
await assert.rejects(()=>handler(input,{initData:{user:{id:999}}}),e=>e.code==='DELIVERY_QUOTE_EXPIRED');
assert.deepEqual(await handler(input,{initData:{user:{id:123}}}),{ok:true});assert.deepEqual(await handler({destinationLat:14.6,destinationLon:121},{}),{fee:20,couriers:[{id:'one',fee:20},{id:'two',fee:30}]},'Ordinary pricing returns all options without preselecting a courier');assert.deepEqual(pricingCalls.at(-1),[14.6,121,'',null,true],'Route geometry is requested privately without requiring a courier');await handler({destinationLat:14.6,destinationLon:121,courierId:'two'},{});assert.equal(pricingCalls.at(-1)[2],'two');
sqlite.close();console.log('PASS: PAGASA local severity/expiry/geometry holes, safe projections, Waze route-vs-area matching, report timestamps, shared caches, atomic quota protection, outages and customer-bound quote authorization.');
