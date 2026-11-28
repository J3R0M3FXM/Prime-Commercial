import { db, EndpointError } from 'sdk';
import { systemSettings } from '../schema.js';
import { requireAdmin } from '../lib/auth.js';
import { STORE_STATUS_KEY, readStoreStatus } from '../lib/store-status.js';

export default async function (input, ctx) {
  await requireAdmin(ctx);
  if (input?.action === 'status') return readStoreStatus();
  if (input?.action !== 'set' || typeof input.acceptingOrders !== 'boolean') {
    throw new EndpointError('Choose whether the store accepts orders.', { code: 'INVALID_INPUT' });
  }
  const value = { acceptingOrders: input.acceptingOrders };
  await db.insert(systemSettings).values({ key: STORE_STATUS_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } }).run();
  return value;
}
