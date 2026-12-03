"use client";
import { useState } from 'react';
import { NATIVE_RUNTIME_GATEWAY } from '@/lib/native-runtime';
export default function NativeRuntimeLink({requestId}:{requestId:string}) {
  const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);const [error,setError]=useState('');
  const connect=async()=>{
    setBusy(true);setError('');
    try {
      const initData=(window as any).Telegram?.WebApp?.initData;
      if (!initData) throw new Error('Open this connection link inside Telegram.');
      const response=await fetch(NATIVE_RUNTIME_GATEWAY+'/v1/runtime/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:requestId,initData}),signal:AbortSignal.timeout(45000)});
      const body=await response.json();if(!response.ok || !body.connected)throw new Error(body.error || 'Connection failed.');setDone(true);
    }catch(err:any){setError(err?.message || 'Connection failed.');}finally{setBusy(false);}
  };
  return <main className="mx-auto flex min-h-screen max-w-[430px] items-center bg-slate-50 p-4 text-slate-900"><section className="w-full border border-slate-200 bg-white p-4">
    <h1 className="font-heading text-xl font-normal">{done?'Admin APK connected':'Connect your Admin APK'}</h1>
    <p className="mt-3 text-sm">{done?'Return to PRIME Admin and check the connection. Your modules will use this Telegram session.':'Approve access for the Admin APK you just opened. Use the same Telegram Admin account as the APK.'}</p>
    {done?<a className="mt-4 flex min-h-11 items-center justify-center bg-slate-900 p-2 text-sm text-white" href="prime://auth/runtime-connected">Return to Admin APK</a>:<button type="button" disabled={busy} onClick={()=>void connect()} className="mt-4 min-h-11 w-full bg-slate-900 p-2 text-sm text-white disabled:opacity-50">{busy?'Connecting…':'Connect this Admin APK'}</button>}
    {error&&<p role="alert" className="mt-3 text-xs font-mono text-rose-700">{error}</p>}
  </section></main>;
}
