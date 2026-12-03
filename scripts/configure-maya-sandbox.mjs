import { readFileSync, lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { sandboxClient, sandboxWebhook } from '../cloudflare/prime-maya/sandbox-client.mjs';

try {
  const register = process.argv.includes('--register');
  if (process.argv.slice(2).some(value => value !== '--register')) throw new Error('Only --register is supported.');
  const path = homedir() + '/.config/prime-commercial/maya-sandbox.json';
  const stat = lstatSync(path);
  if (!stat.isFile() || (stat.mode & 0o077)) throw new Error('Sandbox credential file must be a private regular file (0600).');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  if (config.environment !== 'sandbox') throw new Error('Sandbox configuration required.');
  const response = await fetch(sandboxWebhook, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || (await response.json()).environment !== 'sandbox') throw new Error('Sandbox receiver readiness check failed.');
  const clients = ['checkout', 'wallet'].map(product => ({ product, client: sandboxClient(config[product], fetch, product) }));
  for (const { product, client } of clients) {
    try {
    if (register) {
      await client.registerWebhooks();
      console.log(product + ': four sandbox payment events registered and read-back verified.');
    } else {
      const rows = await client.listWebhooks();
      console.log(product + ': sandbox authentication succeeded; ' + rows.length + ' webhook registrations.');
    }
    } catch (error) {
      console.error(product + ': ' + error.message);
      process.exitCode = 1;
    }
  }
  console.log('Order settlement remains disabled. Actual Maya delivery still requires a sandbox test payment.');
} catch (error) {
  const safe = error?.code === 'ENOENT' ? 'Run python cloudflare/prime-maya/configure-sandbox.py to enter rotated sandbox keys first.' : error.message;
  console.error(safe);
  process.exitCode = 1;
}
