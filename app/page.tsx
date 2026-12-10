"use client";

import { storeStatusLabel, useStoreStatus } from '@/lib/store-status';
import { adminDestination } from '@/lib/admin-destination';
import { prefersPosLaunch } from '@/lib/pos-launch-preference';

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductModal from "./components/product-modal";
import TelegramMediaImage from "./components/telegram-media-image";
import CartDrawer from "./components/cart-drawer";
import OrderHistoryModal from "./components/order-history-modal";
import AccountModal from "./components/account-modal";
import { orderNotificationDestination } from '@/lib/order-notification-navigation';
import { useCart } from "./components/cart-context";
import PrimeIdentityHeader from "./components/prime-identity-header";
import SupportTickets from "./components/support-tickets";
import PrimeOrderQueue, { type PublicOrderQueue } from "./components/prime-order-queue";
import PrimePageHeading from "./components/prime-page-heading";
import SplashScreen from "./components/splash-screen";
import SessionConnectionError from "./components/session-connection-error";
import { isSessionConnectionError } from "@/lib/session-connection";
import VideoGalleryModal from "./components/video-gallery-modal";
import { ShoppingBag, Search, Filter, AlertCircle, Loader2, ShoppingCart, Plus, Minus, Receipt, Home, User, Store, Film, Headphones, Info } from "lucide-react";
import { formatPHP } from "@/lib/currency";
import { callServerless, getServerlessCatalog, getTelegramServerlessSession } from "@/lib/telegram-serverless-client";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { readCheckoutDraft } from "@/lib/checkout-draft";


const VISUAL_PREVIEW_PRODUCT = {
  id: "visual-preview-product",
  name: "PRIME Signature Blend",
  category: "Coffee",
  description: "Visual-preview product used only to inspect the product page and option selector.",
  imageUrl: "/preview-variant-250g.svg",
  stock: 12,
  price: 185,
  variants: [
    { id: "small", name: "250g", price: 185, stock: 12, imageUrl: "/preview-variant-250g.svg", tag: "NEW" },
    { id: "large", name: "500g", price: 320, stock: 8, imageUrl: "/preview-variant-500g.svg", tag: "NONE" },
  ],
};

