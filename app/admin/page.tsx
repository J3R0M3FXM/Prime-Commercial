"use client";
import ExpensesPanel from '@/app/components/admin/expenses-panel';
import StoreStatusControl from '@/app/components/admin/store-status-control';
import NativeRuntimeGate from '@/app/components/admin/native-runtime-gate';

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { matchesAdminOrderFilter } from "@/lib/admin-order-filters";
import { FolderOpen, Boxes, ChevronRight, CreditCard, Film, Layers, Package, Receipt, Send, ShoppingBag, Sliders, Tag, Truck, User, Users, ClipboardList, Search } from "lucide-react";
import AssetLibraryPanel from "@/app/components/admin/asset-library-panel";
import TelegramServerlessCatalogPanel from "@/app/components/admin/telegram-serverless-catalog-panel";
import TelegramServerlessCustomersPanel from "@/app/components/admin/telegram-serverless-customers-panel";
import TelegramServerlessLogisticsPanel from "@/app/components/admin/telegram-serverless-logistics-panel";
import TelegramServerlessMediaPanel from "@/app/components/admin/telegram-serverless-media-panel";
import TelegramServerlessOrdersPanel from "@/app/components/admin/telegram-serverless-orders-panel";
import TelegramServerlessPaymentsPanel from "@/app/components/admin/telegram-serverless-payments-panel";
import TelegramServerlessPosPanel from "@/app/components/admin/telegram-serverless-pos-panel";
import TelegramServerlessRulesPanel from "@/app/components/admin/telegram-serverless-rules-panel";
import TelegramServerlessSystemPanel from "@/app/components/admin/telegram-serverless-system-panel";
import TelegramServerlessVisitorsPanel from "@/app/components/admin/telegram-serverless-visitors-panel";
import TelegramSecretaryConfigurator from "@/app/components/admin/telegram-secretary-configurator";
import SplashScreen from "@/app/components/splash-screen";
import SessionConnectionError from "@/app/components/session-connection-error";
import { isSessionConnectionError } from "@/lib/session-connection";
import PrimeIdentityHeader from "@/app/components/prime-identity-header";
import PrimeOrderQueue, { type PublicOrderQueue } from "@/app/components/prime-order-queue";
import SupportTickets from '@/app/components/support-tickets';
import { callServerless, getTelegramServerlessSession } from "@/lib/telegram-serverless-client";
import { clearNativeAdminSession, readNativeAdminSession, resumeNativeAdminLogin, startNativeAdminLogin } from "@/lib/secure-admin-auth";
import { Capacitor } from "@capacitor/core";
import { initializeAdminPushNotifications } from "@/lib/admin-push-notifications";

type ModuleId = "expenses" | "assets" | "orders" | "pos" | "customers" | "visitors" | "inventory" | "products" | "warehouse" | "couriers" | "payments" | "charges" | "promos" | "media" | "broadcast" | "system" | "support";
type Screen = { module: ModuleId; orderId?: string; filter?: string } | null;
const modules: Array<{ id: ModuleId; name: string; icon: any; accent: string; description: string }> = [
  {id:"expenses",name:"Expenses",icon:Receipt,accent:"#bd2435",description:"Income, expenses and cash flow"},
  {id:"assets",name:"Assets",icon:FolderOpen,accent:"#0089b9",description:"Reusable images, videos and files"},
  {id:'support',name:'Support',icon:Users,accent:'#0089b9',description:'Customer Tickets and FAQs'},
  { id: "orders", name: "Orders", icon: ClipboardList, accent: "#ff8500", description: "Payment proofs and order flow" }, { id: "pos", name: "POS", icon: ShoppingBag, accent: "#07964d", description: "Store and delivery sales" }, { id: "customers", name: "Customers", icon: Users, accent: "#3159c9", description: "Accounts, credits and tiers" }, { id: "visitors", name: "Visitors", icon: User, accent: "#d28b08", description: "Enrolled app visitors" }, { id: "inventory", name: "Inventory", icon: Boxes, accent: "#7048df", description: "Stock and reservations" }, { id: "products", name: "Products", icon: Package, accent: "#00868e", description: "Live product catalog" }, { id: "warehouse", name: "Warehouse", icon: Layers, accent: "#ff8500", description: "Warehouse configuration" }, { id: "couriers", name: "Couriers", icon: Truck, accent: "#f14b37", description: "Delivery options and rates" }, { id: "payments", name: "Payments", icon: CreditCard, accent: "#0089b9", description: "Methods and receipts" }, { id: "charges", name: "Charges", icon: Receipt, accent: "#526787", description: "Checkout fee rules" }, { id: "promos", name: "Promos", icon: Tag, accent: "#008db6", description: "Vouchers and rules" }, { id: "media", name: "Media", icon: Film, accent: "#008e48", description: "Customer video gallery" }, { id: "broadcast", name: "Secretary", icon: Send, accent: "#008fd5", description: "Telegram automation" }, { id: "system", name: "System", icon: Sliders, accent: "#0064ff", description: "Diagnostics and settings" },
];

