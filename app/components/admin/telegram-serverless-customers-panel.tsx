"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, Loader2, RefreshCw, Search, UserRound, Wrench } from "lucide-react";
import { callServerless, getTelegramServerlessSession } from "@/lib/telegram-serverless-client";
import { formatPHP } from "@/lib/currency";
import DeviceSecurityDossier from './device-security-dossier';
import CustomerCompensation from './customer-compensation';
import AccountModal from '../account-modal';
import './customer-workspace.css';
import './manager-workspace.css';

type Customer = {
  id: string; tgUserId?: string; tgName?: string; tgUsername?: string; phoneNumber?: string;
  primeMemberId?: string; points?: number; referralPoints?: number; storeCredits?: number;
  totalOrders?: number; lifetimeSpent?: number; isBanned?: boolean; referredByMemberId?: string; createdAt?: string;
  fingerprintCount?: number; latestFingerprint?: any; isVisitor?: boolean;
};

function normalizeCustomer(row: any): Customer {
  if (!row || typeof row !== "object") return row;
  const next = { ...row };
  if (typeof next.fingerprints === "string") {
    try { next.fingerprints = JSON.parse(next.fingerprints); } catch { next.fingerprints = []; }
  }
  return next;
}

function date(value?: string) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
}

function dateRangeValue(values: Array<string | undefined>, mode: "first" | "last") {
  const parsed = values.map(value => value ? new Date(value) : null)
    .filter((value): value is Date => Boolean(value && Number.isFinite(value.getTime())));
  if (!parsed.length) return undefined;
  return (mode === "first"
    ? parsed.reduce((a, b) => a.getTime() <= b.getTime() ? a : b)
    : parsed.reduce((a, b) => a.getTime() >= b.getTime() ? a : b)).toISOString();
}

function compactDate(value?: string) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

function accountChangeLabel(item: any) {
  if (item.eventType === "account_created") return "Account created";
  const labels: Record<string, string> = { display_name: "Display name", username: "Username", profile_photo: "Profile photo", phone_number: "Phone number", account_status: "Account status" };
  return `${labels[item.fieldName] || item.fieldName || "Account"} changed`;
}

function accountChangeValue(item: any) {
  if (item.fieldName === "profile_photo") return item.nextValue ? "Updated" : "Removed";
  if (item.fieldName === "account") return item.nextValue || "—";
  return item.nextValue || "Not set";
}

