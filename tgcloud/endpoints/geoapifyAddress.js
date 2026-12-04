import { db, EndpointError } from 'sdk';
import { fetch } from 'sdk/fetch';
import { eq } from 'sdk/db';
import { customers, systemSettings } from '../schema.js';
import { isAdminUser } from '../lib/auth.js';

async function getTomTomKey() {
  const row = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'tomtom_api_key')).get();
  const value = row?.value;
  const key = typeof value === 'string' ? value.trim() : value && typeof value === 'object' ? String(value.apiKey || '').trim() : '';
  if (!key) throw new EndpointError('Address search is temporarily unavailable. Please use the map pin or try again later.', { code: 'ADDRESS_SEARCH_UNAVAILABLE' });
  return key;
}

async function getGeoapifyKey() {
  const environmentKey = typeof process !== 'undefined' && process.env ? String(process.env.GEOAPIFY_API_KEY || '').trim() : '';
  if (environmentKey) return environmentKey;
  const row = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'geoapify_api_key')).get();
  const value = row?.value;
  return typeof value === 'string' ? value.trim() : value && typeof value === 'object' ? String(value.apiKey || '').trim() : '';
}

// Geoapify is an optional coverage layer. Keep the key server-side and only
// call it after the private Luzon index has no match.
async function geoapifySuggestions(input) {
  const text = String(input?.text || '').trim();
  const key = await getGeoapifyKey();
  if (!key || text.length < 3 || text.length > 240) return null;
  const lat = Number(input?.lat); const lon = Number(input?.lon);
  const biased = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const params = { text, filter: 'countrycode:ph', limit: 8, lang: 'en', format: 'json', apiKey: key,
    ...(input?.action === 'businessAutocomplete' ? { type: 'amenity' } : {}),
    ...(biased ? { bias: `proximity:${lon},${lat}` } : {}) };
  try {
    const response = await fetch('https://api.geoapify.com/v1/geocode/autocomplete?' + qs(params));
    if (!response.ok) return null;
    const body = await response.json();
    const rows = Array.isArray(body?.results) ? body.results : Array.isArray(body?.features) ? body.features.map((feature) => {
      const properties = feature?.properties && typeof feature.properties === 'object' ? feature.properties : {};
      const coordinates = Array.isArray(feature?.geometry?.coordinates) ? feature.geometry.coordinates : [];
      return { ...properties, lon: properties.lon ?? coordinates[0], lat: properties.lat ?? coordinates[1] };
    }) : [];
    const results = rows.map((item) => {
      const latValue = Number(item.lat); const lonValue = Number(item.lon);
      if (!Number.isFinite(latValue) || !Number.isFinite(lonValue) || latValue < 7 || latValue > 22 || lonValue < 116 || lonValue > 127) return null;
      return { name: String(item.name || item.address_line1 || item.formatted || '').trim(), formatted: String(item.formatted || '').trim(),
        address_line1: String(item.address_line1 || item.name || '').trim(), address_line2: String(item.address_line2 || '').trim(),
        lat: latValue, lon: lonValue, place_id: String(item.place_id || ''), result_type: input?.action === 'businessAutocomplete' ? 'Business' : String(item.result_type || 'Address'),
        building: String(item.housenumber || item.name || '').trim() || undefined, street: String(item.street || '').trim() || undefined,
        city: String(item.city || item.municipality || '').trim() || undefined, state: String(item.state || '').trim() || undefined,
        postcode: String(item.postcode || '').trim() || undefined, provider: 'Geoapify' };
    }).filter((item) => item && item.formatted && item.name).slice(0, 8);
    return results.length ? { results, attribution: '© OpenStreetMap contributors · Geoapify', attributionUrl: 'https://www.geoapify.com/attribution/' } : null;
  } catch { return null; }
}

