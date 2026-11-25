const RUNTIME = 'https://app8830494959.tgcloud.ai/api/health';
const encoder = new TextEncoder();
export class RuntimeConnectionError extends Error {
  constructor(message = 'Connect this Admin APK through Telegram to continue.') { super(message); this.code = 'NATIVE_RUNTIME_CONNECT_REQUIRED'; }
}
function secret(env) {
  if (typeof env.NATIVE_RUNTIME_SECRET !== 'string' || env.NATIVE_RUNTIME_SECRET.length < 32) throw new Error('Native runtime service is not configured.');
  return env.NATIVE_RUNTIME_SECRET;
}
async function encryptionKey(env) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(secret(env)));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt','decrypt']);
}
async function encrypt(env, userId, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(userId)},await encryptionKey(env),encoder.encode(value));
  return JSON.stringify({iv:Array.from(iv),data:Array.from(new Uint8Array(data))});
}
async function decrypt(env, userId, value) {
  const saved = JSON.parse(value);
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(saved.iv),additionalData:encoder.encode(userId)},await encryptionKey(env),new Uint8Array(saved.data)));
}
export async function runtimeStatus(env, identity) {
  const row = await env.ADMIN_DB.prepare('SELECT expires_at FROM native_runtime_credentials WHERE user_id=?').bind(identity.id).first();
  return { runtimeReady: Boolean(row && row.expires_at > Date.now()), runtimeExpiresAt: row?.expires_at || null, transport: 'telegram-runtime' };
}
export async function beginRuntimeLink(env, identity) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  await env.ADMIN_DB.prepare('DELETE FROM native_runtime_links WHERE expires_at<?').bind(Date.now()).run();
  await env.ADMIN_DB.prepare('INSERT INTO native_runtime_links(id,user_id,expires_at) VALUES(?,?,?)').bind(id,identity.id,Date.now()+600000).run();
  return { url:`https://t.me/primenetworkphbot?startapp=native_${id}`, expiresIn:600 };
}
async function platformCall(initData, body, endpoint = 'health') {
  const response = await fetch(RUNTIME.replace(/health$/,encodeURIComponent(endpoint)),{method:'POST',headers:{Authorization:`TMA ${btoa(initData)}`,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(45000)});
  const envelope = await response.json().catch(()=>null);
  if (!response.ok || !envelope?.ok) {
    const error = new Error(String(envelope?.description || `Telegram runtime request failed (${response.status}).`));
    error.status = response.status; error.type = envelope?.error_type; error.code = envelope?.parameters?.code || envelope?.error_type; error.parameters = envelope?.parameters;
    throw error;
  }
  return envelope.result;
}
export async function completeRuntimeLink(env, input) {
  const id = String(input?.id || ''); const initData = String(input?.initData || '');
  if (!/^[a-f0-9]{32}$/.test(id) || !initData || initData.length>16384) throw new Error('Invalid connection request.');
  const link = await env.ADMIN_DB.prepare('SELECT user_id,expires_at,completed FROM native_runtime_links WHERE id=?').bind(id).first();
  if (!link || link.expires_at < Date.now()) throw new Error('This connection request expired. Start again from the Admin APK.');
  // The platform, not a decoded client field, establishes identity and signed launch purpose.
  const verified = await platformCall(initData,{action:'nativeIdentity'});
  if (String(verified.userId) !== link.user_id || verified.startParam !== `native_${id}` || !Number.isFinite(verified.authDate) || Math.abs(Date.now()/1000-verified.authDate)>600)
    throw new Error('Open this connection using the same Telegram Admin account as the APK.');
  if (!String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').includes(link.user_id)) throw new Error('Admin access required.');
  if (link.completed) return {connected:true};
  const expires = (verified.authDate + 23*3600)*1000;
  const credential = await encrypt(env,link.user_id,initData);
  await env.ADMIN_DB.batch([
    env.ADMIN_DB.prepare('INSERT INTO native_runtime_credentials(user_id,encrypted_credential,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET encrypted_credential=excluded.encrypted_credential,expires_at=excluded.expires_at').bind(link.user_id,credential,expires),
    env.ADMIN_DB.prepare('UPDATE native_runtime_links SET completed=1 WHERE id=?').bind(id),
  ]);
  return {connected:true};
}
export async function executeRuntime(env, identity, name, input, nativeRoute = null, readOnly = false) {
  const row = await env.ADMIN_DB.prepare('SELECT encrypted_credential,expires_at FROM native_runtime_credentials WHERE user_id=?').bind(identity.id).first();
  if (!row || row.expires_at <= Date.now()) throw new RuntimeConnectionError();
  let initData;
  try { initData = await decrypt(env,identity.id,row.encrypted_credential); }
  catch { throw new RuntimeConnectionError('Reconnect this Admin APK through Telegram.'); }
  let body=input,endpoint=name;
  if (name.startsWith('__') || name === 'getPosBootstrap' || nativeRoute) {
    const payload=JSON.stringify({userId:identity.id,name,input,nativeRoute,issuedAt:Date.now()});
    const key=await crypto.subtle.importKey('raw',encoder.encode(secret(env)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(payload))),b=>b.toString(16).padStart(2,'0')).join('');
    body={action:'nativeRuntime',payload,signature};endpoint='health';
  }
  for (let attempt=0; ; attempt++) {
  try { return await platformCall(initData,body,endpoint); }
  catch(error) {
    if (readOnly && error.status===429 && attempt<2) {await new Promise(resolve=>setTimeout(resolve,250));continue;}
    if (error.status===401) {
      await env.ADMIN_DB.prepare('DELETE FROM native_runtime_credentials WHERE user_id=?').bind(identity.id).run();
      throw new RuntimeConnectionError('Your Telegram runtime connection expired. Reconnect, then retry your last action.');
    }
    throw error; // Never replay an uncertain write.
  }
  }
}
