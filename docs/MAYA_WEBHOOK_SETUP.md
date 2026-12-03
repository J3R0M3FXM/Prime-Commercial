# Maya application onboarding

## Secure sandbox credential setup

Correction after full one-time-flow review: Checkout credentials are **not generally blocked**. Checkout creation and its product-scoped retrieval/webhook-list APIs work; K007 applies to the shared `/payments/v1` routes tested with those credentials. See `docs/MAYA_API_REVIEW.md` for the endpoint matrix, live sandbox findings and remaining implementation gates. The setup tool now explicitly selects Checkout's `/checkout/v1/webhooks` and wallet's `/payments/v1/webhooks`, without silently changing credentials or environments. The earlier result below is retained as historical evidence of the initial wrong-scope probe.

Live check on 2026-12-04, using the owner's supplied sandbox credentials with explicit permission: Pay with Maya secret authentication succeeded. PAYMENT_SUCCESS, PAYMENT_FAILED and PAYMENT_EXPIRED already pointed to the expected sandbox receiver; PAYMENT_CANCELLED was added and all four required registrations read-back verified. Existing AUTHORIZED registration was preserved. Checkout webhook-list authentication returned HTTP 401 / K007 (invalid key scope); this is a product permission issue, not evidence that the webhook URL is offline. Checkout registration remains unverified pending appropriately scoped credentials from Maya. Keys are private local configuration only, never in source or logs. No payment was created or settled and no real customer/order was changed. Actual provider webhook delivery still needs a sandbox payment.

Rotate any keys shared in chat first. From the Sandbox repository, run:

```sh
python cloudflare/prime-maya/configure-sandbox.py
node scripts/configure-maya-sandbox.mjs
node scripts/configure-maya-sandbox.mjs --register
```

The first command prompts without echo and atomically stores both product key pairs in `~/.config/prime-commercial/maya-sandbox.json` with mode 0600, outside Git. The second checks sandbox receiver readiness and authenticates each product's secret key against Maya's webhook-list API without changing registrations. The third registers missing payment events and verifies them through a fresh list. Existing registrations pointing elsewhere stop the operation without replacement; successful earlier registrations remain if a later request fails, and rerunning skips them. No automatic retry is performed for uncertain POST results. Provider response bodies and authorization headers are never printed.

These tools are sandbox-only. They do not create payments, change storefront methods, deploy keys into a Worker or settle orders. Product-specific live verification status is recorded above. Each product is checked independently so Checkout permission failures do not hide the wallet result. Run `node scripts/test-maya-sandbox.mjs` for isolated contract tests. API contract reference: https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout.

## Application fields

## Isolated hosted sandbox test page

Run `node scripts/prepare-maya-sandbox-test.mjs` in Sandbox with the private local sandbox credentials to create PHP 1 test sessions for both products. No real order or inventory mutation occurs. The command stores identifiers and hosted URLs (no API keys) in private `maya-sandbox-test.json`, outside Git, and prints an unlisted test-page URL. After validating/promoting the Worker, deploy from Checkout with `python cloudflare/prime-maya/deploy.py`. The page exposes only the prepared sessions, never a public payment-creation API. Links expire locally after 55 minutes; regenerate and redeploy for a new test run.

The page returns customers to itself for every hosted outcome, looks up receipt statuses only for its configured sandbox payment IDs, and never interprets return-query parameters as payment confirmation. Notification text is escaped, caching/referrers/indexing are disabled, and hosted links allow only Maya sandbox domains. Its sandbox wallet credentials are Maya's published fixtures, not the merchant's API keys. Completion and actual webhook delivery require testing on Maya's hosted page. The storefront and APK are unchanged and production settlement remains disabled.

## Merchant application details

Application name: **Prime Checkout** (Maya Checkout) or **Prime Pay with Maya** (Pay with Maya).

Description: Online payments for Prime customers with payment-status notifications.

Use this URL for both products during sandbox onboarding:

`https://prime-maya-webhook.jerome-businessplatform.workers.dev/webhooks/maya/sandbox`

The separate production receiver is:

`https://prime-maya-webhook.jerome-businessplatform.workers.dev/webhooks/maya/production`

Both URLs are deployed HTTPS receivers. GET/HEAD report readiness without credentials. POST accepts JSON payment notifications only from Maya's documented source addresses for that environment. Events are acknowledged with HTTP 200 only after durable receipt storage; storage failure returns 503 for retry. Exact duplicate bodies are stored once per environment. Only a payload hash, payment ID, payment status and receipt timestamp are retained, not buyer/card data. Each distinct payload remains auditable; this is receipt deduplication, not settlement processing.

**Onboarding only:** receipt storage does not mark orders paid, enable a payment method, create a Maya checkout session or verify settlement. After credentials are configured securely, implement and test provider-side payment verification, merchant/order/amount/currency matching and idempotent order transitions before enabling real payments. Sandbox and production credentials must remain separate. Never paste secret keys into chat or commit them.

Register PAYMENT_SUCCESS, PAYMENT_FAILED, PAYMENT_EXPIRED and PAYMENT_CANCELLED where supported by the selected Maya product. A successful GET probe does not prove an authenticated Maya POST delivery; actual Maya sandbox delivery remains to be tested after registration.

Source restrictions follow https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout (checked 2026-12-04): sandbox 13.229.160.234 / 3.1.199.75; production 18.138.50.235 / 3.1.207.200. Review these if Maya changes its delivery infrastructure. CF-Connecting-IP is trusted only on the directly hosted Cloudflare Worker, not from an arbitrary reverse proxy.

Run `node scripts/test-maya-webhook.mjs` in Sandbox. After validation and promotion, `python cloudflare/prime-maya/deploy.py` in Checkout deploys only this isolated Worker and its dedicated D1 database using existing local Cloudflare credentials. Existing TGCloud source, static dist, native APK, Workers and payment settings are unchanged.
