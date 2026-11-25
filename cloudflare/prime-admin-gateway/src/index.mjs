import {calculateDeliveryFee} from './delivery-fee.mjs';

const SESSION_TTL_SECONDS = 86400;
const PAGE_SIZE = 50;
const READ_ROUTES = new Map([
  ['/v1/products', 'products'],
  ['/v1/customers', 'customers'],
  ['/v1/orders', 'orders'],
  ['/v1/payment-methods', 'payment_methods'],
  ['/v1/promos', 'promos'],
  ['/v1/warehouses', 'warehouses'],
  ['/v1/couriers', 'couriers'],
  ['/v1/support-tickets', 'support_tickets'],
  ['/v1/charges', 'charges'],
  ['/v1/account-history', 'account_history'],
  ['/v1/device-registrations', 'device_registrations'],
  ['/v1/media-assets', 'media_assets'],
]);

function headers() {
  return {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, x-prime-sync-timestamp, x-prime-sync-signature',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };
}

const SYNC_TABLES = new Set([
  'products', 'customers', 'orders', 'payment_methods', 'promos', 'warehouses',
  'couriers', 'support_tickets', 'charges', 'system_settings', 'account_history',
  'device_registrations', 'media_assets',
]);
const SYNC_KEYS = { system_settings: 'key' };
const LIVE_ENDPOINTS = new Set([
  'geoapifyAddress',
  'getPosBootstrap',
  'getTelegramSession', 'manageProducts', 'getCatalog', 'manageCustomers', 'manageOrders',
  'managePaymentMethods', 'getPublicPaymentMethods', 'managePromos', 'manageWarehouses',
  'manageCouriers', 'manageSupportTickets', 'manageCharges', 'getPublicCharges',
  'manageAccountHistory', 'manageMediaAssets', 'getMediaContent', 'manageNotifications',
  'manageDeviceSecurity', 'manageSmsEvidence', 'manageStoryCampaigns', 'manageVideos',
  'manageAutomation', 'manageOcrSettings', 'manageIplocateSettings', 'manageTomtomSettings',
  'sendPosInvoice', 'getPublicOrderQueue', 'createPosOrder', 'setShopMenuButton',
  'manageSupportFaqs', 'getPublicSupportFaqs', 'getPublicVideos', 'mediaTakedownRequests',
  'sendSecretaryBroadcast', 'sendVoucherToTelegram', 'uploadPaymentImage',
]);
let liveSources;
let liveSourcesAt = 0;
const liveReads = new Map();
let liveReadGeneration = 0;
let liveRunAfter = 0;
let liveCooldownUntil = 0;
let routingConfig;
const roadRoutes = new Map();
const ROUTING_CONFIG_SOURCE = `import { db } from 'sdk';
import { eq } from 'sdk/db';
import { systemSettings } from '../schema.js';
import { requireAdmin } from '../lib/auth.js';
import warehouseList from './manageWarehouses.js';
import courierList from './manageCouriers.js';
export default async function(input,ctx) {
  await requireAdmin(ctx);
  const row=await db.select({value:systemSettings.value}).from(systemSettings).where(eq(systemSettings.key,'tomtom_api_key')).get();
  const value=row?.value;
  const [warehouses,couriers]=await Promise.all([warehouseList({action:'list'},ctx),courierList({action:'list'},ctx)]);
  return {apiKey:typeof value==='string'?value.trim():String(value?.apiKey||'').trim(),warehouses,couriers};
}`;

async function refreshRoutingConfig(env,identity) {
  const value = await executeLiveCall(env,identity,'__nativeRoutingConfig',{},true);
  if (!value?.apiKey) throw new Error('TomTom is not configured. Check the saved routing settings.');
  routingConfig = {...value,expiresAt:Date.now()+900000,loadedAt:Date.now()};
  if (env.ADMIN_DB) await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_runtime_config(id,value) VALUES(?,?)').bind('routing',JSON.stringify(routingConfig)).run();
  return routingConfig;
}

async function readRoutingConfig(env,identity) {
  if (routingConfig?.expiresAt>Date.now() && routingConfig.loadedAt>Date.now()-30000) return routingConfig;
  if (env.ADMIN_DB) {
    const row = await env.ADMIN_DB.prepare('SELECT value FROM native_runtime_config WHERE id=?').bind('routing').first();
    if (row?.value) {
      const value = JSON.parse(row.value);
      if (value.expiresAt>Date.now()) {routingConfig={...value,loadedAt:Date.now()};return routingConfig;}
    }
  }
  return refreshRoutingConfig(env,identity);
}

async function nativeDeliveryRoute(env,identity,input) {
  const config = await readRoutingConfig(env,identity);
  const valid = row=>row.latitude!=null&&row.longitude!=null&&Number.isFinite(Number(row.latitude))&&Math.abs(Number(row.latitude))<=90&&Number.isFinite(Number(row.longitude))&&Math.abs(Number(row.longitude))<=180;
  const warehouse = (config.warehouses||[]).filter(row=>row.isActive!==false&&valid(row)).sort((first,second)=>Number(second.isDefault)-Number(first.isDefault)||(Number(first.sortOrder)||0)-(Number(second.sortOrder)||0))[0];
  if (!warehouse) throw new Error('No active warehouse with valid coordinates is configured.');
  const lat=Number(input.destination?.lat),lon=Number(input.destination?.lon);
  if (input.destination?.lat==null||input.destination?.lon==null||!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180) throw new Error('Select a valid customer address.');
  const key=JSON.stringify([Number(warehouse.latitude),Number(warehouse.longitude),lat,lon]);
  let route=roadRoutes.get(key);
  if (!route || route.createdAt<Date.now()-180000) {
    const url=new URL(`https://api.tomtom.com/routing/1/calculateRoute/${Number(warehouse.latitude)},${Number(warehouse.longitude)}:${lat},${lon}/json`);
    for (const [name,value] of Object.entries({key:config.apiKey,travelMode:'motorcycle',traffic:'true',computeTravelTimeFor:'all',routeType:'fastest'})) url.searchParams.set(name,value);
    const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('TomTom road routing is unavailable. Retry the delivery quote.');
    const data=await response.json();const summary=data.routes?.[0]?.summary;
    if (!Number.isFinite(Number(summary?.lengthInMeters))||Number(summary.lengthInMeters)<0||!Number.isFinite(Number(summary?.travelTimeInSeconds))||Number(summary.travelTimeInSeconds)<=0) throw new Error('TomTom returned an invalid road route.');
    route={originLat:Number(warehouse.latitude),originLon:Number(warehouse.longitude),destinationLat:lat,destinationLon:lon,distanceKm:Number(summary.lengthInMeters)/1000,routeTimeMinutes:Math.max(1,Math.round(Number(summary.travelTimeInSeconds)/60)),baselineTimeMinutes:Number(summary.historicTrafficTravelTimeInSeconds)>0?Math.max(1,Math.round(Number(summary.historicTrafficTravelTimeInSeconds)/60)):null,trafficModel:summary.trafficDelayInSeconds!=null?'current-traffic':'typical-traffic',createdAt:Date.now()};
    if (roadRoutes.size>=64) roadRoutes.delete(roadRoutes.keys().next().value);
    roadRoutes.set(key,route);
  }
  return {config,warehouse,route};
}

async function nativeDeliveryQuote(env,identity,input) {
  const {config,warehouse,route}=await nativeDeliveryRoute(env,identity,input);
  const distanceKm=Math.round(route.distanceKm*100)/100;
  const couriers=(config.couriers||[]).filter(row=>row.isActive!==false).map(row=>({...row,distanceKm,coverageAvailable:row.maxDistanceKm==null||distanceKm<=Number(row.maxDistanceKm),calculatedFee:row.maxDistanceKm!=null&&distanceKm>Number(row.maxDistanceKm)?null:calculateDeliveryFee(row,distanceKm,route.routeTimeMinutes),calculatedTimeFee:Math.round((Number(row.timeBasedFeePerMinute)||0)*route.routeTimeMinutes*100)/100}));
  const courier=input.courierId?couriers.find(row=>row.id===input.courierId&&row.coverageAvailable):couriers.find(row=>row.coverageAvailable);
  if (!courier) throw new Error('No configured courier covers this address.');
  return {warehouse:{id:warehouse.id,name:warehouse.name,address:warehouse.address,lat:route.originLat,lon:route.originLon},distanceKm,routeTimeMinutes:route.routeTimeMinutes,baselineTimeMinutes:route.baselineTimeMinutes,trafficModel:route.trafficModel,routingSource:'route-service',estimated:route.trafficModel!=='current-traffic',courier,couriers,fee:courier.calculatedFee};
}

async function nativeAddressSearch(env, identity, input) {
  const action = String(input.action || 'autocomplete');
  if (!['autocomplete', 'validate', 'reverse'].includes(action)) throw new Error('Unsupported address lookup action.');
  const text = String(input.text || input.address || '').trim();
  const lat = Number(input.lat), lon = Number(input.lon);
  if (action !== 'reverse' && (text.length < 3 || text.length > 240)) throw new Error('Enter an address between 3 and 240 characters.');
  if (action === 'reverse' && (input.lat == null || input.lon == null || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180)) throw new Error('Valid coordinates are required.');
  const config = await readRoutingConfig(env,identity);
  const url = new URL(action === 'reverse' ? `https://api.tomtom.com/search/2/reverseGeocode/${lat},${lon}.json` : `https://api.tomtom.com/search/2/search/${encodeURIComponent(text)}.json`);
  url.searchParams.set('key', config.apiKey);
  if (action === 'reverse') url.searchParams.set('radius', '150');
  else {
    url.searchParams.set('countrySet', 'PH');
    url.searchParams.set('limit', action === 'validate' ? '1' : '8');
    url.searchParams.set('typeahead', action === 'autocomplete' ? 'true' : 'false');
    url.searchParams.set('language', 'en-US');
    if (input.lat != null && input.lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
      url.searchParams.set('lat', String(lat)); url.searchParams.set('lon', String(lon));
    }
  }
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(response.status === 429 ? 'TomTom address search is busy. Please try again shortly.' : 'TomTom address search failed. Check the routing configuration and try again.');
  const data = await response.json();
  const rows = action === 'reverse' ? data.addresses : data.results;
  if (!Array.isArray(rows)) throw new Error('TomTom returned an invalid address response.');
  const results = rows.map(item => {
    const position = action === 'reverse' ? {lat,lon} : item.position;
    if (!position || !Number.isFinite(Number(position.lat)) || !Number.isFinite(Number(position.lon))) return null;
    const address = item.address || {};
    const street = [address.streetNumber || address.buildingNumber, address.streetName].filter(Boolean).join(' ');
    const line1 = item.poi?.name || street || address.freeformAddress || 'Selected Location';
    const line2 = [address.municipalitySubdivision,address.municipality,address.countrySubdivision,address.country || 'Philippines'].filter(Boolean).join(', ');
    return { formatted: item.poi?.name && address.freeformAddress ? `${item.poi.name}, ${address.freeformAddress}` : address.freeformAddress || `${line1}, ${line2}`, address_line1: line1, address_line2: line2, lat: Number(position.lat), lon: Number(position.lon), city: address.municipality, state: address.countrySubdivision, postcode: address.postalCode, result_type: item.type || 'Street' };
  }).filter(Boolean);
  return action === 'validate' ? {results,isValid:results.length>0,status:results.length?'verified':'unverified'} : {results};
}
const POS_BOOTSTRAP_SOURCE = `import catalog from './getCatalog.js';
import customers from './manageCustomers.js';
import couriers from './manageCouriers.js';
import methods from './managePaymentMethods.js';
import charges from './getPublicCharges.js';
import invoices from './sendPosInvoice.js';
export default async function(input,ctx) {
  const names=['products','customers','couriers','tenders','charges','invoices'];
  const results=await Promise.allSettled([catalog({},ctx),customers({action:'posList'},ctx),couriers({action:'list'},ctx),methods({action:'list'},ctx),charges({},ctx),invoices({action:'list'},ctx)]);
  const data={},errors=[];
  results.forEach((result,index)=>{if(result.status==='fulfilled')data[names[index]]=result.value;else errors.push(names[index]+': '+String(result.reason?.message||'Could not load data'));});
  return {...data,errors};
}`;

function canBatchRead(call) {
  return call && LIVE_ENDPOINTS.has(call.name) && call.input && typeof call.input === 'object' && !Array.isArray(call.input)
    && !['geoapifyAddress','createPosOrder','getTelegramSession','getPosBootstrap'].includes(call.name)
    && (((call.name.startsWith('manage') || ['sendPosInvoice','mediaTakedownRequests'].includes(call.name)) && ['list','get','status','posList'].includes(String(call.input.action || ''))) || ['getCatalog','getPublicOrderQueue','getPublicPaymentMethods','getPublicCharges','getPublicSupportFaqs','getPublicVideos'].includes(call.name));
}

function readBatchSource(calls) {
  if (!Array.isArray(calls) || !calls.length || calls.length > 24 || !calls.every(canBatchRead)) throw new Error('Invalid read batch.');
  const names = [...new Set(calls.map(call => call.name))];
  return names.map((name,index) => `import handler${index} from './${name}.js';`).join('\n')
    + `\nconst handlers={${names.map((name,index)=>`${JSON.stringify(name)}:handler${index}`).join(',')}};\nexport default async function(input,ctx){return await Promise.all(input.calls.map(async call=>{try{return {data:await handlers[call.name](call.input,ctx)};}catch(error){return {error:String(error?.message||'Admin read failed')};}}));}`;
}

async function runLiveRequest(url, options) {
  while (true) {
    const slot = Math.max(Date.now(), liveRunAfter, liveCooldownUntil);
    liveRunAfter = slot + 350;
    const wait = slot - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (Date.now() >= liveCooldownUntil) break;
  }
  const response = await fetch(url, options);
  const body = await response.json();
  const message = String(body.description || '');
  const throttled = response.status === 429 || /too many requests/i.test(message);
  const seconds = Number(response.headers.get('retry-after') || message.match(/retry after\s+(\d+(?:\.\d+)?)/i)?.[1] || 5);
  if (throttled && Number.isFinite(seconds)) liveCooldownUntil = Math.max(liveCooldownUntil, Date.now() + Math.max(0, Math.min(60, seconds)) * 1000 + 250);
  return { response, body };
}

async function liveCall(env, identity, name, input, fresh = false) {
  const action = String(input?.action || '');
  const posQuote = name === 'createPosOrder' && ['quote', 'deliveryQuote'].includes(action);
  const readOnly = name === '__nativeReadBatch' || name === 'getMediaContent' || posQuote || (name === 'manageCustomers' && ['posList','detail'].includes(action)) || canBatchRead({name,input}) || name === 'getPosBootstrap';
  const key = JSON.stringify([identity.id, name, input]);
  if (!readOnly) { liveReadGeneration++; liveReads.clear(); }
  if (readOnly && !fresh) {
    const cached = liveReads.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
  }
  const generation = liveReadGeneration;
  const value = await executeLiveCall(env, identity, name, input, readOnly);
  if (!readOnly) {
    liveReadGeneration++;liveReads.clear();
    if (['manageTomtomSettings','manageWarehouses','manageCouriers'].includes(name)) {
      routingConfig=undefined;roadRoutes.clear();
      if(env.ADMIN_DB)await env.ADMIN_DB.prepare('DELETE FROM native_runtime_config WHERE id=?').bind('routing').run();
      if(!(name==='manageTomtomSettings'&&action==='disconnect'))await refreshRoutingConfig(env,identity);
    }
  }
  if (readOnly && !fresh && generation === liveReadGeneration && !value?.errors?.length && !(Array.isArray(value) && value.some(result=>result?.error))) {
    if (liveReads.size >= 64) liveReads.delete(liveReads.keys().next().value);
    liveReads.set(key, { value, expiresAt: Date.now() + (['get','detail'].includes(action) || posQuote || (name === '__nativeReadBatch' && input.calls.some(call=>call.input.action==='get')) ? 2000 : 20000) });
  }
  return value;
}

async function executeLiveCall(env, identity, name, input, readOnly) {
  if (!LIVE_ENDPOINTS.has(name) && !['__nativeRoutingConfig', '__nativeReadBatch'].includes(name)) throw new Error('Unsupported Admin operation.');
  const token = String(env.TGCLOUD_TOKEN || '');
  if (!/^app8830494959:[A-Za-z0-9_-]+$/.test(token)) throw new Error('Authoritative Admin service is not configured.');
  const base = 'https://cloud.telegram.org/app8830494959/manage';
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let nativeRoute;
  if(name==='createPosOrder'&&input.mode==='delivery') {
    try {nativeRoute=(await nativeDeliveryRoute(env,identity,input)).route;}
    catch(error){if(readOnly)throw error;}
  }
  if (!liveSources || Date.now() - liveSourcesAt > 60000) {
    const sourceCache = typeof caches !== 'undefined' ? caches.default : undefined;
    const sourceKey = new Request('https://prime-admin-gateway.jerome-businessplatform.workers.dev/__internal/source-bundle');
    const cachedSources = sourceCache ? await sourceCache.match(sourceKey) : undefined;
    if (cachedSources) {
      liveSources = await cachedSources.json();
      liveSourcesAt = Date.now();
    }
  }
  if (!liveSources || Date.now() - liveSourcesAt > 60000) {
    let result;
    for (let attempt = 0; attempt < 3; attempt++) {
      result = await runLiveRequest(`${base}/get`, { headers: auth, redirect: 'manual' });
      if (result.response.status !== 429 && !/too many requests/i.test(String(result.body.description || ''))) break;
    }
    const { response, body } = result;
    if (!response.ok || !body.ok || !body.result?.canonical_modules) throw new Error('Authoritative source modules are unavailable.');
    liveSources = body.result.canonical_modules;
    liveSourcesAt = Date.now();
    if (typeof caches !== 'undefined') await caches.default.put(new Request('https://prime-admin-gateway.jerome-businessplatform.workers.dev/__internal/source-bundle'), new Response(JSON.stringify(liveSources), {headers:{'Cache-Control':'max-age=60','Content-Type':'application/json'}}));
  }
  const moduleName = name === 'getPosBootstrap' ? 'nativePosBootstrap' : name === '__nativeRoutingConfig' ? 'nativeRoutingConfig' : name === '__nativeReadBatch' ? 'nativeReadBatch' : name;
  const sources = name === 'getPosBootstrap' ? { ...liveSources, 'endpoints/nativePosBootstrap': POS_BOOTSTRAP_SOURCE } : name === '__nativeRoutingConfig' ? { ...liveSources, 'endpoints/nativeRoutingConfig': ROUTING_CONFIG_SOURCE } : name === '__nativeReadBatch' ? { ...liveSources, 'endpoints/nativeReadBatch': readBatchSource(input.calls) } : liveSources;
  if (!Object.hasOwn(sources, `endpoints/${moduleName}`)) throw new Error(`Admin endpoint ${name} is unavailable.`);
  for (let attempt = 0; attempt < 3; attempt++) {
  const { response, body } = await runLiveRequest(`${base}/run`, {
    method: 'POST', headers: auth, redirect: 'manual',
    body: JSON.stringify({ module: `endpoints/${moduleName}`, sources, args: input, ctx: { initData: { user: { id: Number(identity.id) } }, ...(nativeRoute?{nativeRoute}:{}) } }),
  });
  const message = String(body.description || 'Authoritative Admin request failed.');
  if (readOnly && attempt < 2 && (response.status === 429 || /too many requests/i.test(message))) {
    const seconds = Number(response.headers.get('retry-after') || message.match(/retry after\s+(\d+(?:\.\d+)?)/i)?.[1] || 5);
    if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 20) {
      await new Promise(resolve => setTimeout(resolve, seconds * 1000 + 250));
      continue;
    }
  }
  if (!response.ok || !body.ok) throw new Error(String(body.description || 'Authoritative Admin request failed.'));
  return body.result?.result;
  }
}

