'use client';
import { useEffect, useRef, useState } from 'react';
import { callServerless } from '@/lib/telegram-serverless-client';

export default function PayPalCheckout({orderId,onPaid}:{orderId:string;onPaid?:(result:any)=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[approvalUrl,setApprovalUrl]=useState(''),[paid,setPaid]=useState(false);
  const running=useRef(false),started=useRef(false),completed=useRef(onPaid);
  completed.current=onPaid;
  const verify=async()=>{
    if(running.current||!started.current)return;
    running.current=true;
    try {const result=await callServerless<any>('createPaymentSession',{provider:'paypal',action:'verify',orderId},45_000);if(result.paid){started.current=false;setPaid(true);completed.current?.(result);}}
    catch(err:any){setError(err?.message||'Payment verification is unavailable. Retry before paying again.');}
    finally{running.current=false;}
  };
  useEffect(()=>{
    started.current=true;
    void verify();
    const focus=()=>{if(document.visibilityState==='visible')void verify();};
    document.addEventListener('visibilitychange',focus);window.addEventListener('focus',focus);
    const timer=setInterval(()=>{if(document.visibilityState==='visible')void verify();},15_000);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',focus);window.removeEventListener('focus',focus);};
  },[orderId]);
  const open=async()=>{
    if(busy)return;
    setBusy(true);setError('');
    try {
      const result=await callServerless<any>('createPaymentSession',{provider:'paypal',action:'create',orderId},45_000);
      setApprovalUrl(result.approvalUrl);
      const tg=(window as any).Telegram?.WebApp;
      if(tg?.openLink)tg.openLink(result.approvalUrl);else window.open(result.approvalUrl,'_blank','noopener,noreferrer');
    }catch(err:any){setError(err?.message||'PayPal could not open.');}
    finally{setBusy(false);}
  };
  if(paid)return <p className="font-mono text-xs text-emerald-700" role="status">PayPal payment verified.</p>;
  return <section className="space-y-2" aria-label="PayPal payment">
    <button type="button" disabled={busy} onClick={()=>void open()} className="min-h-11 w-full bg-[#ffc439] px-3 py-2 font-heading text-sm text-[#003087] disabled:opacity-50">{busy?'Opening PayPal…':'Pay with PayPal'}</button>
    {approvalUrl&&<div className="flex items-center justify-between gap-2 text-xs"><a href={approvalUrl} target="_blank" rel="noopener noreferrer" className="underline">Reopen PayPal</a><button type="button" onClick={()=>void verify()} className="min-h-11 px-2">Check Payment</button></div>}
    {error&&<p className="text-xs text-red-700" role="alert">{error}</p>}
  </section>;
}
