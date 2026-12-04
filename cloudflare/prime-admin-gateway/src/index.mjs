import {scheduledSnapshot} from './scheduled-management.mjs';
import {executeRuntime,runtimeStatus,beginRuntimeLink,completeRuntimeLink} from './runtime.mjs';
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
// The APK uses the same deployed endpoints and their authorization as the Mini App.
const LIVE_ENDPOINTS = new Set([
  'health',
  'analyzePaymentReceipt',
  'confirmOrderReceived',
  'convertPointsToCredits',
  'createOrder',
  'createPaymentSession',
  'createPosOrder',
  'geoapifyAddress',
  'getActivePromos',
  'getCatalog',
  'getDeliveryQuote',
  'getMediaContent',
  'getMyAccount',
  'getMyOrderQueuePosition',
  'getMyOrders',
  'getMyTelegramPhoto',
  'getMyTier',
  'getPublicCharges',
  'getPublicCouriers',
  'getPublicOrderQueue',
  'getPublicPaymentMethods',
  'getPublicSupportFaqs',
  'getPublicVideos',
  'getTelegramSession',
  'manageAutomation',
  'manageCharges',
  'manageCouriers',
  'manageCustomers',
  'manageDeviceSecurity',
  'manageIplocateSettings',
  'manageMediaAssets',
  'manageMyOrder',
  'manageNotifications',
  'manageOcrSettings',
  'manageOrders',
  'managePaymentMethods',
  'manageProducts',
  'managePromos',
  'manageSmsEvidence',
  'manageStoryCampaigns',
  'manageSupportFaqs',
  'manageSupportTickets',
  'manageTomtomSettings',
  'manageVideos',
  'manageWarehouses',
  'mediaEngagement',
  'mediaTakedownRequests',
  'sendPosInvoice',
  'sendSecretaryBroadcast',
  'sendVoucherToTelegram',
  'setShopMenuButton',
  'supportTickets',
  'transferStoreCredits',
  'uploadPaymentImage',
  'uploadPaymentProof',
  'uploadPaymentReceipt',
  'validatePromo',
  'validateReferral',
  'getPosBootstrap',
]);

const liveReads = new Map();
let liveReadGeneration = 0;
let routingConfig;
const roadRoutes = new Map();

