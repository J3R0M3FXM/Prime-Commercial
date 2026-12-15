export function normalizePosRecipient(value:unknown):string {
  const text=String(value??'').trim();if(!text)return '';
  if(/^\d{1,20}$/.test(text)){
    const id=BigInt(text);if(id<=BigInt(0)||id>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Enter a valid positive Telegram user ID.');return id.toString();
  }
  const handle=text.replace(/^@/,'');if(!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(handle))throw Error('Enter a numeric Telegram user ID or a valid @handle.');return '@'+handle;
}
export async function resolvePosRecipient(value:string,customers:Array<Record<string,any>>):Promise<string>{
 const normalized=normalizePosRecipient(value);if(!normalized||/^\d+$/.test(normalized))return normalized;
 const existing=customers.find(c=>String(c.tgUsername||'').replace(/^@/,'').toLowerCase()===normalized.slice(1).toLowerCase());
 if(existing?.tgUserId)return normalizePosRecipient(existing.tgUserId);
 const bridge=(window as any).Telegram?.WebView;
 if(!(window as any).__ONEGRAM_EMBEDDED_UI__||!bridge?.postEvent||!bridge?.onEvent||!bridge?.offEvent)return normalized;
 return await new Promise<string>((resolve,reject)=>{
   const nonce=crypto.randomUUID();let timer:ReturnType<typeof setTimeout>;
   const done=(error?:Error,id?:string)=>{clearTimeout(timer);bridge.offEvent('onegram_user_resolved',receive);error?reject(error):resolve(id||normalized);};
   const receive=(...args:any[])=>{const data=args.length>1?args[1]:args[0];if(data?.nonce!==nonce)return;if(data.error){done(new Error(data.error));return;}try{const id=normalizePosRecipient(data.userId);if(!/^\d+$/.test(id))throw Error('Could not resolve this Telegram handle.');done(undefined,id);}catch(error){done(error as Error);}};
   bridge.onEvent('onegram_user_resolved',receive);timer=setTimeout(()=>done(new Error('Telegram handle lookup timed out. Retry or enter the numeric user ID.')),12000);
   bridge.postEvent('onegram_resolve_user',false,{nonce,username:normalized.slice(1)});
 });
}
