import fs from 'node:fs';

const account = 'd05650641a3e7b523f9dce2638ecea18';
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('CLOUDFLARE_API_TOKEN is required.');
const path = `/accounts/${account}/workers/scripts/prime-admin-gateway`;
async function api(method, suffix, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}${suffix}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(`Gateway operation failed: ${response.status}`);
  return result.result;
}
const settings = await api('GET', '/settings');
const bindings = settings.bindings.filter((binding) => binding.type !== 'secret_text');
if (!bindings.some((binding) => binding.name === 'ADMIN_TELEGRAM_USER_IDS')) bindings.push({ name: 'ADMIN_TELEGRAM_USER_IDS', type: 'plain_text', text: '1085949511,8915492348,8507801580' });
if (!bindings.some((binding) => binding.name === 'ADMIN_DB' && binding.id === 'f66d5793-3c53-4645-9965-f80c8bc832fb')) throw new Error('Unexpected database binding.');
const metadata = { main_module: 'index.mjs', compatibility_date: '2026-11-22', compatibility_flags: settings.compatibility_flags || [], bindings, keep_bindings: ['secret_text'] };
const form = new FormData();
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }), 'metadata.json');
form.append('index.mjs', new Blob([fs.readFileSync('cloudflare/prime-admin-gateway/src/index.mjs')], { type: 'application/javascript+module' }), 'index.mjs');
form.append('delivery-fee.mjs',new Blob([fs.readFileSync('tgcloud/lib/delivery-fee.js')],{type:'application/javascript+module'}),'delivery-fee.mjs');
form.append('runtime.mjs',new Blob([fs.readFileSync('cloudflare/prime-admin-gateway/src/runtime.mjs')],{type:'application/javascript+module'}),'runtime.mjs');
form.append('scheduled-management.mjs',new Blob([fs.readFileSync('cloudflare/prime-admin-gateway/src/scheduled-management.mjs')],{type:'application/javascript+module'}),'scheduled-management.mjs');
await api('PUT', '', form);
if (process.env.NATIVE_RUNTIME_SECRET) await api('PUT','/secrets',{name:'NATIVE_RUNTIME_SECRET',type:'secret_text',text:process.env.NATIVE_RUNTIME_SECRET});
if (process.env.TGCLOUD_TOKEN) await api('PUT', '/secrets', { name: 'TGCLOUD_TOKEN', type: 'secret_text', text: process.env.TGCLOUD_TOKEN });
await api('PUT', '/schedules', [{ cron: '* * * * *' }]);
console.log('Admin gateway deployed; existing bindings and secrets preserved; one-minute collection enabled.');
