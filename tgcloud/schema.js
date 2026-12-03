/**
 * Telegram Serverless SQLite target schema for Prime Commercial.
 * This is a target mapping, not a live-data migration or production deployment.
 * Preserve source IDs. The importer must reconcile this with all applied
 * Supabase migrations and the live schema before any data is imported.
 * Telegram Serverless SQLite does not enforce foreign keys: validate references
 * in endpoint logic and in migration reconciliation.
 */
import { table, text, integer, numeric, json, boolean, blob, index, uniqueIndex, sql } from 'sdk/db';
// Admin cash-flow ledger. Amounts are integer centavos; receipts never use public media URLs.
export const expenseEntries = table('expense_entries', {
  id: text('id').primaryKey(), type: text('type').notNull(), amountCents: integer('amount_cents').notNull(),
  category: text('category').notNull(), entryDate: text('entry_date').notNull(), entryTime: text('entry_time').notNull(),
  payee: text('payee').notNull().default(''), method: text('method').notNull(), reference: text('reference').notNull().default(''),
  notes: text('notes').notNull().default(''), receiptId: text('receipt_id'), status: text('status').notNull().default('active'),
  voidReason: text('void_reason').notNull().default(''), version: integer('version').notNull().default(1),
  createdBy: text('created_by').notNull(), updatedBy: text('updated_by').notNull(), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
  lastOperationId: text('last_operation_id').notNull(), lastOperationPayload: text('last_operation_payload').notNull(), history: json('history').notNull().default([]),
}, t => ({ dateIndex: index('expense_entries_date_idx').on(t.entryDate,t.status,t.id), categoryIndex: index('expense_entries_category_idx').on(t.category,t.entryDate) }));
export const expenseReceipts = table('expense_receipts', {
  id: text('id').primaryKey(), name: text('name').notNull(), data: text('data').notNull(), contentType: text('content_type').notNull(),
  createdBy: text('created_by').notNull(), createdAt: integer('created_at').notNull(),
});

export const deviceRegistrations = table('device_registrations', {
  id: text('id').primaryKey(), telegramUserId: text('telegram_user_id').notNull(), installationId: text('installation_id').notNull(),
  fingerprintId: text('fingerprint_id').notNull().default(''), metadata: json('metadata').notNull().default({}),
  riskScore: integer('risk_score').notNull().default(0), trustStatus: text('trust_status').notNull().default('observed'),
  firstSeenAt: integer('first_seen_at').notNull(), lastSeenAt: integer('last_seen_at').notNull(),
}, (t) => ({
  ownerInstallation: uniqueIndex('device_registrations_owner_installation_key').on(t.telegramUserId, t.installationId),
  ownerSeen: index('device_registrations_owner_seen_idx').on(t.telegramUserId, t.lastSeenAt),
  installation: index('device_registrations_installation_idx').on(t.installationId),
  fingerprint: index('device_registrations_fingerprint_idx').on(t.fingerprintId),
}));
export const deviceSecuritySessions = table('device_security_sessions', {
  id: text('id').primaryKey(), telegramUserId: text('telegram_user_id').notNull(), deviceRegistrationId: text('device_registration_id').notNull(),
  firstSeenAt: integer('first_seen_at').notNull(), lastSeenAt: integer('last_seen_at').notNull(),
  riskScore: integer('risk_score').notNull().default(0), riskReasons: json('risk_reasons').notNull().default([]),
  reportedIp: text('reported_ip').notNull().default(''), ipSource: text('ip_source').notNull().default('Unavailable'),
  locationCheckedAt: integer('location_checked_at'), locationAccuracy: numeric('location_accuracy'), locationSource: text('location_source').notNull().default(''),
}, (t) => ({ ownerSeen: index('device_security_sessions_owner_seen_idx').on(t.telegramUserId, t.lastSeenAt) }));
export const deviceSecurityEvents = table('device_security_events', {
  id: text('id').primaryKey(), telegramUserId: text('telegram_user_id').notNull(), deviceRegistrationId: text('device_registration_id').notNull(),
  sessionId: text('session_id').notNull(), eventType: text('event_type').notNull(), details: json('details').notNull().default({}), createdAt: integer('created_at').notNull(),
}, (t) => ({ ownerCreated: index('device_security_events_owner_created_idx').on(t.telegramUserId, t.createdAt) }));
export const supportTickets = table('support_tickets', {
  id: text('id').primaryKey(),
  ownerTelegramId: text('owner_telegram_id').notNull(),
  customerName: text('customer_name').notNull(),
  requestKey: text('request_key').notNull(),
  subject: text('subject').notNull(),
  category: text('category').notNull(),
  orderId: text('order_id'),
  status: text('status').notNull().default('open'),
  messages: json('messages').notNull().default([]),
  version: integer('version').notNull().default(1),
  customerSeenVersion: integer('customer_seen_version').notNull().default(1),
  staffSeenVersion: integer('staff_seen_version').notNull().default(0),
  lastMessage: text('last_message').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  supportOwnerRequestUnique: uniqueIndex('support_owner_request_key').on(t.ownerTelegramId, t.requestKey),
  supportOwnerUpdatedIdx: index('support_owner_updated_idx').on(t.ownerTelegramId, t.updatedAt, t.id),
  supportStatusUpdatedIdx: index('support_status_updated_idx').on(t.status, t.updatedAt, t.id),
  supportUpdatedIdx: index('support_updated_idx').on(t.updatedAt, t.id),
}));

