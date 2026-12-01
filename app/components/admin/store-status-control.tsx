"use client";
import { useState } from 'react';
import { callServerless } from '@/lib/telegram-serverless-client';
import { storeStatusLabel, useStoreStatus, type StoreStatus } from '@/lib/store-status';
export default function StoreStatusControl() {
  const { status, error, refresh } = useStoreStatus();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  async function toggle() {
    if (!status || saving) return;
    setSaving(true); setSaveError('');
    try {
      await callServerless<StoreStatus>('health', { action: 'setStoreStatus', acceptingOrders: !status.acceptingOrders });
      await refresh();
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Could not change store status.'); }
    finally { setSaving(false); }
  }
  return <section className="prime-store-control" aria-label="Store status">
    <div><h2>Store Status</h2><p className="font-mono" style={{ color: status ? status.acceptingOrders ? 'var(--prime-success, #15803d)' : 'var(--prime-danger, #dc2626)' : 'var(--prime-muted, #64748b)' }} role="status">{status ? storeStatusLabel(status.acceptingOrders) : 'CHECKING STORE STATUS…'}</p></div>
    <button type="button" role="switch" aria-label="Accept customer orders" aria-checked={status?.acceptingOrders === true} disabled={!status || saving} onClick={() => void toggle()}>{saving ? 'Saving…' : status?.acceptingOrders ? 'Open' : 'Closed'}</button>
    {(saveError || error) && <p role="alert">{saveError || error} <button type="button" onClick={() => void refresh().catch(() => undefined)}>Retry</button></p>}
  </section>;
}
