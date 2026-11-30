import { db, EndpointError } from 'sdk';
import { fetch } from 'sdk/fetch';
import { asc, desc, eq } from 'sdk/db';
import { couriers, systemSettings, warehouses } from '../schema.js';
import { calculateDeliveryFee, calculateRoadDistanceFallback } from './delivery-fee.js';
import { getCourierTimeRates, ensureCourierTimeRateColumn } from './ensure-courier-time-rate.js';
import { getCourierPricing } from './courier-pricing.js';

export async function quoteDelivery(destinationLatValue, destinationLonValue, courierId = '', nativeRoute = null, includeConditionRoute = false) {
  await ensureCourierTimeRateColumn();
  const destinationLat = Number(destinationLatValue);
  const destinationLon = Number(destinationLonValue);
  if (destinationLatValue == null || destinationLonValue == null ||
      !Number.isFinite(destinationLat) || destinationLat < -90 || destinationLat > 90 ||
      !Number.isFinite(destinationLon) || destinationLon < -180 || destinationLon > 180) {
    throw new EndpointError('A valid destination is required.', { code: 'INVALID_INPUT' });
  }
  const [warehouseRows, courierRows] = await Promise.all([
    db.select().from(warehouses).where(eq(warehouses.isActive, true))
      .orderBy(desc(warehouses.isDefault), asc(warehouses.sortOrder)).all(),
    db.select().from(couriers).where(eq(couriers.isActive, true))
      .orderBy(asc(couriers.sortOrder)).all(),
  ]);
  const warehouse = warehouseRows.find((row) => row.latitude != null && row.longitude != null &&
    Number.isFinite(Number(row.latitude)) && Number(row.latitude) >= -90 && Number(row.latitude) <= 90 &&
    Number.isFinite(Number(row.longitude)) && Number(row.longitude) >= -180 && Number(row.longitude) <= 180);
  if (!warehouse) throw new EndpointError('No active warehouse with valid coordinates is configured.', { code: 'WAREHOUSE_UNCONFIGURED' });
  if (!courierRows.length) throw new EndpointError('No active couriers are configured.', { code: 'COURIERS_UNAVAILABLE' });
  const courierTimeRates = await getCourierTimeRates();

  const [tomtomKeyRow] = await Promise.all([
    db.select({ value: systemSettings.value }).from(systemSettings)
      .where(eq(systemSettings.key, 'tomtom_api_key')).get(),
  ]);
  const readApiKey = (row) => {
    const value = row?.value;
    return typeof value === 'string' ? value.trim()
      : value && typeof value === 'object' ? String(value.apiKey || '').trim() : '';
  };
  const tomtomApiKey = readApiKey(tomtomKeyRow);
  let distanceKm = null;
  let routeTimeMinutes = null;
  let baselineTimeMinutes = null;
  let trafficModel = 'unavailable';
  let routingSource = 'geodesic-fallback';
  let routeTransport = 'sdk';
  let routePoints = [];
  if (nativeRoute && Number.isFinite(nativeRoute.createdAt) && nativeRoute.createdAt >= Date.now()-180000 && nativeRoute.createdAt <= Date.now()+10000 &&
      Math.abs(nativeRoute.originLat - Number(warehouse.latitude)) <= 0.0000001 && Math.abs(nativeRoute.originLon - Number(warehouse.longitude)) <= 0.0000001 &&
      Math.abs(nativeRoute.destinationLat - destinationLat) <= 0.0000001 && Math.abs(nativeRoute.destinationLon - destinationLon) <= 0.0000001 &&
      Number.isFinite(nativeRoute.distanceKm) && nativeRoute.distanceKm >= 0 &&
      Number.isFinite(nativeRoute.routeTimeMinutes) && nativeRoute.routeTimeMinutes > 0) {
    distanceKm = nativeRoute.distanceKm;
    routeTimeMinutes = nativeRoute.routeTimeMinutes;
    baselineTimeMinutes = nativeRoute.baselineTimeMinutes;
    trafficModel = nativeRoute.trafficModel;
    routingSource = 'route-service';
    routeTransport = 'admin-gateway';
  }
  if (distanceKm === null && tomtomApiKey) {
    try {
      const origin = encodeURIComponent(String(Number(warehouse.latitude)) + ',' + String(Number(warehouse.longitude)));
      const destination = encodeURIComponent(String(destinationLat) + ',' + String(destinationLon));
      const response = await fetch('https://api.tomtom.com/routing/1/calculateRoute/' + origin + ':' + destination +
        '/json?travelMode=motorcycle&traffic=true&computeTravelTimeFor=all&routeType=fastest&key=' + encodeURIComponent(tomtomApiKey));
      if (response.ok) {
        const routeData = await response.json();
        const summary = routeData?.routes?.[0]?.summary;
        const meters = Number(summary?.lengthInMeters);
        const seconds = Number(summary?.travelTimeInSeconds);
        if (Number.isFinite(meters) && meters >= 0 && Number.isFinite(seconds) && seconds > 0) {
          const points = includeConditionRoute ? (routeData?.routes?.[0]?.legs || []).flatMap(leg => leg.points || []) : [];
          if (points.length >= 2 && points.length <= 10000 && points.every(p => validConditionPoint(p.latitude,p.longitude))) routePoints = points.map(p => [Number(p.latitude),Number(p.longitude)]);
          distanceKm = meters / 1000;
          routeTimeMinutes = Math.max(1, Math.round(seconds / 60));
          const historicalSeconds = Number(summary?.historicTrafficTravelTimeInSeconds);
          if (Number.isFinite(historicalSeconds) && historicalSeconds > 0) {
            baselineTimeMinutes = Math.max(1, Math.round(historicalSeconds / 60));
          }
          routingSource = 'route-service';
          const liveDelay = summary?.trafficDelayInSeconds;
          trafficModel = liveDelay != null && Number.isFinite(Number(liveDelay))
            ? 'current-traffic' : 'typical-traffic';
        }
      }
    } catch {
      // Fall back to the existing route source if the live traffic request fails.
    }
  }
  if (distanceKm === null) {
    distanceKm = calculateRoadDistanceFallback(Number(warehouse.latitude), Number(warehouse.longitude), destinationLat, destinationLon);
  }
  distanceKm = Math.round(Math.max(0, distanceKm) * 100) / 100;
  const computedCouriers = [];
  for (const courier of courierRows) {
    const saved = await getCourierPricing(courier.id);
    const pricing = saved;
    const covered = pricing.maxDistanceKm == null || distanceKm <= pricing.maxDistanceKm;
    computedCouriers.push({
    id: courier.id,
    name: courier.name,
    logo: courier.logo || '',
    type: courier.type || 'Standard',
    baseFare: Number(courier.baseFare) || 0,
    firstMile: Number(courier.firstMile) || 0,
    firstMileFee: Number(courier.firstMileFee) || 0,
    exceedingKmFee: Number(courier.exceedingKmFee) || 0,
    surcharge: Number(courier.surcharge) || 0,
    nightDifferential: Number(courier.nightDifferential) || 0,
    timeBasedFeePerMinute: courierTimeRates.get(String(courier.id)) || 0,
    estimatedTravelMinutes: routeTimeMinutes,
    calculatedTimeFee: routeTimeMinutes == null ? 0 : Math.round((courierTimeRates.get(String(courier.id)) || 0) * routeTimeMinutes * 100) / 100,
    maxDistanceKm: pricing.maxDistanceKm,
    coverageAvailable: covered,
    calculatedFee: covered ? calculateDeliveryFee({ ...courier, ...pricing, timeBasedFeePerMinute: courierTimeRates.get(String(courier.id)) || 0 }, distanceKm, routeTimeMinutes) : null,
    distanceKm,
    });
  }
  const selectedId = String(courierId || '').trim();
  const selectedCourier = selectedId ? computedCouriers.find((row) => String(row.id) === selectedId) : computedCouriers.find((row) => row.coverageAvailable !== false) || computedCouriers[0];
  if (selectedId && (!selectedCourier || selectedCourier.coverageAvailable === false)) throw new EndpointError('The selected courier does not cover this distance.', { code: 'COURIER_OUTSIDE_COVERAGE' });
  return {
    warehouse: { id: warehouse.id, name: warehouse.name, address: warehouse.address, lat: Number(warehouse.latitude), lon: Number(warehouse.longitude) },
    distanceKm,
    fee: selectedCourier?.calculatedFee,
    courier: selectedCourier,
    couriers: computedCouriers,
    routingSource,
    routeTransport,
    routeTimeMinutes,
    baselineTimeMinutes,
    trafficModel,
    trafficPricingApplied: selectedCourier.calculatedTimeFee > 0,
    estimated: trafficModel !== 'current-traffic',
    trafficEstimateType: trafficModel,
    ...(includeConditionRoute ? { _routePoints: routePoints } : {}),
  };
}

