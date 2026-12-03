import assert from 'node:assert/strict';
import worker from '../cloudflare/prime-maya/src/index.mjs';

const rows = new Map();
let unavailable = false;
const env = { MAYA_EVENTS: { prepare(sql) {
  assert.match(sql, /^INSERT OR IGNORE/);
  return { bind(...args) { return { async run() {
    if (unavailable) throw new Error('offline');
    rows.set(args[0] + args[1], args);
  } }; } };
} } };
const payload = { id: 'fixture-payment', paymentStatus: 'PAYMENT_SUCCESS', buyer: { email: 'must-not-store@example.com' } };
const send = (options = {}) => worker.fetch(new Request('https://example.com/webhooks/maya/' + (options.environment || 'sandbox'), {
  method: options.method || 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': options.ip || '13.229.160.234', ...options.headers },
  ...(['GET', 'HEAD'].includes(options.method) ? {} : { body: options.body ?? JSON.stringify(payload) }),
}), env);
assert.equal((await send({ method: 'GET' })).status, 200);
assert.equal((await (await send({ method: 'GET' })).json()).settlementEnabled, false);
assert.equal((await send({ method: 'HEAD' })).status, 200);
assert.equal((await send({ ip: '1.2.3.4', headers: { 'X-Forwarded-For': '13.229.160.234' } })).status, 403);
assert.equal((await send({ environment: 'production' })).status, 403);
assert.equal((await send({ ip: '18.138.50.235', environment: 'production' })).status, 200);
assert.equal((await send({ headers: { 'Content-Type': 'text/plain' } })).status, 415);
assert.equal((await send({ body: '{' })).status, 400);
for (const body of ['null', '[]', '{}', '{"id":"","paymentStatus":"PAYMENT_SUCCESS"}']) assert.equal((await send({ body })).status, 400);
assert.equal((await send({ body: ' '.repeat(65537) })).status, 413);
assert.equal((await send({ method: 'DELETE' })).status, 405);
assert.equal((await worker.fetch(new Request('https://example.com/'), env)).status, 404);
rows.clear();
assert.equal((await send()).status, 200);
assert.equal((await send()).status, 200);
assert.equal(rows.size, 1);
assert.equal(JSON.stringify([...rows.values()]).includes('must-not-store'), false);
unavailable = true;
assert.equal((await send()).status, 503);
console.log('PASS: Maya source restrictions, environment isolation, bounded input, receipt persistence, duplicate delivery, privacy and storage retry safety.');
const testConfig = { token: 'fixture-test', expiresAt: Date.now() + 60000, checkout: { id: 'test-session', url: 'https://payments-web-sandbox.maya.ph/checkout?id=fixture' } };
const testEnv = { SANDBOX_TEST_CONFIG: JSON.stringify(testConfig), MAYA_EVENTS: { prepare() { return { bind(id) { assert.equal(id, 'test-session'); return { async first() { return { payment_status: '<script>bad</script>' }; } }; } }; } } };
const page = await worker.fetch(new Request('https://example.com/sandbox/test/fixture-test?result=success'), testEnv);
const html = await page.text();
assert.equal(page.status, 200);
assert.equal(page.headers.get('Referrer-Policy'), 'no-referrer');
assert.ok(html.includes('Test Checkout'));
assert.ok(html.includes('&lt;script&gt;'));
assert.ok(!html.includes('Payment Confirmed'));
assert.equal((await worker.fetch(new Request('https://example.com/sandbox/test/wrong'), testEnv)).status, 404);
testConfig.expiresAt = 1;
testEnv.SANDBOX_TEST_CONFIG = JSON.stringify(testConfig);
assert.ok((await (await worker.fetch(new Request('https://example.com/sandbox/test/fixture-test'), testEnv)).text()).includes('Session expired'));
testConfig.expiresAt = Date.now() + 60000;
testConfig.checkout.url = 'https://evil.example/';
testEnv.SANDBOX_TEST_CONFIG = JSON.stringify(testConfig);
assert.ok(!(await (await worker.fetch(new Request('https://example.com/sandbox/test/fixture-test'), testEnv)).text()).includes('evil.example'));
console.log('PASS: isolated sandbox page, hosted URL allowlist, session expiry, escaped notification text and no redirect-based settlement claim.');
