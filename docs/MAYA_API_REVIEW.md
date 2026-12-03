# Maya Checkout and Pay with Maya integration review

Reviewed 2026-12-04. Scope: the complete standard hosted one-time payment lifecycle for these two products, including authentication, payment creation, redirect handling, retrieval, webhooks, state transitions, sandbox testing and reversal requirements. This is not a claim to have reviewed every Maya API product, vaulted-card operation or account-specific enablement contract.

## Corrected live findings

Both supplied public keys successfully created separate PHP 1 sandbox sessions (HTTP 200), returning payment identifiers and hosted redirect URLs. These are unpaid test sessions, not successful payments. Each request used a unique UUID reference; there was no automatic POST retry and no real order/customer mutation. Temporary return URLs report receipt-only receiver readiness, not a storefront payment result.

Checkout secret-key retrieval works at `/checkout/v1/checkouts/{checkoutId}` (HTTP 200, PENDING_TOKEN). Its secret also lists `/checkout/v1/webhooks` successfully, with existing PAYMENT_SUCCESS, PAYMENT_FAILED, PAYMENT_EXPIRED and AUTHORIZED registrations pointing to our sandbox receiver. The same secret was rejected by `/payments/v1/payments/{id}` and `/payments/v1/webhooks` with K007; the public status route under `/payments/v1` also returned K007. The earlier blanket diagnosis that Checkout credentials were blocked was incorrect: route scope matters. Do not silently try another product's credentials or infer that modern payment APIs are enabled for this Checkout account.

Wallet details and status retrieval under `/payments/v1/payments/{id}` and `/payments/v1/payments/{id}/status` both succeeded (HTTP 200, PENDING_TOKEN). Wallet webhook registration had already been verified on `/payments/v1/webhooks`.

After correcting the setup tool's product routes, registration and read-back verification succeeded for PAYMENT_SUCCESS, PAYMENT_FAILED, PAYMENT_EXPIRED and PAYMENT_CANCELLED on **both** products. Existing AUTHORIZED registrations were preserved. Only the missing Checkout cancellation registration was added during this review; no registration was deleted or repointed.

Private creation/retrieval evidence is under `~/.config/prime-commercial/maya-test-results/`, mode 0600, outside both repositories. No keys, hosted session tokens or buyer/card data belong in this report.

## Product contracts and primary references

| Area | Verified contract / reference |
| --- | --- |
| Checkout creation | POST `/checkout/v1/checkouts`, public key; amount/currency, unique reference (1–36 characters), return URLs. https://developers.maya.ph/reference/createv1checkout |
| Wallet creation | POST `/payby/v2/paymaya/payments`, public key; amount/currency, unique reference and return URLs required. https://developers.maya.ph/reference/createv2singlepayment |
| End-to-end Checkout | Hosted customer authorization, then webhook and retrieval; creating a session is not settlement. https://developers.maya.ph/reference/accept-one-time-payment-using-maya-checkout |
| End-to-end wallet | Customer authorizes on the hosted Maya login/QR page, followed by return and webhook. https://developers.maya.ph/reference/one-time-payment-using-maya-wallet |
| Authentication | Basic auth using the endpoint-specific public or secret key as username, empty password; credentials are product/environment-specific. https://developers.maya.ph/reference/basic-authentication |
| Checkout-scoped retrieval/webhooks | Official legacy product reference documents `/checkout/v1/checkouts/{id}` and `/checkout/v1/webhooks` with secret key; both live reads succeeded. Retain account-specific compatibility rather than forcing the newer shared routes. https://s3-us-west-2.amazonaws.com/developers.paymaya.com.pg/checkout/checkout.html |
| Modern retrieval | Details and reference lookup require secret; status uses public. https://developers.maya.ph/reference/getpaymentviapaymentid-1 and https://developers.maya.ph/reference/getpaymentviarequestreferencenumber-1 and https://developers.maya.ph/reference/getpaymentstatusviapaymentid-1 |
| Cancellation | The modern cancel route requires secret; permission and allowed state must be verified before use. No cancellation API mutation was performed in this review. https://developers.maya.ph/reference/cancelv1paymentviaidviapostmethod |
| Webhooks | HTTPS POST, documented environment IP restrictions, durable receipt and prompt 200 acknowledgment; duplicates/replays must not duplicate order effects. Current guide prefers PAYMENT_* events over CHECKOUT_* names. https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout |
| Network | Separate sandbox/production API and hosted-payment domains, and separate webhook source IPs. https://developers.maya.ph/docs/domains-and-ip-addresses |
| State lifecycle | Pending/authentication/authorization are not paid. PAYMENT_SUCCESS can later be voided/refunded; redirect query parameters are not evidence of settlement. https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout |
| Reversals | Requires merchant enablement; same-day void versus later refund rules and payment-method restrictions must be respected. A local order refund is not automatically a Maya refund. https://developers.maya.ph/reference/managing-voids-and-refunds-in-maya-checkout |
| Sandbox acceptance | Test success/failure/cancel/expiry and duplicate delivery; use sandbox accounts/cards only. Non-Maya QR scanning and settlement reports are not sandbox equivalents of production. https://developers.maya.ph/reference/testing-and-validating-your-maya-checkout-integration |

## Remaining implementation before enabling payments

1. Persist a server-authoritative priced payment attempt before the provider call, with product, environment, amount in centavos, currency, unique request reference and owner. Save returned provider ID; recover uncertain results rather than blindly repeating creation.
2. Keep the sandbox flow separate from real order inventory, credits, loyalty and production credentials. Hosted session creation alone must not reserve or fulfill real purchases during testing.
3. Deliver result pages that display verified local status. The existing legacy `app/payment/maya/result/page.tsx` can fall back to the URL's `result=success` when the local payment is not paid; it must not be adopted unchanged. No result page change was deployed in this documentation review.
4. Route notifications using a persisted provider ID/product mapping, not fundSource alone: Maya Checkout itself can offer the Maya wallet. Re-fetch with that product's permitted retrieval endpoint, validate payment ID/reference/currency/amount and local merchant ownership, then apply an idempotent state transition.
5. Preserve receipt audit and retries; independently reconcile missing notifications, delayed success, expiry races, refund/void state and inventory/credit compensation. Current Worker retains only minimal receipts and cannot by itself fulfill an order.
6. Complete actual hosted test authorization, failure, cancellation, expiration and provider webhook verification for each product. Receipt-only endpoint GETs and contract tests are not provider delivery acceptance. No production launch or real charge is authorized by this review.
