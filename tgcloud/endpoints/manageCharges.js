import { db, EndpointError } from 'sdk';
import { asc, eq } from 'sdk/db';
import { charges } from '../schema.js';
import { requireAdmin } from '../lib/auth.js';

const writable = new Set(['name', 'type', 'rate', 'isActive', 'sortOrder', 'description']);

function normalize(input, creating) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new EndpointError('Invalid charge payload.', { code: 'INVALID_INPUT' });
  }

  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'action' || key === 'id') continue;
    if (!writable.has(key)) {
      throw new EndpointError('Unsupported charge field: ' + key, { code: 'INVALID_FIELD' });
    }
    if (key === 'name' || key === 'type') {
      if (typeof value !== 'string' || !value.trim() || value.length > 120) {
        throw new EndpointError(key + ' must be a non-empty string of at most 120 characters.', { code: 'INVALID_INPUT' });
      }
      output[key] = value.trim();
    } else if (key === 'description') {
      if (value !== null && typeof value !== 'string') {
        throw new EndpointError('description must be text or null.', { code: 'INVALID_INPUT' });
      }
      output[key] = value;
    } else if (key === 'rate') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) {
        throw new EndpointError('rate must be a finite non-negative number.', { code: 'INVALID_INPUT' });
      }
      output.rate = n;
    } else if (key === 'sortOrder') {
      const n = Number(value);
      if (!Number.isSafeInteger(n)) {
        throw new EndpointError('sortOrder must be an integer.', { code: 'INVALID_INPUT' });
      }
      output.sortOrder = n;
    } else if (key === 'isActive') {
      if (typeof value !== 'boolean') {
        throw new EndpointError('isActive must be a boolean.', { code: 'INVALID_INPUT' });
      }
      output.isActive = value;
    }
  }

  if (creating && (!Object.hasOwn(output, 'name') || !Object.hasOwn(output, 'type') || !Object.hasOwn(output, 'rate'))) {
    throw new EndpointError('name, type, and rate are required.', { code: 'INVALID_INPUT' });
  }
  if (!creating && Object.keys(output).length === 0) {
    throw new EndpointError('No editable charge fields supplied.', { code: 'INVALID_INPUT' });
  }
  output.updatedAt = new Date();
  return output;
}

/**
 * Admin-only CRUD for the charge configurator. The allowlist intentionally
 * excludes IDs and timestamps from client control.
 * Input: { action: 'list'|'create'|'update'|'delete', id?, name?, type?, rate?, ... }
 */
export default async function (input, ctx) {
  const admin = await requireAdmin(ctx);
  if (typeof input?.action === "string" && input.action.startsWith("expense.")) return handleExpenses(input, admin);
  const action = input?.action;

  if (action === 'list') {
    return await db.select().from(charges).orderBy(asc(charges.sortOrder)).all();
  }

  if (action === 'create') {
    const values = normalize(input, true);
    values.createdAt = new Date();
    const [created] = await db.insert(charges).values(values).returning().run();
    return { success: true, charge: created };
  }

  if (action === 'update') {
    if (typeof input?.id !== 'string' || !input.id.trim()) {
      throw new EndpointError('A charge ID is required for update.', { code: 'INVALID_INPUT' });
    }
    const values = normalize(input, false);
    const [updated] = await db.update(charges).set(values).where(eq(charges.id, input.id)).returning().run();
    if (!updated) throw new EndpointError('Charge not found.', { code: 'NOT_FOUND' });
    return { success: true, charge: updated };
  }

  if (action === 'delete') {
    if (typeof input?.id !== 'string' || !input.id.trim()) {
      throw new EndpointError('A charge ID is required for delete.', { code: 'INVALID_INPUT' });
    }
    const [deleted] = await db.delete(charges).where(eq(charges.id, input.id)).returning().run();
    if (!deleted) throw new EndpointError('Charge not found.', { code: 'NOT_FOUND' });
    return { success: true, id: deleted.id };
  }

  throw new EndpointError('Unsupported charge action.', { code: 'INVALID_ACTION' });
}

