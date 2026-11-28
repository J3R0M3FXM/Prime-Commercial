import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { systemSettings } from '../schema.js';

export const STORE_STATUS_KEY = 'store_accepting_orders';
export async function readStoreStatus() {
  const row = await db.select({ value: systemSettings.value }).from(systemSettings)
    .where(eq(systemSettings.key, STORE_STATUS_KEY)).get();
  // Existing stores stay open until an Admin explicitly closes ordering.
  return { acceptingOrders: row ? row.value?.acceptingOrders === true : true };
}
export async function requireStoreOpen() {
  if (!(await readStoreStatus()).acceptingOrders) {
    throw new EndpointError('STORE IS CLOSED | NOT ACCEPTING ORDERS. Your cart is saved; please return when the store opens.', { code: 'STORE_CLOSED' });
  }
}
