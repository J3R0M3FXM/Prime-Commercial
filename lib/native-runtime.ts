import { Browser } from '@capacitor/browser';
import { readNativeAdminSession } from './secure-admin-auth';
export const NATIVE_RUNTIME_GATEWAY = 'https://prime-admin-gateway.jerome-businessplatform.workers.dev';
export async function nativeRuntimeRequest(path: string, method = 'GET') {
  const session = await readNativeAdminSession();
  if (!session) {window.dispatchEvent(new CustomEvent('prime-native-auth-required'));throw Object.assign(new Error('Sign in as Admin again.'),{code:'NATIVE_AUTH_REQUIRED'});}
  const response = await fetch(NATIVE_RUNTIME_GATEWAY+path,{method,headers:{Authorization:`Bearer ${session}`},cache:'no-store',signal:AbortSignal.timeout(20000)});
  const body = await response.json();
  if (response.status===401) window.dispatchEvent(new CustomEvent('prime-native-auth-required'));
  if (!response.ok || body.authenticated === false) throw Object.assign(new Error(String(body.error || 'Admin authentication expired. Sign in again.')),{code:body.code || (response.status===401?'NATIVE_AUTH_REQUIRED':undefined)});
  return body;
}
export async function openNativeRuntimeConnection() {
  const result = await nativeRuntimeRequest('/v1/runtime/start','POST');
  if (typeof result.url !== 'string' || !result.url.startsWith('https://t.me/primenetworkphbot?startapp=native_')) throw new Error('The connection link was invalid.');
  await Browser.open({url:result.url});
}