// These notices never change courier fees, checkout eligibility or order state.
const CONDITIONS_CACHE = 'delivery_conditions_cache';
const cleanConditionText = value => String(value || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
const validConditionPoint = (lat, lon) => lat != null && lon != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;
const conditionTime = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim().replace(' ', 'T');
  const timestamp = Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(text) ? text : text + '+08:00');
  return Number.isFinite(timestamp) ? timestamp : null;
};

async function cachedConditions(key, ttl, loader) {
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.run(`CREATE TABLE IF NOT EXISTS ${CONDITIONS_CACHE} (cache_key TEXT PRIMARY KEY,value_json TEXT,fetched_at INTEGER,expires_at INTEGER NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0)`);
    const old = await db.get(`SELECT * FROM ${CONDITIONS_CACHE} WHERE cache_key=:key`, { ':key': key });
    if (old?.value_json && old.expires_at > now) return { status: 'available', checkedAt: old.fetched_at * 1000, data: JSON.parse(old.value_json) };
    const lease = await db.run(`INSERT INTO ${CONDITIONS_CACHE} (cache_key,expires_at,lease_until) VALUES (:key,0,:lease)
      ON CONFLICT(cache_key) DO UPDATE SET lease_until=:lease WHERE lease_until<=:now RETURNING cache_key`, { ':key': key, ':lease': now + 45, ':now': now });
    if (lease.rowsAffected !== 1) return old?.value_json ? { status: 'stale', checkedAt: old.fetched_at * 1000, data: JSON.parse(old.value_json) } : { status: 'unavailable', checkedAt: null, data: null };
    let data;
    try { data = await loader(); }
    catch {
      await db.run(`UPDATE ${CONDITIONS_CACHE} SET lease_until=:retry WHERE cache_key=:key`, { ':key': key, ':retry': now + 60 });
      return old?.value_json ? { status: 'stale', checkedAt: old.fetched_at * 1000, data: JSON.parse(old.value_json) } : { status: 'unavailable', checkedAt: null, data: null };
    }
    const checkedAt = Math.floor(Date.now() / 1000);
    await db.run(`UPDATE ${CONDITIONS_CACHE} SET value_json=:data,fetched_at=:now,expires_at=:expires,lease_until=0 WHERE cache_key=:key`,
      { ':key': key, ':data': JSON.stringify(data), ':now': checkedAt, ':expires': checkedAt + ttl });
    await db.run(`DELETE FROM ${CONDITIONS_CACHE} WHERE expires_at<:old AND lease_until<=:now`, { ':old': now - 86400, ':now': now });
    return { status: 'available', checkedAt: checkedAt * 1000, data };
  } catch { return { status: 'unavailable', checkedAt: null, data: null }; }
}

