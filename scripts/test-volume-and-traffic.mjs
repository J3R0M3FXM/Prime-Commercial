import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { volumePrice, validateVolume } from '../tgcloud/lib/volume-pricing.js';

const offer={scope:'product',kind:'percent',tiers:[{min:2,value:10},{min:5,value:20}]};
const bundle={volumePricing:offer,variants:[{id:'red',price:100,name:'Red'},{id:'blue',price:200,name:'Blue'}]};
validateVolume(bundle,[100,200]);
assert.equal(volumePrice(100,bundle,1),100);
assert.equal(volumePrice(100,bundle,2),90);
assert.equal(volumePrice(100,bundle,7),80);
assert.equal(volumePrice(99.99,bundle,2),89.99);
for(const kind of ['amount','unit']){
 const rule={volumePricing:{kind,scope:'option',tiers:[{min:2,value:15}]}};
 validateVolume(rule,[100]);
 assert.equal(volumePrice(100,rule,2),kind==='amount'?85:15);
 assert.equal(volumePrice(100,rule,1,8),100);
}
for(const tiers of [[{min:2,value:100}],[{min:1,value:15}],[{min:2,value:15},{min:2,value:25}],[{min:2,value:15},{min:4,value:10}]]){
 assert.throws(()=>validateVolume({volumePricing:{...offer,tiers}},[100]));
}
function load(path,fn,bindings){
 const source=readFileSync(path,'utf8').replace(/^import .*;$/gm,'').replace(/export async function/g,'async function');
 return new Function(...Object.keys(bindings),source+'\nreturn '+fn)(...Object.values(bindings));
}
const db={select(){return this},from(){return this},where(){return this},all(){return [{id:'p',bundleConfig:bundle,isActive:true}]}};
const canonical=load('tgcloud/lib/orders.js','canonicalizeOrderItems',{db,EndpointError:Error,products:{},inArray:()=>{},volumePrice});
const lines=[{productId:'p',variantId:'red',quantity:1,price:0},{productId:'p',variantId:'blue',quantity:1,price:1}];
assert.equal((await canonical(lines)).subtotal,270);
offer.scope='option';
assert.equal((await canonical(lines)).subtotal,300);
assert.equal((await canonical([...lines,lines[0]])).subtotal,380);
const sql=new DatabaseSync(':memory:');
const traffic=load('tgcloud/lib/visitor-traffic.js','{recordTraffic,trafficReport,visitorActivity}',{db:{
 get:(q,p)=>sql.prepare(q).get(p||{}),all:(q,p)=>sql.prepare(q).all(p||{}),run:(q,p)=>sql.prepare(q).run(p||{})
}});
const user={id:543210123,language_code:'en-US'};
for(const source of ['Bot','Secretary','Shopfront','Shopfront']){
 assert(await traffic.recordTraffic(source,source==='Shopfront'?'Shop Open':'Message',user,'Visayas'));
}
assert.equal(await traffic.recordTraffic('Shopfront','arbitrary text',user),false);
assert.equal(await traffic.recordTraffic('Secretary','Message',{...user,is_bot:true}),false);
const report=await traffic.trafficReport(7);
assert.equal(report.interactions,4);
assert.equal(report.totals.find(x=>x.name==='Visayas').count,2);
assert.equal(report.totals.find(x=>x.name==='en').count,4);
assert(!JSON.stringify(sql.prepare('SELECT * FROM visitor_traffic_v1').all()).includes(String(user.id)));
sql.exec("UPDATE visitor_traffic_v1 SET day='2000-01-01'");
assert.equal((await traffic.trafficReport(30)).interactions,0);
console.log('PASS quantity breaks, mixed options, price validation, checkout repricing and aggregated traffic');
sql.exec("CREATE TABLE customers(id TEXT,tg_user_id TEXT,tg_name TEXT,tg_username TEXT,prime_member_id TEXT); INSERT INTO customers VALUES('a','543210123','Customer','sample','P001')");
const visitors=await traffic.visitorActivity({days:7});
assert.equal(visitors.total,1);
assert.equal(visitors.people[0].interactions,4);
assert.equal(visitors.people[0].memberId,'P001');
assert.equal((await traffic.visitorActivity({query:'@sample'})).total,1);
assert.equal((await traffic.visitorActivity({query:'missing'})).total,0);
const person=await traffic.visitorActivity({source:'Shopfront',actor:user.id});
assert.equal(person.events.length,1);
assert.equal(person.events[0].hits,2);
assert.equal(person.events[0].event,'Shop Open');
await traffic.recordTraffic('Bot','Start',{id:123456789,first_name:'Test'});
assert.equal((await traffic.visitorActivity({source:'Bot'})).total,2);
assert.equal((await traffic.visitorActivity({event:'Start'})).people[0].name,'Test');
sql.exec("UPDATE visitor_activity_v2 SET day='2000-01-01'");
await traffic.recordTraffic('Secretary','Message',{id:123456789,first_name:'Test'});
assert.equal(sql.prepare("SELECT count(*) AS n FROM visitor_activity_v2").get().n,1);
console.log('PASS identified visitors, membership, search, sources, expandable events and cleanup');
