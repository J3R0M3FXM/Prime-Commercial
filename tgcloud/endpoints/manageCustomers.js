import { trafficReport, visitorActivity } from '../lib/visitor-traffic.js';
import { db, EndpointError } from 'sdk';
import { desc, eq, or } from 'sdk/db';
import { accountHistory, customers, orders, pointTransactions } from '../schema.js';
import { requireAdmin } from '../lib/auth.js';

function iso(value) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function num(value) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
function memberId() {
  if (!globalThis.crypto?.getRandomValues) throw new EndpointError('Secure random generation is unavailable.', { code: 'SECURE_RANDOM_UNAVAILABLE' });
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function epochSeconds(value) {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000);
  const number = Number(value) || 0;
  return Math.floor(number > 1e12 ? number / 1000 : number);
}
function fingerprintList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
  return [];
}
function identifiers(fp) {
  return [
    ['deviceId', fp?.deviceId || fp?.device_id],
    ['installationId', fp?.installationId || fp?.installation_id],
  ].filter(([, value]) => typeof value === 'string' && /^(?:DEV_[A-Za-z0-9_-]{10,}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(value.trim()))
    .map(([type, value]) => ({ type, value: value.trim() }));
}
function formatOrderNumber(seconds) {
  const pht = new Date((Number(seconds) + 8 * 60 * 60) * 1000);
  const pad = value => String(value).padStart(2, '0');
  return `${pad(pht.getUTCDate())}${pad(pht.getUTCMonth() + 1)}${String(pht.getUTCFullYear()).slice(-2)}${pad(pht.getUTCHours())}${pad(pht.getUTCMinutes())}${pad(pht.getUTCSeconds())}`;
}

async function normalizeTestIdentifiers() {
  const people = await db.select().from(customers).all();
  const ids = new Set(people.map(row => String(row.primeMemberId || '').toUpperCase()).filter(Boolean));
  const changedMembers = [];
  for (const person of people) {
    const previous = String(person.primeMemberId || '');
    if (/^[A-F0-9]{12}$/.test(previous)) continue;
    let next = '';
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = memberId();
      if (!ids.has(candidate)) { next = candidate; break; }
    }
    if (!next) throw new EndpointError('Could not allocate a unique PRIME Member ID.', { code: 'MEMBER_ID_UNAVAILABLE' });
    const result = await db.run(
      `UPDATE customers SET prime_member_id = :next, updated_at = unixepoch()
        WHERE id = :id AND COALESCE(prime_member_id, '') = :previous`,
      { ':next': next, ':id': person.id, ':previous': previous },
    );
    if (Number(result?.rowsAffected) > 0) {
      ids.delete(previous.toUpperCase()); ids.add(next);
      changedMembers.push({ customerId: person.id, previous, next });
    }
  }

  for (const change of changedMembers) {
    await db.run(`UPDATE customers SET referred_by_member_id = :next, referred_by = :next,
        updated_at = unixepoch()
      WHERE (referred_by_user_id IS NULL OR referred_by_user_id = '')
        AND (referred_by_member_id = :previous OR referred_by = :previous)`,
    { ':next': change.next, ':previous': change.previous });
    await db.run(`UPDATE orders SET prime_member_id = :next, updated_at = unixepoch()
      WHERE (customer_id IS NULL OR customer_id = '') AND prime_member_id = :previous`,
    { ':next': change.next, ':previous': change.previous });
    await db.run(`UPDATE orders SET referred_by_member_id = :next
      WHERE (referred_by_user_id IS NULL OR referred_by_user_id = '') AND referred_by_member_id = :previous`,
    { ':next': change.next, ':previous': change.previous });
  }

  // Rebuild references from stable customer IDs so retries can finish after a partial run.
  await db.run(`UPDATE customers SET referred_by_member_id =
      (SELECT prime_member_id FROM customers ref WHERE ref.id = customers.referred_by_user_id),
      referred_by = (SELECT prime_member_id FROM customers ref WHERE ref.id = customers.referred_by_user_id),
      updated_at = unixepoch()
    WHERE referred_by_user_id IS NOT NULL AND referred_by_user_id <> ''
      AND EXISTS (SELECT 1 FROM customers ref WHERE ref.id = customers.referred_by_user_id)`);
  await db.run(`UPDATE orders SET prime_member_id =
      (SELECT prime_member_id FROM customers c WHERE c.id = orders.customer_id),
      updated_at = unixepoch()
    WHERE customer_id IS NOT NULL AND customer_id <> ''
      AND EXISTS (SELECT 1 FROM customers c WHERE c.id = orders.customer_id)`);
  await db.run(`UPDATE orders SET referred_by_member_id =
      (SELECT prime_member_id FROM customers ref WHERE ref.id = orders.referred_by_user_id)
    WHERE referred_by_user_id IS NOT NULL AND referred_by_user_id <> ''
      AND EXISTS (SELECT 1 FROM customers ref WHERE ref.id = orders.referred_by_user_id)`);

  const allOrders = await db.select().from(orders).all();
  let changedOrders = 0;
  const reserved = new Set(allOrders.map(order => String(order.orderNumber || '')));
  for (const order of allOrders) {
    const previous = String(order.orderNumber || '');
    if (/^[0-9]{12}$/.test(previous)) continue;
    const timestamp = epochSeconds(order.createdAt) || Math.floor(Date.now() / 1000);
    let next = '';
    for (let offset = 0; offset < 3600; offset++) {
      const candidate = formatOrderNumber(timestamp + offset);
      if (!reserved.has(candidate)) { next = candidate; break; }
    }
    if (!next) throw new EndpointError('Could not allocate a unique order number.', { code: 'ORDER_NUMBER_UNAVAILABLE' });
    const result = await db.run(
      `UPDATE orders SET order_number = :next, updated_at = unixepoch()
        WHERE id = :id AND order_number = :previous`,
      { ':next': next, ':id': order.id, ':previous': previous },
    );
    if (Number(result?.rowsAffected) > 0) {
      reserved.delete(previous); reserved.add(next); changedOrders++;
      await db.run(`UPDATE checkout_operations SET
          canonical_snapshot = CASE WHEN canonical_snapshot IS NULL THEN NULL ELSE json_set(canonical_snapshot, '$.orderNumber', :next) END,
          response_snapshot = CASE WHEN response_snapshot IS NULL THEN NULL ELSE json_set(response_snapshot, '$.orderNumber', :next) END,
          updated_at = unixepoch()
        WHERE id = :id OR order_id = :id`, { ':next': next, ':id': order.id });
      await db.run(`UPDATE point_transactions SET description = replace(description, :previous, :next)
        WHERE order_id = :id AND description IS NOT NULL`, { ':previous': previous, ':next': next, ':id': order.id });
    }
  }
  return { changedMemberIds: changedMembers.length, changedOrderNumbers: changedOrders };
}
function normalizedCustomer(row, customerOrders) {
  const completed = customerOrders.filter(order => ['completed', 'delivered'].includes(String(order.status || '').toLowerCase()));
  const isVisitor = !row.primeMemberId || !String(row.primeMemberId).trim();
  return {
    id: row.id, tgUserId: row.tgUserId || '', tgName: row.tgName || '', tgUsername: row.tgUsername || '',
    phoneNumber: row.phoneNumber || '', primeMemberId: row.primeMemberId || '',
    visitorBadgeNo: row.visitorBadgeNo || (row.tgUserId ? `VIS-${row.tgUserId}` : `VIS-${row.id.slice(0, 6)}`),
    isVisitor,
      points: num(row.points), referralPoints: num(row.referralPoints), storeCredits: num(row.storeCredits),
      totalOrders: customerOrders.length, lifetimeSpent: completed.reduce((sum, order) => sum + num(order.totalAmount), 0), isBanned: row.isBanned === true,
    referredByUserId: row.referredByUserId || '', referredByMemberId: row.referredByMemberId || row.referredBy || '',
    createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt), successfulOrders: completed.length,
    orders: customerOrders.map(order => ({
      id: order.id, orderNumber: order.orderNumber, createdAt: iso(order.createdAt), status: order.status,
      paymentStatus: order.paymentStatus, subtotal: num(order.subtotal), totalAmount: num(order.totalAmount),
      paymentMethodName: order.paymentMethodName || '', courierName: order.courierName || '',
    })),
    fingerprints: fingerprintList(row.fingerprints).map(fp => ({
      deviceId: fp?.deviceId || fp?.device_id || '', hardwareId: fp?.hardwareId || fp?.hardware_id || '',
      deviceFingerprintId: fp?.deviceFingerprintId || fp?.device_fingerprint_id || '',
      installationId: fp?.installationId || fp?.installation_id || '',
      sessionToken: fp?.sessionToken || fp?.session_token || '',
      userAgent: fp?.userAgent || fp?.user_agent || '', platform: fp?.platform || '',
      browser: fp?.browser || '', screenResolution: fp?.screenResolution || fp?.screen_resolution || '',
      firstSeen: iso(fp?.firstSeen || fp?.first_seen || fp?.capturedAt || fp?.captured_at),
      capturedAt: iso(fp?.capturedAt || fp?.captured_at),
      lastSeen: iso(fp?.lastSeen || fp?.last_seen || fp?.createdAt || fp?.created_at),
    })).sort((a, b) => (Date.parse(b.lastSeen || '') || 0) - (Date.parse(a.lastSeen || '') || 0)),
  };
}