async function refreshRoutingConfig(env,identity) {
  const value = await executeRuntime(env,identity,'__nativeRoutingConfig',{});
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
  if (['autocomplete', 'businessAutocomplete'].includes(action)) return liveCall(env, identity, 'geoapifyAddress', input);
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
function canBatchRead(call) {
  return call && LIVE_ENDPOINTS.has(call.name) && call.input && typeof call.input === 'object' && !Array.isArray(call.input)
    && !['geoapifyAddress','createPosOrder','getTelegramSession','getPosBootstrap'].includes(call.name)
    && (((call.name.startsWith('manage') || ['sendPosInvoice','mediaTakedownRequests'].includes(call.name)) && ['list','get','status','posList'].includes(String(call.input.action || ''))) || ['getCatalog','getPublicOrderQueue','getPublicPaymentMethods','getPublicCharges','getPublicSupportFaqs','getPublicVideos'].includes(call.name));
}

async function liveCall(env, identity, name, input, fresh = false) {
  const action = String(input?.action || '');
  const posQuote = name === 'createPosOrder' && ['quote', 'deliveryQuote'].includes(action);
  const readOnly = (['supportTickets','manageSupportTickets'].includes(name)&&action==='attachmentContent') || name === '__nativeReadBatch' || name === 'getMediaContent' || posQuote || (name === 'manageCustomers' && ['posList','detail'].includes(action)) || canBatchRead({name,input}) || name === 'getPosBootstrap';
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
  if (!LIVE_ENDPOINTS.has(name) && !['__nativeRoutingConfig','__nativeReadBatch'].includes(name)) throw new Error('Unsupported Admin operation.');
  if (name === 'health' && !['getStoreStatus','setStoreStatus'].includes(input.action)) throw new Error('Unsupported Admin operation.');
  let route = null;
  if (name === 'createPosOrder' && input.mode === 'delivery') {
    try { route = (await nativeDeliveryRoute(env,identity,input)).route; }
    catch(error) { if (readOnly) throw error; }
  }
  return executeRuntime(env,identity,name,input,route,readOnly);
}

export function adminAlertState(kind, row) {
  return JSON.stringify([String(row.status || ''), String(row.paymentStatus || ''),
    kind === 'order' ? String(row.workflow?.stage || '') : String(typeof row.lastMessage === 'object' ? row.lastMessage?.id || row.lastMessage?.text || '' : row.lastMessage || '')]);
}
export function adminAlertText(kind, row) {
  if (kind !== 'order') return {title:'Customer Support Update',body:'Ticket ' + (row.ticketNumber || row.id) + ': ' + (row.status || 'New customer message')};
  const status=String(row.status || 'Pending'), payment=String(row.paymentStatus || 'Unpaid');
  const action=/pending|review/i.test(status) ? 'Open Orders to review.' : /unpaid|adjustment/i.test(payment) ? 'Payment is awaiting verification.' : 'Order status changed.';
  return {title:'Order ' + (row.orderNumber || row.id) + ' · ' + status,
    body:status + ' · ' + payment + '. ' + action};
}

async function collectLiveAlerts(env) {
  if (!env.NATIVE_RUNTIME_SECRET || !env.ADMIN_DB) return;
  const adminIds = String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',');
  const available = await env.ADMIN_DB.prepare('SELECT user_id FROM native_runtime_credentials WHERE expires_at>? ORDER BY expires_at DESC').bind(Date.now()).all();
  const connected = (available.results || []).find(row=>adminIds.includes(row.user_id));
  const id = connected?.user_id || adminIds[0];
  await env.ADMIN_DB.prepare('CREATE TABLE IF NOT EXISTS native_alert_state (id TEXT PRIMARY KEY, signature TEXT NOT NULL)').run();
  const calls = ['manageOrders','manageSupportTickets'].map(name=>({name,input:{action:'list'}}));
  const fallback = connected ? null : await scheduledSnapshot(env,id);
  if (!connected && !fallback) return;
  if(connected){try{await liveCall(env,{id},'createPaymentSession',{provider:'paypal',action:'reconcile'},true);}catch{console.warn('PayPal background verification deferred.');}}
  const results = connected ? await liveCall(env,{id},'__nativeReadBatch',{calls},true) : fallback.results;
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
      const signature = adminAlertState(kind, row);
      next[row.id] = signature;
      let legacy = false;
      try { legacy = JSON.parse(signatures[row.id] || '[]').length === 5; } catch {}
      // Timestamp/version-only maintenance updates are silent. Rebaseline legacy signatures once.
      if (previous && !legacy && signatures[row.id] !== signature) {
        const version = await hmac('prime-alert-version', signature + ':' + String(row.updatedAt || Date.now()));
        const text = adminAlertText(kind,row);
        events.push([`${kind}:${row.id}:${version}`, kind, row.id, text.title, text.body,
          JSON.stringify({ alertPolicy:2, view: kind === 'order' ? 'orders' : 'support', orderId: kind === 'order' ? row.id : '' }), Date.now()]);
      }
    }
    for (let offset = 0; offset < events.length; offset += 10) {
      const batch = events.slice(offset, offset + 10);
      await env.ADMIN_DB.prepare(`INSERT OR IGNORE INTO projection_notifications(id,kind,entity_id,title,body,payload,created_at) VALUES ${batch.map(() => '(?,?,?,?,?,?,?)').join(',')}`).bind(...batch.flat()).run();
    }
    await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_alert_state(id,signature) VALUES(?,?)').bind(`baseline:${kind}`, JSON.stringify(next)).run();
  }
  await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_alert_state(id,signature) VALUES(?,?)').bind('lastCollectedAt', String(Date.now())).run();
  if (connected) await refreshRoutingConfig(env,{id});
  else if (fallback.routing?.apiKey) {routingConfig={...fallback.routing,expiresAt:Date.now()+900000,loadedAt:Date.now()};await env.ADMIN_DB.prepare('INSERT OR REPLACE INTO native_runtime_config(id,value) VALUES(?,?)').bind('routing',JSON.stringify(routingConfig)).run();}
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
    const previous = entityId ? await env.ADMIN_DB.prepare(`SELECT * FROM ${table} WHERE ${SYNC_KEYS[table] || 'id'} = ? LIMIT 1`).bind(entityId).first() : null;
    const placeholders = columns.map(() => '?').join(',');
    const key = SYNC_KEYS[table] || 'id';
    const updates = columns.filter((column) => column !== key && !(table === 'media_assets' && column === 'content_base64' && !hasMediaContent)).map((column) => `${column}=excluded.${column}`).join(',');
    const statement = updates
      ? `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ON CONFLICT(${key}) DO UPDATE SET ${updates}`
      : `INSERT OR IGNORE INTO ${table} (${columns.join(',')}) VALUES (${placeholders})`;
    await env.ADMIN_DB.prepare(statement).bind(...values).run();
    const normalized = value => ({...value,paymentStatus:value?.payment_status,orderNumber:value?.order_number,lastMessage:value?.last_message});
    const kind = table === 'orders' ? 'order' : 'support';
    const changed = !previous || adminAlertState(kind,normalized(previous)) !== adminAlertState(kind,normalized({...previous,...row}));
    if (!env.NATIVE_RUNTIME_SECRET && changed && (table === 'orders' || table === 'support_tickets')) {
      const kind = table === 'orders' ? 'order' : 'support';
      const {title,body}=adminAlertText(kind,normalized({...previous,...row}));
      await env.ADMIN_DB.prepare('INSERT OR IGNORE INTO projection_notifications (id,kind,entity_id,title,body,payload,created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(`${kind}:${entityId}:${row.updated_at || Date.now()}`, kind, entityId, title, body, JSON.stringify({ alertPolicy:2, view: kind === 'order' ? 'orders' : 'support', orderId: kind === 'order' ? entityId : '' }), Date.now()).run();
    }
    imported += 1;
  }
  await env.ADMIN_DB.prepare('INSERT INTO projection_sync_runs (source_name,table_name,row_count,cursor,status,error,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(String(payload?.source || 'tgcloud'), table, imported, String(payload?.cursor || ''), 'ok', '', Date.now()).run();
  return imported;
}

