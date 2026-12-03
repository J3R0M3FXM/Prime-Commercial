"use client";

import { useState } from 'react';
import { callServerless } from '@/lib/telegram-serverless-client';
import { beginCreditOperation, finishCreditOperation, getPendingCreditOperationPayload } from '@/lib/credit-operation';
import { formatPHP } from '@/lib/currency';

export default function CustomerCompensation({ customerId, onApplied }: {
  customerId: string;
  onApplied: (result: { balance: number; transactionId: string; amount: number; description: string }, reason: string) => void;
}) {
  const [pendingDraft]=useState(()=>getPendingCreditOperationPayload(customerId,'compensation'));
  const [amount, setAmount] = useState(()=>typeof pendingDraft?.amount==='number' && Number.isFinite(pendingDraft.amount) && pendingDraft.amount>0 && pendingDraft.amount<=100000?String(pendingDraft.amount):'');
  const [reason, setReason] = useState(()=>typeof pendingDraft?.reason==='string'?pendingDraft.reason.slice(0,500):'');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(''); setMessage('');
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 100000 || !reason.trim()) {
      setError('Enter ₱0.01–₱100,000 with at most two decimal places and a compensation reason.'); return;
    }
    setBusy(true);
    try {
      const payload = { amount: Number(amount), reason: reason.trim() };
      const pending = beginCreditOperation(customerId, 'compensation', payload);
      const result = await callServerless<{ balance: number; transactionId: string; amount: number; description: string }>('manageCustomers', {
        action: 'addCompensation', id: customerId, ...payload, operationId: pending.operationId,
      }, 30_000);
      finishCreditOperation(pending);
      onApplied(result, payload.reason);
      setMessage(`${formatPHP(result.amount)} added. Current balance: ${formatPHP(result.balance)}.`);
      setAmount(''); setReason('');
    } catch (err: any) { setError(['NATIVE_AUTH_REQUIRED','NATIVE_RUNTIME_CONNECT_REQUIRED'].includes(err?.code) ? 'Reconnect your Admin session, then retry with the same amount and reason. Your request is retained.' : `${err?.message || 'Could not confirm compensation.'} Retry with the same amount and reason to confirm the result safely.`); }
    finally { setBusy(false); }
  };
  return <details className="serverless-disclosure"><summary>Add Store Credits</summary>
    <form onSubmit={submit} className="serverless-disclosure__body grid gap-3">
      <p className="text-xs font-mono text-gray-500">Issue compensation to this customer. The amount, reason, and issuing admin are recorded in Store Credit history.</p>
      <label className="grid gap-1 text-xs">Amount (PHP)<input required type="number" inputMode="decimal" min="0.01" max="100000" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} disabled={busy} className="w-full border border-slate-300 p-2 font-mono" /></label>
      <label className="grid gap-1 text-xs">Compensation reason<textarea required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} className="w-full border border-slate-300 p-2" /></label>
      <button type="submit" disabled={busy} className="serverless-action">{busy ? 'Adding Store Credits…' : 'Add compensation credits'}</button>
      {message && <p role="status" className="text-xs font-mono text-emerald-700">{message}</p>}
      {error && <p role="alert" className="text-xs font-mono text-rose-700">{error}</p>}
    </form>
  </details>;
}