async function collectLiveAlerts(env) {
  if (!env.TGCLOUD_TOKEN || !env.ADMIN_DB) return;
  const id = String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',')[0];
  await env.ADMIN_DB.prepare('CREATE TABLE IF NOT EXISTS native_alert_state (id TEXT PRIMARY KEY, signature TEXT NOT NULL)').run();
  const calls = ['manageOrders','manageSupportTickets'].map(name=>({name,input:{action:'list'}}));
  const results = await liveCall(env,{id},'__nativeReadBatch',{calls},true);
  for (const [index, kind] of [[0, 'order'], [1, 'support']]) {
    if (results[index]?.error) throw new Error(results[index].error);
    const result = results[index]?.data;
    const rows = kind === 'order' ? result?.orders : result?.tickets;
    if (!Array.isArray(rows)) throw new Error('Invalid notification source response.');
    const previous = await env.ADMIN_DB.prepare('SELECT signature FROM native_alert_state WHERE id=?').bind(`baseline:${kind}`).first();
    let signatures = {};
    try { signatures = JSON.parse(previous?.signature || '{}'); } catch {}
    const events = [];
    const next = { ...signatures };
    for (const row of rows) {
      if (!row?.id) continue;
      const signature = JSON.stringify([row.updatedAt, row.version, row.status, row.paymentStatus, row.lastMessage]);
      next[row.id] = signature;
      if (previous && signatures[row.id] !== signature) {
        const version = await hmac('prime-alert-version', signature);
        events.push([`${kind}:${row.id}:${version}`, kind, row.id,
          kind === 'order' ? 'Order update' : 'Support update',
          kind === 'order' ? `Order ${row.orderNumber || row.id} requires review.` : 'A customer support ticket has an update.',
          JSON.stringify({ view: kind === 'order' ? 'orders' : 'support', orderId: kind === 'order' ? row.id : '' }), Date.now()]);
      }
    }
    for (let offset = 0; offset < events.length; offset += 10) {
      const batch = events.slice(offset, offset + 10);
      await env.ADMIN_DB.prepare(`INSERT OR IGNORE INTO projection_notifications(id,kind,entity_id,title,body,payload,created_at) VALUES ${batch.map(() => '(?,?,?,?,?,?,?)').join(',')}`).bind(...batch.flat()).run();
    }
    await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_alert_state(id,signature) VALUES(?,?)').bind(`baseline:${kind}`, JSON.stringify(next)).run();
  }
  await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_alert_state(id,signature) VALUES(?,?)').bind('lastCollectedAt', String(Date.now())).run();
  await refreshRoutingConfig(env,{id});
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function verifySync(request, env, body) {
  const secret = String(env.SYNC_SECRET || '').trim();
  const timestamp = String(request.headers.get('x-prime-sync-timestamp') || '').trim();
  const signature = String(request.headers.get('x-prime-sync-signature') || '').trim().toLowerCase();
  const age = Date.now() - Number(timestamp);
  if (!secret || !/^\d{13}$/.test(timestamp) || !Number.isFinite(age) || Math.abs(age) > 5 * 60 * 1000 || !/^[a-f0-9]{64}$/.test(signature)) return false;
  return constantTimeEqual(signature, await hmac(secret, `${timestamp}\n${body}`));
}

