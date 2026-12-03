import { formatPHP } from "@/lib/currency";

export function DeliveryFeeReminder({ amount }: { amount: number }) {
  return <div className="checkout-reminder__courier" aria-label="Courier Payment on Arrival">
    <span>{amount <= 0 ? "Delivery Included" : "Pay Courier on Arrival"}</span>
    <strong>{amount <= 0 ? "Free" : formatPHP(amount)}</strong>
  </div>;
}

export default function CheckoutPaymentReminder({ amount, deliveryAmount, payUponDelivery }: {
  amount: number;
  deliveryAmount: number;
  payUponDelivery: boolean;
}) {
  return <section className="checkout-reminders" aria-label="Payment Summary">
    <div className="checkout-reminder__amount-row"><h3>Pay Now</h3><strong>{formatPHP(amount)}</strong></div>
    {payUponDelivery && <DeliveryFeeReminder amount={deliveryAmount} />}
    <p>Choose a payment method, then upload your receipt before submitting.</p>
  </section>;
}