// PANaHON mixes lat/lon and lon/lat; projected coordinates are explicitly unsupported.
export function advisoryPolygons(shape) {
  try {
    let value = typeof shape === 'string' ? JSON.parse(shape) : shape;
    const point = p => Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number' && typeof p[1] === 'number';
    const ring = r => Array.isArray(r) && r.length >= 3 && r.every(point);
    const polygon = p => Array.isArray(p) && p.length > 0 && p.every(ring);
    if (ring(value)) value = [[value]];
    else if (polygon(value)) value = [value];
    if (!Array.isArray(value) || !value.length || !value.every(polygon)) return null;
    const normalized = value.map(p => p.map(r => r.map(pair => {
      if (pair[0] >= 4 && pair[0] <= 22 && pair[1] >= 115 && pair[1] <= 128) return [pair[0], pair[1]];
      if (pair[1] >= 4 && pair[1] <= 22 && pair[0] >= 115 && pair[0] <= 128) return [pair[1], pair[0]];
      throw Error('Unsupported projection');
    })));
    return normalized;
  } catch { return null; }
}

function conditionInRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ay, ax] = ring[i], [by, bx] = ring[j];
    if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
const conditionInPolygons = (lat, lon, polygons) => polygons.some(p => conditionInRing(lat, lon, p[0]) && !p.slice(1).some(hole => conditionInRing(lat, lon, hole)));

