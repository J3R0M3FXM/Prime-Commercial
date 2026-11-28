import nativeMyOrderHandler from './manageMyOrder.js';
import nativeHandler0 from './manageProducts.js';
import nativeHandler1 from './getCatalog.js';
import nativeHandler2 from './manageCustomers.js';
import nativeHandler3 from './manageOrders.js';
import nativeHandler4 from './managePaymentMethods.js';
import nativeHandler5 from './getPublicPaymentMethods.js';
import nativeHandler6 from './managePromos.js';
import nativeHandler7 from './manageWarehouses.js';
import nativeHandler8 from './manageCouriers.js';
import nativeHandler9 from './manageSupportTickets.js';
import nativeHandler10 from './manageCharges.js';
import nativeHandler11 from './getPublicCharges.js';
import nativeHandler12 from './manageMediaAssets.js';
import nativeHandler13 from './manageNotifications.js';
import nativeHandler14 from './manageDeviceSecurity.js';
import nativeHandler15 from './manageSmsEvidence.js';
import nativeHandler16 from './manageStoryCampaigns.js';
import nativeHandler17 from './manageVideos.js';
import nativeHandler18 from './manageAutomation.js';
import nativeHandler19 from './manageOcrSettings.js';
import nativeHandler20 from './manageIplocateSettings.js';
import nativeHandler21 from './manageTomtomSettings.js';
import nativeHandler22 from './sendPosInvoice.js';
import nativeHandler23 from './getPublicOrderQueue.js';
import nativeHandler24 from './createPosOrder.js';
import nativeHandler25 from './manageSupportFaqs.js';
import nativeHandler26 from './getPublicSupportFaqs.js';
import nativeHandler27 from './getPublicVideos.js';
import nativeHandler28 from './mediaTakedownRequests.js';
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { fetch } from 'sdk/fetch';
import { requireAdmin, readStoreStatus, STORE_STATUS_KEY } from '../lib/auth.js';
import { systemSettings } from '../schema.js';

const TABLES = ['products', 'customers', 'orders', 'payment_methods', 'promos', 'warehouses', 'couriers', 'support_tickets', 'charges', 'system_settings', 'account_history', 'device_registrations', 'media_assets'];
const text = (value) => typeof value === 'string' ? value.trim() : '';
async function setting(key) { const row = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, key)).get(); const value = row?.value; return typeof value === 'string' ? value.trim() : value && typeof value === 'object' ? text(value.secret || value.value || value.url) : ''; }
async function sign(secret, value) { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)); return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join(''); }
async function push(url, secret, table, rows, cursor) { const body = JSON.stringify({ source: 'tgcloud', table, rows, cursor: String(cursor) }); const timestamp = String(Date.now()); const response = await fetch(url + '/v1/sync/batch', { method: 'POST', headers: { 'content-type': 'application/json', 'x-prime-sync-timestamp': timestamp, 'x-prime-sync-signature': await sign(secret, timestamp + '\n' + body) }, body }); if (!response.ok) throw new EndpointError('Native projection sync rejected a batch.', { code: 'SYNC_REJECTED', status: response.status }); }
async function synchronize(input, ctx) {
  await requireAdmin(ctx);
  const secret = await setting('native_projection_sync_secret'); const url = (await setting('native_projection_gateway_url')).replace(/\/$/, '');
  if (!secret || !url) throw new EndpointError('Native projection sync is not configured.', { code: 'SYNC_NOT_CONFIGURED' });
  const requested = text(input?.table); const tables = requested ? [requested] : TABLES; if (tables.some((table) => !TABLES.includes(table))) throw new EndpointError('Unknown projection table.', { code: 'INVALID_TABLE' });
  let total = 0;
  for (const table of tables) { if (table === 'system_settings') continue; const exists = await db.all("SELECT name FROM sqlite_master WHERE type='table' AND name=:table LIMIT 1", { ':table': table }); if (!exists.length) continue; let offset = Number(input?.offset || 0); const batchSize = table === 'media_assets' ? 1 : 40; for (;;) { const select = table === 'media_assets' ? 'id,bucket,path,content_type,size,visibility,content_base64,created_at,updated_at' : '*'; const rows = await db.all(`SELECT ${select} FROM ${table} ORDER BY rowid LIMIT ${batchSize} OFFSET :offset`, { ':offset': offset }); if (!rows.length) break; await push(url, secret, table, rows, `${table}:${offset + rows.length}`); total += rows.length; offset += rows.length; if (rows.length < batchSize || input?.singlePage === true) break; } }
  return { synchronized: true, tables, rows: total, complete: input?.singlePage !== true };
}