// ADMIN_COMPENSATION_START

// The ledger insert and balance increment commit or roll back together.
const trigger = `CREATE TRIGGER IF NOT EXISTS trg_admin_compensation_v1
AFTER INSERT ON point_transactions WHEN NEW.type = 'store_credit_compensation'
BEGIN
  UPDATE customers SET store_credits = round(coalesce(store_credits, 0) + NEW.amount, 2), updated_at = unixepoch()
  WHERE id = NEW.user_id AND NEW.amount > 0 AND NEW.amount <= 100000;
  SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT, 'Invalid compensation customer or amount') END;
END`;

async function addCompensation(input, admin) {
  const customerId = String(input.id || '').trim();
  const reason = String(input.reason || '').trim();
  const raw = String(input.amount ?? '');
  const amount = Number(raw);
  const operationId = String(input.operationId || '');
  if (!customerId || customerId.length > 128) throw new EndpointError('A valid customer is required.', { code: 'INVALID_CUSTOMER' });
  if (!/^\d+(\.\d{1,2})?$/.test(raw) || !Number.isFinite(amount) || amount <= 0 || amount > 100000)
    throw new EndpointError('Enter an amount from ₱0.01 to ₱100,000 with at most two decimal places.', { code: 'INVALID_AMOUNT' });
  if (!reason || reason.length > 500) throw new EndpointError('A compensation reason of up to 500 characters is required.', { code: 'INVALID_REASON' });
  if (!/^[a-f0-9]{32}$/.test(operationId)) throw new EndpointError('A valid request ID is required.', { code: 'INVALID_OPERATION_ID' });
  const id = `tx-compensation-${operationId}`;
  const description = `Admin compensation [${String(admin.id)}]: ${reason}`;
  const params = { ':id': id };
  const read = () => db.get('SELECT user_id, amount, description FROM point_transactions WHERE id=:id', params);
  const matches = row => row && row.user_id === customerId && Number(row.amount) === amount && row.description === description;
  const result = async () => {
    const customer = await db.get('SELECT store_credits AS balance FROM customers WHERE id=:id', { ':id': customerId });
    return { success: true, transactionId: id, customerId, amount, description, balance: Number(customer.balance) || 0 };
  };
  const existing = await read();
  if (existing) {
    if (!matches(existing)) throw new EndpointError('This request ID was already used for different compensation details.', { code: 'OPERATION_ID_CONFLICT' });
    return result();
  }
  if (!await db.get('SELECT id FROM customers WHERE id=:id', { ':id': customerId })) throw new EndpointError('Customer account not found.', { code: 'CUSTOMER_NOT_FOUND' });
  const installed = () => db.get("SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_admin_compensation_v1'");
  if (!await installed()) {
    try { await db.run(trigger); } catch (error) { if (!await installed()) throw error; }
  }
  try {
    await db.run(`INSERT INTO point_transactions (id,user_id,type,amount,description,created_at)
      VALUES (:id,:customer,'store_credit_compensation',:amount,:description,unixepoch())`,
    { ':id': id, ':customer': customerId, ':amount': amount, ':description': description });
  } catch (error) {
    if (!matches(await read())) throw error;
  }
  return result();
}