export function matchPagasaAdvisories(body, locations, now = Date.now()) {
  if (body?.success !== true || !Array.isArray(body?.data?.alert_data)) throw Error('Invalid advisory response');
  const alerts = [], seen = new Set(); let limited = false;
  for (const row of body.data.alert_data) {
    if (!['RAINFALL', 'THUNDERSTORM', 'FLOOD', 'TROPICAL_CYCLONE'].includes(row?.event)) continue;
    const issuedAt = conditionTime(row.issued_date), expiresAt = conditionTime(row.valid_date);
    if (!issuedAt || !expiresAt || expiresAt <= now || issuedAt > now + 300000 || expiresAt < issuedAt) continue;
    if (!Array.isArray(row.provinces) || !row.provinces.length) { limited = true; continue; }
    for (const area of row.provinces) {
      const polygons = advisoryPolygons(area.shape);
      if (!polygons) { limited = true; continue; }
      for (const location of locations) {
        if (!conditionInPolygons(location.lat, location.lon, polygons)) continue;
        const level = cleanConditionText(area.type).toLowerCase();
        const id = [row.identifier, location.scope, area.psgc_code || area.geocode || area.municipality || area.province, level].join(':');
        if (seen.has(id)) continue;
        seen.add(id);
        alerts.push({ id, title: cleanConditionText(row.headline || row.event), event: row.event, level,
          location: cleanConditionText([area.municipality, area.province].filter(Boolean).join(', ')), scope: location.scope,
          issuedAt, expiresAt, publisher: cleanConditionText(row.published_by || 'PAGASA') });
      }
    }
  }
  const rank = { red: 4, orange: 3, yellow: 2, affecting: 1, expecting: 0 };
  alerts.sort((a,b) => (rank[b.level] ?? 1) - (rank[a.level] ?? 1) || b.issuedAt - a.issuedAt);
  return { alerts: alerts.slice(0, 8), limited };
}

export function roadReportDistanceMeters(point, route) {
  const scale = 111320, xScale = scale * Math.cos(point[0] * Math.PI / 180);
  let shortest = Infinity;
  for (let i = 1; i < route.length; i++) {
    const ax = (route[i-1][1] - point[1]) * xScale, ay = (route[i-1][0] - point[0]) * scale;
    const bx = (route[i][1] - point[1]) * xScale, by = (route[i][0] - point[0]) * scale;
    const dx = bx-ax, dy = by-ay, length = dx*dx+dy*dy;
    const t = length ? Math.max(0,Math.min(1,-(ax*dx+ay*dy)/length)) : 0;
    shortest = Math.min(shortest, Math.hypot(ax+t*dx, ay+t*dy));
  }
  return shortest;
}

export function matchWazeReports(body, route, now = Date.now()) {
  const data = body?.data;
  const rows = Array.isArray(data) ? data : data?.alerts;
  if (!Array.isArray(rows)) throw Error('Invalid road report response');
  const reports = [], seen = new Set();
  const hasRoute = route.length >= 2;
  for (const row of rows) {
    const flood = String(row.subtype || row.alert_subtype || '').toUpperCase() === 'HAZARD_WEATHER_FLOOD';
    const closure = String(row.type || '').toUpperCase() === 'ROAD_CLOSED';
    if ((!flood && !closure) || !validConditionPoint(row.latitude, row.longitude)) continue;
    const stamp = typeof row.publish_datetime_utc === 'string' ? row.publish_datetime_utc.trim() : '';
    const reportedAt = stamp ? conditionTime(/[zZ]$|[+-]\d\d:\d\d$/.test(stamp) ? stamp : stamp + 'Z') : null;
    if (reportedAt && reportedAt > now + 300000) continue;
    const point = [Number(row.latitude), Number(row.longitude)];
    if (hasRoute && roadReportDistanceMeters(point, route) > 250) continue;
    const id = String(row.alert_id || `${row.type}:${row.subtype}:${point}`);
    if (seen.has(id)) continue;
    seen.add(id);
    reports.push({ id, kind: flood ? 'flood' : 'closure', road: cleanConditionText(row.street || row.city || 'Reported location'),
      lat: point[0], lon: point[1], reportedAt, older: reportedAt ? now-reportedAt > 21600000 : false });
  }
  return { reports: reports.slice(0, 8), limited: true };
}

