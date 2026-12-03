type OrderSignal = { status?: string; paymentStatus?: string; workflow?: { stage?: string } };

export function matchesAdminOrderFilter(order: OrderSignal, filter: string): boolean {
  const status = String(order.status || '').trim().toLowerCase();
  const stage = String(order.workflow?.stage || status).trim().toLowerCase();
  const payment = String(order.paymentStatus || '').trim().toLowerCase().replaceAll('_', ' ');
  if (filter === 'pending-payments') return !['completed', 'delivered', 'cancelled', 'expired', 'rejected'].includes(status) && ['unpaid', 'pending', 'pending payment', 'awaiting payment'].includes(payment);
  if (filter === 'payment-review') return !['completed', 'delivered', 'cancelled', 'expired', 'rejected'].includes(status) && ['pending review', 'payment review'].includes(payment);
  if (filter === 'ready-dispatch') return ['ready', 'packed'].includes(stage) || ['ready', 'packed'].includes(status);
  return filter === 'all' || stage === filter || status === filter;
}
