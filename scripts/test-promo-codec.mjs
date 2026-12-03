import assert from 'node:assert/strict';
import { calculateFreeItemRedemption, calculateFeeReward, promoGiftItems, addFreeProductToCart, calculatePromoDiscount, deserializePromo, generatePromoCode, serializePromoDescription } from '../tgcloud/lib/promos.js';
import { calculateCustomerTier } from '../tgcloud/lib/loyalty.js';
import { resolveTrustedFingerprint } from '../tgcloud/lib/fingerprints.js';

const original = {
  description: 'Weekend offer',
  voucherType: 'shipping_voucher',
  customerEligibility: 'tier_restricted',
  minItemQuantity: 3,
  requiredItemsMatch: 'any',
  requiredItems: [{ productId: "coffee", variantId: "large", quantity: 2 }],
  minPreviousOrders: 2,
  eligibleTiers: ['GOLD', 'PLATINUM'],
  allowedPaymentMethods: ['gcash', 'maya'],
  allowedCourierIds: ['courier-1'],
  activeDaysOfWeek: [5, 6],
  isPaydayOnly: true,
  flashHourStart: 18,
  flashHourEnd: 22,
  cappedShippingDiscount: 120,
  cashbackPercentage: 5,
};
const existingDescription = JSON.stringify({ realDescription: 'Old description', futureEligibilityRule: { region: 'PH', version: 2 } });
const description = serializePromoDescription(original, existingDescription);
assert.deepEqual(JSON.parse(description).futureEligibilityRule, { region: 'PH', version: 2 }, 'Unknown metadata keys must survive edits');
const decoded = deserializePromo({
  id: 'promo_test',
  code: 'WEEKEND',
  title: 'Weekend',
  description,
  discountType: 'percentage',
  discountValue: 10,
  maxDiscountAmount: 250,
  minSpend: 500,
  totalUsageLimit: 100,
  usageCount: 7,
  usageLimitPerCustomer: 1,
  isActive: true,
  startDate: new Date('2026-10-01T00:00:00.000Z'),
  endDate: new Date('2026-10-31T23:59:59.000Z'),
});
for (const key of [
  'requiredItemsMatch', 'requiredItems', 'description', 'voucherType', 'customerEligibility', 'minItemQuantity',
  'minPreviousOrders', 'eligibleTiers', 'allowedPaymentMethods',
  'allowedCourierIds', 'activeDaysOfWeek', 'isPaydayOnly', 'flashHourStart',
  'flashHourEnd', 'cappedShippingDiscount', 'cashbackPercentage',
]) {
  assert.deepEqual(decoded[key], original[key], 'Promo metadata must round-trip: ' + key);
}
assert.equal(decoded.discountType, 'percentage');
assert.equal(decoded.discountValue, 10);
assert.equal(decoded.usageCount, 7);
assert.equal(decoded.totalUsageLimit, 100);
console.log('Promo metadata round-trip tests passed.');

assert.equal(calculatePromoDiscount({ discountType: 'fixed', discountValue: 80 }, 50, 20).discount, 50,
  'Fixed promo discount must not exceed item subtotal');
assert.equal(calculatePromoDiscount({ discountType: 'percentage', discountValue: 20, maxDiscountAmount: 30 }, 500, 20).discount, 30,
  'Percentage promo discount must respect its cap');
assert.equal(calculatePromoDiscount({ discountType: 'shipping_discount', discountValue: 50 }, 500, 120).shippingSubsidy, 50,
  'Shipping promo must cap the subsidy');
assert.equal(calculatePromoDiscount({ discountType: 'coins_cashback', cashbackPercentage: 5 }, 999, 20).cashbackPoints, 49,
  'Cashback promo must floor points without reducing upfront discount');

const now = new Date('2026-10-17T00:00:00.000Z');
assert.equal(calculateCustomerTier([], now).tier, 'Silver', 'Silver starts at zero spending and earns the base 5 percent reward');
const tier = calculateCustomerTier([{ status: 'delivered', subtotal: 11000, createdAt: new Date('2026-10-10T00:00:00.000Z') }], now);
assert.equal(tier.tier, 'Bronze', 'Tier calculation must apply the current 30-day spending cycle');
assert.equal(tier.progressPercent, 20, 'Tier progress must reflect spending toward the next tier');
const trusted = resolveTrustedFingerprint({ fingerprints: [{ deviceId: 'device-1', hardwareId: 'hardware-1', deviceFingerprintId: 'fp-1', sessionToken: 'session-1' }] }, { hardwareId: 'hardware-1' });
assert.equal(trusted.deviceFingerprintId, 'fp-1', 'Fingerprint resolution must recover stored identifiers by hardware ID');

assert.equal(calculatePromoDiscount({ discountType: 'percentage', discountValue: 10 }, Infinity, Infinity).discount, 0,
  'Non-finite client-supplied amounts must not create an unbounded discount');

assert.match(generatePromoCode('prime'), /^PRIME-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/,
  'Generated promo codes must preserve the existing PRIME-XXXX format');

