# PayPal Checkout

The customer selects PayPal and submits the canonical order before opening PayPal approval. Stock, voucher and Store Credit handling stay inside the existing checkout operation. Receipt images and OCR are not required for PayPal. Customers can reopen PayPal or check payment from the confirmation and order detail views. The named Telegram Mini App return link opens the matching order.

PayPal actions use the existing `createPaymentSession` endpoint with `provider: "paypal"`, keeping the app at its 100-module hosting limit. Only the authenticated server creates and captures PayPal Orders v2 payments. It uses the persisted amount in PHP, stable request IDs, customer ownership, matching order/custom/invoice IDs, and a completed capture fetched directly from PayPal. A client redirect or approval alone never marks an order paid. Pending, failed, mismatched, cancelled and expired attempts do not silently confirm orders. Completed captures are persisted and repeated verification does not charge again. Captures observed after cancellation or order edits remain flagged for staff review. Provider references stay in `paypal_checkout_attempts`.

The UI checks status while visible and after returning from the external approval page. The existing one-minute Admin gateway scheduler also reconciles up to five recent pending PayPal attempts, even without an active Telegram runtime grant. Completed but unpersisted captures remain eligible for recovery beyond the recent-attempt window. There is no PayPal webhook in this release. Refunds and disputes require handling in PayPal and staff review; this release does not issue automatic refunds.

Credentials are read from the owner's private `prime_hybrid_keys.env` file. They are validated through PayPal OAuth before the configuration or payment method is saved. No client secrets enter the web bundle or Git. To configure from the validated Checkout repository:

```
node scripts/configure-paypal.mjs /storage/emulated/0/DEVELOPER/prime_hybrid_keys.env live
```

The one-time authenticated management call stores credentials server-side and adds the fixed `paypal-checkout` method. A rejected configuration never activates PayPal. Sandbox credentials save an inactive method for controlled testing. The payment-attempt table is created idempotently on first use. Ordinary payment methods and Admin POS tender handling remain independent.

Validation covers provider amount/currency/order matching, missing and foreign identities, duplicate payment requests, cancelled orders, pending and refunded captures, secret-safe responses, the existing checkout recovery suite, payment-method policy, type checking and production build. A real buyer approval and capture is still required for device acceptance; automated validation does not charge anyone.

## Release verification

Release checks were completed in stages after updating legacy receipt-only assertions for the PayPal flow. The final type check, production build, payment controls, checkout recovery, payment policy, native endpoint parity, native gateway and PayPal verification/reconciliation regressions passed. Cloud execution confirmed that unconfigured reconciliation safely skips payment processing. The supplied private-file credentials were rejected by PayPal OAuth, so no PayPal method was activated and no live buyer approval or capture was performed.
