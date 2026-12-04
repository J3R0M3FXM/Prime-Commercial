import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handle,queryExpression} from '../cloudflare/prime-places/src/index.mjs';
const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('cloudflare/prime-places/migrations/0001_places.sql','utf8'));
sqlite.prepare('INSERT INTO datasets VALUES (?,?,?,?,?,?,?,?)').run('fixture','OSM','https://example.invalid','ODbL-1.0','2026-12-03','Luzon',4,1);
const add=sqlite.prepare('INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
for(const [id,name,kind,lat,region] of [['1','SM City Baguio','business',16.4,'CAR'],['2','SM City Manila','business',14.6,'Metro Manila'],['3','Manila Street','street',14.6,'Metro Manila'],['4','José Bakery','business',14.5,'CALABARZON']])add.run(id,'fixture',name,'Road','City','Province',region,lat,121,kind,'shop','','https://www.openstreetmap.org/node/'+id,'ODbL-1.0');
sqlite.exec("INSERT INTO places_fts(places_fts) VALUES ('rebuild')");
let queries=0;
const env={SEARCH_TOKEN:'private-fixture-token',PLACES_DB:{prepare(sql){let args=[];return {bind(...values){args=values;return this;},async all(){queries++;return {results:sqlite.prepare(sql).all(...args)};}};}},DATA_BUCKET:{async get(){return {body:'fixture-download'};}}};
const req=(query,auth=true)=>new Request('https://places.test'+query,{headers:auth?{Authorization:'Bearer '+env.SEARCH_TOKEN}:{}});
assert.equal((await handle(req('/search?q=SM+City',false),env)).status,401);assert.equal(queries,0);
assert.equal((await handle(req('/search?q=a'),env)).status,400);assert.equal(queries,0);
assert.equal(queryExpression('SM " OR 1=1; --'),'"sm"* AND "or"* AND "1"* AND "1"*');
let body=await (await handle(req('/search?q=SM+City&lat=16.4&lon=121&kind=business'),env)).json();assert.equal(body.results[0].name,'SM City Baguio');assert.equal(body.results.length,2);assert.equal(body.results[0].provider,'PRIME Places');assert.equal(body.results[0].license,'ODbL-1.0');assert.ok(!JSON.stringify(body).includes(env.SEARCH_TOKEN));
body=await(await handle(req('/search?q=Manila&kind=business'),env)).json();assert.equal(body.results.length,1);assert.equal(body.results[0].result_type,'Business');
body=await(await handle(req('/search?q=Manila'),env)).json();assert.equal(body.results.length,2);
body=await(await handle(req('/search?q=Jose'),env)).json();assert.equal(body.results[0].name,'José Bakery');
body=await(await handle(req('/search?q=NoMatchingPlace'),env)).json();assert.deepEqual(body.results,[]);
add.run('5','fixture','Manila Street','Road','City','Province','Metro Manila',14.601,121,'street','road','','https://www.openstreetmap.org/way/5','ODbL-1.0');
sqlite.exec("INSERT INTO places_fts(places_fts) VALUES ('rebuild')");
body=await(await handle(req('/search?q=Manila'),env)).json();assert.equal(body.results.length,2,'Repeated road segments collapse without removing business results');
assert.equal((await handle(req('/health',false),env)).status,401);assert.equal((await handle(req('/unknown'),env)).status,404);
const download=await handle(req('/data/luzon.jsonl.gz',false),env);assert.equal(download.status,200);assert.match(download.headers.get('Link'),/odbl/);
// Test the real TGCloud handler's identity gate, server-only secret and provider fallback.
let authorized=true,configured=true,localStatus=200,localResults=[{provider:'PRIME Places',formatted:'Fixture, Luzon',lat:14.6,lon:121}];let localCalls=0,remoteCalls=0;
class EndpointError extends Error {constructor(message,options){super(message);this.code=options?.code;}}
const db={select(){let table,predicate;return {from(t){table=t;return this;},where(p){predicate=p;return this;},async get(){if(table==='customers')return authorized?{id:'customer'}:null;return {value:predicate[1]==='prime_places_config'?(configured?{enabled:true,apiKey:'local-secret'}:null):predicate[1]==='tomtom_api_key'?{apiKey:'remote-key'}:null};}};}};
let databaseRows=[];
const fetch=async(url,options)=>{if(url.includes('supabase.co/rest/v1/rpc/search_luzon_places'))return {ok:true,json:async()=>databaseRows};if(url.startsWith('https://prime-places.')){localCalls++;assert.equal(options.headers.Authorization,'Bearer local-secret');assert.ok(!url.includes('secret'));return {ok:localStatus===200,json:async()=>({results:localResults})};}remoteCalls++;return {ok:true,json:async()=>({results:[{position:{lat:14.6,lon:121},address:{freeformAddress:'Fallback'}}]})};};
const source=readFileSync('tgcloud/endpoints/geoapifyAddress.js','utf8').replace(/^import .*;\n/gm,'').replace('export default async function','async function handler');
const handler=new Function('db','EndpointError','fetch','eq','customers','systemSettings','isAdminUser',source+'\nreturn handler;')(db,EndpointError,fetch,(...args)=>args,'customers',{key:'key'},async()=>false);
const ctx={initData:{user:{id:123}}};const input={action:'autocomplete',text:'Fixture'};
authorized=false;await assert.rejects(()=>handler(input,ctx),e=>e.code==='AUTH_REQUIRED');assert.equal(localCalls,0);
authorized=true;body=await handler(input,ctx);assert.equal(body.results[0].provider,'PRIME Places');assert.equal(remoteCalls,0);assert.ok(!JSON.stringify(body).includes('local-secret'));
body=await handler({...input,action:'businessAutocomplete'},ctx);assert.equal(body.results[0].provider,'PRIME Places');assert.equal(remoteCalls,0);
localStatus=503;body=await handler(input,ctx);assert.equal(body.results[0].formatted,'Fallback');
localStatus=200;localResults=[{provider:'PRIME Places',formatted:'Outside Luzon',lat:6,lon:125}];body=await handler(input,ctx);assert.equal(body.results[0].formatted,'Fallback');
databaseRows=[{id:'osm:1',name:'Own Place',formatted:'Own Place, Luzon',latitude:14.6,longitude:121,kind:'business'}];body=await handler(input,ctx);assert.equal(body.results[0].source,'Supabase Luzon Database');assert.equal(body.results[0].lat,14.6);databaseRows=[{id:'manual:1',name:'Unpinned Business',formatted:'Unpinned Business, Luzon',latitude:null,longitude:null,kind:'business'}];body=await handler({...input,action:'businessAutocomplete'},ctx);assert.equal(body.results[0].lat,null,'Unverified locations must never become zero coordinates');assert.equal(body.results[0].provider,'PRIME Places');databaseRows=[];
configured=false;const count=localCalls;await handler(input,ctx);assert.equal(localCalls,count);
console.log('PASS: private Luzon FTS search, business filter, accent/prefix matching, geographic ranking, safe query binding, identity gate, private credentials, fallback, attribution and open dataset access.');
const {execFileSync}=await import('node:child_process');
execFileSync('python',['-c',`
import importlib.util
s=importlib.util.spec_from_file_location('places_import','cloudflare/prime-places/import-osm.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
g={'type':'Polygon','coordinates':[[[120,14],[121,14],[121,15],[120,15],[120,14]],[[120.4,14.4],[120.6,14.4],[120.6,14.6],[120.4,14.6],[120.4,14.4]]]}
r=m.Region('test',g)
assert r.contains(120.2,14.2)
assert not r.contains(120.5,14.5)
assert not r.contains(125,12)
assert m.normalize('José SM—City')=='jose sm city'
assert m.classify({'name':'Bakery','shop':'bakery'})=='business'
assert m.classify({'name':'Bakery','shop':'bakery','disused':'yes'}) is None
assert len(m.REGIONS)==8
`],{stdio:'pipe'});
console.log('PASS: Luzon region inventory, polygon holes, normalization and disused-place exclusion.');