function json(body, status = 200) {
  if (status===401 && (body?.error==='Admin authentication required' || body?.authenticated===false)) body={...body,code:'NATIVE_AUTH_REQUIRED'};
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

function authUnavailable() {
  return Object.assign(new Error('Admin sign-in service could not be reached. Try again; your current action has not been submitted.'),{code:'NATIVE_AUTH_UNAVAILABLE'});
}
async function verifySession(value, env) {
  const session = String(value || '').trim();
  if (!session) return null;
  let response;
  try {
    response=await fetch('https://auth.codespacelabs.online/session', {
      headers: { Authorization: `Bearer ${session}` },
      cf: { cacheTtl: 0, cacheEverything: false },
      signal:AbortSignal.timeout(10000),
    });
  } catch {throw authUnavailable();}
  const body=await response.json().catch(()=>null);
  if (response.status===401 && body?.authenticated===false) return null;
  if (!response.ok || typeof body?.authenticated!=='boolean') throw authUnavailable();
  if (body.authenticated!==true || body.identity?.role!=='admin') return null;
  if (!String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').map(id=>id.trim()).includes(String(body.identity.id || ''))) return null;
  return {id:String(body.identity.id || ''),role:'admin',authMethod:'auth_worker_session'};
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
    try {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });
    if (request.method !== 'GET' && !(request.method === 'POST' && ['/v1/rpc', '/v1/rpc-batch', '/v1/pos-invoice', '/v1/media-upload', '/v1/sync/batch','/v1/runtime/start','/v1/runtime/complete'].includes(url.pathname))) return json({ error: 'Method not allowed' }, 405);
    if (url.pathname === '/v1/runtime/complete' && request.method === 'POST') {
      try { return json(await completeRuntimeLink(env,await request.json())); }
      catch(error) { return json({error:String(error?.message || 'Connection failed.')},400); }
    }
    if (url.pathname === '/v1/runtime/start' && request.method === 'POST') {
      const identity = await requireAdmin(request,env);
      if (!identity || !String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').includes(identity.id)) return json({error:'Admin access required.'},403);
      return json(await beginRuntimeLink(env,identity));
    }
    if (url.pathname === '/health') {
      let database = false; let schedulerLastRunAt = null;
      try { database = Boolean(await env.ADMIN_DB?.prepare('SELECT 1 AS ok').first()); } catch {}
      if (database) { try { const row = await env.ADMIN_DB.prepare("SELECT signature FROM native_alert_state WHERE id='lastCollectedAt'").first(); schedulerLastRunAt = Number(row?.signature) || null; } catch {} }
      return json({ ok: true, service: 'prime-admin-gateway', database, schedulerLastRunAt, transport:'telegram-runtime' });
    }
    if (url.pathname === '/session') {
      const identity = await requireAdmin(request, env);
      return identity
        ? json({ authenticated: true, isAdmin: true, tgUserId: identity.id, user: identity, ...await runtimeStatus(env,identity) })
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
      catch(error){return json({error:String(error?.message||'Admin reads failed'),code:error?.code,parameters:error?.parameters,type:error?.type},502);}
    }
    if (url.pathname === '/v1/rpc' && request.method === 'POST') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!String(env.ADMIN_TELEGRAM_USER_IDS || '').split(',').includes(identity.id)) return json({ error: 'Admin access required' }, 403);
      const input = await request.json().catch(() => null);
      if (!input || !LIVE_ENDPOINTS.has(input.name) || !input.input || typeof input.input !== 'object' || Array.isArray(input.input)) return json({ error: 'Invalid Admin operation' }, 400);
      if (input.name === 'health' && !['getStoreStatus','setStoreStatus'].includes(input.input.action)) return json({ error: 'Invalid Admin operation' }, 400);
      if (input.name === 'getTelegramSession') return json({ data: { authenticated: true, sessionReady: true, isAdmin: true, tgUserId: identity.id, user: identity } });
      if (input.name === 'geoapifyAddress') {
        try { return json({ data: await nativeAddressSearch(env, identity, input.input) }); }
        catch (error) { return json({error: String(error?.message || 'Address lookup failed.'),code:error?.code,parameters:error?.parameters,type:error?.type}, 502); }
      }
      if (input.name === 'createPosOrder' && input.input.action === 'deliveryQuote') {
        try {return json({data:await nativeDeliveryQuote(env,identity,input.input)});}
        catch(error){return json({error:String(error?.message||'Delivery quote failed.'),code:error?.code,parameters:error?.parameters,type:error?.type},502);}
      }
      try { return json({ data: await liveCall(env, identity, input.name, input.input) }); }
      catch (error) { return json({ error: String(error?.message || 'Admin operation failed'), code:error?.code,parameters:error?.parameters,type:error?.type }, 502); }
    }
    if (url.pathname === '/v1/notifications') {
      const identity = await requireAdmin(request, env);
      if (!identity) return json({ error: 'Admin authentication required' }, 401);
      if (!env.ADMIN_DB) return json({ error: 'Admin database is not configured' }, 503);
      const since = Math.max(0, Number(url.searchParams.get('since') || 0) || 0);
      const after = String(url.searchParams.get('after') || '');
      const result = await env.ADMIN_DB.prepare(`SELECT n.id,n.kind,n.entity_id AS entityId,n.title,n.body,n.payload,n.created_at AS createdAt FROM projection_notifications n WHERE (n.created_at > ? OR (n.created_at = ? AND n.id > ?)) AND n.created_at >= ? AND json_extract(n.payload,'$.alertPolicy')=2 AND NOT EXISTS (SELECT 1 FROM projection_notifications newer WHERE newer.kind=n.kind AND newer.entity_id=n.entity_id AND (newer.created_at>n.created_at OR (newer.created_at=n.created_at AND newer.id>n.id))) ORDER BY n.created_at ASC,n.id ASC LIMIT 50`).bind(since, since, after, Date.now()-10*60*1000).all();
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
      if (!LIVE_ENDPOINTS.has(name) || !canBatchRead({name,input:{action}})) return json({error:'Invalid Admin read'},400);
      try {return json({data:await liveCall(env,identity,name,{action})});}
      catch(error){return json({error:String(error?.message || 'Admin read failed'),code:error?.code,parameters:error?.parameters,type:error?.type},502);}
    }

    if (url.pathname === '/v1/device-security') {
      const identity = await requireAdmin(request,env);
      if (!identity) return json({error:'Admin authentication required'},401);
      const input = {action:url.searchParams.get('action') || 'staffDetail'};
      const customerId = url.searchParams.get('customerId');
      if (customerId) input.customerId=customerId;
      try {return json({data:await liveCall(env,identity,'manageDeviceSecurity',input)});}
      catch(error){return json({error:String(error?.message || 'Device security failed'),code:error?.code,parameters:error?.parameters,type:error?.type},502);}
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
    } catch(error) {
      if(error?.code==='NATIVE_AUTH_UNAVAILABLE')return json({error:error.message,code:error.code},503);
      throw error;
    }
  },
};
