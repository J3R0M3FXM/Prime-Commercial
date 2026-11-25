"use client";
import { useEffect, useState, useRef, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { startNativeAdminLogin } from '@/lib/secure-admin-auth';
import { nativeRuntimeRequest, openNativeRuntimeConnection } from '@/lib/native-runtime';

export default function NativeRuntimeGate({children,onReady}:{children:ReactNode;onReady:(ready:boolean)=>void}) {
  const native = Capacitor.isNativePlatform();
  const [authRequired,setAuthRequired]=useState(false);
  const [ready,setReady] = useState(!native);
  const [opened,setOpened] = useState(!native);
  const [busy,setBusy] = useState(false);
  const [waiting,setWaiting] = useState(false);
  const [error,setError] = useState('');
  const [checked,setChecked] = useState(!native);
  const checking = useRef(false);
  const checkAgain=useRef(false);
  const check = async () => {
    if (checking.current) {checkAgain.current=true;return;}
    checking.current=true;
    try {
      const status = await nativeRuntimeRequest('/session');
      setAuthRequired(false);
      const connected = status.runtimeReady === true;
      setReady(connected); onReady(connected); setChecked(true);
      if (connected) {setOpened(true);setWaiting(false);setError('');}
    } catch(err:any) {setChecked(true);setError(err?.message || 'Could not check your connection.');}
    finally {checking.current=false;if(checkAgain.current){checkAgain.current=false;void check();}}
  };
  useEffect(() => {
    if (!native) return;
    let active = true;
    const verify = () => {if(active && document.visibilityState !== 'hidden') void check();};
    const expired = () => {setReady(false);onReady(false);setChecked(true);setError('Your Telegram connection expired. Reconnect, then retry your last action.');};
    const signInRequired=()=>{setAuthRequired(true);setReady(false);onReady(false);setChecked(true);setError('Sign in as Admin again, then retry your last action. Your draft is retained.');};
    void check();
    window.addEventListener('prime-native-auth-required',signInRequired);
    document.addEventListener('visibilitychange',verify);window.addEventListener('prime-native-runtime-required',expired);window.addEventListener('prime-native-runtime-check',verify);
    return () => {active=false;window.removeEventListener('prime-native-auth-required',signInRequired);document.removeEventListener('visibilitychange',verify);window.removeEventListener('prime-native-runtime-required',expired);window.removeEventListener('prime-native-runtime-check',verify);};
  },[native,onReady]);
  useEffect(() => {
    if (!waiting || ready) return;
    const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void check();},5000);
    return ()=>window.clearInterval(timer);
  },[waiting,ready]);
  const connect = async () => {
    setBusy(true);setError('');
    try {if(authRequired){await startNativeAdminLogin('https://auth.codespacelabs.online');await check();}else{await openNativeRuntimeConnection();setWaiting(true);}}
    catch(err:any){setError(err?.message || 'Could not open Telegram.');}
    finally {setBusy(false);}
  };
  return <>{opened && children}{native && !ready && <div role="dialog" aria-modal="true" aria-label="Connect Telegram runtime" className="fixed inset-0 z-[9500] mx-auto flex max-w-[430px] items-center bg-slate-950/95 p-4">
    <section className="w-full border border-slate-200 bg-white p-4 text-slate-900">
      <h1 className="font-heading text-xl font-normal">{authRequired?'Admin sign-in required':'Connect Admin through Telegram'}</h1>
      <p className="mt-3 text-sm">{authRequired?'Your Admin login is no longer accepted. Sign in with the same account to continue your current action.':'Approve this APK using the same Telegram Admin account. Then return here to use your Admin modules.'}</p>
      <p className="mt-2 text-xs font-mono text-gray-500">The connection can expire. When it does, reconnect here. Your current draft stays open.</p>
      <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={()=>void connect()} disabled={busy || !checked} className="min-h-11 bg-slate-900 p-2 text-sm text-white disabled:opacity-50">{busy?'Opening sign-in…':authRequired?'Sign in as Admin':'Connect through Telegram'}</button><button type="button" onClick={()=>void check()} className="min-h-11 border border-slate-300 p-2 text-sm">Check connection</button></div>
      <p role="status" className="mt-3 text-xs font-mono">{!checked?'Checking connection…':waiting?'Confirm in Telegram, then return to this APK.':''}</p>
      {error && <p role="alert" className="mt-2 text-xs font-mono text-rose-700">{error}</p>}
    </section>
  </div>}</>;
}
