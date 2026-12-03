import assert from 'node:assert/strict';
import { sandboxClient, sandboxWebhook, paymentEvents } from '../cloudflare/prime-maya/sandbox-client.mjs';

const keys = { publicKey: 'pk-fixture', secretKey: 'sk-fixture' };
assert.throws(() => sandboxClient(keys, fetch, 'unknown'), /Unknown/);
await sandboxClient(keys, async (url, options) => {
  assert.equal(url, 'https://pg-sandbox.paymaya.com/checkout/v1/webhooks');
  assert.equal(options.headers.Authorization, 'Basic ' + btoa('sk-fixture:'));
  return Response.json([]);
}, 'checkout').listWebhooks();
assert.throws(() => sandboxClient({}), /key pair/);
let rows = [];
let writes = 0;
const client = sandboxClient(keys, async (url, options) => {
  assert.equal(url, 'https://pg-sandbox.paymaya.com/payments/v1/webhooks');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Basic ' + btoa('sk-fixture:'));
  if (options.method === 'POST') { rows.push(JSON.parse(options.body)); writes++; }
  return Response.json(options.method === 'GET' ? rows : {});
});
await client.registerWebhooks();
assert.equal(writes, 4);
assert.deepEqual(rows.map(row => row.name), paymentEvents);
assert.ok(rows.every(row => row.callbackUrl === sandboxWebhook));
await client.registerWebhooks();
assert.equal(writes, 4, 'Repeated setup must not duplicate existing events');
rows = [{ name: 'PAYMENT_SUCCESS', callbackUrl: 'https://other.example/webhook' }];
await assert.rejects(client.registerWebhooks(), /points elsewhere/);
assert.equal(writes, 4, 'Conflicting registrations must remain untouched');
await assert.rejects(sandboxClient(keys, async () => new Response('secret-provider-error', { status: 401 })).listWebhooks(), /HTTP 401/);
await assert.rejects(sandboxClient(keys, async () => { throw new Error('sk-fixture'); }).listWebhooks(), error => !error.message.includes('sk-fixture'));
await assert.rejects(sandboxClient(keys, async () => Response.json({ unexpected: true })).listWebhooks(), /Unexpected/);
await assert.rejects(sandboxClient(keys, async () => Response.json({ code: 'K007', message: 'sensitive provider detail' }, { status: 401 })).listWebhooks(), error => /K007.*scope/.test(error.message) && !error.message.includes('sensitive'));
console.log('PASS: sandbox-only origins, secret authentication, idempotent registration, conflict preservation, read-back checks and sanitized errors.');