async function applySyncBatch(env, payload) {
  const table = String(payload?.table || '');
  const rows = Array.isArray(payload?.rows) ? payload.rows : [];
  if (!SYNC_TABLES.has(table) || rows.length > 250) throw new Error('Invalid synchronization batch');
  const info = await env.ADMIN_DB.prepare(`PRAGMA table_info(${table})`).all();
  const allowed = new Set((info.results || []).map((column) => column.name));
  let imported = 0;
  for (const sourceRow of rows) {
    const hasMediaContent = Object.prototype.hasOwnProperty.call(sourceRow || {}, 'content_base64');
    const row = Object.fromEntries(Object.entries(sourceRow || {}).filter(([key]) => allowed.has(key)));
    if (table === 'media_assets' && !hasMediaContent) row.content_base64 = '';
    const columns = Object.keys(row);
    if (!columns.length) continue;
    const values = columns.map((column) => {
      const value = row[column];
      return value && typeof value === 'object' ? JSON.stringify(value) : value == null ? null : value;
    });
    const entityId = String(row.id || row.order_id || row.key || '');
    const previous = entityId ? await env.ADMIN_DB.prepare(`SELECT updated_at AS updatedAt FROM ${table} WHERE ${SYNC_KEYS[table] || 'id'} = ? LIMIT 1`).bind(entityId).first() : null;
    const placeholders = columns.map(() => '?').join(',');
    const key = SYNC_KEYS[table] || 'id';
    const updates = columns.filter((column) => column !== key && !(table === 'media_assets' && column === 'content_base64' && !hasMediaContent)).map((column) => `${column}=excluded.${column}`).join(',');
    const statement = updates
      ? `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ON CONFLICT(${key}) DO UPDATE SET ${updates}`
      : `INSERT OR IGNORE INTO ${table} (${columns.join(',')}) VALUES (${placeholders})`;
    await env.ADMIN_DB.prepare(statement).bind(...values).run();
    const changed = !previous || String(previous.updatedAt || '') !== String(row.updated_at || '');
    if (!env.TGCLOUD_TOKEN && changed && (table === 'orders' || table === 'support_tickets')) {
      const kind = table === 'orders' ? 'order' : 'support';
      const title = table === 'orders' ? 'New order activity' : 'New support activity';
      const body = table === 'orders' ? `Order ${row.order_number || entityId} requires review.` : `Support ticket ${entityId} was updated.`;
      await env.ADMIN_DB.prepare('INSERT OR IGNORE INTO projection_notifications (id,kind,entity_id,title,body,payload,created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(`${kind}:${entityId}:${row.updated_at || Date.now()}`, kind, entityId, title, body, JSON.stringify({ view: kind === 'order' ? 'orders' : 'support', orderId: kind === 'order' ? entityId : '' }), Date.now()).run();
    }
    imported += 1;
  }
  await env.ADMIN_DB.prepare('INSERT INTO projection_sync_runs (source_name,table_name,row_count,cursor,status,error,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(String(payload?.source || 'tgcloud'), table, imported, String(payload?.cursor || ''), 'ok', '', Date.now()).run();
  return imported;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: headers() });
}