// This publishable key can only access the public OSM address dataset under RLS.
async function luzonDatabaseSuggestions(input) {
  const text = String(input?.text || '').trim();
  if (text.length < 3 || text.length > 240) return null;
  try {
    const response = await fetch('https://egfneccdwepontsnfmzb.supabase.co/rest/v1/rpc/search_luzon_places', {
      method: 'POST', headers: { apikey: 'sb_publishable_z3cPVjFatmXLR-vm8D_4bg_o6Kbaw29', 'Content-Type': 'application/json' },
      body: JSON.stringify({ query_text: text, result_limit: 20 }),
    });
    if (!response.ok) return null;
    const rows = await response.json();
    if (!Array.isArray(rows)) return null;
    const results = rows.filter(row => row && typeof row.formatted === 'string' && row.formatted.trim())
      .filter(row => input.action !== 'businessAutocomplete' || ['business', 'poi'].includes(row.kind))
      .slice(0, 8).map(row => ({ name: row.name, formatted: row.formatted,
        address_line1: row.name, address_line2: [row.city, row.province, row.region, 'Philippines'].filter(Boolean).join(', '),
        lat: row.latitude == null ? null : Number(row.latitude), lon: row.longitude == null ? null : Number(row.longitude), city: row.city, state: row.province,
        place_id: row.id, result_type: row.kind === 'business' ? 'Business' : 'Address', provider: 'PRIME Places',
        source: 'Supabase Luzon Database', osm_url: row.osm_url }));
    return results.length ? { results, attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright' } : null;
  } catch { return null; }
}

// Search the private Luzon index before consuming any third-party lookup quota.
async function primePlacesSuggestions(input) {
  const text = String(input?.text || '').trim();
  if (text.length < 3 || text.length > 240) throw new EndpointError('Enter a search between 3 and 240 characters.', { code: 'INVALID_INPUT' });
  try {
    const row = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'prime_places_config')).get();
    const config = row?.value;
    if (!config || typeof config !== 'object' || config.enabled !== true || !config.apiKey) return null;
    // Fixed service origin prevents a database setting from becoming an arbitrary fetch proxy.
    const url = 'https://prime-places.jerome-businessplatform.workers.dev/search?' + qs({
      q: text, kind: input?.action === 'businessAutocomplete' ? 'business' : 'all',
      ...(input?.lat != null && input?.lon != null && Number.isFinite(Number(input.lat)) && Number.isFinite(Number(input.lon)) ? {lat:Number(input.lat),lon:Number(input.lon)} : {}),
    });
    const response = await fetch(url, {headers:{Authorization:'Bearer ' + config.apiKey}});
    if (!response.ok) return null;
    const body = await response.json();
    const results = Array.isArray(body?.results) ? body.results.filter(item => item?.provider === 'PRIME Places' &&
      typeof item.formatted === 'string' && item.formatted.length <= 1500 && item.lat != null && item.lon != null &&
      Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) && Number(item.lat) >= 7 && Number(item.lat) <= 22 && Number(item.lon) >= 112 && Number(item.lon) <= 127).slice(0,8) : [];
    return results.length ? { results, attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright', datasetUrl: 'https://prime-places.jerome-businessplatform.workers.dev/data/luzon.jsonl.gz' } : null;
  } catch { return null; }
}

