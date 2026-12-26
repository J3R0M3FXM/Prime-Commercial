import { db } from 'sdk';

// Daily counters only. No names, Telegram IDs, IP addresses, text or coordinates.
const shopEvents = ['Shop Open','Product View','Option Selected','Add to Cart','Cart Open','Checkout Started','Search','Category Filter','Account','Order History','Support','Media','Area Selected'];
const areas=['Metro Manila','Luzon','Visayas','Mindanao','Outside the Philippines','Philippines (Time Zone)','Singapore (Time Zone)','Japan (Time Zone)'];
const table = `CREATE TABLE IF NOT EXISTS visitor_traffic_v1(
 day TEXT NOT NULL, source TEXT NOT NULL, event TEXT NOT NULL, language TEXT NOT NULL,
 area TEXT NOT NULL, hits INTEGER NOT NULL, last_seen INTEGER NOT NULL,
 PRIMARY KEY(day,source,event,language,area))`;
async function ensureTraffic(){
 if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='visitor_traffic_v1'")) {
   try { await db.run(table); }
   catch(e){if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='visitor_traffic_v1'"))throw e;}
 }
}
export async function recordTraffic(source,event,user,area=''){
 if(!user?.id||user.is_bot||source==='Shopfront'&&!shopEvents.includes(event))return false;
 const locale=String(user.language_code||'').toLowerCase().split(/[-_]/)[0];
 const language=/^[a-z]{2,3}$/.test(locale)?locale:'Unknown';
 const region=areas.includes(area)?area:'Unknown';
 try{
  await ensureTraffic();
  await db.run(`INSERT INTO visitor_traffic_v1(day,source,event,language,area,hits,last_seen)
   VALUES(date('now','+8 hours'),:source,:event,:lang,:area,1,unixepoch())
   ON CONFLICT(day,source,event,language,area) DO UPDATE SET hits=hits+1,last_seen=excluded.last_seen`,
   {':source':source,':event':event,':lang':language,':area':region});
  return true;
 }catch(e){console.warn('Traffic counter unavailable');return false;}
}
export async function trafficReport(period){
 const days=[1,7,30].includes(Number(period))?Number(period):7;
 await ensureTraffic();
 const rows=await db.all(`SELECT day,source,event,language,area,hits,last_seen AS lastSeen FROM visitor_traffic_v1
 WHERE day>=date('now','+8 hours',:range) ORDER BY day DESC,last_seen DESC`,{':range':'-'+(days-1)+' days'});
 const totals=new Map();
 for(const r of rows){
  for(const [group,name] of [['days',r.day],['sources',r.source],['events',r.source+' · '+r.event],['languages',r.language],...(r.event==='Shop Open'||r.event==='Area Selected'?[['areas',r.area]]:[])]){
   const key=group+'|'+name;
   const row=totals.get(key)||{group,name,count:0};
   row.count+=Number(r.hits);
   totals.set(key,row);
  }
 }
 return {days,interactions:rows.reduce((n,r)=>n+Number(r.hits),0),lastSeen:rows[0]?.lastSeen||null,
  totals:Array.from(totals.values()).sort((a,b)=>b.count-a.count)};
}
