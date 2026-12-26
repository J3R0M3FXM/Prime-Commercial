"use client";
import {useState,useEffect} from "react";
import {callServerless} from "@/lib/telegram-serverless-client";

type Total={group:string;name:string;count:number};
type Report={interactions:number;lastSeen:number|null;totals:Total[]};
type Person={actor:string;name:string;username:string;memberId?:string;customerId?:string;sources:string;interactions:number;firstSeen:number;lastSeen:number};
type Activity={day:string;source:string;event:string;hits:number;firstSeen:number;lastSeen:number};
function time(epoch:number){
  return new Date(epoch*1000).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
}
function ActivityRows({actor,days,source,event,refresh}:{actor:string;days:number;source:string;event:string;refresh:number}){
  const [events,setEvents]=useState<Activity[]>(),[error,fail]=useState("");
  useEffect(()=>{
    let live=true;
    fail("");
    callServerless<{events:Activity[]}>("manageCustomers",{action:"visitorActivity",days,source,event,actor},25000)
      .then(data=>{if(live)setEvents(data.events);})
      .catch(()=>{if(live)fail("Activity could not be loaded. Refresh to retry.");});
    return ()=>{live=false};
  },[actor,days,source,event,refresh]);
  if(error)return <p role="alert">{error}</p>;
  if(!events)return <p>Loading activity…</p>;
  return <div className="max-h-64 overflow-auto">{events.map(row=>
    <div key={row.day+row.source+row.event} className="border-t py-2">
      <div className="flex justify-between"><strong>{row.source} · {row.event}</strong><span>×{row.hits}</span></div>
      <div className="text-slate-600">{time(row.firstSeen)}{row.lastSeen!==row.firstSeen?" – "+time(row.lastSeen):""}</div>
    </div>)}</div>;
}
export default function VisitorReport({refresh,open}:{refresh:number;open:(id:string)=>void}){
  const [days,period]=useState(7),[report,show]=useState<Report>(),[error,fail]=useState("");
  const [filter,choose]=useState("All"),[query,search]=useState(""),[offset,page]=useState(0);
  const [people,setPeople]=useState<{people:Person[];total:number}>(),[person,expand]=useState("");
  const [peopleError,warn]=useState(""),[tick,rerun]=useState(0);
  const [source,event=""]=filter==="All"?[""]:filter.split(" · ");
  function select(key:string){choose(key);page(0);expand("");search("");setPeople(undefined);}
  useEffect(()=>{
    const update=()=>{if(!document.hidden)rerun(n=>n+1);};
    const timer=setInterval(update,60000);
    document.addEventListener("visibilitychange",update);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",update);};
  },[]);
  useEffect(()=>{
    let live=true;
    callServerless<Report>("manageCustomers",{action:"traffic",days},25000)
      .then(next=>{if(live){show(next);fail("");}})
      .catch(()=>{if(live)fail("Traffic totals are unavailable. Refresh to retry.");});
    return ()=>{live=false;};
  },[refresh,days,tick]);
  useEffect(()=>{
    let live=true;
    const timer=setTimeout(()=>{
      callServerless<{people:Person[];total:number}>("manageCustomers",{action:"visitorActivity",days,source,event,query,offset},25000)
        .then(data=>{if(live){setPeople(data);warn("");}})
        .catch(()=>{if(live)warn("Could not load visitors. Refresh to retry.");});
    },query?250:0);
    return ()=>{live=false;clearTimeout(timer);};
  },[refresh,days,tick,source,event,query,offset]);
  const list=(group:string)=>report?.totals.filter(r=>r.group===group)||[];
  const sources=list("sources");
  const limit=offset+(people?.people.length||0);
  return <section className="mb-3 bg-white text-xs text-slate-800">
    <div className="flex items-center justify-between border-b">
      <h2 className="font-heading text-lg font-normal">Who Visited</h2>
      <select aria-label="Report Period" className="min-h-10" value={days} onChange={e=>{period(Number(e.target.value));select("All");show(undefined);}}>
        <option value="1">Today</option><option value="7">Last 7 Days</option><option value="30">Last 30 Days</option>
      </select>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="grid grid-cols-4 border-b">{["All","Shopfront","Bot","Secretary"].map(label=>
      <button key={label} aria-pressed={(source||"All")===label} className={"min-h-12 border-b-2 py-1 "+((source||"All")===label?"border-blue-700 text-blue-800":"border-transparent")} onClick={()=>select(label)}>
        {label}<strong className="block font-mono text-base">{!report?"…":label==="All"?report.interactions:sources.find(r=>r.name===label)?.count||0}</strong>
      </button>)}</div>
    <p className="py-1 text-slate-600">Interactions include repeat activity. Times are in Manila time.</p>
    <label className="serverless-field my-1">Activity
      <select value={filter} onChange={e=>select(e.target.value)}>
        <option value="All">All Sources</option>
        {["Shopfront","Bot","Secretary"].map(s=><option key={s} value={s}>{s}</option>)}
        {list("events").map(r=><option key={r.name} value={r.name}>{r.name} ({r.count})</option>)}
      </select>
    </label>
    <label className="serverless-field my-2">Identified Visitors {people&&"("+people.total+")"}
      <input type="search" value={query} placeholder="Name, username, Telegram ID or member ID" onChange={e=>{search(e.target.value);page(0);expand("");setPeople(undefined);}}/>
    </label>
    {peopleError?<p role="alert">{peopleError}</p>:!people?<p>Loading visitors…</p>:<>
      {!people.people.length&&<p className="border-y py-2">{query?"No matching visitors.":"No identified activity in this selection. Earlier anonymous counts have no names. See Recent App Sessions below."}</p>}
      {people.people.map(p=><div key={p.actor} className="border-t">
        <button className="flex min-h-12 w-full items-center gap-2 py-2 text-left" aria-expanded={person===p.actor} onClick={()=>expand(person===p.actor?"":p.actor)}>
          <span className="min-w-0 flex-1 break-words"><strong className="block text-sm">{p.name||p.username||"Telegram "+p.actor}</strong>
          {p.sources.split(",").join(", ")} · {time(p.lastSeen)}</span>
          <span>{p.interactions} {person===p.actor?"▴":"▾"}</span>
        </button>
        {person===p.actor&&<div className="bg-slate-50 px-2 py-2">
          <p>{p.username?"@"+p.username+" · ":""}Telegram ID {p.actor}</p>
          <p>{p.memberId?"Member "+p.memberId:"Visitor"} · First Seen in Period {time(p.firstSeen)}</p>
          <ActivityRows actor={p.actor} days={days} source={source} event={event} refresh={tick+refresh}/>
          {p.customerId&&<button className="serverless-action" onClick={()=>open(p.customerId!)}>View Customer and Orders</button>}
        </div>}
      </div>)}
      {(offset>0||limit<people.total)&&<div className="flex items-center justify-between">
        <button className="serverless-action" disabled={!offset} onClick={()=>page(offset-30)}>Previous</button>
        <span>{offset+1}–{limit} of {people.total}</span>
        <button className="serverless-action" disabled={limit>=people.total} onClick={()=>page(offset+30)}>Next</button>
      </div>}
    </>}
    <details className="border-y"><summary className="cursor-pointer py-3 font-bold">Traffic and Audience Totals</summary>
      {Object.entries({events:"Activity Breakdown",days:"Daily Traffic",areas:"Promotion Areas",languages:"Telegram Languages"}).map(([key,label])=>
        <details key={key} className="border-t"><summary className="cursor-pointer py-3">{label}</summary>
          {key==="areas"&&<p>Shop opens and area selections by selected area or estimated time zone. These counts are anonymous.</p>}
          {key==="languages"&&<p>Interface language codes, counted per interaction.</p>}
          {list(key).map(r=><div key={r.name} className="flex justify-between border-b py-2"><span>{r.name}</span><span>{r.count}</span></div>)}
        </details>)}
    </details>
  </section>
}
