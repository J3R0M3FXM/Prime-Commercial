import { useEffect, useState } from 'react';
import { CloudRain, ChevronDown } from 'lucide-react';

type Advisory = { id:string; title:string; event:string; level:string; location:string; scope:string; issuedAt:number; expiresAt:number; publisher:string };
type RoadReport = { id:string; kind:string; road:string; reportedAt:number|null; older:boolean };
export type DeliveryConditions = {
  weather:{status:string; checkedAt:number|null; alerts:Advisory[]; limited:boolean};
  roads:{status:string; checkedAt:number|null; scope:string; reports:RoadReport[]; limited:boolean};
};
const timestamp = (value:number|null) => value && Number.isFinite(value) ? new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'Time unavailable';
const localLevel = (a:Advisory) => a.event === 'FLOOD' ? 'Flood Advisory' : a.event === 'TROPICAL_CYCLONE' ? 'Tropical Cyclone Advisory' : a.event === 'RAINFALL' && ['yellow','orange','red'].includes(a.level) ? `${a.level[0].toUpperCase()+a.level.slice(1)} Rainfall Warning` : a.level === 'affecting' ? 'Weather Affecting This Area' : a.level === 'expecting' ? 'Weather Expected in This Area' : 'Weather Advisory';
// Customer copy describes the delivery impact; provider terminology stays in details.
const weatherSummary = (weather?:DeliveryConditions['weather']) => {
  if (!weather || !['available','stale'].includes(weather.status)) return 'Updates are currently unavailable.';
  const alerts = weather.alerts || [];
  if (!alerts.length) return weather.limited ? 'No weather alerts matched. Some areas could not be checked.' : 'No weather alerts found for the areas checked.';
  const primaryEvent = ['FLOOD','TROPICAL_CYCLONE','THUNDERSTORM','RAINFALL'].find(event => alerts.some(a => a.event === event));
  const relevant = alerts.filter(a => a.event === primaryEvent);
  const warehouse = relevant.some(a => a.scope === 'warehouse');
  const destination = relevant.some(a => a.scope === 'destination');
  const where = warehouse && destination ? 'our warehouse and your delivery address' : warehouse ? 'our warehouse' : 'your delivery address';
  const event = alerts.some(a => a.event === 'FLOOD') ? 'Flood alerts' : alerts.some(a => a.event === 'TROPICAL_CYCLONE') ? 'Storm alerts' : alerts.some(a => a.event === 'THUNDERSTORM') ? 'Thunderstorm alerts' : 'Rain alerts';
  return `${event} near ${where}.`;
};
const roadSummary = (roads?:DeliveryConditions['roads']) => {
  if (!roads || !['available','stale'].includes(roads.status)) return 'Updates are currently unavailable.';
  if (!roads.reports?.length) return roads.scope === 'route' ? 'No flood or closure reports near the planned route.' : 'No flood or closure reports in the surrounding area.';
  const flood = roads.reports.some(r => r.kind === 'flood');
  const closure = roads.reports.some(r => r.kind === 'closure');
  const what = flood && closure ? 'Flooding and road closures have been reported' : flood ? 'Flooding has been reported' : 'A road closure has been reported';
  return `${what} ${roads.scope === 'route' ? 'near the planned route' : 'in the surrounding area'}.`;
};
export default function DeliveryConditionsNotice({data,loading}:{data:DeliveryConditions|null;loading:boolean}) {
  const [now,setNow]=useState(Date.now);
  const activeAlerts=(data?.weather.alerts || []).filter(a=>a.scope==='destination' && Number.isFinite(a.issuedAt) && a.issuedAt<=now && Number.isFinite(a.expiresAt) && a.expiresAt>now);
  useEffect(()=>{setNow(Date.now());},[data]);
  useEffect(()=>{
    const expiry=Math.min(...(data?.weather.alerts || []).filter(a=>a.scope==='destination' && a.expiresAt>Date.now()).map(a=>a.expiresAt));
    if(!Number.isFinite(expiry))return;
    const timer=window.setTimeout(()=>setNow(Date.now()),Math.min(Math.max(1,expiry-Date.now()+1),2147483647));
    return ()=>window.clearTimeout(timer);
  },[data,now]);
  // Only current advisories matched to the searched destination open this panel.
  // Loading, provider errors, warehouse-only and road-only reports remain silent.
  if(loading || !data || !['available','stale'].includes(data.weather.status) || !activeAlerts.length)return null;
  const weather={...data.weather,alerts:activeAlerts}, roads=data.roads;
  const available=(value?:string)=>value==='available'||value==='stale';
  const hasHazards=!!(weather?.alerts?.length || roads?.reports?.length);
  const saved=weather?.status==='stale'||roads?.status==='stale';
  // Merge only identical bulletins; area-specific severity and validity stay distinct.
  const groups=new Map<string,{advisory:Advisory;areas:string[]}>();
  for(const advisory of weather?.alerts || []) {
    const key=JSON.stringify([advisory.event,advisory.title,advisory.level,advisory.issuedAt,advisory.expiresAt,advisory.publisher]);
    const area=`${advisory.scope==='warehouse'?'Warehouse':'Delivery'}: ${advisory.location}`;
    const group=groups.get(key);
    if(group){if(!group.areas.includes(area))group.areas.push(area);}else groups.set(key,{advisory,areas:[area]});
  }
  return <section aria-label="Active Weather Bulletin" className="prime-weather-bulletin">
    <header className="prime-weather-bulletin__header">
      <CloudRain aria-hidden="true" strokeWidth={2.5}/><h3>Active Weather Bulletin</h3>
      {!loading && weather?.checkedAt && <time dateTime={new Date(weather.checkedAt).toISOString()}>{new Date(weather.checkedAt).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit'})} PHT</time>}
    </header>
    {loading ? <p role="status" className="prime-weather-bulletin__loading">Checking weather and road reports…</p> : <>
      <dl className="prime-weather-bulletin__overview">
        <div><dt>Weather</dt><dd>{weatherSummary(weather)}</dd></div>
        <div><dt>Roads</dt><dd>{roadSummary(roads)}</dd></div>
      </dl>
      {hasHazards && <p className="prime-weather-bulletin__impact">Allow extra time for delivery.</p>}
      {saved && <p className="prime-weather-bulletin__saved">Saved update · current conditions may differ.</p>}
      <details className="prime-weather-bulletin__details">
        <summary>Bulletin Details<ChevronDown aria-hidden="true"/></summary>
        <div className="prime-weather-bulletin__reports">
          <h4>PAGASA / PANaHON</h4>
          {weather?.checkedAt && <p className="prime-weather-bulletin__meta">Checked {timestamp(weather.checkedAt)} PHT{weather.status==='stale'?' · Saved update':''}</p>}
          {!available(weather?.status) ? <p>Weather advisories unavailable.</p> : <>
            {!weather?.alerts?.length && <p>No matching advisory returned for the checked warehouse and delivery areas.</p>}
            {[...groups.entries()].map(([key,{advisory:a,areas}])=><article key={key}>
              <h4>{localLevel(a)}</h4><p>{a.title}</p><p>{areas.join(' · ')}</p>
              <p className="prime-weather-bulletin__meta">{a.publisher} · Issued {timestamp(a.issuedAt)} · Valid until {timestamp(a.expiresAt)} PHT</p>
            </article>)}
            {weather?.limited && <p className="prime-weather-bulletin__meta">Location coverage may be incomplete.</p>}
          </>}
          <h4>Waze Road Reports</h4>
          {roads?.checkedAt && <p className="prime-weather-bulletin__meta">Via OpenWebNinja · Checked {timestamp(roads.checkedAt)} PHT{roads.status==='stale'?' · Saved update':''}</p>}
          {!available(roads?.status) ? <p>Road flood and closure reports unavailable.</p> : <>
            <p className="prime-weather-bulletin__meta">{roads?.scope==='route'?'Reports within approximately 250 m of the proposed road route.':'Surrounding-area reports; route matching is unavailable.'}</p>
            {!roads?.reports?.length && <p>No matching flood or closure reports returned.</p>}
            {roads?.reports?.map(r=><article key={r.id}>
              <h4>{r.kind==='flood'?'Flood Report':'Road Closure'}</h4><p>{r.road}</p>
              <p className="prime-weather-bulletin__meta">Reported {timestamp(r.reportedAt)} PHT{r.older?' · Older report':''}</p>
            </article>)}
          </>}
          <p className="prime-weather-bulletin__meta">Reports do not confirm water depth or road passability.</p>
        </div>
      </details>
      <p className="prime-weather-bulletin__footnote">Reports do not confirm road safety. Your courier will confirm the route.</p>
    </>}
  </section>;
}