const reversalTrigger = `CREATE TRIGGER IF NOT EXISTS trg_admin_credit_reversal_v1
AFTER INSERT ON point_transactions WHEN NEW.type = 'store_credit_reversal'
BEGIN
  UPDATE customers SET store_credits=round(coalesce(store_credits,0)+NEW.amount,2),updated_at=unixepoch()
  WHERE id=NEW.user_id AND NEW.amount<0 AND coalesce(store_credits,0)>=-NEW.amount
    AND EXISTS (SELECT 1 FROM point_transactions original WHERE original.id=substr(NEW.id,17)
      AND original.user_id=NEW.user_id AND original.amount=-NEW.amount
      AND original.type IN ('store_credit_compensation','store_credit_received','store_credit_refund'))
    AND NOT EXISTS (SELECT 1 FROM point_transactions old WHERE old.id='credit-adjustment-'||substr(NEW.id,17));
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Credit cannot be reversed: insufficient balance or already reversed') END;
END`;
async function reverseIssuedCredit(input,admin) {
  const customerId=String(input.id || '').trim(), sourceId=String(input.transactionId || '').trim(), reason=String(input.reason || '').trim();
  if(!customerId || !sourceId || sourceId.length>256 || !reason || reason.length>500) throw new EndpointError('Select an issued credit and enter a reversal reason.',{code:'INVALID_REVERSAL'});
  const source=await db.get('SELECT id,user_id,type,amount FROM point_transactions WHERE id=:id',{':id':sourceId});
  if(!source || source.user_id!==customerId || !['store_credit_compensation','store_credit_received','store_credit_refund'].includes(source.type) || !(Number(source.amount)>0)) throw new EndpointError('Only an issued positive credit belonging to this customer can be reversed.',{code:'INVALID_REVERSAL'});
  const id='credit-reversal-'+sourceId;
  const existing=()=>db.get('SELECT id FROM point_transactions WHERE id=:id OR id=:legacy',{':id':id,':legacy':'credit-adjustment-'+sourceId});
  const result=async alreadyApplied=>{const row=await db.get('SELECT store_credits AS balance FROM customers WHERE id=:id',{':id':customerId});return {success:true,alreadyApplied,transactionId:id,sourceTransactionId:sourceId,customerId,amount:Number(source.amount),balance:Number(row?.balance)||0};};
  if(await existing())return result(true);
  const installed=()=>db.get("SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_admin_credit_reversal_v1'");
  if(!await installed()){try{await db.run(reversalTrigger);}catch(error){if(!await installed())throw error;}}
  try{await db.run(`INSERT INTO point_transactions(id,user_id,type,amount,description,created_at)
    VALUES(:id,:customer,'store_credit_reversal',:amount,:description,unixepoch())`,
    {':id':id,':customer':customerId,':amount':-Number(source.amount),':description':'Admin credit reversal ['+String(admin.id)+'] of '+sourceId+': '+reason});}
  catch(error){if(await existing())return result(true);if(String(error?.message || '').includes('Credit cannot be reversed'))throw new EndpointError('The available credit balance is too low to reverse this entry. Used or reserved credits cannot be removed.',{code:'BALANCE_TOO_LOW'});throw error;}
  return result(false);
}