assert.equal(deserializePromo({description: JSON.stringify({requiredItems: original.requiredItems})}).requiredItemsMatch, 'all', 'Existing promos retain all-items semantics');
assert.equal(JSON.parse(serializePromoDescription({}, JSON.stringify({requiredItemsMatch:'any'}))).requiredItemsMatch, 'any', 'Partial metadata serialization preserves matching mode');

assert.deepEqual(calculateFeeReward({discountType:'fee_discount',discountValue:160,feeTarget:'both',feeDiscountMode:'fixed'},140,47),{shippingSubsidy:140,chargeSubsidy:20});
assert.deepEqual(calculateFeeReward({discountType:'fee_discount',discountValue:50,feeTarget:'both',feeDiscountMode:'percentage'},140,47),{shippingSubsidy:70,chargeSubsidy:23.5});
assert.deepEqual(calculateFeeReward({discountType:'fee_waiver',feeTarget:'charges'},140,47),{shippingSubsidy:0,chargeSubsidy:47});
assert.deepEqual(calculateFeeReward({discountType:'fee_discount',discountValue:9999,feeTarget:'both'},0,47),{shippingSubsidy:0,chargeSubsidy:47});
assert.deepEqual(calculateFeeReward(null,140,47),{shippingSubsidy:0,chargeSubsidy:0});
const gifts=[{productId:'coffee',variantId:'large',quantity:3},{productId:'tea',variantId:'default',quantity:2}];
const giftDecoded=deserializePromo({description:serializePromoDescription({freeItems:gifts,feeTarget:'charges',feeDiscountMode:'percentage'})});
assert.deepEqual(promoGiftItems(giftDecoded),gifts);assert.equal(giftDecoded.feeTarget,'charges');
assert.deepEqual(promoGiftItems({freeProductId:'legacy',freeVariantId:'large'}),[{productId:'legacy',variantId:'large',quantity:1}]);
const giftCart={reservations:[{productId:'coffee',variantId:'large',quantity:2}]},giftLines=[];
for(const line of gifts)addFreeProductToCart(giftCart,giftLines,{...line,id:line.productId,name:line.productId,price:100});
assert.equal(giftCart.reservations[0].quantity,5);assert.equal(giftCart.reservations[1].quantity,2);assert.equal(giftLines[0].price,0);assert.equal(giftLines[0].quantity,3);
console.log('PASS: fee caps, shared allocation, zero delivery, gift quantities and legacy gifts.');

const {readFileSync}=await import('node:fs');const ts=await import('typescript');
const js=ts.transpileModule(readFileSync('lib/promos.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const frontend=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
for(const discountType of ['fee_discount','fee_waiver'])for(const feeTarget of ['delivery','charges','both'])for(const feeDiscountMode of ['fixed','percentage'])for(const value of [0,0.01,25,50,100,160,9999]) {
 const config={discountType,feeTarget,feeDiscountMode,discountValue:value};
 assert.deepEqual(frontend.calculateFeeReward(config,140,47),calculateFeeReward(config,140,47),'Checkout/server fee calculations must stay identical');
}
console.log('PASS: frontend/backend fee math parity for fixed, percentage, waiver and every target.');

const gift=[{productId:'thai',variantId:'half',quantity:1,name:'Thai White .50g'}];
const paid=[{productId:'thai',variantId:'half',quantity:1,price:2999,isFree:false}];
assert.deepEqual(calculateFreeItemRedemption(gift,paid),{valid:true,discountAmount:2999});
assert.equal(2999-calculateFreeItemRedemption(gift,paid).discountAmount+45+2+50,97,'Screenshot: item is waived, configured charges remain');
assert.equal(calculateFreeItemRedemption(gift,[{...paid[0],quantity:3}]).discountAmount,2999,'Only configured free quantity is deducted');
assert.equal(calculateFreeItemRedemption(gift,[{...paid[0],variantId:'one-gram'}]).valid,false,'A different variant must not receive a silent zero reward');
assert.equal(calculateFreeItemRedemption(gift,[{...paid[0],productId:'other'}]).valid,false);
assert.equal(calculateFreeItemRedemption(gift,[{...paid[0],isFree:true}]).valid,false,'Existing gifts cannot redeem themselves');
assert.equal(calculateFreeItemRedemption([{...gift[0],quantity:2}],paid).valid,false);
assert.equal(calculateFreeItemRedemption([{...gift[0],quantity:2}],[...paid,...paid]).discountAmount,5998,'Split paid lines combine quantities');
const legacyMode=deserializePromo({description:serializePromoDescription({freeItems:gift})});assert.equal(legacyMode.freeItemMode,'bonus_items');
assert.equal(deserializePromo({description:serializePromoDescription({freeItems:gift,freeItemMode:'cart_items'})}).freeItemMode,'cart_items');
console.log('PASS: screenshot totals, exact variants/quantities, split cart lines, self-gift rejection and explicit bonus/cart mode persistence.');
