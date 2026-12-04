import { db, EndpointError } from 'sdk';
import { asc, eq, and } from 'sdk/db';
import { paymentMethods } from '../schema.js';
import { requireAdmin, isCheckoutPaymentType } from '../lib/auth.js';
import { paypalConfig } from './createPaymentSession.js';

const knownPaymentTypes = new Set(['manual_transfer', 'qr_code', 'secured_payment_link', 'api', 'crypto', 'paypal']);
const stringFields = new Set(['name', 'logo', 'paymentType', 'qrCodeImage', 'webhookUrl', 'publicKey', 'secretKey', 'walletAddress', 'accountName', 'accountNumber']);
const writable = new Set([...stringFields, 'paymentLinkUrl', 'sortOrder', 'isActive']);

// Serverless endpoints cannot assume the browser URL constructor is available.
function validPaymentLink(value) {
  if (/[\u0000-\u0020\u007f\\]/.test(value)) return false;
  const match = /^https:\/\/([^/?#]+)(?:[/?#].*)?$/i.exec(value);
  if (!match) return false;
  const authority = /^([^:@]+)(?::([0-9]{1,5}))?$/.exec(match[1]);
  if (!authority || (authority[2] && (Number(authority[2]) < 1 || Number(authority[2]) > 65535))) return false;
  const host = authority[1].replace(/\.$/, '');
  return host.length <= 253 && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function normalize(input, creating, currentPaymentType) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new EndpointError('Invalid payment method payload.', { code: 'INVALID_INPUT' });
  const effectiveType = input.paymentType ?? currentPaymentType;
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'action' || key === 'id') continue;
    if (!writable.has(key)) throw new EndpointError('Unsupported payment method field: ' + key, { code: 'INVALID_FIELD' });
    if (key === 'paymentLinkUrl') {
      const normalized = value == null ? '' : String(value).trim();
      if (normalized.length > 4000) throw new EndpointError('Payment link is too long.', { code: 'INVALID_INPUT' });
      if (normalized && !validPaymentLink(normalized)) throw new EndpointError('Payment link must be a valid HTTPS URL.', { code: 'INVALID_PAYMENT_LINK' });
      // payment_methods has no payment_link_url column in the deployed schema.
      // The existing public_key slot is repurposed only for this link method.
      if (effectiveType !== 'api' || normalized) output.publicKey = normalized;
      continue;
    }
    if (stringFields.has(key)) {
      if (typeof value !== 'string' && value !== null) throw new EndpointError(key + ' must be text.', { code: 'INVALID_INPUT' });
      const normalized = value == null ? '' : value.trim();
      if ((key === 'name' || key === 'paymentType') && !normalized) throw new EndpointError(key + ' is required.', { code: 'INVALID_INPUT' });
      if (normalized.length > 4000) throw new EndpointError(key + ' is too long.', { code: 'INVALID_INPUT' });
      if (key === 'secretKey' && !normalized) continue; // never erase an existing secret by submitting a blank masked field
      output[key] = normalized;
    } else if (key === 'sortOrder') {
      const n = Number(value);
      if (!Number.isSafeInteger(n)) throw new EndpointError('sortOrder must be an integer.', { code: 'INVALID_INPUT' });
      output.sortOrder = n;
    } else if (key === 'isActive') {
      if (typeof value !== 'boolean') throw new EndpointError('isActive must be a boolean.', { code: 'INVALID_INPUT' });
      output.isActive = value;
    }
  }
  // The explicit link wins regardless of JSON field order; it shares public_key.
  if (effectiveType !== 'api' && Object.prototype.hasOwnProperty.call(input, 'paymentLinkUrl')) output.publicKey = input.paymentLinkUrl == null ? '' : String(input.paymentLinkUrl).trim();
  if (creating && (!output.name || !output.paymentType)) throw new EndpointError('name and paymentType are required.', { code: 'INVALID_INPUT' });
  if (!creating && Object.keys(output).length === 0) throw new EndpointError('No editable fields supplied.', { code: 'INVALID_INPUT' });
  if (output.paymentType && !knownPaymentTypes.has(output.paymentType)) throw new EndpointError('Unsupported payment method type.', { code: 'INVALID_PAYMENT_TYPE' });
  output.updatedAt = new Date();
  return output;
}