async function reserveWazeLookup(apiKey) {
  const quota = await cachedConditions('waze-quota', 3600, async () => {
    const response = await fetch('https://api.openwebninja.com/usage?api_id=waze', { headers: { 'X-API-Key': apiKey } });
    if (!response.ok) throw Error('Quota lookup failed');
    const data = (await response.json())?.data, item = data?.quotas?.[0];
    const expiresAt = Date.parse(item?.reset_at);
    if (data?.status !== 'active' || !Number.isFinite(Number(item?.remaining)) || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw Error('No active allowance');
    return { remaining: Math.max(0, Math.min(50, Number(item.remaining))), expiresAt: Math.floor(expiresAt/1000) };
  });
  if (quota.status !== 'available' || !quota.data || quota.data.expiresAt <= Date.now()/1000) throw Error('Allowance unavailable');
  const key = 'waze-budget:' + quota.data.expiresAt;
  await db.run(`INSERT OR IGNORE INTO ${CONDITIONS_CACHE} (cache_key,value_json,fetched_at,expires_at) VALUES (:key,:value,unixepoch(),:expires)`,
    { ':key': key, ':value': JSON.stringify({ remaining: quota.data.remaining }), ':expires': quota.data.expiresAt });
  const reserved = await db.run(`UPDATE ${CONDITIONS_CACHE} SET value_json=json_set(value_json,'$.remaining',MIN(CAST(json_extract(value_json,'$.remaining') AS INTEGER),:remote)-1)
    WHERE cache_key=:key AND expires_at>unixepoch() AND CAST(json_extract(value_json,'$.remaining') AS INTEGER)>0 AND :remote>0 RETURNING cache_key`,
    { ':key': key, ':remote': quota.data.remaining });
  if (reserved.rowsAffected !== 1) throw Error('Allowance exhausted');
}

export async function getDeliveryConditions(quote, destinationLat, destinationLon) {
  const origin = [Number(quote.warehouse?.lat), Number(quote.warehouse?.lon)];
  if (!validConditionPoint(origin[0],origin[1]) || !validConditionPoint(destinationLat,destinationLon)) throw Error('Invalid delivery location');
  const locations = [{ scope:'warehouse',lat:origin[0],lon:origin[1] }, { scope:'destination',lat:destinationLat,lon:destinationLon }];
  const points = Array.isArray(quote._routePoints) && quote._routePoints.length >= 2 && quote._routePoints.length <= 10000 && quote._routePoints.every(p=>Array.isArray(p)&&validConditionPoint(p[0],p[1])) ? quote._routePoints : [];
  const [weather, roads] = await Promise.all([
    (async () => {
      const result = await cachedConditions('pagasa', 300, async () => {
        const response = await fetch('https://panahon.gov.ph/api/v1/cap-alerts', { headers: { Accept:'application/json' } });
        if (!response.ok) throw Error('Advisories unavailable');
        const data = await response.json();
        if (data?.success !== true || !Array.isArray(data?.data?.alert_data)) throw Error('Invalid advisories');
        return data;
      });
      try { return { status:result.status,checkedAt:result.checkedAt,...matchPagasaAdvisories(result.data,locations) }; }
      catch { return { status:'unavailable',checkedAt:result.checkedAt,alerts:[],limited:true }; }
    })(),
    (async () => {
      try {
        const row = await db.select({ value:systemSettings.value }).from(systemSettings).where(eq(systemSettings.key,'openwebninja_api_key')).get();
        const apiKey = typeof row?.value === 'string' ? row.value.trim() : String(row?.value?.apiKey || '').trim();
        if (!apiKey) throw Error('Road reports unavailable');
        const bounds = points.length ? points : [origin,[destinationLat,destinationLon]];
        const minLat = Math.floor((Math.min(...bounds.map(p=>p[0]))-0.003)*10)/10;
        const minLon = Math.floor((Math.min(...bounds.map(p=>p[1]))-0.003)*10)/10;
        const maxLat = Math.ceil((Math.max(...bounds.map(p=>p[0]))+0.003)*10)/10;
        const maxLon = Math.ceil((Math.max(...bounds.map(p=>p[1]))+0.003)*10)/10;
        if (maxLat-minLat>1 || maxLon-minLon>1) throw Error('Area too large');
        const key = ['waze',minLat,minLon,maxLat,maxLon].join(':');
        const result = await cachedConditions(key,900,async()=>{
          await reserveWazeLookup(apiKey);
          const query = `bottom_left=${minLat},${minLon}&top_right=${maxLat},${maxLon}&max_alerts=200&alert_types=HAZARD,WEATHERHAZARD,ROAD_CLOSED`;
          const response = await fetch('https://api.openwebninja.com/waze/alerts?' + query, { headers:{'X-API-Key':apiKey} });
          if (!response.ok) throw Error('Road reports unavailable');
          const data = await response.json(); matchWazeReports(data,[]); return data;
        });
        if (!result.data) throw Error('Road reports unavailable');
        return { status:result.status,checkedAt:result.checkedAt,scope:points.length?'route':'area',...matchWazeReports(result.data,points) };
      } catch { return { status:'unavailable',checkedAt:null,scope:points.length?'route':'area',reports:[],limited:true }; }
    })(),
  ]);
  return { weather,roads };
}
