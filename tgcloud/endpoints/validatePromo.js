import { db } from 'sdk';
import { and, asc, eq, isNull, or, sql } from 'sdk/db';
import { calculateCustomerTier } from '../lib/loyalty.js';
import { resolveTrustedFingerprint } from '../lib/fingerprints.js';
import { calculatePromoDiscount, deserializePromo, checkPromoItems, calculateFeeReward, promoGiftItems, calculateFreeItemRedemption } from '../lib/promos.js';
import { canonicalizeOrderItems } from '../lib/orders.js';
import { calculateChargesBreakdown } from '../lib/charges.js';
import { customers, orders, promoRedemptions, promos, charges } from '../schema.js';

const fail = (error) => ({ valid: false, error });
const dateMillis = (value) => {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const numeric = Number(value);
    return numeric < 1e11 ? numeric * 1000 : numeric;
  }
  return new Date(value).getTime();
};

export default async function (input, ctx) {
  const telegramId = ctx?.initData?.user?.id == null ? '' : String(ctx.initData.user.id);
  if (!/^[0-9]+$/.test(telegramId)) return fail('Telegram authentication required.');

  const customer = await db.select().from(customers).where(eq(customers.tgUserId, telegramId)).get();
  if (!customer) return fail('Customer account not found. Please reopen the Mini App and try again.');

  const code = String(input?.code || '').trim().toUpperCase();
  if (!code) return fail('Promo code is required.');

  const rawPromo = await db.select().from(promos).where(eq(promos.code, code)).get();
  if (!rawPromo) return fail('Promo code does not exist or is invalid.');
  const promo = deserializePromo(rawPromo);
  if (promo.isActive === false) return fail('This promo code is currently inactive.');

  const now = new Date();
  const startsAt = dateMillis(promo.startDate);
  const endsAt = dateMillis(promo.endDate);
  if ((startsAt !== null && !Number.isFinite(startsAt)) || (endsAt !== null && !Number.isFinite(endsAt))) {
    return fail('This promo has an invalid active date. Please contact the shop.');
  }
  if (startsAt !== null && startsAt > now.getTime()) {
    return fail('This promo is not active yet.');
  }
  if (endsAt !== null && endsAt < now.getTime()) {
    return fail('This promo code has expired.');
  }

  // Telegram Serverless runs independently of the Next.js server timezone.
  const pht = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const phtDay = pht.getUTCDay();
  const phtDate = pht.getUTCDate();
  const phtHour = pht.getUTCHours();
  if (Array.isArray(promo.activeDaysOfWeek) && promo.activeDaysOfWeek.length > 0 &&
      promo.activeDaysOfWeek.length < 7 && !promo.activeDaysOfWeek.includes(phtDay)) {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return fail('This promo is only valid on selected days (' + promo.activeDaysOfWeek.map((day) => names[day]).join(', ') + ').');
  }
  if (promo.isPaydayOnly && !((phtDate >= 14 && phtDate <= 16) || phtDate >= 28)) {
    return fail('This promo is exclusive to the Payday Sale (15th and end-of-month).');
  }
  if (promo.flashHourStart != null && promo.flashHourEnd != null &&
      (phtHour < Number(promo.flashHourStart) || phtHour >= Number(promo.flashHourEnd))) {
    return fail('This flash voucher is not within its Philippine Time active window.');
  }

  const subtotalRaw = Number(input?.itemsSubtotal);
  const quantityRaw = Number(input?.itemQuantity ?? input?.totalItems);
  const deliveryRaw = Number(input?.deliveryFee);
  const subtotal = Number.isFinite(subtotalRaw) ? Math.max(0, subtotalRaw) : 0;
  const itemQuantity = Number.isFinite(quantityRaw) ? Math.max(0, quantityRaw) : 0;
  const deliveryFee = Number.isFinite(deliveryRaw) ? Math.max(0, deliveryRaw) : 0;
  if (promo.minSpend > 0 && subtotal < promo.minSpend) {
    return fail('Minimum spend of ₱' + Number(promo.minSpend).toLocaleString() + ' on items is required for this promo.');
  }
  if (promo.minItemQuantity > 0 && itemQuantity < promo.minItemQuantity) {
    return fail('Minimum of ' + promo.minItemQuantity + ' items in cart is required for this promo.');
  }

  const requirementCatalog = Object.create(null);
  if(Array.isArray(promo.requiredItems)){
    for(const rule of promo.requiredItems){
      const productId=String(rule?.productId || '');
      if(!productId || !rule?.variantId || requirementCatalog[productId])continue;
      const product=await db.get('SELECT bundle_config AS bundleConfig FROM products WHERE id=:id',{':id':productId});
      let bundle=product?.bundleConfig;
      if(typeof bundle==='string'){try{bundle=JSON.parse(bundle);}catch{bundle=null;}}
      requirementCatalog[productId]=bundle&&typeof bundle==='object'?bundle:{};
    }
  }
  const itemError = checkPromoItems(promo, input?.items, requirementCatalog);
  if (itemError) return fail(itemError);

  const ownership = [eq(orders.customerId, customer.id)];
  if (customer.primeMemberId) ownership.push(eq(orders.primeMemberId, customer.primeMemberId));
  const orderRows = await db.select({
    status: orders.status,
    subtotal: orders.subtotal,
    createdAt: orders.createdAt,
    deliveredAt: orders.deliveredAt,
  }).from(orders).where(ownership.length === 1 ? ownership[0] : or(...ownership))
    .orderBy(asc(orders.createdAt)).all();
  const completedOrders = orderRows.filter((order) => ['delivered', 'completed'].includes(String(order.status || '').toLowerCase()));
  const tierInfo = calculateCustomerTier(completedOrders);
  const completedCount = completedOrders.length;
  const customerTier = String(tierInfo.tier || 'Silver');
  const tierForComparison = customerTier.toUpperCase();

  if (promo.customerEligibility === 'specific_customer') {
    const eligible = String(promo.eligibleCustomerId || '').trim().toUpperCase();
    const customerIdentifiers = [customer.id, customer.primeMemberId, telegramId]
      .map(value => String(value || '').trim().toUpperCase()).filter(Boolean);
    if (!eligible || !customerIdentifiers.includes(eligible)) {
      return fail('This voucher is reserved for a different customer.');
    }
  }

  if (promo.customerEligibility === 'new_customer' && completedCount > 0) {
    return fail('This voucher is exclusive to new customers on their first completed order.');
  }
  if (promo.customerEligibility === 'min_orders') {
    const required = Number(promo.minPreviousOrders) || 1;
    if (completedCount < required) return fail('This voucher requires at least ' + required + ' completed order' + (required > 1 ? 's' : '') + '.');
  }
  if (promo.customerEligibility === 'tier_restricted') {
    const tiers = Array.isArray(promo.eligibleTiers) ? promo.eligibleTiers.map((tier) => String(tier).toUpperCase()) : [];
    if (tiers.length > 0 && !tiers.includes(tierForComparison)) {
      return fail('This voucher is exclusive to ' + tiers.join(', ') + ' tier members (Current: ' + tierForComparison + ').');
    }
  }

  const paymentMethod = String(input?.paymentMethod || '').trim().toLowerCase();
  if (paymentMethod && Array.isArray(promo.allowedPaymentMethods) && promo.allowedPaymentMethods.length > 0 &&
      !promo.allowedPaymentMethods.includes('all') && !promo.allowedPaymentMethods.map((value) => String(value).toLowerCase()).includes(paymentMethod)) {
    return fail('This voucher is not applicable to the selected payment method.');
  }
  const courierId = String(input?.courierId || '').trim();
  if (courierId && Array.isArray(promo.allowedCourierIds) && promo.allowedCourierIds.length > 0 &&
      !promo.allowedCourierIds.includes('all') && !promo.allowedCourierIds.includes(courierId)) {
    return fail('This voucher is not applicable to the selected delivery courier.');
  }
  const fingerprint = resolveTrustedFingerprint(customer, {
    deviceId: input?.deviceId,
    hardwareId: input?.hardwareId,
    deviceFingerprintId: input?.deviceFingerprintId,
    sessionToken: input?.sessionToken,
  });
  const [redemptions, claims] = await Promise.all([
    db.select().from(promoRedemptions).where(and(or(eq(promoRedemptions.promoCode, code), eq(promoRedemptions.promoId, promo.id)), isNull(promoRedemptions.releasedAt))).all(),
    db.all(sql`SELECT customer_id AS customerId, device_id AS deviceId, hardware_id AS hardwareId,
        device_fingerprint_id AS deviceFingerprintId FROM promo_claims
      WHERE (promo_id=${String(promo.id)} OR promo_code=${code})
        AND (status='redeemed' OR (status='held' AND expires_at>unixepoch()))`),
  ]);
  const uses = [...redemptions, ...claims];
  if (promo.totalUsageLimit && uses.length >= promo.totalUsageLimit) {
    return fail('This promo code has reached its total usage limit.');
  }

  if (fingerprint.deviceId || fingerprint.hardwareId || fingerprint.deviceFingerprintId) {
    const deviceMatches = uses.filter((redemption) =>
      (fingerprint.deviceId && redemption.deviceId && String(redemption.deviceId).trim() === fingerprint.deviceId) ||
      (fingerprint.hardwareId && redemption.hardwareId && String(redemption.hardwareId).trim() === fingerprint.hardwareId) ||
      (fingerprint.deviceFingerprintId && redemption.deviceFingerprintId &&
        String(redemption.deviceFingerprintId).trim() === fingerprint.deviceFingerprintId)
    );
    if (deviceMatches.some((redemption) => redemption.customerId && redemption.customerId !== customer.id)) {
      return fail('Promo abuse detected: this promo was already claimed from the same device under another account.');
    }
  }

  const customerRedemptions = uses.filter((redemption) => redemption.customerId === customer.id);
  const perCustomerLimit = Number(promo.usageLimitPerCustomer) || 1;
  if (customerRedemptions.length >= perCustomerLimit) {
    return fail('You have already redeemed this promo code (limit: ' + perCustomerLimit + ' use' + (perCustomerLimit > 1 ? 's' : '') + ' per customer).');
  }

  const discount = calculatePromoDiscount(promo, subtotal, deliveryFee);
  let freeItems = [], freeProductName = '';
  if (promo.discountType === 'free_product') {
    const selected = promoGiftItems(promo);
    if (!selected.length) return fail('This free-item reward has no configured items.');
    try {
      const gift = await canonicalizeOrderItems(selected);
      freeItems = gift.items.map(item => ({productId:item.productId, variantId:item.variantId, quantity:item.quantity}));
      if (promo.freeItemMode === 'cart_items') {
        if (!Array.isArray(input?.items) || !input.items.length) return fail('Add the eligible product and variant to your cart before applying this voucher.');
        const paidCart = await canonicalizeOrderItems(input.items);
        const redemption = calculateFreeItemRedemption(gift.items,paidCart.items);
        if (!redemption.valid) return fail(redemption.error);
        discount.discount = redemption.discountAmount;
      }
      freeProductName = gift.items.map(item => item.quantity + ' × ' + item.name + (item.variantName ? ' · ' + item.variantName : '')).join(', ');
    } catch { return fail('A free item or variant is unavailable or out of stock.'); }
  }
  let feeReward = {};
  if (['fee_discount','fee_waiver'].includes(promo.discountType)) {
    const rows = await db.select().from(charges).where(eq(charges.isActive, true)).orderBy(asc(charges.sortOrder)).all();
    feeReward = calculateFeeReward(promo, deliveryFee, calculateChargesBreakdown(rows, subtotal, now).totalChargesAmount);
  }
  return {
    valid: true,
    code: promo.code,
    promoId: promo.id,
    title: promo.title,
    description: promo.description || '',
    voucherType: promo.voucherType || 'shop_voucher',
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    discountAmount: discount.discount,
    isFreeShipping: discount.isFreeShipping,
    shippingSubsidy: discount.shippingSubsidy,
    cashbackPoints: discount.cashbackPoints,
    maxDiscountAmount: promo.maxDiscountAmount || null,
    minSpend: promo.minSpend || 0,
    minItemQuantity: promo.minItemQuantity || 0,
    freeItems, freeProductName, freeItemMode: promo.freeItemMode,
    freeProductId: promo.freeProductId, freeVariantId: promo.freeVariantId,
    feeTarget: promo.feeTarget, feeDiscountMode: promo.feeDiscountMode,
    ...feeReward,
    customerTier,
  };
}