export default function Shopfront() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [authAttempt, setAuthAttempt] = useState(0);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [bootProgress, setBootProgress] = useState(5);
  const [routingToAdmin, setRoutingToAdmin] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isCartOpen, setIsCartOpen] = useState(false);
  const store = useStoreStatus();
  const [isCheckoutActive, setIsCheckoutActive] = useState(false);
  const [isOrderHistoryOpen, setIsOrderHistoryOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [initialOrderIdFromLink, setInitialOrderIdFromLink] = useState<string | null>(null);
  const [initialFocusReceipt, setInitialFocusReceipt] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<'overview' | 'points'>('overview');
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window === "undefined" || import.meta.env?.VITE_UI_PREVIEW !== "1") return "shop";
    const params = new URLSearchParams(window.location.search);
    if (params.has("account-preview")) return "account";
    if (params.has("support-preview")) return "support";
    return "shop";
  });
  const [publicOrderQueue, setPublicOrderQueue] = useState<PublicOrderQueue | null>(null);
  const queueRequestInFlight = useRef(false);

  const { cart, cartCount, addToCart, updateQuantity, restoreCart } = useCart();

  useEffect(() => {
    if (!authorized) return;
    document.getElementById("mobile-portrait-viewport")?.scrollTo({ top: 0, behavior: "auto" });
  }, [activeTab, authorized]);

  const loadCatalog = useCallback(async () => {
    if (import.meta.env.VITE_UI_PREVIEW === "1") {
      setProducts([VISUAL_PREVIEW_PRODUCT]);
      setCatalogError("");
      setCatalogLoading(false);
      return;
    }
    setCatalogLoading(true);
    try {
      const latest = await getServerlessCatalog({ resolveMedia: false });
      setProducts(latest);
      setCatalogError("");
      setSelectedProduct((selected: any) => selected
        ? latest.find(product => String(product.id) === String(selected.id)) || null
        : null);
    } catch (error) {
      if (import.meta.env.VITE_UI_PREVIEW === "1") {
        setProducts([VISUAL_PREVIEW_PRODUCT]);
        setSelectedProduct(null);
        setCatalogError("");
        return;
      }
      setCatalogError(error instanceof Error ? error.message : "Could not load the product catalog.");
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const loadPublicOrderQueue = useCallback(async () => {
    if (queueRequestInFlight.current) return;
    queueRequestInFlight.current = true;
    try {
      const result = await callServerless<Partial<PublicOrderQueue>>("getPublicOrderQueue", {}, 10_000);
      setPublicOrderQueue({
        ordersInQueue: Math.max(0, Number(result?.ordersInQueue) || 0),
        ordersInProcessing: Math.max(0, Number(result?.ordersInProcessing) || 0),
        averageReadyMinutes: result?.averageReadyMinutes == null
          ? null
          : Math.max(0, Number(result.averageReadyMinutes) || 0),
        trafficFlowStatus: String(result?.trafficFlowStatus || "Updating").slice(0, 32),
      });
    } catch {
      setPublicOrderQueue(null);
    } finally {
      queueRequestInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!authorized) return;
    if (import.meta.env.VITE_UI_PREVIEW === "1") {
      setPublicOrderQueue({ ordersInQueue: 3, ordersInProcessing: 2, averageReadyMinutes: 12, trafficFlowStatus: "MODERATE" });
      return;
    }
    void loadPublicOrderQueue();
    const interval = window.setInterval(() => { void loadPublicOrderQueue(); }, 15_000);
    return () => window.clearInterval(interval);
  }, [authorized, loadPublicOrderQueue]);

  // Refresh the Serverless catalog periodically.
  useEffect(() => {
    if (!authorized) return;
    if (import.meta.env.VITE_UI_PREVIEW === "1") return;
    let cancelled = false;
    const refreshCatalog = () => {
      if (!cancelled) void loadCatalog();
    };
    const interval = window.setInterval(refreshCatalog, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [authorized, loadCatalog]);

  useEffect(() => {
    async function checkAuth() {
      setChecking(true);
      setConnectionFailed(false);
      setErrorMsg("");
      const previewMode = import.meta.env.VITE_UI_PREVIEW === "1";
      if (previewMode) {
        setBootProgress(100);
        setAuthorized(true);
        setChecking(false);
        setProducts([VISUAL_PREVIEW_PRODUCT]);
        setSelectedProduct(null);
        return;
      }
      try {
        let initDataRaw = "";

        // Wait for the next tick to ensure Telegram has injected the data
        await new Promise(resolve => setTimeout(resolve, 100));
        setBootProgress(18);

        // PRIME Shopfront is Telegram-only. Do not accept copied/pasted initData
        // from URL hashes or query strings: a native browser must not authenticate
        // as a shop session. The Telegram WebApp object is the required entry point.
        if (typeof window === 'undefined') {
          throw new Error("Telegram WebApp is required. Open PRIME from Telegram.");
        }

        const telegramWebApp = (window as any).Telegram?.WebApp;
        if (!telegramWebApp) {
          throw new Error("Telegram WebApp is required. Open PRIME from Telegram.");
        }

        try {
          telegramWebApp.ready?.();
          telegramWebApp.expand?.();
        } catch {}

        // Wait briefly for Telegram's WebApp bridge to populate initData.
        for (let attempt = 0; attempt < 20 && !telegramWebApp.initData; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }

        initDataRaw = typeof telegramWebApp.initData === "string"
          ? telegramWebApp.initData.trim()
          : "";

        if (!initDataRaw) {
          throw new Error("Valid Telegram WebApp session is required. Open PRIME from Telegram.");
        }
        setBootProgress(36);

        // Open the customer media library for Telegram media deep links.
        if (telegramWebApp.initDataUnsafe?.start_param === "media") {
          setActiveTab("media");
        }

        setBootProgress(52);
        const authData = await getTelegramServerlessSession();

        if (authData?.authenticated) {
          const launchParam = String(telegramWebApp?.initDataUnsafe?.start_param || '').trim().toLowerCase();
          const forceShopfront = launchParam === 'shop' || launchParam === 'shopfront';
          setIsAdmin(Boolean(authData.isAdmin));

          // If connection is from authorized Telegram Admin
          if (authData.isAdmin && !forceShopfront) {
            setBootProgress(100);
            setRoutingToAdmin(true);
            if (typeof window !== 'undefined') {
              const hash = window.location.hash;
              const adminTarget = adminDestination(launchParam,prefersPosLaunch(String(authData.tgUserId||authData.user?.id||'')));
              router.replace(`${adminTarget}${hash ? hash : ''}`);
            }
            return;
          }

          if (typeof window !== 'undefined') {
            const customerId = authData.tgUserId || authData.user?.id || "";
            const customerName = authData.tgName || authData.user?.name || "";
            const customerUsername = authData.tgUsername || authData.user?.username || "";
            const memberId = authData.primeMemberId || authData.user?.primeMemberId || "";

            const params = new URLSearchParams(window.location.search);
            const queryOrderId = params.get("openOrder");
            const telegramStartParam =
              launchParam ||
              params.get("tgWebAppStartParam") ||
              "";

            const destination = queryOrderId ? { tab: 'orders' as const, orderId: queryOrderId, receipt: false } : orderNotificationDestination(String(telegramStartParam));
            const openOrderId = destination?.orderId || '';

            if (openOrderId) {
              setInitialOrderIdFromLink(openOrderId);
              setActiveTab("orders");
              setInitialFocusReceipt(Boolean(destination?.receipt));
            }
            if (destination?.tab === 'account') { setAccountInitialTab('points'); setActiveTab('account'); }
            if (destination?.tab === 'media') setActiveTab('media');

            sessionStorage.setItem("prime_customer_id", customerId);
            sessionStorage.setItem("prime_customer_name", customerName);
            sessionStorage.setItem("prime_customer_username", customerUsername);
            sessionStorage.setItem("prime_member_id", memberId);

            localStorage.setItem("prime_customer_id", customerId);
            localStorage.setItem("prime_customer_name", customerName);
            localStorage.setItem("prime_customer_username", customerUsername);
            localStorage.setItem("prime_member_id", memberId);
            if (!destination && readCheckoutDraft(String(customerId))) {
              setActiveTab("cart");
              setIsCartOpen(true);
            }
          }

          setBootProgress(72);
          setAuthorized(true);
          void loadCatalog();
          setBootProgress(100);
        } else {
          throw new Error(authData?.error || 'Telegram session could not be verified.');
        }
      } catch (e: any) {
        console.error("Auth check failed", e);
        setErrorMsg(e.message || String(e));
        setConnectionFailed(isSessionConnectionError(e));
      } finally {
        setBootProgress(100);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        setChecking(false);
      }
    }

    checkAuth();
  }, [loadCatalog, router, authAttempt]);

  const safeProducts = Array.isArray(products) ? products : [];
  const categories = ["All", ...Array.from(new Set(safeProducts.map(p => p?.category || "General")))];

  const filteredProducts = safeProducts.filter(p =>
    p && (selectedCategory === "All" || (p?.category || "General") === selectedCategory) &&
    ((p?.name || "").toLowerCase().includes(searchTerm.toLowerCase()))
  );

  if (routingToAdmin) {
    return <SplashScreen title="ADMIN CREDENTIALS VERIFIED" subtitle="ROUTING TO SECURE ADMIN CONSOLE..." progress={100} />;
  }

  if (checking) return <SplashScreen title="CONNECTING TO PRIME PRIVATE SERVERS" subtitle="Please wait while we are initializing your secure session..." progress={bootProgress} />;

  if (!authorized && connectionFailed) return <SessionConnectionError onRetry={() => { setChecking(true); setAuthAttempt(attempt => attempt + 1); }} />;

  if (!authorized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-6 text-center">
        <AlertCircle className="w-16 h-16 text-red-500 mb-6" />
        <h1 className="text-2xl font-heading font-bold text-gray-900 mb-2 uppercase tracking-wide">Access Denied</h1>
        <p className="text-gray-600 mb-2 max-w-sm">This shopfront is exclusively secured for use within the Telegram environment.</p>
        {errorMsg && <p role="alert" className="mb-6 max-w-sm text-xs leading-relaxed text-red-700">{errorMsg}</p>}
        <button
          type="button"
          onClick={() => {
            const url = "https://t.me/primenetworkphbot?startapp=shop";
            if (Capacitor.isNativePlatform()) void Browser.open({ url });
            else window.open(url, "_blank", "noopener,noreferrer");
          }}
          className="w-full max-w-sm rounded-lg bg-slate-900 px-4 py-3 text-xs font-heading font-bold uppercase tracking-wider text-white shadow-sm"
        >
          OPEN PRIME IN TELEGRAM
        </button>
      </div>
    );
  }

  return (
    <div className="prime-shopfront-shell min-h-screen bg-gray-50 flex flex-col relative pb-20">
      <div className="prime-shopfront-fixed-top">
      {isAdmin && (
        <div className="bg-slate-900 text-white px-4 py-2 flex items-center justify-between text-[11px] font-mono shrink-0">
          <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            Admin mode active
          </span>
          <button
            onClick={() => {
              router.push("/admin");
            }}
            className="bg-white hover:bg-slate-100 text-black px-2 py-1 rounded font-bold uppercase text-[9px] tracking-wider transition-all cursor-pointer font-sans"
          >
            Back to Admin Panel
          </button>
        </div>
      )}

      {/* Fixed global header and queue monitor */}
      <header className="prime-shopfront-global-header bg-white border-b border-gray-100 shadow-[0_3px_5px_rgba(15,23,42,0.2)]">
        <PrimeIdentityHeader storeStatus={<p className="prime-store-status font-mono" role="status" style={{ color: store.status ? store.status.acceptingOrders ? "var(--prime-success, #15803d)" : "var(--prime-danger, #dc2626)" : "var(--prime-muted, #64748b)" }}>{store.status ? storeStatusLabel(store.status.acceptingOrders) : store.error ? "STORE STATUS UNAVAILABLE" : "CHECKING STORE STATUS…"}</p>}>
          {isAdmin && (
            <button
              onClick={() => router.push("/admin")}
              className="bg-slate-900 hover:bg-black text-white px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase tracking-wider transition-all cursor-pointer"
            >Admin Panel</button>
          )}
        </PrimeIdentityHeader>
        <div className="w-full h-[1px] bg-gradient-to-r from-transparent via-slate-300 to-transparent" />
        <PrimeOrderQueue queue={publicOrderQueue} />
        <div className="w-full h-[1px] bg-gradient-to-r from-transparent via-slate-300 to-transparent" />
      </header>

      {/* Search & Filter Controls (Below Header, matching the thin footer style/height) */}
      <div className={`prime-shopfront-search ${activeTab !== "shop" ? "hidden" : ""} px-3 py-1.5 bg-gray-50 border-b border-gray-200/80 flex flex-row gap-2 max-w-[430px] mx-auto w-full items-center select-none`}>
        <div className="relative flex-[5] flex items-center">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            placeholder="SEARCH PRODUCTS..."
            className="w-full h-[32px] pl-8 pr-2 py-0 bg-white border border-gray-200 rounded shadow-xs focus:outline-none focus:ring-1 focus:ring-black focus:border-black transition-all font-heading font-normal uppercase text-[12px]"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value.toUpperCase())}
          />
        </div>
        <div className="relative flex-[3] flex items-center">
          <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <select
            className="w-full h-[32px] pl-8 pr-2 py-0 bg-white border border-gray-200 rounded shadow-xs focus:outline-none focus:ring-1 focus:ring-black focus:border-black appearance-none cursor-pointer font-heading font-normal uppercase text-[12px]"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      </div>
      {/* Main Content */}
      <main className={`${activeTab !== "shop" ? "hidden" : ""} flex-1 px-3 sm:px-3.5 pt-[4.8px] pb-[4.8px] sm:pt-[5.6px] sm:pb-[5.6px] w-full`}>

        {/* Product Grid */}
        {catalogLoading && products.length === 0 ? (
          <div role="status" className="py-20 text-center text-slate-500"><Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin" aria-hidden="true" /><p className="font-mono text-sm">Loading products…</p></div>
        ) : catalogError && products.length === 0 ? (
          <div role="alert" className="py-16 px-4 text-center">
            <AlertCircle className="w-12 h-12 mx-auto text-amber-500 mb-4" />
            <h2 className="text-xl font-heading font-bold text-gray-900 mb-2">Could Not Load Products</h2>
            <p className="text-gray-600 mb-4">{catalogError}</p>
            <button type="button" onClick={() => void loadCatalog()} disabled={catalogLoading}
              className="px-4 py-2 border border-gray-300 rounded text-sm font-bold disabled:opacity-50">
              {catalogLoading ? "RETRYING…" : "RETRY"}
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="py-20 text-center">
            <ShoppingBag className="w-16 h-16 mx-auto text-gray-200 mb-4" />
            <h2 className="text-xl font-heading font-bold text-gray-900 mb-2">No Products Available</h2>
            <p className="text-gray-500">Check back later for exclusive drops.</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="py-20 text-center">
            <Search className="w-16 h-16 mx-auto text-gray-200 mb-4" />
            <h2 className="text-xl font-heading font-bold text-gray-900 mb-2">No matches found</h2>
            <p className="text-gray-500">Try adjusting your search or filters.</p>
          </div>
        ) : (
          <div className="prime-product-catalogue grid grid-cols-3 gap-2" aria-label="Product catalogue">
            {filteredProducts.map(p => {
              const variants = p.variants && p.variants.length > 0 ? p.variants : [];
              const isOutOfStock = variants.length > 0
                ? variants.every((v: any) => (v.stock ?? 0) <= 0)
                : (p.stock ?? 0) <= 0;

              // Lowest price logic
              let lowestPrice = Number(p.price) || 0;
              if (variants.length > 0) {
                const prices = variants.map((v: any) => Number(v.price) || 0).filter((pr: number) => pr > 0);
                if (prices.length > 0) {
                  lowestPrice = Math.min(...prices);
                }
              }

              return (
                <div
                  key={p.id}
                  className="prime-shopfront-product-card bg-white border border-gray-200/60 rounded-xl overflow-hidden shadow-sm group flex flex-col cursor-pointer"
                  onClick={() => setSelectedProduct(p)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedProduct(p);
                    }
                  }}
                >
                  <div className="prime-product-card__media relative aspect-[4/3] overflow-hidden bg-gray-50 border-b border-gray-100">
                    <TelegramMediaImage
                      fallbackSrc="/product-image-unavailable.svg"
                      src={p.imageUrl || "/product-image-unavailable.svg"}
                      alt={p.name}
                      className={`w-full h-full object-contain ${isOutOfStock ? 'opacity-50 grayscale' : ''}`}
                    />
                    {p.tag && p.tag !== "NONE" && !isOutOfStock && <span className="absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)] truncate border border-slate-500/40 bg-slate-900/85 px-2 py-1 text-[8px] font-mono font-bold uppercase tracking-wide text-white shadow-sm">{p.tag}</span>}
                    {isOutOfStock && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                        <span className="bg-black/80 backdrop-blur-sm text-white px-2 py-1 font-bold uppercase tracking-widest text-[9px] sm:text-xs rounded-lg">
                          Sold Out
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="prime-product-card__body p-2 flex flex-col flex-1 justify-between gap-1">
                    {/* Category */}
                    {p.category && (
                      <p className="prime-product-card__category text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-widest text-slate-600 truncate leading-none mb-0.5">
                        {p.category}
                      </p>
                    )}

                    {/* Product Name */}
                    <h3 className="prime-product-card__name text-gray-900 line-clamp-2 leading-[1.08]">
                      {p.name}
                    </h3>
                    <p className="prime-product-card__availability font-mono text-[8.5px] sm:text-[9.5px] font-bold uppercase leading-none tracking-wide text-slate-700">
                      {variants.length} {variants.length === 1 ? "variant" : "variants"}
                    </p>

                    {/* Horizontally Aligned Lowest Price (Left) & Cart Icon (Right) */}
                    <div className="flex items-center justify-between pt-1 sm:pt-1.5 border-t border-gray-100 mt-auto gap-1">
                      <div className="prime-product-card__price text-left truncate text-xs sm:text-base text-gray-950">
                        {formatPHP(lowestPrice)}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedProduct(p);
                        }}
                        disabled={isOutOfStock}
                        className="prime-product-card__action bg-transparent hover:bg-slate-100 disabled:bg-transparent disabled:text-gray-400 text-slate-800 rounded-md transition-colors cursor-pointer flex items-center justify-center shrink-0"
                        title={isOutOfStock ? "Sold Out" : "Select Options / Add to Cart"}
                        aria-label="Select Options"
                      >
                        <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5" strokeWidth={2.75} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {activeTab === "support" && <SupportTickets onBack={() => setActiveTab("shop")} />}

      {(activeTab === "cart" || isCheckoutActive) && (
        <CartDrawer store={store}
          liveQueue={publicOrderQueue}
          onViewOrder={(order) => { setInitialOrderIdFromLink(String(order.id || order.orderNumber)); setActiveTab('orders'); }}
          isOpen={activeTab === "cart"}
          onClose={() => { setIsCheckoutActive(false); setIsCartOpen(false); setActiveTab("shop"); }}
          onCheckoutOpenChange={(open) => {
            setIsCheckoutActive(open);
            if (open) document.getElementById("mobile-portrait-viewport")?.scrollTo({ top: 0, behavior: "auto" });
          }}
        />
      )}
      {activeTab === "shop" && selectedProduct && <ProductModal product={selectedProduct} onClose={() => setSelectedProduct(null)} />}
      {activeTab === "orders" && (
        <OrderHistoryModal
          isOpen={true}
          initialSelectedOrderId={initialOrderIdFromLink}
          initialFocusReceipt={initialFocusReceipt}
          onClose={() => {
            setInitialOrderIdFromLink(null);
            setActiveTab("shop");
          }}
        />
      )}

      {/* Customer Account & Points Modal */}
      {activeTab === "account" && <AccountModal
        initialTab={accountInitialTab}
        isOpen={true}
        onClose={() => setActiveTab("shop")}
        onSelectOrder={(ord) => {
          setInitialOrderIdFromLink(String(ord?.id || ord?.order_id || ord?.orderId || ""));
          setActiveTab("orders");
          setIsAccountOpen(false);
          setIsOrderHistoryOpen(true);
        }}
      />}

      {activeTab === "media" && <VideoGalleryModal isOpen onClose={() => setActiveTab("shop")} />}

      {/* Fixed Non-Scrolling Bottom Navigation Bar (sitting right above system footer) */}
      <nav className="prime-shopfront-bottom-nav fixed bottom-[20px] left-0 right-0 max-w-[430px] mx-auto z-40 bg-white/95 backdrop-blur-md border-t border-gray-200/90 shadow-lg px-0.5 py-1.5 flex items-center justify-between font-['Roboto_Condensed'] select-none">
        {/* 1. SHOP */}
        <button
          type="button"
          onClick={() => {
            if (products.length === 0 && !catalogLoading) void loadCatalog();
            setActiveTab("shop");
            setSearchTerm("");
            setSelectedCategory("All");
            document.getElementById("mobile-portrait-viewport")?.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className={`flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors cursor-pointer ${
            activeTab === "shop" ? "text-slate-950 font-normal" : "text-gray-500 hover:text-gray-900 font-light"
          }`}
        >
          <Store className="w-4 h-4 mb-0.5 shrink-0" />
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">SHOP</span>
        </button>

        {/* 2. CART */}
        <button
          type="button"
          onClick={() => {
            restoreCart?.();
            setActiveTab("cart");
            setIsCartOpen(true);
          }}
          className="flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors text-gray-500 hover:text-gray-900 cursor-pointer relative"
        >
          <div className="relative">
            <ShoppingCart className="w-4 h-4 mb-0.5 shrink-0" />
            {cartCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-red-500 text-white text-[8px] font-bold px-1 rounded-full font-mono shadow-2xs">
                {cartCount}
              </span>
            )}
          </div>
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">CART</span>
        </button>

        {/* 3. ORDERS */}
        <button
          type="button"
          onClick={() => {
            setInitialOrderIdFromLink(null);
            setActiveTab("orders");
            setIsOrderHistoryOpen(true);
          }}
          className="flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors text-gray-500 hover:text-gray-900 cursor-pointer"
        >
          <Receipt className="w-4 h-4 mb-0.5 shrink-0" />
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">ORDERS</span>
        </button>

        {/* MEDIA — CLICKABLE, CONTENT TEMPORARILY LOCKED */}
        <button
          type="button"
          onClick={() => {
            setActiveTab("media");
          }}
          title="Media library"
          className={`flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors cursor-pointer ${
            activeTab === "media"
              ? "text-emerald-700 font-normal"
              : "text-gray-500 hover:text-gray-900 font-light"
          }`}
        >
          <Film className="w-4 h-4 mb-0.5 shrink-0" />
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">MEDIA</span>
        </button>

        {/* 6. ACCOUNT */}
        <button
          type="button"
          onClick={() => {
            setActiveTab("account");
            setIsAccountOpen(true);
          }}
          className="flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors text-gray-500 hover:text-gray-900 cursor-pointer"
        >
          <User className="w-4 h-4 mb-0.5 shrink-0" />
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">ACCOUNT</span>
        </button>

        {/* 7. SUPPORT */}
        <button
          type="button"
          onClick={() => {
            setActiveTab("support");
          }}
          className={`flex-1 flex flex-col items-center justify-center py-0.5 px-0.5 text-center transition-colors cursor-pointer ${
            activeTab === "support" ? "text-emerald-700 font-normal" : "text-gray-500 hover:text-gray-900 font-light"
          }`}
        >
          <Headphones className="w-4 h-4 mb-0.5 shrink-0" />
          <span className="text-[9px] uppercase tracking-tighter leading-none font-roboto-condensed-semibold">SUPPORT</span>
        </button>
      </nav>
    </div>
  );
}