async function posInvoice(env, request, identity) {
  const input = await request.json().catch(() => ({}));
  try { return json(await liveCall(env, identity, 'sendPosInvoice', input)); }
  catch (error) { return json({ error: String(error?.message || 'POS invoice request failed.') }, 502); }
}

function camelKey(key) {
  return String(key).replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

function camelize(value) {
  if (Array.isArray(value)) return value.map(camelize);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [camelKey(key), camelize(item)]));
}

function normalizeProjectionRow(table, row) {
  if (!row) return null;
  const value = camelize(row);
  const parse = (key, fallback) => {
    if (typeof value[key] !== 'string') return;
    try { value[key] = JSON.parse(value[key]); } catch { value[key] = fallback; }
  };
  if (table === 'products') {
    parse('bundleConfig', {}); parse('tags', []); parse('gallery', []);
    if (!Array.isArray(value.variants) && Array.isArray(value.bundleConfig?.variants)) value.variants = value.bundleConfig.variants;
  }
  if (table === 'orders') { parse('items', []); parse('deliveryAddress', {}); parse('chargesBreakdown', []); parse('workflow', {}); parse('fingerprintSnapshot', {}); parse('matchingIdentifiers', []); parse('ocrAnalysis', {}); }
  if (table === 'support_tickets') parse('messages', []);
  if (table === 'support_tickets') {
    for (const key of ['createdAt', 'updatedAt']) if (Number(value[key]) < 1e12) value[key] = Number(value[key]) * 1000;
    value.messages = Array.isArray(value.messages) ? value.messages.filter((message) => message && message.id) : [];
  }
  if (table === 'promos') {
    let metadata = {};
    try { metadata = JSON.parse(value.description || '{}'); } catch {}
    if (metadata && typeof metadata === 'object' && !Array.isArray(metadata) && Object.hasOwn(metadata, 'voucherType')) {
      Object.assign(value, metadata, { description: String(metadata.realDescription || '') });
    }
  }
  for (const key of ['isActive', 'isPublished', 'isDefault', 'featured']) {
    if (Object.hasOwn(value, key)) value[key] = value[key] === true || value[key] === 1 || value[key] === '1';
  }
  return value;
}

