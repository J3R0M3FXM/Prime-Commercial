"use client";
import {useState,useEffect} from "react";
import {callServerless} from "@/lib/telegram-serverless-client";
type Total={group:string;name:string;count:number};
type Report={interactions:number;lastSeen:number|null;totals:Total[]};
export default function VisitorReport({refresh}:{refresh:number}){
  const [days,period]=useState(7),[report,show]=useState<Report>(),[error,fail]=useState("");
  useEffect(()=>{
    let live=true;
    async function load(){
      if(document.hidden)return;
      try{
        const next=await callServerless<Report>("manageCustomers",{action:"traffic",days},25000);
        if(live){show(next);fail("");}
      }catch(e:any){if(live)fail(e.message||"Traffic data is unavailable.");}
    }
    show(undefined);fail("");void load();
    const timer=setInterval(load,60000);
    document.addEventListener("visibilitychange",load);
    return ()=>{live=false;clearInterval(timer);document.removeEventListener("visibilitychange",load);};
  },[refresh,days]);
  const list=(group:string)=>report?.totals.filter(r=>r.group===group)||[];
  const lines=(group:string)=>{
    const rows=list(group);
    if(group==="days")rows.sort((a,b)=>b.name.localeCompare(a.name));
    return rows.length?rows.map(r=><div key={r.name} className="flex justify-between gap-2 border-b py-2"><span>{r.name}</span><strong className="font-mono">{r.count.toLocaleString()}</strong></div>):<p className="py-2">No activity recorded.</p>;
  };
  return <section className="mb-3 bg-white px-2 py-1 text-xs text-slate-800">
    <div className="flex items-center justify-between border-b">
      <h2 className="font-heading text-lg font-normal">Traffic</h2>
      <select aria-label="Report Period" className="min-h-10" value={days} onChange={e=>period(Number(e.target.value))}>
        <option value="1">Today</option><option value="7">Last 7 Days</option><option value="30">Last 30 Days</option>
      </select>
    </div>
    {error&&<p role="alert">{error}</p>}
    {!report&&!error&&<p>Loading traffic…</p>}
    {report&&<>
      <p className="py-2"><strong className="font-mono text-xl">{report.interactions.toLocaleString()}</strong> {report.interactions===1?"Interaction":"Interactions"}</p>
      {lines("sources")}
      <p className="py-2 text-slate-600">Counts include repeat interactions. Philippine time. {report.lastSeen?"Latest activity "+new Date(report.lastSeen*1000).toLocaleString("en-PH",{timeZone:"Asia/Manila"}):""}</p>
      {Object.entries({events:"Activity Breakdown",days:"Daily Traffic",areas:"Promotion Areas",languages:"Telegram Languages"}).map(([key,label])=>
        <details key={key} className="border-t"><summary className="cursor-pointer py-3 font-bold">{label}</summary>
          {key==="areas"&&<p>Shop opens and area selections by selected area or estimated time zone. A time zone may differ from the current location.</p>}
          {key==="languages"&&<p>Interface language codes, counted per interaction.</p>}
          {lines(key)}
        </details>)}
    </>}
  </section>
}