const nativeHandlers = {manageMyOrder:nativeMyOrderHandler,manageProducts:nativeHandler0,getCatalog:nativeHandler1,manageCustomers:nativeHandler2,manageOrders:nativeHandler3,managePaymentMethods:nativeHandler4,getPublicPaymentMethods:nativeHandler5,managePromos:nativeHandler6,manageWarehouses:nativeHandler7,manageCouriers:nativeHandler8,manageSupportTickets:nativeHandler9,manageCharges:nativeHandler10,getPublicCharges:nativeHandler11,manageMediaAssets:nativeHandler12,manageNotifications:nativeHandler13,manageDeviceSecurity:nativeHandler14,manageSmsEvidence:nativeHandler15,manageStoryCampaigns:nativeHandler16,manageVideos:nativeHandler17,manageAutomation:nativeHandler18,manageOcrSettings:nativeHandler19,manageIplocateSettings:nativeHandler20,manageTomtomSettings:nativeHandler21,sendPosInvoice:nativeHandler22,getPublicOrderQueue:nativeHandler23,createPosOrder:nativeHandler24,manageSupportFaqs:nativeHandler25,getPublicSupportFaqs:nativeHandler26,getPublicVideos:nativeHandler27,mediaTakedownRequests:nativeHandler28};

function nativeRead(call) {
  return call && nativeHandlers[call.name] && call.input && typeof call.input === 'object' && !Array.isArray(call.input)
    && call.name !== 'createPosOrder'
    && (((call.name.startsWith('manage') || ['sendPosInvoice','mediaTakedownRequests'].includes(call.name)) && ['list','get','status','posList'].includes(String(call.input.action || ''))) || ['getCatalog','getPublicOrderQueue','getPublicPaymentMethods','getPublicCharges','getPublicSupportFaqs','getPublicVideos'].includes(call.name));
}
async function nativeRuntime(input, ctx) {
  const admin = await requireAdmin(ctx);
  const payload = String(input.payload || ''); const signature = String(input.signature || '');
  if (!payload || payload.length > 6000000 || !/^[a-f0-9]{64}$/.test(signature)) throw new EndpointError('Invalid native runtime request.',{code:'NATIVE_RUNTIME_INVALID'});
  const gatewaySecret = await setting('native_runtime_gateway_secret');
  if (!gatewaySecret) throw new EndpointError('Native runtime service is not configured.',{code:'NATIVE_RUNTIME_NOT_CONFIGURED'});
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(gatewaySecret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes = Uint8Array.from(signature.match(/../g),v=>parseInt(v,16));
  if (!await crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(payload))) throw new EndpointError('Invalid native runtime signature.',{code:'NATIVE_RUNTIME_INVALID'});
  const data = JSON.parse(payload);
  if (String(data.userId) !== String(admin.id) || !Number.isFinite(data.issuedAt) || Math.abs(Date.now()-data.issuedAt)>60000) throw new EndpointError('Native runtime request expired or belongs to another account.',{code:'NATIVE_RUNTIME_INVALID'});
  const request = data.input || {};
  if (data.name === '__nativeRoutingConfig') {
    const row = await db.select({value:systemSettings.value}).from(systemSettings).where(eq(systemSettings.key,'tomtom_api_key')).get();
    const value = row?.value;
    return {apiKey:typeof value==='string'?value.trim():String(value?.apiKey||'').trim(),warehouses:await nativeHandlers.manageWarehouses({action:'list'},ctx),couriers:await nativeHandlers.manageCouriers({action:'list'},ctx)};
  }
  if (data.name === '__nativeReadBatch') {
    if (!Array.isArray(request.calls) || !request.calls.length || request.calls.length>24 || !request.calls.every(nativeRead)) throw new EndpointError('Invalid read batch.',{code:'INVALID_INPUT'});
    return await Promise.all(request.calls.map(async call=>{try{return {data:await nativeHandlers[call.name](call.input,ctx)};}catch(error){return {error:String(error?.message||'Admin read failed'),parameters:error?.parameters};}}));
  }
  if (data.name === 'getPosBootstrap') {
    const calls=[['products','getCatalog',{}],['customers','manageCustomers',{action:'posList'}],['couriers','manageCouriers',{action:'list'}],['tenders','managePaymentMethods',{action:'list'}],['charges','getPublicCharges',{}],['invoices','sendPosInvoice',{action:'list'}]];
    const results=await Promise.allSettled(calls.map(([,name,args])=>nativeHandlers[name](args,ctx)));const output={errors:[]};
    results.forEach((result,i)=>{if(result.status==='fulfilled')output[calls[i][0]]=result.value;else output.errors.push(calls[i][0]+': '+String(result.reason?.message||'Could not load data'));});return output;
  }
  if (data.name === 'createPosOrder') return nativeHandlers.createPosOrder(request,{...ctx,nativeRoute:data.nativeRoute || undefined});
  throw new EndpointError('Unsupported native runtime action.',{code:'INVALID_ACTION'});
}

