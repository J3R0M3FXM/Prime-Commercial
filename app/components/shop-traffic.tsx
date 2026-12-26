"use client";
import { useEffect, useRef, useState } from "react";
import { callServerless } from "@/lib/telegram-serverless-client";

const areas=["Metro Manila","Luzon","Visayas","Mindanao","Outside the Philippines"];
const key="prime-promo-area";
function area(){
  try { return localStorage.getItem(key)||""; } catch { return ""; }
}
export function trackShop(event:string,region=area()){
  if(region==="off")return;
  // A device time zone is only a broad market signal. Never submit coordinates or a raw time zone.
  if(!region){
    try {
      const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
      region=zone==="Asia/Manila"?"Philippines (Time Zone)":zone==="Asia/Singapore"?"Singapore (Time Zone)":zone==="Asia/Tokyo"?"Japan (Time Zone)":"";
    }catch{}
  }
  void callServerless("getTelegramSession",{action:"traffic",event,area:region},10000).catch(()=>{});
}
export function useShopTraffic(active:boolean,screen:string,product:string|undefined,checkout:boolean,query:string,category:string,cartCount:number){
  const state=useRef({active:false,screen:"",product:"",checkout:false,category:"All",cartCount:0});
  useEffect(()=>{
    if(!active)return;
    const prev=state.current;
    const screens:Record<string,string>={shop:"Shop Open",account:"Account",orders:"Order History",cart:"Cart Open",support:"Support",media:"Media"};
    if(prev.screen!==screen&&screens[screen])trackShop(screens[screen]);
    if(product && product!==prev.product)trackShop("Product View");
    if(checkout&&!prev.checkout)trackShop("Checkout Started");
    if(prev.active&&cartCount>prev.cartCount)trackShop("Add to Cart");
    if(category!=="All"&&category!==prev.category)trackShop("Category Filter");
    state.current={active:true,screen,product:product||"",checkout,category,cartCount};
  },[active,screen,product,checkout,category,cartCount]);
  useEffect(()=>{
    if(!active||!query.trim())return;
    const timer=setTimeout(()=>trackShop("Search"),700);
    return ()=>clearTimeout(timer);
  },[query,active]);
}
export function TrafficPreference(){
  const [value,setValue]=useState(area);
  return <details className="my-3 border-y py-2 text-xs text-slate-700">
    <summary className="cursor-pointer py-2">Promotion Area and Analytics</summary>
    <p>Staff can see your Telegram name, account ID, actions and visit times for up to 30 days. Language and area are reported separately as totals. We estimate country from your time zone when available. You can choose a broad area or disable these counts. No GPS location or search text is collected for these reports.</p>
    <label className="serverless-field mt-2">Promotion Area
      <select value={value} onChange={e=>{
        const next=e.target.value;
        setValue(next);
        try {localStorage.setItem(key,next);}catch{}
        if(areas.includes(next))trackShop("Area Selected",next);
      }}>
        <option value="">Use Time Zone Estimate</option>
        {areas.map(name=><option key={name}>{name}</option>)}
        <option value="off">Disable Shop Analytics on This Device</option>
      </select>
    </label>
  </details>
}