export default function TelegramServerlessCustomersPanel({ onBack }: { onBack: () => void }) {
  const [authorized, setAuthorized] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [accountRefresh, setAccountRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [reversalDraft,setReversalDraft]=useState<{id:string;reason:string}|null>(null);
  const [adjustingCredit, setAdjustingCredit] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadCustomers = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const rows = await callServerless<Customer[]>("manageCustomers", { action: "list" }, 30_000);
      if (!Array.isArray(rows)) throw new Error("The customer list response was invalid.");
      setCustomers(rows.map(normalizeCustomer));
    } catch (err: any) { setError(err?.message || "Could not load customers."); }
    finally { setLoading(false); }
  }, []);

  const openCustomer = async (customer: Customer) => {
    setLoading(true); setError("");
    try {
      const dossier = await callServerless<any>("manageCustomers", { action: "detail", id: customer.id }, 30_000);
      setAccountRefresh(value => value + 1);
      setSelected(normalizeCustomer(dossier));
    } catch (err: any) {
      const cached = customers.find((row) => row.id === customer.id);
      setError(err?.message || "Could not load detailed customer records. Retry to refresh the staff evidence.");
      if (cached) {
        setAccountRefresh(value => value + 1);
        setSelected((current: any) => current?.id === customer.id ? current : normalizeCustomer(cached));
      }
    }
    finally { setLoading(false); }
  };

  const normalizeIdentifiers = async () => {
    if (!window.confirm("Replace malformed PRIME Member IDs and order numbers in the Serverless test records? Customer, referral, order, and checkout references will be updated.")) return;
    setRepairing(true); setError("");
    try {
      const result = await callServerless<{ changedMemberIds: number; changedOrderNumbers: number }>("manageCustomers", { action: "normalizeTestIdentifiers" }, 60_000);
      await loadCustomers();
      window.alert(`Updated ${result.changedMemberIds} member ID(s) and ${result.changedOrderNumbers} order number(s).`);
    } catch (err: any) { setError(err?.message || "Could not normalize the test identifiers."); }
    finally { setRepairing(false); }
  };

  const reverseCredit = async (transaction: any) => {
    const amount = Math.abs(Number(transaction.amount || 0));
    if (!reversalDraft?.reason.trim() || amount<=0) {setError("Enter a reason for reversing this credit.");return;}
    setAdjustingCredit(transaction.id); setError("");
    try {
      await callServerless("manageCustomers", {action:"reverseIssuedCredit",id:selected.id,transactionId:transaction.id,reason:reversalDraft.reason.trim()},30_000);
      setReversalDraft(null);
      await openCustomer({ id: selected.id });
    } catch (err: any) { setError(err?.message || "Could not reverse this Store Credit entry."); }
    finally { setAdjustingCredit(null); }
  };

  useEffect(() => {
    let current = true;
    getTelegramServerlessSession().then(session => {
      if (!current) return;
      if (!session?.authenticated || !session?.isAdmin) { setError(session?.error || "Verified Telegram admin access is required."); return; }
      setAuthorized(true);
    }).catch((err: any) => { if (current) setError(err?.message || "Open PRIME from Telegram to manage customers."); })
      .finally(() => { if (current) setAuthLoading(false); });
    return () => { current = false; };
  }, []);
  useEffect(() => { if (authorized) void loadCustomers(); }, [authorized, loadCustomers]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter(row => `${row.tgName || ""} ${row.tgUsername || ""} ${row.phoneNumber || ""} ${row.primeMemberId || ""} ${row.tgUserId || ""}`.toLowerCase().includes(needle));
  }, [customers, search]);

  const deviceGroups = useMemo(() => {
    const groups = new Map<string, { key: string; sessions: any[] }>();
    (Array.isArray(selected?.fingerprints) ? selected.fingerprints : []).forEach((fingerprint: any, index: number) => {
      const legacyId = String(fingerprint.deviceId || "");
      const stableId = fingerprint.installationId || (/^DEV_[A-Za-z0-9_-]{10,}$/i.test(legacyId) ? legacyId : "");
      const key = stableId ? `device:${stableId}` : `session:${fingerprint.sessionToken || index}`;
      const group = groups.get(key) || { key, sessions: [] };
      group.sessions.push(fingerprint);
      groups.set(key, group);
    });
    return [...groups.values()].map(group => {
      const sessions = [...group.sessions].sort((a, b) =>
        (Date.parse(b.lastSeen || "") || 0) - (Date.parse(a.lastSeen || "") || 0));
      return {
        key: group.key,
        sessions,
        latest: sessions[0],
        firstSeen: dateRangeValue(sessions.map(item => item.firstSeen), "first"),
        lastSeen: dateRangeValue(sessions.map(item => item.lastSeen), "last"),
      };
    });
  }, [selected]);

  return <main className="serverless-admin-panel customer-profiles manager-workspace" aria-label="Telegram Serverless customer management">
    <header className="manager-workspace__header">
      <button type="button" onClick={selected ? () => setSelected(null) : onBack} className="manager-workspace__icon-button" aria-label={selected ? "Back to customers" : "Back to Admin modules"}><ArrowLeft aria-hidden="true"/></button>
      <div className="manager-workspace__heading"><h1>{selected ? "Customer Profile" : "Customers"}</h1><p>{selected ? "Account details and activity" : "Accounts, balances and activity"}</p></div>
      <button type="button" onClick={() => selected ? void openCustomer(selected) : void loadCustomers()} disabled={!authorized || loading || repairing} className="manager-workspace__icon-button" aria-label={selected ? "Refresh customer profile" : "Refresh customers"}><RefreshCw aria-hidden="true" className={loading ? "animate-spin" : ""}/></button>
    </header>
    {error && <div role="alert" className="my-2 border border-red-200 bg-red-50 p-2 text-xs text-red-800">{error}</div>}
    {(authLoading || loading) && <div className="my-2 flex justify-center border bg-white p-5"><Loader2 className="h-5 w-5 animate-spin"/></div>}
    {authorized && !selected && <>
      <label className="serverless-search my-2"><Search aria-hidden="true" className="h-4 w-4"/><input aria-label="Search customers" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search customers, phone, or PRIME ID"/>{search && <button type="button" onClick={() => setSearch("")} aria-label="Clear customer search" className="serverless-search__clear">×</button>}</label>
      <div className="customer-workspace__list-heading"><h2>{search ? "Search Results" : "Customer Directory"}</h2><p className="customer-profiles__count" aria-live="polite">{visible.length} {visible.length === 1 ? "account" : "accounts"}</p></div>
      <div className="serverless-record-list customer-workspace__records">
        {visible.map(customer => <button type="button" key={customer.id} className="serverless-record customer-workspace__row text-left" disabled={loading} onClick={() => void openCustomer(customer)}>
          <span className="serverless-record__summary"><span className="customer-workspace__avatar"><UserRound aria-hidden="true"/></span><span className="serverless-record__copy"><strong>{customer.tgName || "Telegram customer"}</strong><small>{customer.tgUsername ? `@${customer.tgUsername} · ` : ""}{customer.primeMemberId || "Visitor"}</small><small className="customer-workspace__activity">{customer.totalOrders || 0} orders <span aria-hidden="true">·</span> {formatPHP(Number(customer.lifetimeSpent || 0))}</small></span><ChevronDown aria-hidden="true" className="customer-workspace__chevron"/></span>
        </button>)}
        {!loading && visible.length === 0 && <div className="border border-dashed bg-white p-6 text-center text-xs text-slate-500">{customers.length ? "No customers match this search." : "No Serverless customers yet."}</div>}
      </div>
      <details className="serverless-disclosure mt-3"><summary>Maintenance</summary><div className="serverless-disclosure__body"><button type="button" onClick={() => void normalizeIdentifiers()} disabled={loading || repairing} className="serverless-action"><Wrench className="h-4 w-4"/>{repairing ? "Repairing…" : "Normalize test identifiers"}</button></div></details>
    </>}
    {authorized && selected && <div className="admin-customer-account">
      <AccountModal key={selected.id} isOpen embedded staffCustomerId={selected.id} refreshToken={accountRefresh} onClose={() => setSelected(null)} staffPanels={{
        overview: <div className="customer-profiles__review-status"><span>Staff account status</span><strong className={selected.isBanned ? "text-rose-700" : "text-emerald-700"}>{selected.isBanned ? "Banned" : "Active"}</strong></div>,
        security: <section className="customer-profiles__security" aria-label="Customer devices and flags">
          <DeviceSecurityDossier key={selected.id} customerId={selected.id} embedded />
      <details className="serverless-disclosure"><summary>Earlier Device Captures ({deviceGroups.length} {deviceGroups.length === 1 ? "Device" : "Devices"} · {selected.fingerprints?.length || 0} Captures)</summary><div className="serverless-disclosure__body serverless-record-list">
        {deviceGroups.map(group => <article key={group.key} className="serverless-device-card">
          <div className="serverless-device-card__header"><div><b>{group.latest.platform || "Device"}</b><small>Telegram Mini App session</small></div><span>{group.sessions.length} {group.sessions.length === 1 ? "capture" : "captures"}</span></div>
          <div className="serverless-device-card__dates"><p><small>First seen</small><b>{compactDate(group.firstSeen)}</b></p><p><small>Last seen</small><b>{compactDate(group.lastSeen)}</b></p></div>
          <details className="serverless-device-card__technical"><summary>Device identifiers &amp; browser details</summary><div>
            <p className="break-all"><b>Device ID</b><br/>{group.latest.deviceId || "—"}</p>
            <p className="break-all"><b>Legacy Browser Signal</b><br/>{group.latest.hardwareId || "—"}</p>
            <p className="break-all"><b>Device Fingerprint</b><br/>{group.latest.deviceFingerprintId || "—"}</p>
            <p className="break-all"><b>Browser User Agent</b><br/>{group.latest.userAgent || "—"}</p>
          </div></details>
          <details className="serverless-device-card__technical"><summary>Capture timeline ({group.sessions.length})</summary><div className="serverless-record-list">{group.sessions.map((capture: any, index: number) => <article key={capture.sessionToken || index} className="serverless-record p-2">
            <p><b>{compactDate(capture.lastSeen || capture.firstSeen)}</b></p><p>{capture.platform || "Platform unavailable"}</p><p className="break-all">Installation: {capture.installationId || "Not recorded"}</p><p className="break-all">Fingerprint: {capture.deviceFingerprintId || "Not recorded"}</p><p className="break-words">{capture.userAgent || "Browser details unavailable"}</p>
          </article>)}</div></details>
        </article>)}
        {!selected.fingerprints?.length && <p className="text-xs text-slate-500">No saved fingerprint history.</p>}
      </div></details>
      <details className="serverless-disclosure"><summary>Earlier Shared Installation Matches ({selected.sharedAccounts?.length || 0})</summary><div className="serverless-disclosure__body serverless-record-list">
        <p className="text-xs">Shared installation identifiers are review signals, not proof of the same person. Hardware and browser fingerprints alone do not link customers.</p>
        {(selected.sharedAccounts || []).map((account: any) => <article key={account.id} className="serverless-record p-2 text-xs"><b>{account.tgName || "Telegram customer"}{account.tgUsername ? ` · @${account.tgUsername}` : ""}</b><p>{account.primeMemberId || account.id} · {account.matchCount} identifier matches ({(account.matchTypes || []).join(", ")})</p></article>)}
        {!selected.sharedAccounts?.length && <p className="text-xs text-slate-500">No matching device identifiers found in Serverless session history. Fingerprint matches are review signals, not verified identity.</p>}
      </div></details>
        </section>,
        tools: <section className="serverless-record-list" aria-label="Customer staff tools">
      <CustomerCompensation key={selected.id} customerId={selected.id} onApplied={(result) => {
        setSelected((current: any) => current?.id === selected.id ? {
          ...current, storeCredits: result.balance,
          storeCreditTransactions: [{ id: result.transactionId, type: "store_credit_compensation", amount: result.amount,
            description: result.description, createdAt: new Date().toISOString() },
            ...(current.storeCreditTransactions || []).filter((tx: any) => tx.id !== result.transactionId)],
        } : current);
        setAccountRefresh(value => value + 1);
        setCustomers(rows => rows.map(row => row.id === selected.id ? { ...row, storeCredits: result.balance } : row));
      }} />
      <details className="serverless-disclosure"><summary>Account changes ({selected.accountHistory?.length || 0})</summary><div className="serverless-disclosure__body serverless-record-list">
        {(selected.accountHistory || []).map((item: any) => <article key={item.id} className="serverless-record p-2">
          <div className="flex items-center justify-between gap-2"><strong className="text-xs">{accountChangeLabel(item)}</strong><time className="text-[10px] text-slate-500">{compactDate(item.createdAt)}</time></div>
          {item.fieldName !== "account" && <p className="mt-1 text-[11px] text-slate-600">{accountChangeValue(item)}</p>}
        </article>)}
        {!selected.accountHistory?.length && <p className="text-xs text-slate-500">No recorded account changes yet.</p>}
        <p className="px-1 text-[10px] text-slate-500">Append-only verified Telegram profile history. Values are intentionally minimized to keep this record readable.</p>
      </div></details>
      <details className="serverless-disclosure"><summary>Store Credit audit ({selected.storeCreditTransactions?.length || 0})</summary><div className="serverless-disclosure__body serverless-record-list">
        {(selected.storeCreditTransactions || []).map((transaction: any) => {
          const amount = Number(transaction.amount || 0);
          const typeLabel = transaction.type === "store_credit_compensation" ? "Compensation credit" : transaction.type === "store_credit_received" ? "Credit added"
            : transaction.type === "store_credit_reversal" ? "Credit reversed" : transaction.type === "store_credit_usage" ? "Credit used"
              : transaction.type === "store_credit_refund" ? "Credit returned" : transaction.type;
          const order = (selected.orders || []).find((item: any) => item.id === transaction.orderId);
          return <article key={transaction.id} className="serverless-record p-2">
            <div className="flex items-center justify-between gap-2"><strong className="text-xs">{typeLabel}</strong><strong className={`text-xs ${amount < 0 ? "text-rose-700" : "text-emerald-700"}`}>{amount > 0 ? "+" : ""}{formatPHP(amount)}</strong></div>
            <p className="mt-1 text-[10px] text-slate-500">{date(transaction.createdAt)}{order ? ` · Order #${order.orderNumber || order.id}` : ""}</p>
            {transaction.description && <p className="mt-1 break-words text-[11px]">{transaction.description}</p>}
            {amount>0 && ["store_credit_compensation","store_credit_received","store_credit_refund"].includes(transaction.type) && (transaction.reversed ? <p className="text-xs text-slate-500">Reversed</p> : reversalDraft?.id===transaction.id ? <div className="mt-2 grid gap-2"><label className="serverless-field">Reversal Reason<textarea aria-label="Credit Reversal Reason" maxLength={500} value={reversalDraft?.reason || ""} disabled={Boolean(adjustingCredit)} onChange={e=>setReversalDraft({id:transaction.id,reason:e.target.value})}/></label><p className="text-xs text-slate-500">Remove {formatPHP(amount)} from the available balance. The original entry remains in the audit trail.</p><div className="grid grid-cols-2 gap-2"><button type="button" disabled={Boolean(adjustingCredit)} className="serverless-action" onClick={()=>setReversalDraft(null)}>Cancel</button><button type="button" disabled={Boolean(adjustingCredit)||!reversalDraft?.reason.trim()} className="serverless-action serverless-action--danger" onClick={()=>void reverseCredit(transaction)}>{adjustingCredit===transaction.id?"Reversing…":"Confirm Reversal"}</button></div></div> : <button type="button" disabled={Boolean(adjustingCredit)} className="serverless-action serverless-action--danger mt-2" onClick={()=>setReversalDraft({id:transaction.id,reason:""})}>Reverse Credit</button>)}
          </article>;
        })}
        {!selected.storeCreditTransactions?.length && <p className="text-xs text-slate-500">No Store Credit transactions were found in the available ledger history.</p>}
        <p className="px-1 text-[10px] text-slate-500">Up to 200 recent entries. Reversals require a reason and sufficient available balance. Original entries are retained.</p>
      </div></details>
      <details className="serverless-disclosure"><summary>Full staff order register ({selected.orders?.length || 0})</summary><div className="serverless-disclosure__body serverless-record-list">
        {(selected.orders || []).map((order: any) => <article key={order.id} className="serverless-record p-2"><strong className="text-xs">#{order.orderNumber || order.id} · {order.status}</strong><p className="text-[10px] text-slate-500">{date(order.createdAt)} · {order.paymentStatus} · {formatPHP(Number(order.totalAmount || 0))}</p></article>)}
        {!selected.orders?.length && <p className="text-xs text-slate-500">No linked orders.</p>}
      </div></details>
        </section>,
      }} />
    </div>}
  </main>;
}
