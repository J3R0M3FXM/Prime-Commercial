import { CloudRain, TriangleAlert } from 'lucide-react';

type Advisory = { id:string; title:string; event:string; level:string; location:string; scope:string; issuedAt:number; expiresAt:number; publisher:string };
type RoadReport = { id:string; kind:string; road:string; reportedAt:number|null; older:boolean };
export type DeliveryConditions = {
  weather:{status:string; checkedAt:number|null; alerts:Advisory[]; limited:boolean};
  roads:{status:string; checkedAt:number|null; scope:string; reports:RoadReport[]; limited:boolean};
};
const timestamp = (value:number|null) => value && Number.isFinite(value) ? new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'Time unavailable';
const localLevel = (a:Advisory) => a.event === 'FLOOD' ? 'Flood advisory' : a.event === 'TROPICAL_CYCLONE' ? 'Tropical cyclone advisory' : a.event === 'RAINFALL' && ['yellow','orange','red'].includes(a.level) ? `${a.level.toUpperCase()} rainfall warning` : a.level === 'affecting' ? 'Weather affecting this area' : a.level === 'expecting' ? 'Weather expected in this area' : 'Weather advisory';
// Customer copy describes the delivery impact; provider terminology stays in details.
const weatherSummary = (weather?:DeliveryConditions['weather']) => {
  if (!weather || !['available','stale'].includes(weather.status)) return 'Weather updates are currently unavailable.';
  const alerts = weather.alerts || [];
  if (!alerts.length) return weather.limited ? 'No weather alerts matched. Some areas could not be checked.' : 'No weather alerts found for the areas checked.';
  const primaryEvent = ['FLOOD','TROPICAL_CYCLONE','THUNDERSTORM','RAINFALL'].find(event => alerts.some(a => a.event === event));
  const relevant = alerts.filter(a => a.event === primaryEvent);
  const warehouse = relevant.some(a => a.scope === 'warehouse');
  const destination = relevant.some(a => a.scope === 'destination');
  const where = warehouse && destination ? 'our warehouse and your delivery address' : warehouse ? 'our warehouse' : 'your delivery address';
  const event = alerts.some(a => a.event === 'FLOOD') ? 'Flood alerts' : alerts.some(a => a.event === 'TROPICAL_CYCLONE') ? 'Storm alerts' : alerts.some(a => a.event === 'THUNDERSTORM') ? 'Thunderstorm alerts' : 'Rain alerts';
  return `${event} near ${where}. Delivery may take longer.`;
};
const roadSummary = (roads?:DeliveryConditions['roads']) => {
  if (!roads || !['available','stale'].includes(roads.status)) return 'Road updates are currently unavailable.';
  if (!roads.reports?.length) return 'No flood or road closure reports found. This does not confirm roads are clear.';
  const flood = roads.reports.some(r => r.kind === 'flood');
  const closure = roads.reports.some(r => r.kind === 'closure');
  const what = flood && closure ? 'Flooding and road closures have been reported' : flood ? 'Flooding has been reported' : 'A road closure has been reported';
  return `${what} ${roads.scope === 'route' ? 'near the planned route' : 'in the surrounding area'}. Delivery may take longer.`;
};
export default function DeliveryConditionsNotice({data,loading}:{data:DeliveryConditions|null;loading:boolean}) {
  if (loading) return <p role="status" className="border-b border-slate-200 py-2 text-xs text-slate-500 font-mono">Checking weather advisories and road reports…</p>;
  const weather=data?.weather, roads=data?.roads;
  const available=(value?:string)=>value==='available'||value==='stale';
  return <section aria-label="Active Weather Bulletin" className="space-y-2 border-b border-slate-200 pb-2 text-xs font-mono text-slate-700">
    <div className="flex items-center gap-1.5"><CloudRain className="h-4 w-4 shrink-0 text-blue-700" strokeWidth={2.5}/><h3 className="font-heading font-normal text-slate-900">Active Weather Bulletin</h3></div>
    <p className="text-sm leading-snug text-slate-900">{weatherSummary(weather)}</p>
    <p className="leading-snug">{roadSummary(roads)}</p>
    {(weather?.status==='stale' || roads?.status==='stale') && <p className="text-amber-800">Some updates are older saved reports. Current conditions may differ.</p>}
    <p className="text-[11px] text-slate-500">Conditions can change. Your courier will confirm the route.</p>
    <details className="group">
      <summary className="cursor-pointer py-1 font-heading font-normal text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-700">View Weather and Road Details</summary>
      <div className="space-y-2 pt-1">
    <div>
      <p className="text-[10px] text-slate-500">PAGASA / PANaHON · {timestamp(weather?.checkedAt ?? null)} · Philippine time{weather?.status==='stale'?' · Last saved update':''}</p>
      {!available(weather?.status) ? <p>Weather advisories unavailable.</p> : <>
        {!weather?.alerts?.length && <p>No matching advisory returned for the checked warehouse and delivery areas.</p>}
        {weather?.alerts?.map(a=><div key={a.id} className="mt-1 border-l-2 border-amber-500 pl-2">
          <p className="text-slate-900">{localLevel(a)} · {a.scope==='warehouse'?'Warehouse area':'Delivery area'}</p>
          <p>{a.location} · {a.title}</p>
          <p className="text-[10px] text-slate-500">{a.publisher} · Issued {timestamp(a.issuedAt)} · Valid until {timestamp(a.expiresAt)}</p>
        </div>)}
        {weather?.limited && <p className="mt-1 text-[10px] text-slate-500">Location coverage may be incomplete.</p>}
      </>}
    </div>
    <div>
      <p className="text-[10px] text-slate-500">Waze reports via OpenWebNinja · {timestamp(roads?.checkedAt ?? null)} · Philippine time{roads?.status==='stale'?' · Last saved update':''}</p>
      {!available(roads?.status) ? <p>Road flood and closure reports unavailable.</p> : <>
        <p className="text-[10px] text-slate-500">{roads?.scope==='route'?'Reports within approximately 250 m of the proposed road route.':'Surrounding-area reports; route matching is unavailable.'}</p>
        {!roads?.reports?.length && <p>No matching flood or closure reports returned.</p>}
        {roads?.reports?.map(r=><div key={r.id} className="mt-1 flex items-start gap-1.5 border-l-2 border-amber-500 pl-2">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"/>
          <div><p className="text-slate-900">{r.kind==='flood'?'Flood reported':'Road closure reported'} {roads.scope==='route'?'near the proposed route':'in the surrounding area'}</p><p>{r.road}</p><p className="text-[10px] text-slate-500">Reported {timestamp(r.reportedAt)}{r.older?' · Older report':''}</p></div>
        </div>)}
      </>}
    </div>
    <p className="text-[10px] leading-tight text-slate-500">Reports may be delayed or incomplete. No report does not mean a road is clear. These notices do not confirm water depth or road passability. Delivery may be delayed; the courier must confirm the route.</p>
      </div>
    </details>
  </section>;
}
