import { requireStoreOpen, requireAdmin, isCheckoutPaymentType } from '../lib/auth.js';
import { fetch } from 'sdk/fetch';
import { db, EndpointError } from 'sdk';
import { customers, paymentMethods } from '../schema.js';
import { eq } from 'sdk/db';

const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const id = (value, prefix) => prefix + '-' + text(value, 120).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96);
async function sessionHash(customerId, key) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([String(customerId),key])));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}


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


async function ensureTable() {
  if(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='paypal_checkout_attempts'"))return;
  try { await db.run(`CREATE TABLE IF NOT EXISTS paypal_checkout_attempts (
    order_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, amount_cents INTEGER NOT NULL,
    environment TEXT NOT NULL, paypal_order_id TEXT UNIQUE, approval_url TEXT,
    capture_id TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'creating', created_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`); } catch(error) {
    if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='paypal_checkout_attempts'"))throw error;
  }
}
async function handlePayPal(input,ctx) {
  const action=String(input?.action||'');
  if(action==='configure') {
    await requireAdmin(ctx);
    const config={clientId:String(input.clientId||'').trim(),secret:String(input.secret||'').trim(),environment:String(input.environment||'')};
    if(!/^[A-Za-z0-9_-]{20,200}$/.test(config.clientId)||!/^[A-Za-z0-9_-]{20,200}$/.test(config.secret)||!['live','sandbox'].includes(config.environment)) throw new EndpointError('Valid PayPal credentials and environment are required.',{code:'INVALID_INPUT'});
    await paypalToken(config);
    await db.run("INSERT INTO system_settings(key,value,updated_at) VALUES('paypal_checkout_config',:value,unixepoch()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",{':value':JSON.stringify(config)});
    await db.run("INSERT INTO payment_methods(id,name,payment_type,sort_order,is_active,created_at,updated_at) VALUES('paypal-checkout','PayPal','paypal',0,:active,unixepoch(),unixepoch()) ON CONFLICT(id) DO UPDATE SET name='PayPal',payment_type='paypal',is_active=excluded.is_active,updated_at=unixepoch()",{':active':config.environment==='live'?1:0});
    return {configured:true,environment:config.environment,active:config.environment==='live'};
  }
  if(action==='reconcile') {
    await requireAdmin(ctx);
    if(!await paypalConfig(true))return {configured:false,checked:0,paid:0};
    await ensureTable();
    const rows=await db.all(`SELECT a.order_id,o.tg_user_id FROM paypal_checkout_attempts a JOIN orders o ON o.id=a.order_id
      WHERE a.paypal_order_id IS NOT NULL AND o.payment_status<>'Paid'
      AND (a.created_at>unixepoch()-86400 OR a.status='completed') ORDER BY a.updated_at ASC LIMIT 5`);
    let paid=0,deferred=0;
    for(const row of rows){
      try {const result=await handlePayPal({action:'verify',orderId:row.order_id},{initData:{user:{id:row.tg_user_id}}});if(result.paid)paid++;}
      catch {deferred++;}
      await db.run('UPDATE paypal_checkout_attempts SET updated_at=unixepoch() WHERE order_id=:id',{':id':row.order_id});
    }
    return {configured:true,checked:rows.length,paid,deferred};
  }
  if(!['create','verify'].includes(action))throw new EndpointError('Unsupported PayPal action.',{code:'INVALID_ACTION'});
  const tg=String(ctx?.initData?.user?.id||'');
  if(!/^\d+$/.test(tg))throw new EndpointError('Open checkout through Telegram.',{code:'AUTH_REQUIRED'});
  const orderId=String(input.orderId||'');
  const order=await db.get(`SELECT o.*,c.is_banned AS customer_banned FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=:id AND o.tg_user_id=:tg`,{':id':orderId,':tg':tg});
  if(!order||order.payment_method_id!=='paypal-checkout'||(order.customer_banned&&action==='create'))throw new EndpointError('PayPal order was not found.',{code:'ORDER_NOT_FOUND'});
  await ensureTable();
  const config=await paypalConfig();
  let attempt=await db.get('SELECT * FROM paypal_checkout_attempts WHERE order_id=:id',{':id':orderId});
  if(attempt&&attempt.environment!==config.environment)throw new EndpointError('This payment belongs to a different PayPal environment. Contact the shop.',{code:'PAYPAL_ENVIRONMENT_CONFLICT'});
  const amountCents=Math.round(Number(order.payable_now)*100);
  const expired=Number(order.payment_deadline_at)>0&&Number(order.payment_deadline_at)<=Date.now()/1000;
  const workflowExists=await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='order_workflow'");
  const outstanding=workflowExists
    ? await db.get("SELECT order_id FROM order_workflow WHERE order_id=:id AND (edit_state='pending' OR cancellation_requested=1)",{':id':orderId}) : null;
  const payable=!order.customer_banned&&!outstanding&&String(order.status).toLowerCase()==='pending'&&String(order.payment_status).toLowerCase()==='unpaid'&&!expired;
  if(action==='create') {
    if(!payable||!Number.isSafeInteger(amountCents)||amountCents<=0)throw new EndpointError('This order is no longer awaiting PayPal payment.',{code:'ORDER_NOT_PAYABLE'});
    await db.run('INSERT INTO paypal_checkout_attempts(order_id,customer_id,amount_cents,environment) VALUES(:id,:customer,:amount,:environment) ON CONFLICT(order_id) DO NOTHING',{':id':orderId,':customer':order.customer_id,':amount':amountCents,':environment':config.environment});
    attempt=await db.get('SELECT * FROM paypal_checkout_attempts WHERE order_id=:id',{':id':orderId});
    if(attempt.amount_cents!==amountCents)throw new EndpointError('The order amount changed. Contact the shop before paying.',{code:'PAYPAL_AMOUNT_CHANGED'});
    if(attempt.approval_url)return {approvalUrl:attempt.approval_url,paypalOrderId:attempt.paypal_order_id,environment:attempt.environment};
    const auth=await paypalToken(config);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(orderId));
    const key=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);
    const remote=await paypalRequest(auth,'/v2/checkout/orders','POST',{intent:'CAPTURE',purchase_units:[{custom_id:orderId,invoice_id:orderId,description:'PRIME '+String(order.order_number).slice(0,100),amount:{currency_code:'PHP',value:(amountCents/100).toFixed(2)}}],payment_source:{paypal:{experience_context:{brand_name:'PRIME',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',return_url:'https://t.me/primenetworkphbot/Shop?startapp=order_'+encodeURIComponent(orderId),cancel_url:'https://t.me/primenetworkphbot/Shop?startapp=order_'+encodeURIComponent(orderId)}}}},'new-'+key);
    const link=remote?.links?.find(row=>['payer-action','approve'].includes(row.rel))?.href;
    if(!remote?.id||!/^https:\/\/(www\.)?(sandbox\.)?paypal\.com\//.test(link||''))throw new EndpointError('PayPal did not provide a secure approval link.',{code:'PAYPAL_LINK_MISSING'});
    await db.run("UPDATE paypal_checkout_attempts SET paypal_order_id=:remote,approval_url=:url,status='created',updated_at=unixepoch() WHERE order_id=:id AND paypal_order_id IS NULL",{':remote':remote.id,':url':link,':id':orderId});
    const saved=await db.get('SELECT * FROM paypal_checkout_attempts WHERE order_id=:id',{':id':orderId});
    return {approvalUrl:saved.approval_url,paypalOrderId:saved.paypal_order_id,environment:saved.environment};
  }
  if(!attempt?.paypal_order_id)return {paid:false,status:'NOT_STARTED'};
  if(attempt.capture_id&&String(order.payment_status).toLowerCase()==='paid')return {paid:true,status:'COMPLETED',captureId:attempt.capture_id,orderStatus:order.status};
  const auth=await paypalToken(config);
  let remote=await paypalRequest(auth,'/v2/checkout/orders/'+encodeURIComponent(attempt.paypal_order_id));
  const unit=remote?.purchase_units?.[0];
  if(remote?.id!==attempt.paypal_order_id||remote.purchase_units?.length!==1||unit?.custom_id!==orderId||unit.invoice_id!==orderId||unit.amount?.currency_code!=='PHP'||Math.round(Number(unit.amount.value)*100)!==attempt.amount_cents)throw new EndpointError('PayPal amount or order verification failed.',{code:'PAYPAL_PAYMENT_MISMATCH'});
  if(remote.status==='APPROVED') {
    const current=await db.get('SELECT status,payment_status,payable_now,payment_deadline_at FROM orders WHERE id=:id',{':id':orderId});
    const changed=!current||current.status!=='Pending'||current.payment_status!=='Unpaid'||Math.round(Number(current.payable_now)*100)!==attempt.amount_cents||(Number(current.payment_deadline_at)>0&&Number(current.payment_deadline_at)<=Date.now()/1000);
    const pendingRequest=workflowExists?await db.get("SELECT order_id FROM order_workflow WHERE order_id=:id AND (edit_state='pending' OR cancellation_requested=1)",{':id':orderId}):null;
    if(!payable||changed||pendingRequest||amountCents!==attempt.amount_cents)throw new EndpointError('The order changed or expired. No payment was captured. Contact the shop.',{code:'ORDER_NOT_PAYABLE'});
    // The same stable request ID recovers uncertain captures without another charge.
    await paypalRequest(auth,'/v2/checkout/orders/'+encodeURIComponent(attempt.paypal_order_id)+'/capture','POST',{},'cap-'+attempt.paypal_order_id);
    remote=await paypalRequest(auth,'/v2/checkout/orders/'+encodeURIComponent(attempt.paypal_order_id));
  }
  const capture=verifiedPayPalCapture(remote,attempt);
  if(!capture)return {paid:false,status:remote.status||'PENDING'};
  await db.run("UPDATE paypal_checkout_attempts SET capture_id=:capture,status='completed',updated_at=unixepoch() WHERE order_id=:id",{':capture':capture.id,':id':orderId});
  if(workflowExists) await db.run("UPDATE order_workflow SET refund_method='original',external_refund_state='pending',updated_at=unixepoch() WHERE order_id=:id AND coalesce(refund_credited_cents,0)=0 AND EXISTS(SELECT 1 FROM orders WHERE id=:id AND status IN ('Cancelled','Expired'))",{':id':orderId});
  const accountAllowed=" AND NOT EXISTS(SELECT 1 FROM customers WHERE customers.id=orders.customer_id AND coalesce(is_banned,0)=1)";
  const noOutstanding=accountAllowed+(workflowExists ? " AND NOT EXISTS(SELECT 1 FROM order_workflow WHERE order_id=:id AND (edit_state='pending' OR cancellation_requested=1))" : '');
  await db.run(`UPDATE orders SET payment_status='Paid',confirmed_paid_amount=:amount,payment_received_amount=:amount,payment_method_name='PayPal',
    status=CASE WHEN status='Pending' AND round(payable_now*100)=:cents AND coalesce(staff_edit_version,0)=0 AND (payment_deadline_at IS NULL OR payment_deadline_at>unixepoch())${noOutstanding} THEN 'Confirmed' ELSE status END,
    requires_manual_review=CASE WHEN status='Pending' AND round(payable_now*100)=:cents AND coalesce(staff_edit_version,0)=0 AND (payment_deadline_at IS NULL OR payment_deadline_at>unixepoch())${noOutstanding} THEN 0 ELSE 1 END,
    review_status=CASE WHEN status IN ('Cancelled','Expired') THEN 'PayPal Received After Cancellation — Refund Review Required' ELSE 'PayPal Capture Verified' END,updated_at=unixepoch() WHERE id=:id AND payment_status IN ('Unpaid','Pending Review')`,{':id':orderId,':amount':attempt.amount_cents/100,':cents':attempt.amount_cents});
  const saved=await db.get('SELECT payment_status,status FROM orders WHERE id=:id',{':id':orderId});
  if(saved?.payment_status!=='Paid')throw new EndpointError('Payment received; order reconciliation needs staff review. Do not pay again.',{code:'PAYPAL_RECONCILIATION_REQUIRED'});
  return {paid:true,status:'COMPLETED',captureId:capture.id,orderStatus:saved.status};
}

export default async function (input, ctx) {
  if(input?.provider==='paypal')return handlePayPal(input,ctx);
  const telegramId = ctx?.initData?.user?.id == null ? '' : String(ctx.initData.user.id);
  if (!/^\d+$/.test(telegramId)) throw new EndpointError('A verified Telegram user is required.', { code: 'AUTH_REQUIRED' });
  const customer = await db.select().from(customers).where(eq(customers.tgUserId, telegramId)).get();
  if (!customer) throw new EndpointError('Customer account was not found.', { code: 'CUSTOMER_MISSING' });
  if (customer.isBanned === true) throw new EndpointError('This account cannot place orders.', { code: 'CUSTOMER_BANNED' });
  await requireStoreOpen();
  if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='payment_sessions'")) {
  try {await db.run(`CREATE TABLE IF NOT EXISTS payment_sessions (
    id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, request_snapshot TEXT NOT NULL DEFAULT '{}',
    payment_method_id TEXT NOT NULL DEFAULT '', proof_data TEXT, proof_content_type TEXT,
    proof_ocr_analysis TEXT, status TEXT NOT NULL DEFAULT 'awaiting_proof', expires_at INTEGER NOT NULL,
    consumed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    operation_key TEXT NOT NULL DEFAULT ''
  )`);}catch(error){if(!await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='payment_sessions'"))throw error;}
  }
  for (const [table,column,type] of [
    ['payment_sessions','operation_key',"TEXT NOT NULL DEFAULT ''"],
    ['orders','payment_proof_data','TEXT'],['orders','payment_proof_content_type','TEXT'],
  ]) {
    if(!await db.get(`SELECT name FROM pragma_table_info('${table}') WHERE name=:column`,{':column':column})) {
      try{await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);}
      catch(error){if(!await db.get(`SELECT name FROM pragma_table_info('${table}') WHERE name=:column`,{':column':column}))throw error;}
    }
  }
  const request = input?.request && typeof input.request === 'object' ? input.request : null;
  const paymentMethodId = text(input?.paymentMethodId, 120);
  const operationKey = String(input?.operationKey || '').trim();
  if (!request || !paymentMethodId || !/^[A-Za-z0-9_-]{16,128}$/.test(operationKey)) throw new EndpointError('Checkout details and a valid payment retry key are required.', { code: 'INVALID_INPUT' });
  const method = await db.select().from(paymentMethods).where(eq(paymentMethods.id, paymentMethodId)).get();
  if (!method || !method.isActive || (!isCheckoutPaymentType(method.paymentType) && method.paymentType !== 'paypal')) throw new EndpointError('Choose an active payment method.', { code: 'PAYMENT_METHOD_UNAVAILABLE' });
  const initialStatus = method.id === 'paypal-checkout' && method.paymentType === 'paypal' ? 'paypal_pending' : 'awaiting_proof';
  const now = Math.floor(Date.now() / 1000);
  const previousOperation = await db.get(`SELECT status FROM checkout_operations
    WHERE customer_id=:customer_id AND request_key=:request_key`, {
    ':customer_id': String(customer.id), ':request_key': operationKey,
  });
  const retryingTerminalFailure = previousOperation?.status === 'failed';
  const sessionOperationKey = retryingTerminalFailure ? 'retry-' + await sessionHash(customer.id,operationKey) : operationKey;
  // Use a deterministic ID for the first attempt. If its session was consumed,
  // createOrder will recover the existing immutable operation by operationKey
  // before looking at the new session, preventing duplicate reservations/orders.
  const legacyId=id(operationKey,'payment-session');
  const legacy=await db.get('SELECT customer_id AS customerId, operation_key AS operationKey FROM payment_sessions WHERE id=:id',{':id':legacyId});
  const baseSessionId = legacy?.customerId===String(customer.id) && legacy.operationKey===operationKey
    ? legacyId : 'payment-session-' + await sessionHash(customer.id,operationKey);
  const existing = await db.get('SELECT customer_id AS customerId, status, expires_at AS expiresAt FROM payment_sessions WHERE id=:id', { ':id': baseSessionId });
  if (existing && String(existing.customerId) !== String(customer.id)) {
    throw new EndpointError('This checkout key is already in use. Refresh checkout and try again.', { code: 'CHECKOUT_KEY_CONFLICT' });
  }
  const sessionId = retryingTerminalFailure ? 'payment-session-' + await sessionHash(customer.id,sessionOperationKey)
    : existing && (existing.status === 'consumed' || Number(existing.expiresAt) <= now) ? 'payment-session-' + globalThis.crypto.randomUUID() : baseSessionId;
  const expiresAt = now + 60 * 60;
  await db.run(`INSERT INTO payment_sessions (id,customer_id,request_snapshot,payment_method_id,status,expires_at,created_at,updated_at,operation_key)
    VALUES (:id,:customer_id,json(:request),:method,:initial_status,:expires_at,unixepoch(),unixepoch(),:operation_key)
    ON CONFLICT(id) DO UPDATE SET
      proof_data=CASE WHEN payment_sessions.request_snapshot=excluded.request_snapshot AND payment_sessions.payment_method_id=excluded.payment_method_id THEN payment_sessions.proof_data ELSE NULL END,
      proof_content_type=CASE WHEN payment_sessions.request_snapshot=excluded.request_snapshot AND payment_sessions.payment_method_id=excluded.payment_method_id THEN payment_sessions.proof_content_type ELSE NULL END,
      proof_ocr_analysis=CASE WHEN payment_sessions.request_snapshot=excluded.request_snapshot AND payment_sessions.payment_method_id=excluded.payment_method_id THEN payment_sessions.proof_ocr_analysis ELSE NULL END,
      status=CASE WHEN payment_sessions.request_snapshot=excluded.request_snapshot AND payment_sessions.payment_method_id=excluded.payment_method_id THEN payment_sessions.status ELSE excluded.status END,
      request_snapshot=excluded.request_snapshot, payment_method_id=excluded.payment_method_id, expires_at=excluded.expires_at, operation_key=excluded.operation_key, updated_at=unixepoch()
    WHERE payment_sessions.customer_id=:customer_id AND payment_sessions.status <> 'consumed'`, {
    ':initial_status': initialStatus, ':id': sessionId, ':customer_id': String(customer.id), ':request': JSON.stringify(request), ':method': paymentMethodId, ':expires_at': expiresAt, ':operation_key': sessionOperationKey,
  });
  const saved = await db.get('SELECT customer_id AS customerId, status, expires_at AS expiresAt, operation_key AS operationKey FROM payment_sessions WHERE id=:id', { ':id': sessionId });
  if (!saved || String(saved.customerId) !== String(customer.id) || saved.status === 'consumed' || saved.operationKey !== sessionOperationKey) {
    throw new EndpointError('A fresh payment session could not be started. Retry checkout.', { code: 'PAYMENT_SESSION_CREATE_FAILED' });
  }
  return { success: true, paymentSessionId: sessionId, operationKey: saved.operationKey, expiresAt: new Date(Number(saved.expiresAt) * 1000).toISOString(), status: saved.status };
}