// Expenses share the existing admin finance endpoint to preserve the platform's module budget.
const expenseFields = 'id,type,amount_cents,category,entry_date,entry_time,payee,method,reference,notes,receipt_id,status,void_reason,version,created_by,updated_by,created_at,updated_at';
function expenseError(message, code='INVALID_INPUT') { throw new EndpointError(message, {code}); }
function expenseText(value,max,required=false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length>max || (required&&!value.trim())) expenseError('Check the required fields and text lengths.');
  return value.trim();
}
function expenseDate(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2000-01-01'||value>'2099-12-31'||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value) expenseError('Choose a valid date between 2000 and 2099.');
  return value;
}
function expenseValues(input) {
  if(!['expense','income'].includes(input.type)) expenseError('Choose Expense or Income.');
  const amount=String(input.amount??'').trim();
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(amount)) expenseError('Enter an amount with up to two decimal places.');
  const [whole,part='']=amount.split('.'); const cents=Number(whole)*100+Number(part.padEnd(2,'0'));
  if(!Number.isSafeInteger(cents)||cents<=0||cents>999999999) expenseError('Amount must be greater than zero and at most ₱9,999,999.99.');
  if(!['cash','bank_transfer','e_wallet','other'].includes(input.method)) expenseError('Choose a payment method.');
  const time=expenseText(input.entryTime,5,true);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) expenseError('Choose a valid time.');
  const receiptId=input.receiptId?expenseText(input.receiptId,80,true):null;
  if(receiptId&&!/^[A-Za-z0-9_-]{16,80}$/.test(receiptId)) expenseError('Invalid receipt.');
  return {type:input.type,amount_cents:cents,category:expenseText(input.category,80,true).replace(/\s+/g,' '),entry_date:expenseDate(input.entryDate),entry_time:time,payee:expenseText(input.payee,120),method:input.method,reference:expenseText(input.reference,120),notes:expenseText(input.notes,2000),receipt_id:receiptId};
}
function expenseRow(row) {
  if(!row)return null;
  const {last_operation_id,last_operation_payload,history,...safe}=row;
  return {...safe,...(history!==undefined?{history:typeof history==='string'?JSON.parse(history):history}:{})};
}
function expenseFilter(input) {
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const from=expenseDate(input.from||today.slice(0,7)+'-01'),to=expenseDate(input.to||today);
  if(from>to||Date.parse(to)-Date.parse(from)>366*86400000) expenseError('Choose a date range of up to one year.');
  const where=['entry_date>=:from','entry_date<=:to'],params={from,to};
  if(input.type&&input.type!=='all'){if(!['expense','income'].includes(input.type))expenseError('Invalid entry type.');where.push('type=:type');params.type=input.type;}
  if(input.category){where.push('category=:category COLLATE NOCASE');params.category=expenseText(input.category,80);}
  if(input.status&&!['active','all'].includes(input.status))expenseError('Invalid entry status.');
  if(input.status!=='all')where.push("status='active'");
  if(input.search){params.search='%'+expenseText(input.search,120).replace(/[\\%_]/g,'\\$&')+'%';where.push("(category LIKE :search ESCAPE '\\' OR payee LIKE :search ESCAPE '\\' OR reference LIKE :search ESCAPE '\\' OR notes LIKE :search ESCAPE '\\')");}
  return {where:where.join(' AND '),params,from,to};
}
const expenseParams = values => Object.fromEntries(Object.entries(values || {}).map(([key,value]) => [':' + key.replace(/^:/,''),value]));
const expenseDb = {get:(query,values)=>db.get(query,expenseParams(values)),all:(query,values)=>db.all(query,expenseParams(values)),run:(query,values)=>db.run(query,expenseParams(values))};
async function handleExpenses(input,admin) {
  const action=input.action.slice(8),actor=String(admin.id),now=Date.now();
  if(action==='list'||action==='export') {
    const {where,params,from,to}=expenseFilter(input);
    const summary=await expenseDb.get(`SELECT count(*) AS count,coalesce(sum(CASE WHEN status='active' AND type='expense' THEN amount_cents ELSE 0 END),0) AS expenses,coalesce(sum(CASE WHEN status='active' AND type='income' THEN amount_cents ELSE 0 END),0) AS income FROM expense_entries WHERE ${where}`,params);
    if(action==='export'&&summary.count>5000)expenseError('More than 5,000 entries match. Reduce the date range or filters before exporting.','EXPORT_LIMIT');
    const page=Number(input.page||1);if(!Number.isSafeInteger(page)||page<1||page>100000)expenseError('Invalid page.');
    const rows=await expenseDb.all(`SELECT ${expenseFields} FROM expense_entries WHERE ${where} ORDER BY entry_date DESC,entry_time DESC,created_at DESC,id DESC LIMIT :limit OFFSET :offset`,{...params,limit:action==='export'?5001:30,offset:action==='export'?0:(page-1)*30});
    if(action==='export'&&(rows.length>5000||JSON.stringify(rows).length>4*1024*1024))expenseError('This export is too large. Reduce the date range or filters.','EXPORT_LIMIT');
    const categories=await expenseDb.all('SELECT min(category) AS name FROM expense_entries GROUP BY lower(category) ORDER BY lower(category) LIMIT 300');
    const breakdown=await expenseDb.all(`SELECT min(category) AS category,type,sum(amount_cents) AS amount_cents FROM expense_entries WHERE ${where} AND status='active' GROUP BY lower(category),type ORDER BY amount_cents DESC LIMIT 300`,params);
    return {entries:rows.map(expenseRow),summary:{...summary,net:summary.income-summary.expenses},categories:categories.map(row=>row.name),breakdown,page,pageSize:30,from,to};
  }
  if(action==='uploadReceipt') {
    const id=expenseText(input.id,80,true),data=input.data;
    if(!/^[A-Za-z0-9_-]{16,80}$/.test(id)||typeof data!=='string'||data.length>640000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data)||data.length%4)expenseError('Use a JPEG receipt photo smaller than 450 KiB.');
    const old=await expenseDb.get('SELECT id,data FROM expense_receipts WHERE id=:id',{id});
    if(old){if(old.data!==data)expenseError('Receipt request changed. Select the photo again.','REQUEST_CONFLICT');return {id};}
    await expenseDb.run('INSERT INTO expense_receipts(id,name,data,content_type,created_by,created_at) VALUES(:id,:name,:data,\'image/jpeg\',:actor,:now) ON CONFLICT(id) DO NOTHING',{id,name:expenseText(input.name,120,true),data,actor,now});
    const stored=await expenseDb.get('SELECT id,data FROM expense_receipts WHERE id=:id',{id});if(stored.data!==data)expenseError('Receipt upload conflict.','REQUEST_CONFLICT');return {id};
  }
  const id=expenseText(input.id,100,action!=='create');
  if(action==='detail'||action==='receipt') {
    const entry=await expenseDb.get('SELECT * FROM expense_entries WHERE id=:id',{id});if(!entry)expenseError('Entry not found.','NOT_FOUND');
    if(action==='detail')return {entry:expenseRow(entry)};
    const receipt=entry.receipt_id?await expenseDb.get('SELECT id,name,content_type,data FROM expense_receipts WHERE id=:id',{id:entry.receipt_id}):null;
    return {receipt};
  }
  if(!['create','update','void'].includes(action))expenseError('Unsupported expense action.','INVALID_ACTION');
  const operationId=expenseText(input.operationId,80,true);if(!/^[A-Za-z0-9_-]{16,80}$/.test(operationId))expenseError('A stable save request is required.');
  const values=action==='void'?{void_reason:expenseText(input.reason,300,true)}:expenseValues(input);
  const payload=JSON.stringify({action,values});const entryId=action==='create'?'expense-'+operationId:id;
  const current=await expenseDb.get('SELECT * FROM expense_entries WHERE id=:id',{id:entryId});
  if(current?.last_operation_id===operationId){if(current.last_operation_payload!==payload)expenseError('Save request changed. Reload the entry.','REQUEST_CONFLICT');return {entry:expenseRow(current)};}
  if(action==='create'&&current)expenseError('Entry already exists.','REQUEST_CONFLICT');
  if(action!=='create'&&(!current||current.status!=='active'))expenseError('Entry is missing or has already been voided.','NOT_FOUND');
  if(action!=='create'&&(!Number.isSafeInteger(input.version)||input.version!==current.version))expenseError('Another admin changed this entry. Reload before saving.','VERSION_CONFLICT');
  if(values.receipt_id&&!await expenseDb.get('SELECT id FROM expense_receipts WHERE id=:id',{id:values.receipt_id}))expenseError('Upload the selected receipt before saving.');
  const event=JSON.stringify({action,by:actor,at:now,version:action==='create'?1:current.version+1,values});
  if(action==='create') {
    await expenseDb.run(`INSERT INTO expense_entries(id,type,amount_cents,category,entry_date,entry_time,payee,method,reference,notes,receipt_id,status,void_reason,version,created_by,updated_by,created_at,updated_at,last_operation_id,last_operation_payload,history) VALUES(:id,:type,:amount_cents,:category,:entry_date,:entry_time,:payee,:method,:reference,:notes,:receipt_id,'active','',1,:actor,:actor,:now,:now,:operationId,:payload,json_array(json(:event))) ON CONFLICT(id) DO NOTHING`,{...values,id:entryId,actor,now,operationId,payload,event});
  } else {
    const assignments=action==='void'?"status='voided',void_reason=:void_reason":Object.keys(values).map(key=>key+'=:'+key).join(',');
    const result=await expenseDb.run(`UPDATE expense_entries SET ${assignments},version=version+1,updated_by=:actor,updated_at=:now,last_operation_id=:operationId,last_operation_payload=:payload,history=json_insert(history,'$[#]',json(:event)) WHERE id=:id AND version=:version AND status='active'`,{...values,id:entryId,version:input.version,actor,now,operationId,payload,event});
    if(Number(result.rowsAffected??result.changes??0)!==1)expenseError('Another admin changed this entry. Reload before saving.','VERSION_CONFLICT');
  }
  const saved=await expenseDb.get('SELECT * FROM expense_entries WHERE id=:id',{id:entryId});
  if(action==='create'&&saved.last_operation_payload!==payload)expenseError('Save request conflict.','REQUEST_CONFLICT');
  return {entry:expenseRow(saved)};
}