const createdAt = () => integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`);
const updatedAt = () => integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`);
const requiredCreatedAt = () => integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`);
const requiredUpdatedAt = () => integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`);
const uuidDefault = () => sql`(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-' || lower(hex(randomblob(2))) || '-' || lower(hex(randomblob(2))) || '-' || lower(hex(randomblob(6))))`;

export const products = table('products', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(),
  price: numeric('price').notNull().default(0), stock: integer('stock').notNull().default(0),
  category: text('category').default('General'), imageUrl: text('image_url'),
  description: text('description'), isActive: boolean('is_active').default(true),
  isFeatured: boolean('is_featured').default(false), sortOrder: integer('sort_order').default(0),
  bundleConfig: json('bundle_config').default({}), tags: json('tags').default([]),
  gallery: json('gallery').default([]), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => ({
  productsActiveIdx: index('idx_products_active').on(t.isActive),
  productsCategoryIdx: index('idx_products_category').on(t.category),
}));

export const customers = table('customers', {
  id: text('id').primaryKey().default(uuidDefault()), tgUserId: text('tg_user_id'),
  tgName: text('tg_name'), tgUsername: text('tg_username'), phoneNumber: text('phone_number'),
  telegramPhotoKey: text('telegram_photo_key'),
  primeMemberId: text('prime_member_id'), points: numeric('points').default(0),
  storeCredits: numeric('store_credits').default(0), referralCode: text('referral_code'),
  storeCreditsOperationId: text('store_credits_operation_id'),
  storeCreditsOperationAmount: numeric('store_credits_operation_amount').notNull().default(0),
  receivedTransferBalance: numeric('received_transfer_balance').notNull().default(0),
  storeCreditsOperationReceivedAmount: numeric('store_credits_operation_received_amount').notNull().default(0),
  referredBy: text('referred_by'), totalOrders: integer('total_orders').default(0),
  lifetimeSpent: numeric('lifetime_spent').default(0), isBanned: boolean('is_banned').default(false),
  fingerprints: json('fingerprints').default([]),
  referralPoints: numeric('referral_points').notNull().default(0),
  pointsOperationId: text('points_operation_id'), pointsOperationAmount: numeric('points_operation_amount').notNull().default(0),
  referredByUserId: text('referred_by_user_id'), referredByMemberId: text('referred_by_member_id'),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => ({
  customersTgUserUnique: uniqueIndex('customers_tg_user_id_key').on(t.tgUserId),
  customersTgUserIdx: index('idx_customers_tg_user_id').on(t.tgUserId),
  customersMemberUnique: uniqueIndex('customers_prime_member_id_key').on(t.primeMemberId),
  customersMemberIdx: index('idx_customers_prime_member_id').on(t.primeMemberId),
  customersReferralUnique: uniqueIndex('customers_referral_code_key').on(t.referralCode),
  customersReferralIdx: index('idx_customers_referral_code').on(t.referralCode),
}));

// Append-only customer identity changes. Endpoints may insert records but must never update or delete them.
export const accountHistory = table('account_history', {
  id: text('id').primaryKey().default(uuidDefault()), customerId: text('customer_id').notNull(),
  telegramUserId: text('telegram_user_id').notNull(), eventType: text('event_type').notNull(),
  fieldName: text('field_name').notNull(), previousValue: text('previous_value'), nextValue: text('next_value'),
  details: json('details').notNull().default({}), createdAt: requiredCreatedAt(),
}, (t) => ({
  customerCreatedIdx: index('account_history_customer_created_idx').on(t.customerId, t.createdAt),
  telegramCreatedIdx: index('account_history_telegram_created_idx').on(t.telegramUserId, t.createdAt),
}));

export const orders = table('orders', {
  id: text('id').primaryKey().default(uuidDefault()), orderNumber: text('order_number').notNull(),
  customerId: text('customer_id'), customerName: text('customer_name'), customerPhone: text('customer_phone'),
  tgUserId: text('tg_user_id'), primeMemberId: text('prime_member_id'),
  items: json('items').notNull().default([]), subtotal: numeric('subtotal').notNull().default(0),
  deliveryFee: numeric('delivery_fee').default(0), discountAmount: numeric('discount_amount').default(0),
  staffDiscountAmount: numeric('staff_discount_amount').notNull().default(0),
  staffDiscountMode: text('staff_discount_mode').notNull().default('none'),
  staffDiscountValue: numeric('staff_discount_value').notNull().default(0),
  appliedPromoCode: text('applied_promo_code'), pointsDiscount: numeric('points_discount').default(0),
  chargesBreakdown: json('charges_breakdown').default([]), totalAmount: numeric('total_amount').notNull().default(0),
  payableNow: numeric('payable_now').notNull().default(0), payableOnDelivery: numeric('payable_on_delivery').default(0),
  status: text('status').notNull().default('Processing'), paymentStatus: text('payment_status').notNull().default('Unpaid'),
  paymentMethodId: text('payment_method_id'), paymentMethodName: text('payment_method_name'),
  paymentProofImage: text('payment_proof_image'), paymentProofData: text('payment_proof_data'), paymentProofContentType: text('payment_proof_content_type'), ocrAnalysis: json('ocr_analysis'),
  reviewStatus: text('review_status').default('Pending Manual Review'),
  requiresManualReview: boolean('requires_manual_review').default(true),
  deliveryAddress: json('delivery_address').default({}), courierId: text('courier_id'),
  courierName: text('courier_name'), trackingNumber: text('tracking_number'), notes: text('notes'),
  fingerprintSnapshot: json('fingerprint_snapshot'),
  // Migration-added payment, expiry, inventory-release, credits, and loyalty fields.
  mayaPaymentId: text('maya_payment_id'), mayaRequestReferenceNumber: text('maya_request_reference_number'),
  mayaReceiptNumber: text('maya_receipt_number'), mayaPaymentScheme: text('maya_payment_scheme'),
  mayaFundSourceType: text('maya_fund_source_type'), mayaLastWebhookStatus: text('maya_last_webhook_status'),
  mayaLastWebhookAt: integer('maya_last_webhook_at', { mode: 'timestamp' }),
  storeCreditsUsed: numeric('store_credits_used').notNull().default(0),
  receivedTransferUsed: numeric('received_transfer_used').notNull().default(0),
  staffEditVersion: integer('staff_edit_version').notNull().default(0),
  confirmedPaidAmount: numeric('confirmed_paid_amount'), paymentReceivedAmount: numeric('payment_received_amount'),
  readyAt: integer('ready_at', { mode: 'timestamp' }), trackingUrl: text('tracking_url'),
  dispatchedAt: integer('dispatched_at', { mode: 'timestamp' }), deliveryFallbackAt: integer('delivery_fallback_at', { mode: 'timestamp' }),
  purchasingPointsCreditAfter: integer('purchasing_points_credit_after', { mode: 'timestamp' }),
  readyCreditDue: numeric('ready_credit_due').notNull().default(0), readyCreditIssuedAmount: numeric('ready_credit_issued_amount').notNull().default(0),
  adjustmentDue: numeric('adjustment_due').notNull().default(0), adjustmentStatus: text('adjustment_status').notNull().default('none'),
  adjustmentRevisedTotal: numeric('adjustment_revised_total'), adjustmentProofImage: text('adjustment_proof_image'),
  adjustmentPaymentMethodId: text('adjustment_payment_method_id'), adjustmentPaymentMethodName: text('adjustment_payment_method_name'),
  adjustmentProofSubmittedAt: integer('adjustment_proof_submitted_at', { mode: 'timestamp' }),
  adjustmentVerifiedAt: integer('adjustment_verified_at', { mode: 'timestamp' }),
  controlState: text('control_state').notNull().default('normal'),
  controlVersion: integer('control_version').notNull().default(0),
  trackingOverrideReason: text('tracking_override_reason'),
  trackingOverrideBy: text('tracking_override_by'),
  promoShippingSubsidy: numeric('promo_shipping_subsidy').notNull().default(0),
  cashbackPointsAmount: numeric('cashback_points_amount').notNull().default(0),
  cashbackPointsAwardedAt: integer('cashback_points_awarded_at', { mode: 'timestamp' }),
  cashbackPointsReversedAt: integer('cashback_points_reversed_at', { mode: 'timestamp' }),
  purchasingPointsAmount: numeric('purchasing_points_amount').notNull().default(0),
  purchasingPointsAwardedAt: integer('purchasing_points_awarded_at', { mode: 'timestamp' }),
  purchasingPointsReversedAt: integer('purchasing_points_reversed_at', { mode: 'timestamp' }),
  customerAggregateUpdatedAt: integer('customer_aggregate_updated_at', { mode: 'timestamp' }),
  deliveredAt: integer('delivered_at', { mode: 'timestamp' }),
  referredByUserId: text('referred_by_user_id'), referredByMemberId: text('referred_by_member_id'),
  referralPointsStatus: text('referral_points_status').notNull().default('none'),
  referralPointsCreditAfter: integer('referral_points_credit_after', { mode: 'timestamp' }),
  referralPointsCreditedAt: integer('referral_points_credited_at', { mode: 'timestamp' }),
  referralPointsAmount: numeric('referral_points_amount').notNull().default(0),
  paymentDeadlineAt: integer('payment_deadline_at', { mode: 'timestamp' }),
  paymentProofSubmittedAt: integer('payment_proof_submitted_at', { mode: 'timestamp' }),
  expiredAt: integer('expired_at', { mode: 'timestamp' }),
  inventoryReleasedAt: integer('inventory_released_at', { mode: 'timestamp' }),
  inventoryReleaseError: text('inventory_release_error'),
  storeCreditsReleasedAt: integer('store_credits_released_at', { mode: 'timestamp' }),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => ({
  mayaPaymentIdLookup: uniqueIndex('orders_maya_payment_id_uidx')
    .on(t.mayaPaymentId).where(sql`${t.mayaPaymentId} IS NOT NULL AND ${t.mayaPaymentId} <> ''`),
  mayaRequestReferenceUnique: uniqueIndex('orders_maya_request_reference_uidx')
    .on(t.mayaRequestReferenceNumber).where(sql`${t.mayaRequestReferenceNumber} IS NOT NULL AND ${t.mayaRequestReferenceNumber} <> ''`),
  ordersCreatedAtIdx: index('idx_orders_created_at').on(sql`${t.createdAt} DESC`),
  ordersCustomerIdx: index('idx_orders_customer_id').on(t.customerId),
  ordersOrderNumberUnique: uniqueIndex('orders_order_number_key').on(t.orderNumber),
  ordersOrderNumberIdx: index('idx_orders_order_number').on(t.orderNumber),
  ordersPaymentStatusIdx: index('idx_orders_payment_status').on(t.paymentStatus),
  ordersStatusIdx: index('idx_orders_status').on(t.status),
  ordersTelegramUserIdx: index('idx_orders_tg_user_id').on(t.tgUserId),
  ordersCustomerStatusCreatedIdx: index('orders_customer_status_created_idx').on(t.customerId, t.status, sql`${t.createdAt} DESC`),
  ordersMayaPaymentIdx: index('orders_maya_payment_id_idx').on(t.mayaPaymentId).where(sql`${t.mayaPaymentId} IS NOT NULL`),
  ordersMayaReceiptIdx: index('orders_maya_receipt_number_idx').on(t.mayaReceiptNumber).where(sql`${t.mayaReceiptNumber} IS NOT NULL`),
  ordersMayaReferenceIdx: index('orders_maya_request_reference_number_idx').on(t.mayaRequestReferenceNumber).where(sql`${t.mayaRequestReferenceNumber} IS NOT NULL`),
  ordersReferralPendingIdx: index('orders_referral_pending_idx').on(t.referralPointsStatus, t.referralPointsCreditAfter).where(sql`${t.referralPointsStatus} = 'pending_30m'`),
  paymentExpiryIdx: index('idx_orders_payment_expiry')
    .on(t.paymentDeadlineAt).where(sql`${t.status} = 'Pending' AND ${t.paymentStatus} = 'Unpaid' AND ${t.paymentDeadlineAt} IS NOT NULL`),
}));
 
export const paymentMethods = table('payment_methods', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(), logo: text('logo'),
  paymentType: text('payment_type').notNull(), qrCodeImage: text('qr_code_image'),
  webhookUrl: text('webhook_url'), publicKey: text('public_key'),
  // Server-only secret. Never expose this table directly to the Mini App.
  secretKey: text('secret_key'), walletAddress: text('wallet_address'),
  accountName: text('account_name'), accountNumber: text('account_number'),
  sortOrder: integer('sort_order').default(0), isActive: boolean('is_active').default(true),
  createdAt: createdAt(), updatedAt: updatedAt(),
});

export const promos = table('promos', {
  id: text('id').primaryKey().default(uuidDefault()), code: text('code').notNull(), title: text('title'),
  description: text('description'), discountType: text('discount_type').notNull(),
  discountValue: numeric('discount_value').notNull().default(0),
  maxDiscountAmount: numeric('max_discount_amount'), minSpend: numeric('min_spend').default(0),
  totalUsageLimit: integer('total_usage_limit'), usageCount: integer('usage_count').default(0),
  usageLimitPerCustomer: integer('usage_limit_per_customer').default(1),
  isActive: boolean('is_active').default(true),
  startDate: integer('start_date', { mode: 'timestamp' }), endDate: integer('end_date', { mode: 'timestamp' }),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => ({
  promosCodeUnique: uniqueIndex('promos_code_key').on(t.code),
}));

export const promoRedemptions = table('promo_redemptions', {
  id: text('id').primaryKey().default(uuidDefault()), promoCode: text('promo_code').notNull(), promoId: text('promo_id'),
  customerId: text('customer_id'), orderId: text('order_id'), deviceId: text('device_id'),
  discountAmount: numeric('discount_amount').default(0),
  usedAt: integer('used_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  releasedAt: integer('released_at', { mode: 'timestamp' }),
  hardwareId: text('hardware_id'), deviceFingerprintId: text('device_fingerprint_id'),
  serverFingerprintId: text('server_fingerprint_id'),
}, (t) => ({
  promoRedemptionsActiveCustomerIdx: index('promo_redemptions_active_customer_idx').on(t.promoId, t.customerId).where(sql`${t.releasedAt} IS NULL`),
  promoRedemptionsActiveDeviceFpIdx: index('promo_redemptions_active_device_fp_idx').on(t.promoId, t.deviceFingerprintId).where(sql`${t.releasedAt} IS NULL AND ${t.deviceFingerprintId} IS NOT NULL`),
  promoRedemptionsActiveDeviceIdx: index('promo_redemptions_active_device_idx').on(t.promoId, t.deviceId).where(sql`${t.releasedAt} IS NULL`),
  promoRedemptionsActiveHardwareIdx: index('promo_redemptions_active_hardware_idx').on(t.promoId, t.hardwareId).where(sql`${t.releasedAt} IS NULL AND ${t.hardwareId} IS NOT NULL`),
  promoRedemptionsActivePromoIdx: index('promo_redemptions_active_promo_idx').on(t.promoId).where(sql`${t.releasedAt} IS NULL`),
  promoRedemptionsActiveServerFpIdx: index('promo_redemptions_active_server_fp_idx').on(t.promoId, t.serverFingerprintId).where(sql`${t.releasedAt} IS NULL AND ${t.serverFingerprintId} IS NOT NULL`),
  promoRedemptionsPromoCustomerIdx: index('promo_redemptions_promo_customer_idx').on(t.promoId, t.customerId),
  promoRedemptionsPromoDeviceIdx: index('promo_redemptions_promo_device_idx').on(t.promoId, t.deviceId),
}));

export const warehouses = table('warehouses', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(), code: text('code'), address: text('address'),
  isActive: boolean('is_active').default(true), sortOrder: integer('sort_order').default(0),
  isDefault: boolean('is_default').notNull().default(false),
  latitude: numeric('latitude'), longitude: numeric('longitude'),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => ({
  warehousesDefaultIdx: index('warehouses_is_default_idx').on(t.isDefault),
  warehousesSingleDefaultIdx: uniqueIndex('warehouses_single_default_idx').on(t.isDefault).where(sql`${t.isDefault} = 1`),
}));

export const couriers = table('couriers', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(), trackingUrlPattern: text('tracking_url_pattern'),
  isActive: boolean('is_active').default(true), sortOrder: integer('sort_order').default(0),
  logo: text('logo'), type: text('type').default('Standard'), baseFare: numeric('base_fare').default(0),
  firstMile: numeric('first_mile').default(0), firstMileFee: numeric('first_mile_fee').default(0),
  exceedingKmFee: numeric('exceeding_km_fee').default(0), surcharge: numeric('surcharge').default(0),
  nightDifferential: numeric('night_differential').default(0), createdAt: createdAt(), updatedAt: updatedAt(),
});

export const videos = table('videos', {
  id: text('id').primaryKey().default(uuidDefault()), title: text('title').notNull(), description: text('description').default(''),
  category: text('category').default('Product Demos'), tags: json('tags').default([]),
  telegramFileId: text('telegram_file_id').default(''), telegramMessageId: text('telegram_message_id').default(''),
  storageType: text('storage_type').default('telegram'), directUrl: text('direct_url').default(''),
  thumbnailUrl: text('thumbnail_url').default(''), duration: numeric('duration').default(0),
  fileSize: integer('file_size').default(0), width: integer('width').default(1920),
  height: integer('height').default(1080), views: integer('views').default(0),
  isPublished: boolean('is_published').default(true), featured: boolean('featured').default(false),
  createdAt: createdAt(), updatedAt: updatedAt(),
});

export const charges = table('charges', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(),
  type: text('type').notNull().default('percentage'), rate: numeric('rate').notNull().default(0),
  isActive: boolean('is_active').default(true), sortOrder: integer('sort_order').default(0),
  description: text('description'), createdAt: createdAt(), updatedAt: updatedAt(),
});

export const pointTransactions = table('point_transactions', {
  id: text('id').primaryKey().default(uuidDefault()), userId: text('user_id').notNull(), type: text('type').notNull(),
  amount: numeric('amount').notNull(), orderId: text('order_id'), description: text('description'),
  createdAt: createdAt(),
});

export const storeCreditTransfers = table('store_credit_transfers', {
  id: text('id').primaryKey(), senderId: text('sender_id').notNull(),
  recipientId: text('recipient_id').notNull(), amountCents: integer('amount_cents').notNull(),
  createdAt: requiredCreatedAt(),
}, (t) => ({
  transferSenderCreatedIdx: index('store_credit_transfers_sender_created_idx').on(t.senderId, t.createdAt),
  transferRecipientCreatedIdx: index('store_credit_transfers_recipient_created_idx').on(t.recipientId, t.createdAt),
}));

export const orderControlEvents = table('order_control_events', {
  id: text('id').primaryKey(), orderId: text('order_id').notNull(),
  actorTelegramId: text('actor_telegram_id').notNull(), action: text('action').notNull(),
  reason: text('reason').notNull(), versionBefore: integer('version_before').notNull(),
  statusBefore: text('status_before').notNull(), paymentBefore: text('payment_before').notNull(),
  createdAt: requiredCreatedAt(),
}, (t) => ({
  orderControlEventsOrderCreatedIdx: index('order_control_events_order_created_idx').on(t.orderId, t.createdAt),
}));

export const systemSettings = table('system_settings', {
  key: text('key').primaryKey(), value: json('value').notNull(), updatedAt: updatedAt(),
});

// Durable, idempotent Store Credit refunds for paid staff cancellations and
// downward edits. The order ID is unique so retries cannot double-credit.
export const orderCreditRefunds = table('order_credit_refunds', {
  id: text('id').primaryKey(), orderId: text('order_id').notNull(), customerId: text('customer_id').notNull(),
  amount: numeric('amount').notNull().default(0), status: text('status').notNull().default('pending'),
  reason: text('reason').notNull().default(''), error: text('error'),
  createdAt: requiredCreatedAt(), completedAt: integer('completed_at', { mode: 'timestamp' }), updatedAt: requiredUpdatedAt(),
}, (t) => ({
  orderCreditRefundOrderUnique: uniqueIndex('order_credit_refunds_order_key').on(t.orderId),
  orderCreditRefundStatusIdx: index('order_credit_refunds_status_idx').on(t.status, t.updatedAt),
}));

export const paymentSessions = table('payment_sessions', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull(),
  requestSnapshot: json('request_snapshot').notNull().default({}),
  paymentMethodId: text('payment_method_id').notNull().default(''),
  proofData: text('proof_data'), proofContentType: text('proof_content_type'), proofOcrAnalysis: json('proof_ocr_analysis'),
  status: text('status').notNull().default('awaiting_proof'),
  expiresAt: integer('expires_at').notNull(), consumedAt: integer('consumed_at'),
  createdAt: requiredCreatedAt(), updatedAt: requiredUpdatedAt(),
}, (t) => ({
  paymentSessionsCustomerIdx: index('payment_sessions_customer_idx').on(t.customerId, t.updatedAt),
  paymentSessionsExpiryIdx: index('payment_sessions_expiry_idx').on(t.expiresAt, t.status),
}));

