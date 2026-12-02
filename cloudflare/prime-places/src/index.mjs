// Private server-to-server endpoint. Public callers use the existing authenticated TGCloud picker.
export function searchTokens(text) {
  return String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 10) || [];
}
export function queryExpression(text) {
  return searchTokens(text).map(token => '"' + token + '"*').join(' AND ');
}
function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function authorized(request, env) {
  const actual = request.headers.get('Authorization') || '';
  if (!env.SEARCH_TOKEN || actual.length > 256) return false;
  const hash = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([hash(actual), hash('Bearer ' + env.SEARCH_TOKEN)]);
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
  return different === 0;
}
export async function handle(request, env, ctx) {
  const path = new URL(request.url).pathname;
  if (path === '/data/luzon.jsonl.gz' && request.method === 'GET') {
    const object = await env.DATA_BUCKET.get('luzon.jsonl.gz');
    if (!object) return reply({error:'Dataset not available'},404);
    return new Response(object.body, {headers:{'Content-Type':'application/gzip','Content-Disposition':'attachment; filename="prime-luzon-osm.jsonl.gz"','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff','Link':'<https://opendatacommons.org/licenses/odbl/1-0/>; rel="license"'}});
  }
  if (!(await authorized(request, env))) return reply({ error: 'Unauthorized' }, 401);
  if (path === '/admin/dataset' && request.method === 'PUT') {
    const size = Number(request.headers.get('Content-Length'));
    if (!Number.isInteger(size) || size < 1 || size > 50*1024*1024 || request.headers.get('Content-Type') !== 'application/gzip') return reply({error:'Invalid dataset upload'},400);
    await env.DATA_BUCKET.put('luzon.jsonl.gz',request.body,{httpMetadata:{contentType:'application/gzip'}});
    return reply({uploaded:true});
  }
  if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405);
  const url = new URL(request.url);
  if (url.pathname === '/health') {
    const datasets = await env.PLACES_DB.prepare('SELECT id,source,scope,record_count,imported_at,ready FROM datasets').all();
    return reply({ scope: 'Luzon island group', datasets: datasets.results });
  }
  if (url.pathname !== '/search') return reply({ error: 'Not found' }, 404);
  const q = (url.searchParams.get('q') || '').trim();
  if (q.length < 3 || q.length > 240 || !queryExpression(q)) return reply({ error: 'Enter 3 to 240 characters' }, 400);
  const kind = url.searchParams.get('kind') === 'business' ? 'business' : '';
  const rawLat = url.searchParams.get('lat'), rawLon = url.searchParams.get('lon');
  const lat = Number(rawLat), lon = Number(rawLon);
  const biased = rawLat !== null && rawLon !== null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const identity = JSON.stringify([searchTokens(q),kind,biased ? lat.toFixed(2) : '',biased ? lon.toFixed(2) : '']);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity))),b=>b.toString(16).padStart(2,'0')).join('');
  const cacheKey = new Request(url.origin + '/cached-search/' + digest);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) { const headers = new Headers(hit.headers);headers.set('Cache-Control','no-store');return new Response(hit.body,{headers}); }
  }
  const rows = await env.PLACES_DB.prepare(`SELECT p.*,bm25(places_fts,6,1,2,2,1,3) AS rank FROM places_fts
    JOIN places p ON p.rowid=places_fts.rowid JOIN datasets d ON d.id=p.dataset_id AND d.ready=1
    WHERE places_fts MATCH ? ${kind ? "AND p.kind='business'" : ''}
    ORDER BY rank LIMIT 120`).bind(queryExpression(q)).all();
  const distance = p => biased ? ((p.lat-lat)**2 + ((p.lon-lon)*Math.cos(lat*Math.PI/180))**2) : 0;
  const results = rows.results.map(p => ({ ...p, distance: distance(p) }));
  // Distance only breaks text relevance ties; an exact named business beats a distant loose match.
  results.sort((a,b) => {
    const exactA = searchTokens(a.name).join(' ') === searchTokens(q).join(' ');
    const exactB = searchTokens(b.name).join(' ') === searchTokens(q).join(' ');
    return Number(exactB)-Number(exactA) || (biased ? a.distance-b.distance : a.rank-b.rank) || a.id.localeCompare(b.id);
  });
  const distinct = [];
  const streetKeys = new Set();
  for (const place of results) {
    // A mapped road often has hundreds of segments; offer one result per named street/local address context.
    const streetKey = JSON.stringify([searchTokens(place.name),place.city,place.province,place.region,place.address]);
    if (place.kind === 'street' && streetKeys.has(streetKey)) continue;
    if (place.kind === 'street') streetKeys.add(streetKey);
    distinct.push(place);
  }
  const response = reply({ results: distinct.slice(0,8).map(p => ({
    name:p.name,formatted:[p.name,p.address,p.city,p.province,p.region,'Philippines'].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(', '),
    address_line1:p.name,address_line2:[p.address,p.city,p.province,p.region,'Philippines'].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(', '),
    lat:p.lat,lon:p.lon,city:p.city,province:p.province,state:p.province||p.region,result_type:p.kind==='business'?'Business':p.kind==='locality'?'Locality':p.kind==='street'?'Street':'Point Address',
    building:p.kind==='business'?p.name:undefined,place_id:p.id,provider:'PRIME Places',
    attribution:'© OpenStreetMap contributors',license:p.license,source_url:p.source_url,
  })),scope:'Luzon island group',attribution:'© OpenStreetMap contributors',attribution_url:'https://www.openstreetmap.org/copyright' });
  if (cache && ctx?.waitUntil) {
    const copy = response.clone();const headers=new Headers(copy.headers);headers.set('Cache-Control','public, max-age=300');
    ctx.waitUntil(cache.put(cacheKey,new Response(copy.body,{headers})));
  }
  return response;
}
export default { async fetch(request, env, ctx) { try { return await handle(request, env, ctx); } catch { return reply({ error:'Place search temporarily unavailable' },503); } } };
