import { db } from 'sdk';

// Area and language totals do not contain account identifiers.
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
  try { await identifyActivity(source,event,user); } catch { console.warn("Visitor detail unavailable"); }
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

// The staff-only drill-down is separate from the anonymous area/language counters.
async function ensureActivity(){
  if(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='visitor_activity_v2'"))return;
  try{
    await db.run(`CREATE TABLE IF NOT EXISTS visitor_activity_v2(
      day TEXT NOT NULL, actor TEXT NOT NULL, source TEXT NOT NULL, event TEXT NOT NULL,
      display_name TEXT NOT NULL, handle TEXT NOT NULL, hits INTEGER NOT NULL,
      first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,
      PRIMARY KEY(day,actor,source,event))`);
  }catch(e){
    if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='visitor_activity_v2'"))throw e;
  }
}

async function identifyActivity(source,event,user){
  const id=String(user.id);
  if(!/^[1-9][0-9]{0,19}$/.test(id))return;
  await ensureActivity();
  const name=[user.first_name,user.last_name].filter(Boolean).join(' ').trim().slice(0,150);
  await db.run(`INSERT INTO visitor_activity_v2(day,actor,source,event,display_name,handle,hits,first_seen,last_seen)
    VALUES(date('now','+8 hours'),:actor,:source,:event,:name,:handle,1,unixepoch(),unixepoch())
    ON CONFLICT(day,actor,source,event) DO UPDATE SET hits=hits+1,last_seen=unixepoch(),
      display_name=excluded.display_name,handle=excluded.handle`,
    {':actor':id,':source':source,':event':event,':name':name,':handle':String(user.username||'').slice(0,64)});
  await db.run("DELETE FROM visitor_activity_v2 WHERE day<date('now','+8 hours','-29 days')");
}

export async function visitorActivity(input){
  await ensureActivity();
  const days=[1,7,30].includes(Number(input.days))?Number(input.days):7;
  const bind={':range':'-'+(days-1)+' days',':source':String(input.source||'').slice(0,20),
    ':event':String(input.event||'').slice(0,48)};
  const filter="day>=date('now','+8 hours',:range) AND (:source='' OR source=:source) AND (:event='' OR event=:event)";
  if(input.actor){
    const events=await db.all(`SELECT day,source,event,hits,first_seen AS firstSeen,last_seen AS lastSeen
      FROM visitor_activity_v2 WHERE ${filter} AND actor=:actor ORDER BY last_seen DESC,event`,
      {...bind,':actor':String(input.actor)});
    return {events};
  }
  const offset=Math.max(0,Math.trunc(Number(input.offset)||0));
  const people=await db.all(`WITH visits AS (
    SELECT actor,display_name,handle,sum(hits) AS interactions,min(first_seen) AS firstSeen,
      max(last_seen) AS lastSeen,group_concat(DISTINCT source) AS sources
    FROM visitor_activity_v2 WHERE ${filter} GROUP BY actor)
    SELECT v.actor,v.interactions,v.firstSeen,v.lastSeen,v.sources,c.id AS customerId,
      coalesce(nullif(v.display_name,''),c.tg_name,'') AS name,
      coalesce(nullif(v.handle,''),c.tg_username,'') AS username,
      c.prime_member_id AS memberId,count(*) OVER() AS total
    FROM visits v LEFT JOIN customers c ON c.tg_user_id=v.actor
    WHERE :query='' OR instr(lower(v.display_name||' '||v.handle||' '||v.actor||' '||coalesce(c.tg_name,'')||' '||coalesce(c.tg_username,'')||' '||coalesce(c.prime_member_id,'')),lower(:query))>0
    ORDER BY v.lastSeen DESC,v.actor LIMIT 30 OFFSET :offset`,
    {...bind,':query':String(input.query||'').trim().replace(/^@/,'').slice(0,100),':offset':offset});
  return {people,total:Number(people[0]?.total||0)};
}
