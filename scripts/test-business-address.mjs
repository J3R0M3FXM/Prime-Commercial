import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const sqlite=new DatabaseSync(':memory:');
let authorized=true,configured=true,geoapifyConfigured=true,providerStatus=200,providerCalls=0,geoapifyCalls=0,tomtomCalls=0;
class EndpointError extends Error {constructor(message,options){super(message);this.code=options?.code;}}
const db={
 select(){let table,predicate;return {from(t){table=t;return this;},where(p){predicate=p;return this;},async get(){if(table==='customers')return authorized?{id:'customer'}:null;if(predicate[1]==='prime_places_config')return {value:null};if(predicate[1]==='geoapify_api_key')return geoapifyConfigured?{value:{apiKey:'geoapify-test-key'}}:null;return {value:predicate[1]==='openwebninja_api_key'?(configured?{apiKey:'private-test-key'}:null):{apiKey:'tomtom-test-key'}};}};},
 async run(sql,p={}){const statement=sqlite.prepare(sql);const result=statement.run(p);return {rowsAffected:Number(result.changes)};},
 async get(sql,p={}){return sqlite.prepare(sql).get(p);},
};
const business={type:'place',country:'PH',main_text:'Test Company',description:'Test Company, Manila',secondary_text:'Manila',latitude:14.59,longitude:120.98,place_id:'place'};
let databaseRows=[];
const fetch=async(url,options)=>{if(url.includes('supabase.co/rest/v1/rpc/search_luzon_places'))return {ok:true,json:async()=>databaseRows};
 if(url.startsWith('https://api.geoapify.com/')){geoapifyCalls++;const u=new URL(url);assert.equal(u.searchParams.get('apiKey'),'geoapify-test-key');return {ok:true,json:async()=>({results:[{name:'Geo Company',formatted:'Geo Company, Manila',lat:14.59,lon:120.98,place_id:'geo-place'}]})};}
 if(url.startsWith('https://api.openwebninja.com/')){
  providerCalls++;const u=new URL(url);assert.equal(u.pathname,'/local-business-data/autocomplete');assert.equal(u.searchParams.get('region'),'ph');assert.equal(u.searchParams.get('coordinates'),'14.59,120.98');assert.equal(u.searchParams.has('apiKey'),false);assert.equal(options.headers['X-API-Key'],'private-test-key');
  return {ok:providerStatus===200,json:async()=>({data:[business,{...business,country:'US'},{...business,latitude:null},{...business,type:'query'}]})};
 }
 tomtomCalls++;return {ok:true,json:async()=>({results:[{position:{lat:14.5,lon:121},address:{freeformAddress:'Fallback Address'}}]})};
};
const source=readFileSync('tgcloud/endpoints/geoapifyAddress.js','utf8').replace(/^import .*;\n/gm,'').replace('export default async function','async function handler');
const handler=new Function('db','EndpointError','fetch','eq','customers','systemSettings','isAdminUser','AbortController','setTimeout','clearTimeout',source+'\nreturn handler;')(db,EndpointError,fetch,(...p)=>p,'customers',{key:'key',value:'value'},async()=>false,AbortController,setTimeout,clearTimeout);
const ctx={initData:{user:{id:123}}};const input={action:'businessAutocomplete',text:'Test Company',lat:14.59,lon:120.98};
authorized=false;await assert.rejects(()=>handler(input,ctx),e=>e.code==='AUTH_REQUIRED');assert.equal(providerCalls,0);
authorized=true;await assert.rejects(()=>handler({...input,text:'a'},ctx),e=>e.code==='INVALID_INPUT');
let r=await handler(input,ctx);assert.equal(r.results.length,1);assert.equal(r.results[0].name,'Geo Company');assert.equal(r.results[0].provider,'Geoapify');assert.equal(geoapifyCalls,1);assert.equal(providerCalls,0);
geoapifyConfigured=false;r=await handler({...input,text:'test company'},ctx);assert.equal(providerCalls,1,'OpenWebNinja remains the fallback');assert.equal(r.results[0].provider,'OpenWebNinja');
await handler({...input,text:'Another Company'},ctx);assert.equal(providerCalls,1,'Persisted identity throttle blocks a second provider call');assert.equal(tomtomCalls,1);
sqlite.exec('DELETE FROM business_address_lookup_cache');providerStatus=429;r=await handler(input,ctx);assert.equal(r.results[0].formatted,'Fallback Address');assert.equal(providerCalls,2);
sqlite.exec('DELETE FROM business_address_lookup_cache');configured=false;await handler(input,ctx);assert.equal(providerCalls,2,'Missing key preserves TomTom');
configured=true;await handler({...input,action:'autocomplete'},ctx);assert.equal(providerCalls,2,'Ordinary address searches never consume business credits');
console.log('PASS: authenticated business lookup, PH/coordinate filtering, server-only headers, persistent SQLite cache/throttle, quota and missing-key fallback, ordinary address preservation.');