// Explicit business searches use a server-held key; ordinary addresses stay on TomTom.
async function businessSuggestions(input, telegramId) {
  const text = String(input?.text || '').trim();
  if (text.length < 3 || text.length > 240) throw new EndpointError('Enter a business name between 3 and 240 characters.', { code: 'INVALID_INPUT' });
  const row = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'openwebninja_api_key')).get();
  const key = typeof row?.value === 'string' ? row.value.trim() : String(row?.value?.apiKey || '').trim();
  if (!key) return null;
  const lat = Number(input?.lat), lon = Number(input?.lon);
  const biased = input?.lat != null && input?.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const cacheKey = JSON.stringify([text.toLowerCase(), biased ? lat.toFixed(2) : '', biased ? lon.toFixed(2) : '']);
  try {
    await db.run('CREATE TABLE IF NOT EXISTS business_address_lookup_cache (cache_key TEXT PRIMARY KEY,response_json TEXT NOT NULL,expires_at INTEGER NOT NULL)');
    await db.run('DELETE FROM business_address_lookup_cache WHERE expires_at<=unixepoch()');
    const cached = await db.get('SELECT response_json AS responseJson FROM business_address_lookup_cache WHERE cache_key=:key AND expires_at>unixepoch()', { ':key': cacheKey });
    if (cached) return JSON.parse(cached.responseJson);
    // Limit provider traffic per verified identity, including requests from multiple devices.
    const slot = await db.run("INSERT OR IGNORE INTO business_address_lookup_cache VALUES (:key,'null',unixepoch()+2) RETURNING cache_key", { ':key': 'rate:' + telegramId });
    if (slot.rowsAffected !== 1) return null;
    const params = { query: text, region: 'ph', language: 'en', ...(biased ? { coordinates: `${lat},${lon}` } : {}) };
    const response = await fetch('https://api.openwebninja.com/local-business-data/autocomplete?' + qs(params), { headers: { 'X-API-Key': key } });
    if (!response.ok) return null;
    const body = await response.json();
    if (!Array.isArray(body?.data)) return null;
    const results = body.data.filter(item => item?.type === 'place' && String(item.country || '').toUpperCase() === 'PH' &&
      item.latitude != null && item.longitude != null && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude)) &&
      Math.abs(Number(item.latitude)) <= 90 && Math.abs(Number(item.longitude)) <= 180 && String(item.main_text || '').trim())
      .slice(0, 8).map(item => ({ name: String(item.main_text), formatted: String(item.description || [item.main_text, item.secondary_text].filter(Boolean).join(', ')),
        address_line1: String(item.main_text), address_line2: String(item.secondary_text || ''), lat: Number(item.latitude), lon: Number(item.longitude),
        place_id: String(item.place_id || ''), result_type: 'Business', building: String(item.main_text), provider: 'OpenWebNinja' }));
    if (!results.length) return null;
    await db.run('INSERT OR REPLACE INTO business_address_lookup_cache VALUES (:key,:response,unixepoch()+1800)', { ':key': cacheKey, ':response': JSON.stringify(results) });
    await db.run('DELETE FROM business_address_lookup_cache WHERE cache_key IN (SELECT cache_key FROM business_address_lookup_cache ORDER BY expires_at DESC LIMIT -1 OFFSET 256)');
    return results;
  } catch { return null; } // Quota, timeout or cache failure preserves existing address lookup.
}