export default async function (input = {}, ctx) {
  if (input?.action === 'getStoreStatus') return readStoreStatus();
  if (input?.action === 'setStoreStatus') {
    await requireAdmin(ctx);
    if (typeof input.acceptingOrders !== 'boolean') throw new EndpointError('Choose whether the store accepts orders.', { code: 'INVALID_INPUT' });
    const value = { acceptingOrders: input.acceptingOrders };
    await db.insert(systemSettings).values({ key: STORE_STATUS_KEY, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } }).run();
    return value;
  }
  if (input?.action === 'nativeIdentity') {
    const admin = await requireAdmin(ctx);
    return {userId:String(admin.id),startParam:String(ctx?.initData?.start_param || ''),authDate:Number(ctx?.initData?.auth_date)};
  }
  if (input?.action === 'nativeRuntime') return nativeRuntime(input,ctx);
  if (input?.action === 'configureNativeRuntime') {
    await requireAdmin(ctx); const value=String(input.secret || '');
    if (value.length<32 || value.length>256) throw new EndpointError('Invalid runtime service configuration.',{code:'INVALID_INPUT'});
    await db.insert(systemSettings).values({key:'native_runtime_gateway_secret',value:{secret:value},updatedAt:new Date()}).onConflictDoUpdate({target:systemSettings.key,set:{value:{secret:value},updatedAt:new Date()}}).run();
    return {configured:true};
  }

  if (input?.action === 'registerPushToken') {
    await requireAdmin(ctx);
    const token = text(input.token);
    if (token.length < 32 || token.length > 4096) throw new EndpointError('Invalid push registration token.', { code: 'INVALID_INPUT' });
    const current = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'admin_push_tokens')).get();
    let tokens = Array.isArray(current?.value) ? current.value : [];
    tokens = Array.from(new Set([...tokens, token])).slice(-20);
    await db.insert(systemSettings).values({ key: 'admin_push_tokens', value: tokens, updatedAt: new Date() }).onConflictDoUpdate({ target: systemSettings.key, set: { value: tokens, updatedAt: new Date() } }).run();
    return { registered: true };
  }
  if (input?.action === 'sync') return synchronize(input, ctx);
  if (input?.action === 'configure') {
    await requireAdmin(ctx); const secret = text(input.secret); const url = text(input.gatewayUrl);
    if (secret.length < 32 || !/^https:\/\//i.test(url)) throw new EndpointError('A valid gateway URL and sync secret are required.', { code: 'INVALID_INPUT' });
    await db.insert(systemSettings).values({ key: 'native_projection_sync_secret', value: { secret }, updatedAt: new Date() }).onConflictDoUpdate({ target: systemSettings.key, set: { value: { secret }, updatedAt: new Date() } }).run();
    await db.insert(systemSettings).values({ key: 'native_projection_gateway_url', value: url.replace(/\/$/, ''), updatedAt: new Date() }).onConflictDoUpdate({ target: systemSettings.key, set: { value: url.replace(/\/$/, ''), updatedAt: new Date() } }).run();
    return { configured: true };
  }
  return {
    ok: true,
    service: 'prime-commercial',
    target: 'telegram-serverless',
    timestamp: new Date().toISOString(),
  };
}
