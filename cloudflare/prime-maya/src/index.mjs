const sources = {
  sandbox: new Set(['13.229.160.234', '3.1.199.75']),
  production: new Set(['18.138.50.235', '3.1.207.200']),
};
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

async function testPage(request, env) {
  let config;
  try { config = JSON.parse(env.SANDBOX_TEST_CONFIG || '{}'); } catch { return null; }
  const path = new URL(request.url).pathname;
  if (!config.token || path !== '/sandbox/test/' + config.token) return null;
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const expired = !Number.isFinite(config.expiresAt) || Date.now() >= config.expiresAt;
  const cards = [];
  for (const product of ['checkout', 'wallet']) {
    const session = config[product];
    if (!session) continue;
    let receipt;
    try {
      receipt = await env.MAYA_EVENTS.prepare("SELECT payment_status FROM maya_receipts WHERE environment='sandbox' AND payment_id=? ORDER BY received_at DESC LIMIT 1").bind(session.id).first();
    } catch { receipt = { payment_status: 'Receipt lookup unavailable; refresh later' }; }
    let target;
    try { target = new URL(session.url); } catch { continue; }
    if (target.protocol !== 'https:' || target.username || target.password || target.port || !['payments-web-sandbox.maya.ph', 'payments-web-sandbox.paymaya.com'].includes(target.hostname)) continue;
    cards.push(`<section><h2>${product === 'checkout' ? 'Maya Checkout' : 'Pay with Maya'}</h2><p>PHP 1.00 · Sandbox only</p><p>Notification: ${escape(receipt?.payment_status || 'Not received yet')}</p>${expired ? '<p>Session expired. Request fresh test links.</p>' : `<a href="${escape(target.href)}" rel="noreferrer">Test ${product === 'checkout' ? 'Checkout' : 'Maya wallet'}</a>`}</section>`);
  }
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prime Maya Sandbox</title><style>body{margin:0;background:#020617;color:#17243b;font-family:'Lato Condensed','Lato',sans-serif}main{max-width:430px;box-sizing:border-box;min-height:100vh;margin:auto;padding:24px 18px;background:#f4f6f8}h1,h2{font-family:'Roboto Condensed',sans-serif;font-weight:400}h1{font-size:25px}h2{font-size:20px}p{font-size:14px;line-height:1.5}section{background:white;border:1px solid #dce1e7;padding:18px;margin:16px 0;border-radius:8px}a{display:block;background:#14243b;color:white;text-decoration:none;text-align:center;padding:14px;border-radius:6px}small{display:block;line-height:1.6}</style><main><h1>Prime Maya Sandbox</h1><p>Test payments only. No real orders or money.</p>${cards.join('')}<p>Use Maya sandbox test accounts/cards only, never your real wallet or card.</p><small>Wallet success account: +639900100900<br>Password: Password@1 · OTP: 123456<br>Wallet decline account: +639900100916 (same password/OTP)</small><p>A return-page URL is not proof of payment. Notifications shown here are receipt evidence only; order settlement is disabled.</p><a href="${escape(path)}">Refresh notification status</a></main></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } });
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/sandbox/test/')) return await testPage(request, env) || reply({ error: 'Not found' }, 404);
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
