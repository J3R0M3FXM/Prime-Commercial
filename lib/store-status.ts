import { useCallback, useEffect, useRef, useState } from 'react';
import { callServerless } from './telegram-serverless-client';
export type StoreStatus = { acceptingOrders: boolean };
export const storeStatusLabel = (open: boolean) => open
  ? 'STORE IS OPEN | ACCEPTING ORDERS' : 'STORE IS CLOSED | NOT ACCEPTING ORDERS';
export function useStoreStatus() {
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const result = await callServerless<StoreStatus>('health', { action: 'getStoreStatus', cycle: Date.now() });
      if (typeof result?.acceptingOrders !== 'boolean') throw new Error('Store status unavailable.');
      if (request === generation.current) { setStatus(result); setError(''); }
      return result;
    } catch (error) {
      if (request === generation.current) { setStatus(null); setError('Unable to check store status. Please retry.'); }
      throw error;
    }
  }, []);
  useEffect(() => {
    const update = () => { if (!document.hidden) void refresh().catch(() => undefined); };
    update();
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { ++generation.current; window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, [refresh]);
  return { status, error, refresh };
}