export const telegramAutomationFlows = table('telegram_automation_flows', {
  id: text('id').primaryKey().default(uuidDefault()), name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  triggerType: text('trigger_type').notNull().default('message'),
  triggerValue: text('trigger_value').notNull().default(''),
  matchMode: text('match_mode').notNull().default('contains'),
  responseText: text('response_text').notNull().default(''),
  buttons: json('buttons').notNull().default([]),
  priority: integer('priority').notNull().default(100),
  createdAt: requiredCreatedAt(), updatedAt: requiredUpdatedAt(),
}, (t) => ({
  automationActivePriorityIdx: index('telegram_automation_flows_active_priority_idx').on(t.active, t.priority),
}));

export const telegramAutomationSettings = table('telegram_automation_settings', {
  id: text('id').primaryKey().default('default'),
  enabled: boolean('enabled').notNull().default(false),
  fallbackEnabled: boolean('fallback_enabled').notNull().default(false),
  fallbackResponse: text('fallback_response').notNull().default(''),
  updatedAt: requiredUpdatedAt(),
  businessConnectionId: text('business_connection_id'),
  businessUserId: integer('business_user_id'),
  businessUserChatId: integer('business_user_chat_id'),
  welcomeFlowId: text('welcome_flow_id'),
});

export const telegramAutomationChats = table('telegram_automation_chats', {
  businessConnectionId: text('business_connection_id').notNull(),
  chatId: integer('chat_id').notNull(),
  lastCustomerMessageAt: integer('last_customer_message_at', { mode: 'timestamp' }),
  lastHumanMessageAt: integer('last_human_message_at', { mode: 'timestamp' }),
  lastBotMessageAt: integer('last_bot_message_at', { mode: 'timestamp' }),
  humanTakeoverUntil: integer('human_takeover_until', { mode: 'timestamp' }),
  createdAt: requiredCreatedAt(), updatedAt: requiredUpdatedAt(),
  botPaused: boolean('bot_paused').notNull().default(false),
  testMode: boolean('test_mode').notNull().default(false),
}, (t) => ({
  connectionChatUnique: uniqueIndex('telegram_automation_chats_pkey')
    .on(t.businessConnectionId, t.chatId),
  automationChatActivityIdx: index('telegram_automation_chats_activity_idx').on(t.businessConnectionId, t.lastCustomerMessageAt),
}));

