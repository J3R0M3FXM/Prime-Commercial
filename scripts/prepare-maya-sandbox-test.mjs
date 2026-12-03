import fs from 'node:fs';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';

const directory = homedir() + '/.config/prime-commercial/';
const credentialPath = directory + 'maya-sandbox.json';
if ((fs.lstatSync(credentialPath).mode & 0o077) || !fs.lstatSync(credentialPath).isFile()) throw new Error('Private sandbox credentials required.');
const credentials = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
if (credentials.environment !== 'sandbox') throw new Error('Sandbox credentials only.');
const config = { token: randomUUID(), expiresAt: Date.now() + 55 * 60 * 1000 };
const page = 'https://prime-maya-webhook.jerome-businessplatform.workers.dev/sandbox/test/' + config.token;
for (const [product, endpoint] of [['checkout', '/checkout/v1/checkouts'], ['wallet', '/payby/v2/paymaya/payments']]) {
  const key = credentials[product]?.publicKey;
  if (!/^pk-[A-Za-z0-9]+$/.test(key || '')) throw new Error('Missing product public key.');
  let response;
  try {
    response = await fetch('https://pg-sandbox.paymaya.com' + endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Basic ' + btoa(key + ':'), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ totalAmount: { value: 1, currency: 'PHP' }, requestReferenceNumber: randomUUID(), redirectUrl: { success: page, failure: page, cancel: page } }),
    });
  } catch { throw new Error(product + ': uncertain creation result; inspect Maya before retrying.'); }
  if (!response.ok) throw new Error(product + ': sandbox creation HTTP ' + response.status);
  const body = await response.json();
  const target = new URL(body.redirectUrl);
  if (target.protocol !== 'https:' || !['payments-web-sandbox.maya.ph', 'payments-web-sandbox.paymaya.com'].includes(target.hostname)) throw new Error('Unexpected hosted payment domain.');
  const id = body.checkoutId || body.paymentId || body.id;
  if (typeof id !== 'string' || !id) throw new Error('Provider payment id missing.');
  config[product] = { id, url: target.href };
  fs.writeFileSync(directory + 'maya-sandbox-test.json', JSON.stringify(config), { mode: 0o600 });
  console.log(product + ': PHP 1 sandbox session prepared; no real order created.');
}
console.log('Test page (available after deployment): ' + page);
