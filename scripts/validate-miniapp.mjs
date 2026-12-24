import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function run(command, args, label, summarize = false) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
    if (result.error) console.error(result.error);
    throw new Error(label + ' failed');
  }
  if (summarize) {
    for (const line of (result.stdout || '').split('\n').filter(line => /modules transformed|built in|dist\/index.html/.test(line))) console.log(line);
    if (result.stderr) console.log('Vite emitted non-fatal dependency/configuration/chunk warnings.');
  } else if (result.stdout) process.stdout.write(result.stdout);
  console.log('PASS: ' + label);
}

// Live checks require owner credentials or create an isolated cloud Worker; keep them explicit.
const liveOnlyTests = new Set([
  'test-native-gateway-cloud-runtime.mjs',
  'test-native-module-batch-live.mjs',
  'test-native-pos-live-latency.mjs',
]);
const validationSource = readFileSync(new URL(import.meta.url), 'utf8');
const registeredTests = new Set([...validationSource.matchAll(/run\('node', \[[^\]]*'scripts\/(test-[^']+\.mjs)'[^\]]*\]/g)].map(match => match[1]));
for (const file of readdirSync('scripts').filter(file => /^test-.*\.mjs$/.test(file))) {
  if (!liveOnlyTests.has(file) && !registeredTests.has(file)) {
    throw new Error('Regression missing from release gate: ' + file);
  }
}
console.log('PASS: regression inventory (only credentialed live tests excluded)');
run('git', ['diff', '--check'], 'diff whitespace');
for (const directory of ['tgcloud/lib', 'tgcloud/endpoints', 'tgcloud/handlers','automation']) {
  for (const file of readdirSync(directory).filter(file => file.endsWith('.js'))) {
    const path = join(directory, file);
    const result = spawnSync('node', ['--check', path], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(path + ': ' + result.stderr);
  }
}
console.log('PASS: all backend module syntax');
run('npm', ['run', 'typecheck:miniapp'], 'production Mini App type-check');
run('node', ['scripts/check-telegram-serverless-contracts.mjs'], 'Serverless contracts');
run('node', ['scripts/test-receipt-deadlines.mjs'], 'staff-requested replacement without expiry');
run('node', ['scripts/test-order-workflow.mjs'], 'order controller, refunds and scheduled completion');
run('node', ['scripts/test-delivery-slip.mjs'], '38 mm Delivery Slip generation');
run('node', ['scripts/test-orders-register-ui.mjs'], 'Orders register and bounded detail loading');
run('node', ['scripts/test-order-controller-ui.mjs'], 'rendered order controller and action locks');
run('node', ['scripts/test-customer-notifications.mjs'], 'customer status messages and Telegram delivery');
run('node', ['scripts/test-customer-order-actions.mjs'], 'customer action locks and notification destinations');
run('node', ['scripts/test-order-scheduler.mjs'], 'GitHub order scheduler activation and bounds');
run('node', ['scripts/test-support-rich-ui.mjs'], 'Support formatting, attachment retry and safe rendering');
run('node', ['scripts/test-support-tabs.mjs'], 'customer and staff Support sub-tabs');
run('node', ['scripts/test-support-backend.mjs'], 'Support ownership, replies and FAQ capacity');
run('node', ['scripts/test-promo-codec.mjs'], 'promo regressions');
run('node', ['scripts/test-pricing-catalog.mjs'], 'test-pricing-catalog.mjs');
run('node', ['scripts/test-pricing-matrix-ui.mjs'], 'test-pricing-matrix-ui.mjs');
run('node', ['scripts/test-pricing-matrix.mjs'], 'test-pricing-matrix.mjs');
run('node', ['scripts/test-product-bulk-backend.mjs'], 'test-product-bulk-backend.mjs');
run('node', ['scripts/test-product-spreadsheet-ui.mjs'], 'test-product-spreadsheet-ui.mjs');
run('node', ['scripts/test-product-spreadsheet.mjs'], 'test-product-spreadsheet.mjs');
run('node', ['scripts/test-store-status.mjs'], 'test-store-status.mjs');
run('node', ['scripts/test-customer-promo.mjs'], 'customer-specific promo enforcement');
run('node', ['scripts/test-promo-requirements-ui.mjs'], 'Promo product requirements editor');
run('node', ['scripts/test-voucher-generator.mjs'], 'voucher generation and PNG export');
run('node', ['scripts/test-voucher-delivery.mjs'], 'voucher delivery authorization and retries');
run('node', ['scripts/test-order-location-pipeline.mjs'], 'IP and GPS snapshot provider pipeline');
run('node', ['scripts/test-mapbox-ui.mjs'], 'Mapbox views and pin lifecycle');
run('node', ['scripts/test-prime-places.mjs'], 'private Luzon address index and provider fallback');
run('node', ['scripts/test-business-address.mjs'], 'authenticated cached business-name lookup and address fallback');
run('node', ['scripts/test-delivery-conditions.mjs'], 'PAGASA/Waze matching, cache, quota and quote authorization');
run('node', ['scripts/test-checkout-viewport.mjs'], 'checkout keyboard bounds, document scroll isolation and bulletin label sizing');
run('node', ['scripts/test-appearance-native.mjs'], 'native system-bar behavior on Android 36 and legacy Android');
run('node', ['scripts/test-appearance.mjs'], 'shared Telegram and native appearance, contrast and CSS coverage');
run('node', ['scripts/test-delivery-conditions-ui.mjs'], 'weather and road notice rendering and asynchronous checkout lifecycle');
run('node', ['scripts/test-business-picker-ui.mjs'], 'business selection, stale searches and road estimate wording');
run('node', ['scripts/test-receipt-transfer.mjs'], 'receipt image transfer and stable cache');
run('node', ['scripts/test-delivery-fee.mjs'], 'delivery fee regressions');
run('node', ['scripts/test-checkout-promo-state.mjs'], 'fresh promo result before React render');
run('node', ['scripts/test-checkout-payment-ui.mjs'], 'payment method details, selection actions and receipt entry');
run('node', ['scripts/test-receipt-analysis-ui.mjs'], 'receipt scan timing, metadata and submit locks');
run('node', ['scripts/test-sms-order-evidence.mjs'], 'automatic receipt and SMS matching without payment approval');
run('node', ['scripts/test-sms-evidence-ui.mjs'], 'late SMS matching while an order is open');
run('node', ['scripts/test-checkout-delivery-quotes.mjs'], 'stable checkout quote and promo totals');
run('node', ['scripts/test-checkout-safety.mjs'], 'checkout/inventory/loyalty/recovery safety');
run('node', ['scripts/test-orders-pending-payments.mjs'], 'Orders pending payments and verified POS invoice confirmation');
run('node', ['scripts/test-pos-invoice-ui.mjs'], 'rendered unpaid POS invoice flow');
run('node', ['scripts/test-pos-invoice-image.mjs'], 'POS invoice image and configured QR');
run('node', ['scripts/test-pos-invoice-delivery.mjs'], 'POS invoice delivery and payment confirmation');
run('node', ['scripts/test-pos-launcher.mjs'], 'installed POS launcher and staff gate');
run('node', ['scripts/test-pos-startup.mjs'], 'stable authentication startup and lightweight POS customers');
run('node', ['scripts/test-session-connection.mjs'], 'session transport recovery and credential rejection');
run('node', ['scripts/test-storefront-cart-startup.mjs'], 'product and cart flow with stalled media and network recovery');
run('node', ['scripts/test-pos-ui.mjs'], 'rendered POS register controls');
run('node', ['scripts/test-checkout-idempotency.mjs'], 'checkout and POS collision/retry hardening');
run('node', ['scripts/test-expenses.mjs'], 'admin expense ledger and private receipts');
run('node', ['scripts/test-expenses-ui.mjs'], 'rendered expense workflow and CSV export');
run('node', ['scripts/test-credit-operations.mjs'], 'points conversion and Store Credit transfer safety');
run('node', ['scripts/test-admin-auth.mjs'], 'Telegram and native Admin authorization');
run('node', ['scripts/test-admin-alerts.mjs'], 'native alert deduplication and meaningful order updates');
run('node', ['scripts/test-admin-compensation.mjs'], 'audited atomic compensation credits');
run('node', ['scripts/test-native-read-batching.mjs'], 'native authenticated read batching');
run('node', ['scripts/test-native-admin-parity.mjs'], 'complete shared Admin endpoint coverage');
run('node', ['scripts/test-native-runtime.mjs'], 'native runtime connection security and write isolation');
run('node', ['scripts/test-native-runtime-backend.mjs'], 'verified backend runtime dispatch');
run('node', ['scripts/test-native-runtime-gate.mjs'], 'native connection and draft preservation');
run('node', ['scripts/test-native-auth-recovery.mjs'], 'native sign-in rejection and provider outage recovery');
run('node', ['scripts/test-compensation-auth-recovery.mjs'], 'credit form sign-in recovery and retained operation identity');
run('node', ['scripts/test-admin-monitor-controls.mjs'], 'native background monitor and wakelock controls');
run('node', ['scripts/test-pos-bill-retry.mjs'], 'recoverable POS bill requests');
run('node', ['scripts/test-pos-delivery-routing.mjs'], 'authoritative POS delivery routing');
run('node', ['scripts/test-pos-quote-queue.mjs'], 'serialized POS quote requests');
run('node', ['scripts/test-admin-order-filters.mjs'], 'Admin order filter preservation');
run('node', ['scripts/test-native-admin-gateway.mjs'], 'native gateway contracts');
run('node', ['scripts/test-native-gateway-async-lifecycle.mjs'], 'native gateway asynchronous lifecycle');
run('node', ['scripts/test-account-staff-view.mjs'], 'staff account view authorization and customer parity');
run('node', ['scripts/test-customers-profiles.mjs'], 'compact Customer profile queries');
run('node', ['scripts/test-customers-ui.mjs'], 'rendered Customer profiles and refresh recovery');
run('node', ['scripts/test-shopfront-queue.mjs'], 'shopfront queue ownership and ordering');
run('node', ['scripts/test-shopfront-payment-link.mjs'], 'shopfront secure payment link');
run('node', ['scripts/test-payment-method-policy-ui.mjs'], 'supported payment editor and legacy presentation');
run('node', ['scripts/test-payment-method-policy.mjs'], 'server-enforced supported payment methods');
run('node', ['scripts/test-paypal-checkout.mjs'], 'PayPal server verification and payment idempotency');
run('node', ['scripts/test-payment-method-links.mjs'], 'Admin payment link runtime and persistence');
run('node', ['scripts/test-order-delivery-payment.mjs'], 'saved delivery-payment timing in history');
run('node', ['scripts/test-order-history-dates.mjs'], 'customer order history dates and ordering');
run('node', ['scripts/test-order-confirmation.mjs'], 'order confirmation display and payment states');
run('node', ['scripts/test-device-security.mjs'], 'device recognition ownership, privacy and persistence');
run('node', ['scripts/test-device-collection.mjs'], 'launch GPS and fingerprint recovery');
run('node', ['scripts/test-startup-capture.mjs'], 'bounded startup IP GPS capture and twelve-second splash');
run('node', ['scripts/test-asset-library.mjs'], 'Assets picker and storage integration');
run('node', ['scripts/test-device-security-ui.mjs'], 'device security customer and staff controls');
run('node', ['scripts/test-r2-upload-limit.mjs'], '200 MiB R2 upload and offline boundaries');
run('node', ['scripts/test-media.mjs'], 'media upload/gallery/offline/playlist safety');
run('node', ['scripts/test-maya-webhook.mjs'], 'Maya onboarding webhook receipt safety');
run('node', ['scripts/test-maya-sandbox.mjs'], 'Maya sandbox registration safety');
run('node', ['scripts/test-secretary-ui.mjs'], 'Secretary configurator layout/navigation/save regressions');
run('node', ['scripts/test-secretary-broadcast.mjs'], 'Secretary broadcast authorization and duplicate-send safety');
run('node', ['--experimental-vm-modules', 'scripts/test-secretary-channel.mjs'], 'Secretary channel routing, isolation, cooldown and pause/resume');
run('node', ['scripts/test-story-campaigns.mjs'], 'Story campaigns and confirmed group photo delivery');
run('node', ['scripts/test-broadcast-video-ui.mjs'], 'Broadcast video upload, caption and send locks');
run('node', ['scripts/test-broadcast-post-ui.mjs'], 'Broadcast edit/delete controls and recovery');
run('node', ['scripts/test-admin-portrait.mjs'], 'Admin portrait and configuration preservation');
run('node', ['scripts/test-system-health.mjs'], 'read-only D1/KV diagnostics and scheduler freshness source');
run('node', ['scripts/test-admin-workspace.mjs'], 'Admin module navigation and mobile submodule recovery');
run('node', ['--check', 'public/media-offline-worker.js'], 'offline media worker syntax');
run('node_modules/.bin/rolldown', ['cloudflare/prime-media/src/index.mjs', '--platform', 'browser', '--format', 'esm', '--file', 'cloudflare/prime-media/dist/worker.mjs'], 'R2 Worker bundle');
run('node', ['scripts/test-receipt-cache-upgrade.mjs'], 'Cached receipt evidence upgrades without repeat OCR');
run('node', ['scripts/test-receipt-binding.mjs'], 'Receipt scan authority and stale SMS clearing');
run('node', ['scripts/test-payment-evidence.mjs'], 'Exact receipt and payment SMS reference rules');
run('python', ['-B', 'android-sms-bridge/tests/test-queue-upgrade.py'], 'SMS queue upgrade preservation');
run('node', ['cloudflare/prime-media/test-sms-bridge.mjs'], 'SMS pairing, ingestion and revocation');
run('python', ['-B', 'cloudflare/prime-media/test-bucket-cors.py'], 'Android R2 bucket CORS preservation');
run('node', ['cloudflare/prime-media/test-worker.mjs'], 'R2 Worker auth/metadata/range/unpublish safety');
run('python', ['-B', '-c', `import runpy
m = runpy.run_path('cloudflare/prime-media/update-worker.py')['metadata']
names = ['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','TELEGRAM_BOT_TOKEN','ADMIN_TELEGRAM_IDS','STREAM_SIGNING_KEY']
s = {'compatibility_date':'2026-11-04','bindings':[{'name':'MEDIA_BUCKET','type':'r2_bucket','bucket_name':'prime-media-preview'}] + [{'name':n,'type':'secret_text'} for n in names]}
r=m(s)
assert r['keep_bindings']==['secret_text'] and len(r['bindings'])==1
s['bindings'][0]['bucket_name']='other'
try: m(s)
except RuntimeError: pass
else: raise AssertionError('Unexpected bucket accepted')
`], 'Worker release binding preservation');
if (process.env.VITE_UI_PREVIEW === '1') throw new Error('Production validation must not enable VITE_UI_PREVIEW');
run('node', ['scripts/test-pos-recipient.mjs'], 'POS guest recipient validation and native handle resolution');
run('node', ['scripts/test-product-price-update.mjs'], 'Atomic persisted variant prices and stock/media preservation');
run('npm', ['run', 'build:miniapp'], 'production build', true);
