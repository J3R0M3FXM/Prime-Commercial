import { db, EndpointError } from 'sdk';
import { requireAdmin } from '../lib/auth.js';
import { paypalConfig, paypalToken, paypalRequest, verifiedPayPalCapture } from '../lib/paypal.js';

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
export default async function handlePayPal(input,ctx) {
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
