import { isCheckoutPaymentType as supportsReceiptCheckout } from './auth.js';

// PayPal has its own server-verified flow; ordinary receipt methods keep their policy.
export function isCheckoutPaymentType(value) {
  return value === 'paypal' || supportsReceiptCheckout(value);
}