function publicAdminView(row) {
  const { secretKey, ...safe } = row;
  return { ...safe, secretKeyConfigured: Boolean(secretKey) };
}

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const action = input?.action;

  if (action === 'list') {
    const rows = await db.select().from(paymentMethods).orderBy(asc(paymentMethods.sortOrder)).all();
    return rows.map(publicAdminView);
  }

  if (action === 'create') {
    if (input.paymentType === 'paypal') throw new EndpointError('Connect PayPal credentials before adding its checkout method.', { code: 'PAYPAL_CONFIGURATION_REQUIRED' });
    const values = normalize(input, true);
    if (!isCheckoutPaymentType(values.paymentType) && values.paymentType !== 'paypal') throw new EndpointError('This payment type has no supported checkout flow.', { code: 'PAYMENT_TYPE_UNAVAILABLE' });
    values.createdAt = new Date();
    const [created] = await db.insert(paymentMethods).values(values).returning().run();
    return { success: true, paymentMethod: publicAdminView(created) };
  }

  if (action === 'update') {
    if (typeof input?.id !== 'string' || !input.id.trim()) throw new EndpointError('A payment method ID is required.', { code: 'INVALID_INPUT' });
    const current = await db.select().from(paymentMethods).where(eq(paymentMethods.id, input.id)).get();
    if (!current) throw new EndpointError('Payment method not found.', { code: 'NOT_FOUND' });
    const values = normalize(input, false, current.paymentType);
    const effectiveType = values.paymentType ?? current.paymentType;
    if (effectiveType === 'paypal' && (values.isActive ?? current.isActive)) {
      if (input.id !== 'paypal-checkout' || (await paypalConfig()).environment !== 'live')
        throw new EndpointError('Connect live PayPal credentials before activating checkout.', { code: 'PAYPAL_CONFIGURATION_REQUIRED' });
    }
    if (!isCheckoutPaymentType(effectiveType) && effectiveType !== 'paypal') {
      if (values.isActive === true) throw new EndpointError('This payment type cannot be activated.', { code: 'PAYMENT_TYPE_UNAVAILABLE' });
      // Preserve legacy credentials, but never leave an unsupported method active.
      values.isActive = false;
    }
    const [updated] = await db.update(paymentMethods).set(values).where(and(eq(paymentMethods.id, input.id), eq(paymentMethods.paymentType, current.paymentType))).returning().run();
    if (!updated) throw new EndpointError('Payment method changed. Refresh and try again.', { code: 'PAYMENT_METHOD_CHANGED' });
    return { success: true, paymentMethod: publicAdminView(updated) };
  }

  if (action === 'reorder') {
    if (!Array.isArray(input?.reorder) || input.reorder.length > 100) throw new EndpointError('reorder must be an array of at most 100 items.', { code: 'INVALID_INPUT' });
    const seen = new Set();
    for (const item of input.reorder) {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || !Number.isSafeInteger(item.sortOrder) || seen.has(item.id)) {
        throw new EndpointError('Each reorder item needs a unique ID and integer sortOrder.', { code: 'INVALID_INPUT' });
      }
      seen.add(item.id);
    }
    for (const item of input.reorder) {
      const result = await db.update(paymentMethods).set({ sortOrder: item.sortOrder, updatedAt: new Date() }).where(eq(paymentMethods.id, item.id)).returning().run();
      if (!result[0]) throw new EndpointError('Payment method not found while reordering: ' + item.id, { code: 'NOT_FOUND' });
    }
    return { success: true, message: 'Order updated' };
  }

  if (action === 'delete') {
    if (typeof input?.id !== 'string' || !input.id.trim()) throw new EndpointError('A payment method ID is required.', { code: 'INVALID_INPUT' });
    const [deleted] = await db.delete(paymentMethods).where(eq(paymentMethods.id, input.id)).returning().run();
    if (!deleted) throw new EndpointError('Payment method not found.', { code: 'NOT_FOUND' });
    return { success: true, id: deleted.id };
  }

  throw new EndpointError('Unsupported payment method action.', { code: 'INVALID_ACTION' });
}