export const mayaWebhookEvents = table('maya_webhook_events', {
  id: text('id').primaryKey().default(sql`('mwe_' || lower(hex(randomblob(16))))`),
  eventKey: text('event_key').notNull(),
  paymentId: text('payment_id'),
  requestReferenceNumber: text('request_reference_number'),
  receiptNumber: text('receipt_number'),
  paymentStatus: text('payment_status').notNull(),
  channel: text('channel').notNull().default('unknown'),
  amount: numeric('amount'), currency: text('currency'), fundSourceType: text('fund_source_type'),
  orderId: text('order_id'),
  processingStatus: text('processing_status').notNull().default('RECEIVED'),
  processingError: text('processing_error'),
  payload: json('payload').notNull().default({}),
  receivedAt: integer('received_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`), processedAt: integer('processed_at', { mode: 'timestamp' }),
}, (t) => ({
  mayaEventKeyUnique: uniqueIndex('maya_webhook_events_event_key_key').on(t.eventKey),
  mayaEventOrderIdx: index('maya_webhook_events_order_id_idx').on(t.orderId),
  mayaEventPaymentIdx: index('maya_webhook_events_payment_id_idx').on(t.paymentId),
  mayaEventReceivedIdx: index('maya_webhook_events_received_at_idx').on(sql`${t.receivedAt} DESC`),
  mayaEventReferenceIdx: index('maya_webhook_events_request_reference_idx').on(t.requestReferenceNumber),
}));

/**
 * Telegram-only media index. This is a target extension, not a source Supabase
 * table. Populate it only after the encrypted media transfer manifest is
 * verified; receipt proofs default to private visibility.
 */
export const mediaAssets = table('media_assets', {
  id: text('id').primaryKey().default(uuidDefault()),
  bucket: text('bucket').notNull(),
  path: text('path').notNull(),
  fileId: text('file_id').notNull(),
  messageId: integer('message_id'),
  contentType: text('content_type').notNull().default('application/octet-stream'),
  size: integer('size').notNull().default(0),
  sha256: text('sha256').notNull(),
  visibility: text('visibility').notNull().default('private'),
  orderId: text('order_id'),
  createdAt: requiredCreatedAt(),
  updatedAt: requiredUpdatedAt(),
}, (t) => ({
  mediaAssetBucketPathUnique: uniqueIndex('media_assets_bucket_path_key').on(t.bucket, t.path),
  mediaAssetOrderIdx: index('media_assets_order_id_idx').on(t.orderId),
  mediaAssetVisibilityIdx: index('media_assets_visibility_idx').on(t.visibility),
}));

export const mediaAssetContents = table('media_asset_contents', {
  id: text('id').primaryKey(),
  bytes: blob('bytes').notNull(),
  createdAt: requiredCreatedAt(),
});

export const inventoryReservations = table('inventory_reservations', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull(),
  productId: text('product_id').notNull(),
  variantId: text('variant_id').notNull().default('default'),
  quantity: integer('quantity').notNull(),
  status: text('status').notNull().default('held'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: requiredCreatedAt(),
  updatedAt: requiredUpdatedAt(),
}, (t) => ({
  inventoryReservationLineUnique: uniqueIndex('inventory_reservations_order_product_variant_key').on(t.orderId, t.productId, t.variantId),
  inventoryReservationProductIdx: index('inventory_reservations_product_variant_idx').on(t.productId, t.variantId),
  inventoryReservationOrderIdx: index('inventory_reservations_order_idx').on(t.orderId),
}));