function qs(values) { return Object.entries(values).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&'); }

function searchItem(item) {
  if (!item?.position) return null;
  const lat = Number(item.position.lat); const lon = Number(item.position.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const a = item.address || {}; const poi = item.poi || {};
  const poiName = String(poi.name || '').trim(); const number = String(a.streetNumber || '').trim(); const street = String(a.streetName || '').trim();
  const city = String(a.municipality || a.municipalitySubdivision || '').trim(); const state = String(a.countrySubdivision || '').trim(); const postal = String(a.postalCode || '').trim();
  const line1 = poiName || [number, street].filter(Boolean).join(' ') || a.freeformAddress || 'Selected Location';
  const line2 = [city, state, postal, a.country || 'Philippines'].filter(Boolean).join(', ');
  return { formatted: poiName && a.freeformAddress ? `${poiName}, ${a.freeformAddress}` : (a.freeformAddress || `${line1}, ${line2}`), address_line1: line1, address_line2: line2, lat, lon, result_type: item.type || 'Street', building: poiName || number || undefined, street: street || undefined, city: city || undefined, state: state || undefined, postcode: postal || undefined, confidence: Number(item.score) || undefined };
}

function reverseItem(item, lat, lon) {
  const a = item?.address; if (!a) return null;
  const number = String(a.buildingNumber || a.streetNumber || '').trim(); const street = String(a.streetName || a.street || '').trim();
  const city = String(a.municipality || a.municipalitySubdivision || '').trim(); const state = String(a.countrySubdivision || '').trim(); const postal = String(a.postalCode || '').trim();
  const line1 = [number, street].filter(Boolean).join(' ') || a.freeformAddress || 'Selected Pin Location'; const line2 = [city, state, postal, a.country || 'Philippines'].filter(Boolean).join(', ');
  return { formatted: a.freeformAddress || `${line1}, ${line2}`, address_line1: line1, address_line2: line2, lat, lon, result_type: number ? 'Point Address' : 'Street', building: number || undefined, street: street || undefined, city: city || undefined, state: state || undefined, postcode: postal || undefined };
}

export default async function (input, ctx) {
  const telegramId = ctx?.initData?.user?.id == null ? '' : String(ctx.initData.user.id);
  const isCustomer = /^[0-9]+$/.test(telegramId) && await db.select({ id: customers.id }).from(customers).where(eq(customers.tgUserId, telegramId)).get();
  if (!isCustomer && !(await isAdminUser(ctx))) throw new EndpointError('Open the Mini App with your Telegram account before looking up an address.', { code: 'AUTH_REQUIRED' });
  let action = String(input?.action || '');
  if (action === 'autocomplete' || action === 'businessAutocomplete') {
    const database = await luzonDatabaseSuggestions(input);
    if (database) return database;
    const local = await primePlacesSuggestions(input);
    if (local) return local;
  }
  if (action === 'businessAutocomplete') {
    // Prefer the new Geoapify business layer so business searches use the
    // current address coverage. Keep OpenWebNinja as a compatibility fallback.
    const geoapify = await geoapifySuggestions(input);
    if (geoapify) return geoapify;
    const results = await businessSuggestions(input, telegramId);
    if (results) return { results };
    action = 'autocomplete';
  }
  if (action === 'autocomplete') {
    const geoapify = await geoapifySuggestions(input);
    if (geoapify) return geoapify;
  }
  const key = await getTomTomKey(); let url;
  if (action === 'autocomplete' || action === 'validate') {
    const text = String(input?.text || input?.address || '').trim(); if (text.length < 3 || text.length > 240) throw new EndpointError('Enter an address between 3 and 240 characters.', { code: 'INVALID_INPUT' });
    const params = { key, countrySet: 'PH', limit: action === 'validate' ? 1 : 8, typeahead: action === 'autocomplete' ? 'true' : 'false', language: 'en-US' };
    const lat = Number(input?.lat); const lon = Number(input?.lon); if (Number.isFinite(lat) && Number.isFinite(lon)) { params.lat = lat; params.lon = lon; params.radius = 100000; }
    url = `https://api.tomtom.com/search/2/search/${encodeURIComponent(text)}.json?${qs(params)}`;
  } else if (action === 'reverse') {
    const lat = Number(input?.lat); const lon = Number(input?.lon); if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) throw new EndpointError('Valid coordinates are required.', { code: 'INVALID_INPUT' });
    url = `https://api.tomtom.com/search/2/reverseGeocode/${lat},${lon}.json?${qs({ key, radius: input?.type === 'building' ? 100 : 150 })}`;
  } else throw new EndpointError('Unsupported address lookup action.', { code: 'INVALID_ACTION' });
  let response; try { response = await fetch(url); } catch { throw new EndpointError('Could not connect to the address lookup service. Try again shortly.', { code: 'ADDRESS_LOOKUP_NETWORK_ERROR' }); }
  if (!response.ok) throw new EndpointError(response.status === 429 ? 'Address search is busy. Please try again shortly.' : 'Could not complete this address lookup. Please try again shortly.', { code: response.status === 429 ? 'ADDRESS_SEARCH_BUSY' : 'ADDRESS_LOOKUP_FAILED' });
  const data = await response.json().catch(() => null); if (!data) throw new EndpointError('Could not read the address lookup result. Please try again shortly.', { code: 'ADDRESS_LOOKUP_INVALID_RESPONSE' });
  const lat = Number(input?.lat); const lon = Number(input?.lon); const results = action === 'reverse' ? (data.addresses || []).map((x) => reverseItem(x, lat, lon)).filter(Boolean) : (data.results || []).map(searchItem).filter(Boolean);
  if (action === 'validate') return { results, isValid: results.length > 0, status: results.length ? 'verified' : 'unverified', score: results.length ? 'high' : 'low', message: results.length ? 'Address found.' : 'No matching address found.' };
  return { results };
}