// ADMIN_COMPENSATION_END

export default async function (input = {}, ctx) {
  const admin = await requireAdmin(ctx);
  const action = String(input.action || 'list');
  if(action==='recentSessions'){
    return db.all(`SELECT id,tg_user_id AS tgUserId,tg_name AS tgName,tg_username AS tgUsername,
      prime_member_id AS primeMemberId,total_orders AS totalOrders,lifetime_spent AS lifetimeSpent,
      json_extract(fingerprints,'$[0].lastSeen') AS lastSession
      FROM customers WHERE json_valid(fingerprints) AND json_extract(fingerprints,'$[0].lastSeen') IS NOT NULL
      ORDER BY lastSession DESC LIMIT 500`);
  }
  if(action==='traffic')return trafficReport(input.days);
  if(action==='visitorActivity')return visitorActivity(input);
  if (action === 'reverseIssuedCredit') return reverseIssuedCredit(input,admin);
  if (action === 'addCompensation') return addCompensation(input, admin);
  if (action === 'posList') {
    // POS needs customer identity and credit balance, never order or device payloads.
    return await db.select({
      id: customers.id, tgUserId: customers.tgUserId, tgName: customers.tgName,
      tgUsername: customers.tgUsername, phoneNumber: customers.phoneNumber,
      primeMemberId: customers.primeMemberId, isBanned: customers.isBanned,
      storeCredits: customers.storeCredits,
    }).from(customers).orderBy(desc(customers.createdAt)).limit(500).all();
  }
  if (action === 'normalizeTestIdentifiers') return normalizeTestIdentifiers();
  if (action === 'reverseErroneousOverpaymentCredit') {
    const orderId = String(input.orderId || '').trim();
    const amount = Math.round(Number(input.amount) * 100) / 100;
    const reason = String(input.reason || '').trim();
    if (!orderId || !Number.isFinite(amount) || amount <= 0 || amount > 100000 || !reason || reason.length > 500)
      throw new EndpointError('A valid order, positive amount, and reason are required.', { code: 'INVALID_ADJUSTMENT' });
    const order = await db.select().from(orders).where(or(eq(orders.id, orderId), eq(orders.orderNumber, orderId))).get();
    if (!order || !order.customerId) throw new EndpointError('The linked order/customer could not be found.', { code: 'ORDER_NOT_FOUND' });
    const expected = Math.round((Number(order.payableNow) || 0) * 100);
    const delivery = Math.round((Number(order.payableOnDelivery) || 0) * 100);
    const received = Math.round((Number(order.paymentReceivedAmount) || 0) * 100);
    if (delivery !== Math.round(amount * 100) || received !== expected)
      throw new EndpointError('This adjustment is allowed only when the credit exactly matches a pay-on-delivery amount and the recorded payment equals payable now.', { code: 'ADJUSTMENT_NOT_PROVEN' });
    const existing = await db.select().from(pointTransactions).where(eq(pointTransactions.orderId, orderId)).limit(200).all();
    const credit = existing.find(tx => String(tx.type) === 'store_credit_received' && Math.abs(Number(tx.amount) - amount) < 0.005);
    if (!credit) throw new EndpointError('No matching Store Credit receipt was found for this order.', { code: 'CREDIT_NOT_FOUND' });
    const adjustmentId = 'credit-adjustment-' + String(credit.id);
    const already = existing.find(tx => String(tx.id) === adjustmentId);
    if (already) return { success: true, alreadyApplied: true, customerId: order.customerId, amount };
    return reverseIssuedCredit({id:order.customerId,transactionId:credit.id,reason},admin);
  }
  if (action === 'list') {
    // Keep receipt/OCR/device blobs outside the list query and SDK serialization.
    const people = await db.select({
      id: customers.id, tgUserId: customers.tgUserId, tgName: customers.tgName,
      tgUsername: customers.tgUsername, phoneNumber: customers.phoneNumber,
      primeMemberId: customers.primeMemberId, points: customers.points,
      referralPoints: customers.referralPoints, storeCredits: customers.storeCredits,
      totalOrders: customers.totalOrders, lifetimeSpent: customers.lifetimeSpent,
      isBanned: customers.isBanned, referredByMemberId: customers.referredByMemberId,
      referredBy: customers.referredBy, createdAt: customers.createdAt,
    }).from(customers).orderBy(desc(customers.createdAt)).limit(500).all();
    const orderCounts = people.length ? await db.all(`SELECT customer_id AS customerId, count(*) AS totalOrders
      FROM orders WHERE customer_id IN (SELECT value FROM json_each(:ids)) GROUP BY customer_id`,
      { ':ids': JSON.stringify(people.map(person => String(person.id))) }) : [];
    const counts = new Map(orderCounts.map(item => [String(item.customerId), num(item.totalOrders)]));
    return people.map(row => ({
      id: row.id, tgUserId: row.tgUserId || '', tgName: row.tgName || '', tgUsername: row.tgUsername || '',
      phoneNumber: row.phoneNumber || '', primeMemberId: row.primeMemberId || '',
      points: num(row.points), referralPoints: num(row.referralPoints), storeCredits: num(row.storeCredits),
      totalOrders: counts.get(String(row.id)) || 0, lifetimeSpent: num(row.lifetimeSpent),
      isBanned: row.isBanned === true, referredByMemberId: row.referredByMemberId || row.referredBy || '',
      createdAt: iso(row.createdAt), isVisitor: !String(row.primeMemberId || '').trim(),
    }));
  }
  if (action !== 'detail') throw new EndpointError('Unsupported customer action.', { code: 'INVALID_ACTION' });
  const id = String(input.id || '').trim();
  if (!id || id.length > 128) throw new EndpointError('A valid customer is required.', { code: 'INVALID_CUSTOMER' });
  const row = await db.select().from(customers).where(eq(customers.id, id)).get();
  if (!row) throw new EndpointError('Customer not found.', { code: 'NOT_FOUND' });
  const owned = [eq(orders.customerId, row.id)];
  if (row.tgUserId) owned.push(eq(orders.tgUserId, row.tgUserId));
  if (row.primeMemberId) owned.push(eq(orders.primeMemberId, row.primeMemberId));
  const customerOrders = await db.select({
    id: orders.id, orderNumber: orders.orderNumber, createdAt: orders.createdAt,
    status: orders.status, paymentStatus: orders.paymentStatus, subtotal: orders.subtotal,
    totalAmount: orders.totalAmount, paymentMethodName: orders.paymentMethodName,
    courierName: orders.courierName,
  }).from(orders).where(or(...owned)).orderBy(desc(orders.createdAt)).limit(100).all();
  const dossier = normalizedCustomer(row, customerOrders);
  const history = await db.select().from(accountHistory)
    .where(eq(accountHistory.customerId, row.id)).orderBy(desc(accountHistory.createdAt)).limit(200).all();
  dossier.accountHistory = history.map(item => ({
    id: String(item.id || ''), eventType: String(item.eventType || ''), fieldName: String(item.fieldName || ''),
    previousValue: item.previousValue == null ? null : String(item.previousValue),
    nextValue: item.nextValue == null ? null : String(item.nextValue), createdAt: iso(item.createdAt),
  }));
  const customerTransactions = await db.select().from(pointTransactions)
    .where(eq(pointTransactions.userId, String(row.id)))
    .orderBy(desc(pointTransactions.createdAt)).limit(2000).all();
  dossier.storeCreditTransactions = customerTransactions
    .filter(tx => String(tx.type || '').startsWith('store_credit_')).slice(0, 200).map(tx => ({
    reversed: customerTransactions.some(item => String(item.id) === 'credit-reversal-'+String(tx.id) || String(item.id) === 'credit-adjustment-'+String(tx.id)),
    id: String(tx.id || ''), type: String(tx.type || ''), amount: num(tx.amount),
    orderId: String(tx.orderId || ''), description: String(tx.description || ''), createdAt: iso(tx.createdAt),
  }));
  const fingerprints = dossier.fingerprints;
  const ownIds = fingerprints.flatMap(fp => identifiers(fp));
  const keys = new Set(ownIds.map(item => `${item.type}:${item.value}`));
  if (keys.size) {
    // Match inside SQLite so unrelated accounts' device histories never cross the SDK boundary.
    const matches = await db.all(`SELECT DISTINCT c.id, c.tg_name AS tgName,
      c.tg_username AS tgUsername, c.prime_member_id AS primeMemberId,
      json_extract(own.value, '$.type') AS matchType,
      json_extract(own.value, '$.value') AS matchValue
      FROM customers c,
        json_each(CASE WHEN json_valid(c.fingerprints) THEN c.fingerprints ELSE '[]' END) fp,
        json_each(:identifiers) own
      WHERE c.id <> :id AND (
        (json_extract(own.value, '$.type') = 'deviceId' AND
          trim(coalesce(json_extract(CASE WHEN fp.type = 'object' THEN fp.value ELSE '{}' END, '$.deviceId'), json_extract(CASE WHEN fp.type = 'object' THEN fp.value ELSE '{}' END, '$.device_id'), '')) = json_extract(own.value, '$.value'))
        OR (json_extract(own.value, '$.type') = 'installationId' AND
          trim(coalesce(json_extract(CASE WHEN fp.type = 'object' THEN fp.value ELSE '{}' END, '$.installationId'), json_extract(CASE WHEN fp.type = 'object' THEN fp.value ELSE '{}' END, '$.installation_id'), '')) = json_extract(own.value, '$.value'))
      ) LIMIT 1000`, { ':id': String(row.id), ':identifiers': JSON.stringify(ownIds) });
    const accounts = new Map();
    for (const match of matches) {
      const account = accounts.get(match.id) || { id: match.id, tgName: match.tgName || '',
        tgUsername: match.tgUsername || '', primeMemberId: match.primeMemberId || '',
        matchCount: 0, matchTypes: [] };
      account.matchCount++;
      if (!account.matchTypes.includes(match.matchType)) account.matchTypes.push(match.matchType);
      accounts.set(match.id, account);
    }
    dossier.sharedAccounts = [...accounts.values()];
  } else dossier.sharedAccounts = [];
  return dossier;
}
