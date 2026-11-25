import { db, EndpointError } from 'sdk';

// The ledger insert and balance increment commit or roll back together.
const trigger = `CREATE TRIGGER IF NOT EXISTS trg_admin_compensation_v1
AFTER INSERT ON point_transactions WHEN NEW.type = 'store_credit_compensation'
BEGIN
  UPDATE customers SET store_credits = round(coalesce(store_credits, 0) + NEW.amount, 2), updated_at = unixepoch()
  WHERE id = NEW.user_id AND NEW.amount > 0 AND NEW.amount <= 100000;
  SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT, 'Invalid compensation customer or amount') END;
END`;

export async function addCompensation(input, admin) {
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