function AdminGate({ onNativeLogin }: { onNativeLogin?: () => void }) { return <main className="admin-shell mx-auto flex min-h-screen max-w-[430px] flex-col bg-slate-50 p-3 text-slate-900"><div className="m-auto w-full border border-slate-200 bg-white p-4 text-center"><PrimeIdentityHeader accessLabel="CORE ADMIN ACCESS" /><h1 className="mt-5 font-heading text-xl font-semibold">Admin authentication required</h1><p className="mt-2 text-sm text-slate-600">Verified Telegram staff access is required. Use the verified Admin login to continue.</p>{onNativeLogin ? <button type="button" className="mt-5 inline-flex min-h-11 w-full items-center justify-center bg-slate-900 px-4 text-sm font-bold text-white" onClick={onNativeLogin}>Sign in as Admin</button> : <a className="mt-5 inline-flex min-h-11 w-full items-center justify-center bg-slate-900 px-4 text-sm font-bold text-white" href="https://t.me/primenetworkphbot?startapp=admin">Open PRIME in Telegram</a>}</div></main>; }

export default function AdminPage() {
  const [runtimeReady,setRuntimeReady] = useState(!Capacitor.isNativePlatform());
  const [authAttempt, setAuthAttempt] = useState(0);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [checking, setChecking] = useState(true); const [bootProgress, setBootProgress] = useState(10); const [authorized, setAuthorized] = useState(false); const [screen, setScreen] = useState<Screen>(() => new URLSearchParams(window.location.search).get('view')==='pos'?{module:'pos'}:null); const [logisticsSection, setLogisticsSection] = useState<"warehouse" | "courier">("warehouse");
  const [moduleSearch, setModuleSearch] = useState("");
  const [publicOrderQueue, setPublicOrderQueue] = useState<PublicOrderQueue | null>(null);
  const [dashboardOrders, setDashboardOrders] = useState<any[] | null>(null);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    document.documentElement.dataset.nativeAdmin = "true";

    return () => { delete document.documentElement.dataset.nativeAdmin; };
  }, []);
  useEffect(() => { if (authorized && runtimeReady && Capacitor.isNativePlatform()) void initializeAdminPushNotifications().catch(() => undefined); }, [authorized,runtimeReady]);
  useEffect(() => { let cancelled = false; void (async () => { setChecking(true); setConnectionFailed(false); setBootProgress(45); try { if (Capacitor.isNativePlatform()) { await resumeNativeAdminLogin("https://auth.codespacelabs.online"); let nativeSession = await readNativeAdminSession(); const verifyNativeSession = async (session: string) => { const response = await fetch("https://auth.codespacelabs.online/session", { headers: { Authorization: `Bearer ${session}` }, cache: "no-store" }); const body = await response.json().catch(() => ({})); return body?.authenticated === true && body.identity?.role === "admin"; }; if (!nativeSession || !(await verifyNativeSession(nativeSession))) { await clearNativeAdminSession(); await startNativeAdminLogin("https://auth.codespacelabs.online"); nativeSession = await readNativeAdminSession(); } if (nativeSession && await verifyNativeSession(nativeSession)) { if (!cancelled) { setBootProgress(78); setAuthorized(true); } return; } } const session = await getTelegramServerlessSession(); if (cancelled) return; if (session?.authenticated && session.isAdmin) { setBootProgress(78); setAuthorized(true); void callServerless("setShopMenuButton").catch(() => undefined); } } catch (error) { if (!cancelled) setConnectionFailed(isSessionConnectionError(error)); } finally { if (!cancelled) { setBootProgress(100); await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); if (!cancelled) setChecking(false); } } })(); return () => { cancelled = true; }; }, [authAttempt]);
  useEffect(() => {
    if (!authorized || !runtimeReady) return;
    let cancelled = false;
    const refreshQueue = async () => {
      try {
        const result = await callServerless<Partial<PublicOrderQueue>>("getPublicOrderQueue", screen?.module === "system" ? { diagnosticCycle: Date.now() } : {}, 10_000);
        if (!cancelled) setPublicOrderQueue({
          ordersInQueue: Math.max(0, Number(result?.ordersInQueue) || 0),
          ordersInProcessing: Math.max(0, Number(result?.ordersInProcessing) || 0),
          averageReadyMinutes: result?.averageReadyMinutes == null ? null : Math.max(0, Number(result.averageReadyMinutes) || 0),
          trafficFlowStatus: String(result?.trafficFlowStatus || "UNKNOWN"),
        });
      } catch { if (!cancelled) setPublicOrderQueue(null); }
    };
    void refreshQueue();
    const timer = window.setInterval(() => void refreshQueue(), screen?.module === "system" ? 15_000 : 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [authorized,runtimeReady,screen]);
  useEffect(() => {
    if (!authorized || !runtimeReady || screen) return;
    let cancelled = false;
    const refreshDashboard = () => Promise.all([
      callServerless<{ orders?: any[] }>("manageOrders", { action: "list" }, 20_000),
      callServerless<any[]>("manageProducts", { action: "list" }, 20_000),
    ]).then(([orderResult, products]) => {
      if (cancelled) return;
      setDashboardOrders(Array.isArray(orderResult?.orders) ? orderResult.orders : []);
      setLowStockCount(Array.isArray(products)
        ? products.filter((product) => product.isActive && Number(product.stock) <= 5).length
        : null);
    }).catch(() => {
      if (!cancelled) { setDashboardOrders(null); setLowStockCount(null); }
    });
    void refreshDashboard();
    const dashboardTimer = window.setInterval(() => void refreshDashboard(), 30_000);
    return () => { cancelled = true; window.clearInterval(dashboardTimer); };
  }, [authorized, runtimeReady, screen]);
  const pathOrder = useMemo(() => { const params = new URLSearchParams(window.location.search); return params.get("view") === "order-detail" ? params.get("order") || undefined : undefined; }, []);
  useEffect(() => { if (authorized && pathOrder) setScreen({ module: "orders", orderId: pathOrder }); }, [authorized, pathOrder]);
  if (checking) return <SplashScreen title="ADMIN ACCESS" subtitle="VERIFYING TELEGRAM ADMIN SESSION..." progress={bootProgress} />; if (!authorized && connectionFailed) return <SessionConnectionError onRetry={() => { setChecking(true); setAuthAttempt(attempt => attempt + 1); }} />; if (!authorized) return <AdminGate onNativeLogin={Capacitor.isNativePlatform() ? () => { void startNativeAdminLogin("https://auth.codespacelabs.online").then(() => setAuthAttempt(attempt => attempt + 1)).catch(() => undefined); } : undefined} />;
  const back = () => setScreen(null); const open = (id: ModuleId) => { if (id === "warehouse" || id === "couriers") setLogisticsSection(id === "warehouse" ? "warehouse" : "courier"); setScreen({ module: id }); };
  const withAdminShell = (content: ReactNode) => <NativeRuntimeGate onReady={setRuntimeReady}><div className="prime-admin-app"><header className="prime-admin-global-header"><PrimeIdentityHeader accessLabel="CORE ADMIN ACCESS" /><PrimeOrderQueue queue={publicOrderQueue} /></header>{content}</div></NativeRuntimeGate>;
  if (screen?.module === "expenses") return withAdminShell(<ExpensesPanel onBack={back} />);
  if (screen?.module === "orders") return withAdminShell(<TelegramServerlessOrdersPanel initialOrderId={screen.orderId || null} initialFilter={screen.filter || "all"} onBack={back} />);
  if (screen?.module === "products") return withAdminShell(<TelegramServerlessCatalogPanel inventoryMode={false} onBack={back} />);
  if (screen?.module === "inventory") return withAdminShell(<TelegramServerlessCatalogPanel inventoryMode onBack={back} />);
  if (screen?.module === "customers") return withAdminShell(<TelegramServerlessCustomersPanel onBack={back} />);
  if (screen?.module === "visitors") return withAdminShell(<TelegramServerlessVisitorsPanel onBack={back} />);
  if (screen?.module === "warehouse" || screen?.module === "couriers") return withAdminShell(<TelegramServerlessLogisticsPanel initialSection={logisticsSection} onBack={back} />);
  if (screen?.module === "payments") return withAdminShell(<TelegramServerlessPaymentsPanel onBack={back} />);
  if (screen?.module === "charges" || screen?.module === "promos") return withAdminShell(<TelegramServerlessRulesPanel mode={screen.module} onBack={back} />);
  if (screen?.module === "assets") return withAdminShell(<AssetLibraryPanel onBack={back} />);
  if (screen?.module === "media") return withAdminShell(<TelegramServerlessMediaPanel onBack={back} />);
  if (screen?.module === "broadcast") return withAdminShell(<TelegramSecretaryConfigurator serverless onBack={back} />);
  if (screen?.module === "system") return withAdminShell(<TelegramServerlessSystemPanel onBack={back} />);
  if (screen?.module === 'support') return withAdminShell(<div className="serverless-admin-panel"><SupportTickets admin onBack={back}/></div>);
  if (screen?.module === "pos") return withAdminShell(<TelegramServerlessPosPanel onBack={back} />);

  const activeOrders = (dashboardOrders || []).filter((order) => !["completed", "cancelled", "expired"].includes(String(order.status || "").toLowerCase()));
  const paymentReviewCount = (dashboardOrders || []).filter((order) => matchesAdminOrderFilter(order, "payment-review")).length;
  const readyCount = (dashboardOrders || []).filter((order) => matchesAdminOrderFilter(order, "ready-dispatch")).length;
  const moduleGroups: Array<{ title: string; ids: ModuleId[] }> = [
    { title: "Commerce", ids: ["orders", "pos", "products", "inventory"] },
    { title: "Fulfillment", ids: ["warehouse", "couriers"] },
    { title: "Customers & Content", ids: ["customers", "visitors", "assets", "media", "broadcast", "support"] },
    { title: "Rules & System", ids: ["expenses", "payments", "charges", "promos", "system"] },
  ];
  const searchTerms: Record<ModuleId, string> = {
    orders: "receipt payment review dispatch refunds tracking", pos: "sale ticket invoice customer delivery billing",
    products: "catalog variant photo", inventory: "stock reservations", warehouse: "address map dispatch",
    couriers: "delivery pricing distance rate bands", customers: "account points credit tiers device fingerprints",
    visitors: "enrollment identity device", payments: "methods bank wallet qr payment links sms bridge",
    expenses: "expense income cash flow receipt categories ledger export", charges: "fees schedule", promos: "voucher discounts eligibility rewards", assets: "upload image video files",
    media: "gallery categories takedown", broadcast: "secretary flows menus simulator broadcast stories schedule",
    support: "tickets faq replies attachments", system: "diagnostics api tomtom ocr iplocate",
  };
  const query = moduleSearch.trim().toLowerCase();
  const visibleGroups = moduleGroups.map(group => ({ ...group, ids: group.ids.filter(id => {
    const item = modules.find(item => item.id === id)!;
    return `${item.name} ${item.description} ${group.title} ${searchTerms[id]}`.toLowerCase().includes(query);
  }) })).filter(group => group.ids.length);
  const matchCount = visibleGroups.reduce((total, group) => total + group.ids.length, 0);
  const dashboard = (
    <main className="admin-shell admin-reference-home mx-auto flex min-h-screen w-full max-w-[430px] flex-col bg-slate-50 text-slate-900">
      <section className="admin-content admin-command-home flex-1">
        <div className="admin-module-launcher__heading">
          <div><div className="admin-eyebrow">Command Center</div><h1>Admin Operations</h1><p>Manage your store in one workspace.</p></div>
          <span className="admin-module-launcher__count">Live</span>
          <StoreStatusControl />
        </div>
        <div className="prime-admin-kpis" aria-label="Live operations">
          <button type="button" onClick={() => setScreen({ module: "orders", filter: "payment-review" })}><span className="prime-admin-kpi-icon"><ClipboardList aria-hidden="true"/></span><span className="prime-admin-kpi-label">Payment Review</span><strong>{dashboardOrders === null ? "—" : paymentReviewCount}</strong><small>Open orders · server data</small></button>
          <button type="button" onClick={() => setScreen({ module: "orders", filter: "ready-dispatch" })}><span className="prime-admin-kpi-icon"><Truck aria-hidden="true"/></span><span className="prime-admin-kpi-label">Ready to Dispatch</span><strong>{dashboardOrders === null ? "—" : readyCount}</strong><small>Open orders · server data</small></button>
          <button type="button" onClick={() => open("inventory")}><span className="prime-admin-kpi-icon"><Package aria-hidden="true"/></span><span className="prime-admin-kpi-label">Low stock ≤5</span><strong>{lowStockCount ?? "—"}</strong><small>Active products · server data</small></button>
        </div>
        <label className="serverless-search admin-module-search">
          <Search aria-hidden="true" className="h-4 w-4" />
          <input type="search" aria-label="Find Admin module" placeholder="Find a module or tool…" value={moduleSearch} onChange={event => setModuleSearch(event.target.value)} />
        </label>
        {query && <p className="admin-module-search-status text-xs text-slate-500" role="status">{matchCount} {matchCount === 1 ? "workspace" : "workspaces"} found</p>}
        {visibleGroups.map(group => (
          <section className="prime-admin-tool-group" key={group.title} aria-label={group.title}>
            <h2>{group.title}</h2>
            <div className="prime-admin-tool-list">
              {group.ids.map(id => {
                const item = modules.find(item => item.id === id)!;
                const Icon = item.icon;
                return <button key={id} type="button" onClick={() => open(id)}><span className="prime-admin-tool-icon" style={{ color: item.accent }}><Icon aria-hidden="true" strokeWidth={2.2}/></span><span><strong>{item.name}</strong><small>{item.description}</small></span><ChevronRight aria-hidden="true" /></button>;
              })}
            </div>
          </section>
        ))}
        {!matchCount && <div className="serverless-empty" role="status"><p>No matching workspace.</p><button type="button" className="serverless-action mt-2" onClick={() => setModuleSearch("")}>Clear search</button></div>}
      </section>
    </main>
  );
  return withAdminShell(dashboard);
}
