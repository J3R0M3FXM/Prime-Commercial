const sources = {
  sandbox: new Set(['13.229.160.234', '3.1.199.75']),
  production: new Set(['18.138.50.235', '3.1.207.200']),
};
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const match = new URL(request.url).pathname.match(/^\/webhooks\/maya\/(sandbox|production)$/);
    if (!match) return reply({ error: 'Not found' }, 404);
    const environment = match[1];
    if (request.method === 'GET' || request.method === 'HEAD') {
      const body = { service: 'prime-maya-webhook', environment, mode: 'receipt-only', settlementEnabled: false };
      return request.method === 'HEAD' ? new Response(null, { headers: { 'Cache-Control': 'no-store' } }) : reply(body);
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST' } });
    if (!sources[environment].has(request.headers.get('CF-Connecting-IP'))) return reply({ error: 'Forbidden' }, 403);
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'JSON required' }, 415);
    if (Number(request.headers.get('Content-Length')) > 65536) return reply({ error: 'Payload too large' }, 413);
    const reader = request.body?.getReader();
    const chunks = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) { await reader.cancel(); return reply({ error: 'Payload too large' }, 413); }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'Invalid JSON' }, 400); }
    if (!payload || Array.isArray(payload) || typeof payload.id !== 'string' || !payload.id.trim() || payload.id.length > 128
      || typeof payload.paymentStatus !== 'string' || !/^[A-Z_]{1,64}$/.test(payload.paymentStatus)) return reply({ error: 'Payment id and status required' }, 400);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const eventKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    try {
      await env.MAYA_EVENTS.prepare('INSERT OR IGNORE INTO maya_receipts (environment, event_key, payment_id, payment_status) VALUES (?, ?, ?, ?)')
        .bind(environment, eventKey, payload.id, payload.paymentStatus).run();
    } catch {
      return reply({ error: 'Receipt storage unavailable' }, 503);
    }
    return reply({ received: true, settlementEnabled: false });
  },
};