async function verifySession(value, env) {
  const session = String(value || '').trim();
  if (!session) return null;
  try {
    const response = await fetch('https://auth.codespacelabs.online/session', {
      headers: { Authorization: `Bearer ${session}` },
      cf: { cacheTtl: 0, cacheEverything: false },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.authenticated !== true || body?.identity?.role !== 'admin') return null;
    return { id: String(body.identity.id || ''), role: 'admin', authMethod: 'auth_worker_session' };
  } catch {
    return null;
  }
}

async function requireAdmin(request, env) {
  const authorization = request.headers.get('authorization') || '';
  return verifySession(authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '', env);
}

function limitFor(url) {
  const raw = Number(url.searchParams.get('limit') || PAGE_SIZE);
  return Number.isInteger(raw) ? Math.max(1, Math.min(PAGE_SIZE, raw)) : PAGE_SIZE;
}

export default {
  async scheduled(controller, env, context) {
    context.waitUntil(collectLiveAlerts(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });
    if (request.method !== 'GET' && !(request.method === 'POST' && ['/v1/rpc', '/v1/rpc-batch', '/v1/pos-invoice', '/v1/media-upload', '/v1/sync/batch'].includes(url.pathname))) return json({ error: 'Method not allowed' }, 405);
    if (url.pathname === '/health') return json({ ok: true, service: 'prime-admin-gateway', database: Boolean(env.ADMIN_DB) });
    if (url.pathname === '/session') {
      const identity = await requireAdmin(request, env);
      return identity
        ? json({ authenticated: true, isAdmin: true, tgUserId: identity.id, user: identity })
        : json({ authenticated: false }, 401);
    }
    if (url.pathname === '/v1/sync/batch') {
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const body = await request.text();
      if (!(await verifySync(request, env, body))) return json({ error: 'Invalid synchronization signature' }, 401);
      try {
        const imported = await applySyncBatch(env, JSON.parse(body));
        return json({ data: { ok: true, imported, table: JSON.parse(body).table } });
      } catch (error) {
        return json({ error: String(error?.message || 'Synchronization failed') }, 400);
      }
    }
    if (url.pathname === '/v1/sync/status') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const result = await env.ADMIN_DB.prepare('SELECT table_name AS tableName, SUM(row_count) AS rows, MAX(created_at) AS lastSyncAt, MAX(status) AS status FROM projection_sync_runs GROUP BY table_name ORDER BY table_name').all();
      return json({ data: { automatic: Boolean(env.SYNC_SECRET), tables: result.results || [] } });
    }
    if (url.pathname === '/v1/rpc-batch' && request.method === 'POST') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').includes(identity.id)) return json({ error: 'Admin access required' }, 403);
      const input = await request.json().catch(() => null);
      if (!Array.isArray(input?.calls) || !input.calls.length || input.calls.length > 24 || !input.calls.every(canBatchRead)) return json({error:'Invalid read batch'},400);
      try { return json({data:await liveCall(env,identity,'__nativeReadBatch',input)}); }
      catch(error){return json({error:String(error?.message||'Admin reads failed')},502);}
    }
    if (url.pathname === '/v1/rpc' && request.method === 'POST') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').includes(identity.id)) return json({ error: 'Admin access required' }, 403);
      const input = await request.json().catch(() => null);
      if (!input || !LIVE_ENDPOINTS.has(input.name) || !input.input || typeof input.input !== 'object' || Array.isArray(input.input)) return json({ error: 'Invalid Admin operation' }, 400);
      if (input.name === 'getTelegramSession') return json({ data: { authenticated: true, sessionReady: true, isAdmin: true, tgUserId: identity.id, user: identity } });
      if (input.name === 'geoapifyAddress') {
        try { return json({ data: await nativeAddressSearch(env, identity, input.input) }); }
        catch (error) { return json({error: String(error?.message || 'Address lookup failed.')}, 502); }
      }
      if (input.name === 'createPosOrder' && input.input.action === 'deliveryQuote') {
        try {return json({data:await nativeDeliveryQuote(env,identity,input.input)});}
        catch(error){return json({error:String(error?.message||'Delivery quote failed.')},502);}
      }
      try { return json({ data: await liveCall(env, identity, input.name, input.input) }); }
      catch (error) { return json({ error: String(error?.message || 'Admin operation failed') }, 502); }
    }
    if (url.pathname === '/v1/notifications') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const since = Math.max(0, Number(url.searchParams.get('since') || 0) || 0);
      const after = String(url.searchParams.get('after') || '');
      const result = await env.ADMIN_DB.prepare('SELECT id,kind,entity_id AS entityId,title,body,payload,created_at AS createdAt FROM projection_notifications WHERE created_at > ? OR (created_at = ? AND id > ?) ORDER BY created_at ASC,id ASC LIMIT 50').bind(since, since, after).all();
      return json({ data: (result.results || []).map((row) => { try { row.payload = JSON.parse(row.payload || '{}'); } catch { row.payload = {}; } return row; }) });
    }
    if (url.pathname === '/v1/pos-invoice' && request.method === 'POST') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      return await posInvoice(env, request, identity);
    }
    if (url.pathname === '/v1/admin-read') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      const name = url.searchParams.get('name') || '';
      const action = url.searchParams.get('action') || '';
      const readOnly = action === 'list' || action === 'status' || action === 'capabilities' || action === '';
      if (!readOnly) return json({ error: `${name} ${action} is not migrated to the native gateway yet.` }, 501);
      const defaults = {
        manageNotifications: { notifications: [] },
        manageDeviceSecurity: action === 'capabilities' ? { capabilities: [] } : { devices: [], sessions: [] },
        manageSmsEvidence: { configured: false },
        manageStoryCampaigns: { campaigns: [] },
        manageVideos: [],
        manageAutomation: [],
        manageOcrSettings: { googleVisionConfigured: false, ocrSpaceConfigured: false, provider: 'ocr_space' },
        manageIplocateSettings: { configured: false },
        manageTomtomSettings: { configured: false },
      };
      return json({ data: defaults[name] ?? {} });
    }

    if (url.pathname === '/v1/device-security') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const action = url.searchParams.get('action') || 'staffDetail';
      if (action === 'capabilities') return json({ data: { contextKeys: [], requestKeys: ['authorization'], metadataKeys: [], ipStatus: 'Server IP is available only in source security records.' } });
      const customerId = String(url.searchParams.get('customerId') || '').trim();
      const rows = customerId
        ? await env.ADMIN_DB.prepare('SELECT d.* FROM device_registrations d LEFT JOIN customers c ON c.tg_user_id = d.telegram_user_id OR c.id = d.telegram_user_id WHERE c.id = ? OR c.tg_user_id = ? ORDER BY d.last_seen_at DESC LIMIT 100').bind(customerId, customerId).all()
        : await env.ADMIN_DB.prepare('SELECT * FROM device_registrations ORDER BY last_seen_at DESC LIMIT 100').all();
      const devices = (rows.results || []).map((row) => {
        let metadata = {}; try { metadata = JSON.parse(row.metadata || '{}'); } catch {}
        return { id: row.id, installationId: row.installation_id, fingerprintId: row.fingerprint_id, riskScore: Number(row.risk_score || 0), trustStatus: row.trust_status || 'observed', firstSeenAt: Number(row.first_seen_at || 0), lastSeenAt: Number(row.last_seen_at || 0), metadata };
      });
      return json({ data: { devices, sessions: [], events: [], retentionDays: 365, preciseCoordinatesStored: false, serverIpAvailable: devices.some((device) => Boolean(device.metadata?.clientObservedIp)) } });
    }
    if (url.pathname === '/v1/media-content') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const id = String(url.searchParams.get('id') || '').trim();
      const row = await env.ADMIN_DB.prepare('SELECT id,content_type,size,content_base64 FROM media_assets WHERE id = ? AND visibility = ? LIMIT 1').bind(id, 'public').first();
      if (!row) return json({ error: 'Media not found' }, 404);
      const chunkSize = 192 * 1024;
      const index = Number(url.searchParams.get('chunkIndex') || 0);
      const bytes = Number(row.size);
      const count = Math.ceil(bytes / chunkSize);
      if (!Number.isInteger(index) || index < 0 || index >= count) return json({ error: 'Invalid media transfer part' }, 400);
      const start = Math.floor(index * chunkSize / 3) * 4;
      const end = Math.ceil(Math.min(bytes, (index + 1) * chunkSize) / 3) * 4;
      return json({ id: row.id, contentType: row.content_type, size: bytes, chunkIndex: index, chunkCount: count, base64: String(row.content_base64).slice(start, end) });
    }
    if (url.pathname === '/v1/media-upload') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const input = await request.json().catch(() => ({}));
      const id = String(input.id || '').trim();
      const bucket = input.action === 'uploadProductImage' ? 'product-images' : String(input.bucket || '').trim();
      const contentType = String(input.contentType || '');
      const encoded = String(input.data || '');
      if (!/^img-[A-Za-z0-9_-]{8,80}$/.test(id) || !['product-images','media-gallery','courier-logos','payment-method-logos','payment-qr-codes'].includes(bucket) || !['image/jpeg','image/png'].includes(contentType) || !/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 1250000) return json({ error: 'Invalid or oversized image upload.' }, 400);
      const size = Math.floor(encoded.length * 3 / 4);
      await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO media_assets (id,bucket,path,content_type,size,visibility,content_base64,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,bucket,`${id}.${contentType === 'image/png' ? 'png' : 'jpg'}`,contentType,size,'public',encoded,Date.now(),Date.now()).run();
      return json({ data: { success: true, id, bucket, reference: `tgmedia:${id}`, contentType, size } });
    }
    if (url.pathname === '/v1/media-assets') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const result = await env.ADMIN_DB.prepare('SELECT id,bucket,path,content_type,size,visibility,created_at,updated_at FROM media_assets ORDER BY created_at DESC LIMIT 500').all();
      return json({ data: (result.results || []).map((row) => camelize(row)) });
    }

    if (url.pathname === '/v1/support-tickets') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const action = url.searchParams.get('action') || 'list';
      const ticketId = String(url.searchParams.get('id') || '').trim();
      const mapTicket = (row) => {
        const ticket = normalizeProjectionRow('support_tickets', row);
        ticket.messages = Array.isArray(ticket.messages) ? ticket.messages : [];
        ticket.unread = Number(ticket.staffSeenVersion || 0) < Number(ticket.version || 0);
        return ticket;
      };
      if (action === 'detail' && ticketId) {
        const row = await env.ADMIN_DB.prepare('SELECT * FROM support_tickets WHERE id = ? LIMIT 1').bind(ticketId).first();
        return json({ data: { ticket: row ? mapTicket(row) : null } });
      }
      const result = await env.ADMIN_DB.prepare('SELECT * FROM support_tickets ORDER BY updated_at DESC LIMIT 500').all();
      const tickets = (result.results || []).map(mapTicket);
      return json({ data: { tickets, total: tickets.length, unread: tickets.filter((ticket) => ticket.unread).length, nextCursor: null } });
    }

    const table = READ_ROUTES.get(url.pathname);
    if (!table) return json({ error: 'Not found' }, 404);
    const identity = await requireAdmin(request, env);
    if (!identity) return json({ error: 'Admin authentication required' }, 401);
    if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);

    const limit = limitFor(url);
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
    if (table === 'orders' && url.searchParams.get('action') === 'get') {
      const orderId = String(url.searchParams.get('orderId') || '').trim();
      if (!orderId) return json({ error: 'Order ID is required' }, 400);
      const result = await env.ADMIN_DB.prepare('SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1').bind(orderId, orderId).all();
      return json({ data: camelize(result.results?.[0] || null) });
    }
    const result = await env.ADMIN_DB.prepare(`SELECT * FROM ${table} ORDER BY ${table === 'orders' ? 'created_at' : 'updated_at'} DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
    const data = (result.results || []).map((row) => normalizeProjectionRow(table, row));
    if (table === 'couriers') {
      for (const courier of data) {
        const settings = await env.ADMIN_DB.prepare('SELECT value FROM system_settings WHERE key=?').bind(`courier_pricing_${courier.id}`).first();
        try { Object.assign(courier, JSON.parse(settings?.value || '{}')); } catch {}
      }
    }
    return json({ data, pagination: { limit, offset, count: result.results?.length || 0 } });
  },
};
