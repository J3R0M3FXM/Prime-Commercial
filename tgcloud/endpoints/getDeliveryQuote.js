import { EndpointError } from 'sdk';
import { saveDeliveryQuote, readDeliveryQuote } from '../lib/delivery-quotes.js';
import { quoteDelivery, getDeliveryConditions } from '../lib/delivery.js';

export default async function (input, ctx) {
  if (input?.destinationLat == null || input?.destinationLon == null) {
    throw new EndpointError('A valid destination is required.', { code: 'INVALID_INPUT' });
  }
  if (input?.action === 'conditions') {
    const userId = String(ctx?.initData?.user?.id || '');
    if (!/^[0-9]+$/.test(userId) || !input.deliveryQuoteId) throw new EndpointError('A verified delivery quote is required.', { code: 'AUTH_REQUIRED' });
    const quote = await readDeliveryQuote(input.deliveryQuoteId, userId, input.destinationLat, input.destinationLon, input.courierId);
    if (!quote) throw new EndpointError('A verified delivery quote is required.', { code: 'AUTH_REQUIRED' });
    return await getDeliveryConditions(quote, Number(input.destinationLat), Number(input.destinationLon));
  }
  // The checkout needs all active options before the customer can select one.
  // quoteDelivery also accepts an optional courierId for a selected-courier refresh.
  const quote = await quoteDelivery(input.destinationLat, input.destinationLon, input.courierId || '', null, true);
  return await saveDeliveryQuote(quote, input.destinationLat, input.destinationLon, ctx?.initData?.user?.id);
}
