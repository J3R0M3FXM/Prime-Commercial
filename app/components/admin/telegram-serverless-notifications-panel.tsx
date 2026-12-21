"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { callServerless } from "@/lib/telegram-serverless-client";

type Entry = {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: number;
  nextAttemptAt: number;
  sentAt: number | null;
  lastError: string | null;
};

const reasons: Record<string,string> = {
  superseded_status_or_template: "Skipped because the order or message changed",
  recipient_unavailable: "Telegram could not reach the recipient",
  delivery_uncertain: "Delivery unconfirmed. Check the chat before resending.",
  invalid_message: "Telegram rejected the message format",
  rate_limited: "Telegram requested a delay",
  preflight_error: "Order or button verification failed",
  inline_send_failed: "Initial send failed",
  telegram_delivery_failed: "Telegram delivery failed",
  telegram_send_failed: "Telegram send failed",
  delivery_error: "Delivery failed"
};

export default function TelegramServerlessNotificationsPanel() {
  const [rows,setRows] = useState<Entry[]>([]);
  const [refresh,setRefresh] = useState(0);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState(false);
  const [filter,setFilter] = useState("all");
  useEffect(() => {
    let active = true;
    let busy = false;
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      setLoading(true);
      try {
        const data = await callServerless<{notifications:Entry[]}>("manageNotifications",{action:"list"});
        if (!Array.isArray(data?.notifications)) throw Error("Invalid history");
        if (active) {
          setRows(data.notifications.map(({id,orderNumber,status,createdAt,nextAttemptAt,sentAt,lastError}) =>
            ({id,orderNumber,status,createdAt,nextAttemptAt,sentAt,lastError})));
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        busy = false;
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(load,60000);
    document.addEventListener("visibilitychange",load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",load);
    };
  },[refresh]);

  function group(row: Entry) {
    if (row.lastError === "superseded_status_or_template") return "Skipped";
    return row.status === "sent" ? "Sent" : row.status === "failed" ? "Failed" : "Pending";
  }
  const shown = rows.filter(row => filter === "all" || group(row) === filter);
  return <section className="space-y-3 rounded-lg border bg-white p-3 text-sm" aria-label="Notification history">
    <div className="flex items-center justify-between gap-2">
      <select className="min-w-0 rounded border bg-white p-2 font-bold" aria-label="Filter notifications" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Recent messages ({rows.length})</option>
        {["Pending","Failed","Skipped","Sent"].map(s=><option key={s} value={s}>{s} ({rows.filter(r=>group(r)===s).length})</option>)}
      </select>
      <button type="button" aria-label="Refresh notifications" disabled={loading} className="rounded border p-2" onClick={()=>setRefresh(n=>n+1)}>
        <RefreshCw className={loading?"h-4 w-4 animate-spin":"h-4 w-4"}/>
      </button>
    </div>
    <p className="text-xs text-slate-600">Latest 100 order alerts. Sent means Telegram accepted the message. This list refreshes every minute.</p>
    {error && <p role="alert" className="text-red-700">Unable to refresh. Previously loaded records may be outdated.</p>}
    {!loading && !error && !shown.length && <p>No matching messages.</p>}
    {shown.map(row=><article key={row.id} className="space-y-1 border-t py-2">
      <div className="flex justify-between gap-2 font-bold">
        <span>{row.orderNumber ? 'Order #'+row.orderNumber : 'Order alert'}</span>
        <span className={group(row)==="Failed"?"text-red-700":group(row)==="Sent"?"text-emerald-700":"text-slate-700"}>{group(row)}</span>
      </div>
      <p className="text-xs text-slate-600">{new Date(row.createdAt).toLocaleString()}
        {row.sentAt && ' · Sent in '+Math.max(0,Math.round((row.sentAt-row.createdAt)/1000))+'s'}</p>
      {row.lastError && <p className="text-xs">{reasons[row.lastError] || 'Delivery issue'}</p>}
      {row.status==="retry" && <p className="text-xs">Retry eligible {new Date(row.nextAttemptAt).toLocaleString()}</p>}
    </article>)}
  </section>;
}
