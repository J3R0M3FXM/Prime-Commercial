import { api, db } from 'sdk';
import { orderKeyboard } from '../lib/order-notifications.js';
import { customerNotificationContent } from '../lib/customer-order-notifications.js';

// Keep the pinned order milestone worker as fallback. Claim from the same
// outbox, but never re-open a sent, ambiguous, admin or terminal row here.
async function current(row) {
  const order = await db.get(`SELECT id,order_number AS orderNumber,tg_user_id AS owner,
    status,payment_status AS paymentStatus,control_state AS controlState,review_status AS reviewStatus
    FROM orders WHERE order_number=:number`, {':number':row.order_number});
  if (!order || !/^[1-9][0-9]*$/.test(row.chat_id) || String(order.owner) !== row.chat_id) return false;
  if (String(order.controlState).toLowerCase() === 'held') {
    const due = await db.get(`SELECT d.expires_at AS deadline FROM order_receipt_deadlines d
      JOIN order_workflow w ON w.order_id=d.order_id WHERE d.order_id=:id AND
      w.resubmission_requested=1 AND d.expires_at>unixepoch()`, {':id':order.id});
    if (!due) return false;
    order.resubmitExpiresAt = Number(due.deadline)*1000;
  }
  const content = customerNotificationContent(order);
  return !!content && content.text === row.message_text && content.buttonLabel === row.button_label;
}

function classify(error) {
  const description = String(error?.description || error?.message || '');
  if (/unconfirmed|timeout|timed out|network|connection reset/i.test(description)) return 'delivery_uncertain';
  if (/bot was blocked|user is deactivated|chat not found|can't initiate conversation/i.test(description))
    return 'recipient_unavailable';
  if (/too many requests|retry after/i.test(description) || error?.error_code === 429) return 'rate_limited';
  if (/parse entities|invalid.*url|button_url_invalid/i.test(description)) return 'invalid_message';
  return 'delivery_error';
}

export default async function () {
  const due = await db.all(`SELECT id FROM telegram_notification_outbox WHERE status='retry'
    AND attempt_count<8 AND next_attempt_at<=unixepoch()
    AND button_label NOT IN ('Open Admin Order','VIEW IN ADMIN PANEL')
    ORDER BY next_attempt_at,id LIMIT 5`);
  const totals = {sent:0,stale:0,errors:0};
  for (const {id} of due) {
    const key = {':id':id, ':token':Array.from(crypto.getRandomValues(new Uint8Array(16))).join('-')};
    const claim = await db.run(`UPDATE telegram_notification_outbox SET status='sending',
      lease_until=unixepoch()+180,lease_token=:token WHERE id=:id AND status='retry'
      AND attempt_count<8 AND next_attempt_at<=unixepoch()
      RETURNING chat_id,message_text,order_number,button_label,attempt_count`,key);
    const row = claim.rows?.[0];
    if (!row) continue;
    let attempted = false;
    try {
      if (!await current(row)) {
        await db.run(`UPDATE telegram_notification_outbox SET status='failed',
          last_error='superseded_status_or_template',lease_token=NULL,lease_until=NULL
          WHERE id=:id AND lease_token=:token`,key);
        totals.stale++;
        continue;
      }
      const keyboard = await orderKeyboard(row.order_number,row.button_label);
      attempted = true;
      const message = await api.sendMessage({chat_id:row.chat_id,text:row.message_text,parse_mode:'HTML',
        disable_web_page_preview:true,reply_markup:keyboard});
      if (!message?.message_id) throw new Error('unconfirmed');
    } catch (error) {
      const reason = attempted ? classify(error) : 'preflight_error';
      const attempts = Number(row.attempt_count)+1;
      const stop = attempts >= 8 || ['recipient_unavailable','invalid_message','delivery_uncertain'].includes(reason);
      const delay = Math.max(Number(error?.parameters?.retry_after)||0,Math.min(3600,60*2**Math.max(0,attempts-2)));
      await db.run(`UPDATE telegram_notification_outbox SET status=:status,last_error=:reason,
        attempt_count=:attempts,next_attempt_at=unixepoch()+:delay,lease_token=NULL,lease_until=NULL
        WHERE id=:id AND lease_token=:token`,{...key,':attempts':attempts,':reason':reason,
          ':status':stop?'failed':'retry',':delay':Math.ceil(delay)});
      totals.errors++;
      continue;
    }
    await db.run(`UPDATE telegram_notification_outbox SET status='sent',sent_at=unixepoch(),
      chat_id='',message_text='',order_number='',button_label='',lease_token=NULL,lease_until=NULL,last_error=NULL
      WHERE id=:id AND lease_token=:token`,key);
    totals.sent++;
  }
  return totals;
}
