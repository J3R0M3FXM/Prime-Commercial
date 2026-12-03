# Maya application onboarding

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
