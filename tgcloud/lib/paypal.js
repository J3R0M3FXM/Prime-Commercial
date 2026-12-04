import { db, EndpointError } from 'sdk';
import { fetch } from 'sdk/fetch';

export async function paypalConfig(optional=false) {
  const row = await db.get("SELECT value FROM system_settings WHERE key='paypal_checkout_config'");
  let config = row?.value;
  if (typeof config === 'string') { try { config=JSON.parse(config); } catch { config=null; } }
  if (!config?.clientId || !config?.secret || !['live','sandbox'].includes(config.environment)) {
    if(optional)return null;
    throw new EndpointError('PayPal is not configured. Choose another payment method.', {code:'PAYPAL_NOT_CONFIGURED'});
  }
  return config;
}
function basicAuthorization(value) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result='';
  for(let i=0;i<value.length;i+=3){
    const a=value.charCodeAt(i),b=value.charCodeAt(i+1),c=value.charCodeAt(i+2);
    const bits=(a<<16)|((Number.isNaN(b)?0:b)<<8)|(Number.isNaN(c)?0:c);
    result+=alphabet[(bits>>>18)&63]+alphabet[(bits>>>12)&63]+(Number.isNaN(b)?'=':alphabet[(bits>>>6)&63])+(Number.isNaN(c)?'=':alphabet[bits&63]);
  }
  return 'Basic '+result;
}
let cachedAuth;
export async function paypalToken(config) {
  const identity=config.environment+':'+config.clientId+':'+config.secret;
  if(cachedAuth?.identity===identity&&cachedAuth.expiresAt>Date.now())return cachedAuth.auth;
  const base = config.environment === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const response = await fetch(base+'/v1/oauth2/token', {method:'POST',headers:{Authorization:basicAuthorization(config.clientId+':'+config.secret),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data?.access_token) throw new EndpointError('PayPal credentials were rejected. Contact the shop.',{code:'PAYPAL_AUTH_FAILED'});
  const auth={base,token:data.access_token};
  cachedAuth={identity,auth,expiresAt:Date.now()+Math.max(0,(Number(data.expires_in)||300)-60)*1000};
  return auth;
}
export async function paypalRequest(auth,path,method='GET',body,requestId) {
  const response = await fetch(auth.base+path,{method,headers:{Authorization:'Bearer '+auth.token,'Content-Type':'application/json',...(requestId?{'PayPal-Request-Id':requestId}:{} )},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new EndpointError('PayPal could not complete this payment. Retry its status before paying again.',{code:'PAYPAL_REQUEST_FAILED'});
  return data;
}
export function verifiedPayPalCapture(remote,attempt) {
  const units=remote?.purchase_units;
  if(remote?.id!==attempt.paypal_order_id || !Array.isArray(units) || units.length!==1) return null;
  const unit=units[0];
  if(unit.custom_id!==attempt.order_id || unit.invoice_id!==attempt.order_id || unit.amount?.currency_code!=='PHP' || Math.round(Number(unit.amount.value)*100)!==attempt.amount_cents) return null;
  const captures=unit.payments?.captures;
  if(remote.status!=='COMPLETED'||!Array.isArray(captures)||captures.length!==1)return null;
  const capture=captures[0];
  if(capture.status!=='COMPLETED'||!capture.id||capture.amount?.currency_code!=='PHP'||Math.round(Number(capture.amount.value)*100)!==attempt.amount_cents)return null;
  return capture;
}
