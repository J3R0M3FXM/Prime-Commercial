import NativeRuntimeLink from './components/admin/native-runtime-link';
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/roboto-condensed/600.css";
import "@fontsource/roboto-condensed/700.css";
import "@fontsource/roboto-condensed/400.css";
import "@fontsource/lato/400.css";
import "@fontsource/lato/700.css";
import "@fontsource/poppins/600.css";
import "@fontsource/saira-condensed/800.css";
import "./globals.css";
import "./admin/admin-portrait.css";
import "./appearance.css";
import { startAppearance } from "../lib/appearance";
import CartProvider from "./components/cart-context";
import SystemFooter from "./components/system-footer";
import Shopfront from "./page";
import AdminPage from "./admin/page";
import MayaResultPage from "./payment/maya/result/page";
import { getTelegramServerlessSession } from "../lib/telegram-serverless-client";
import { startStartupCapture, startupElapsed, startupProgress, STARTUP_DURATION_MS } from "@/lib/startup-capture";
import SplashScreen, { StartupProgressContext } from "./components/splash-screen";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import VideoGalleryModal from "./components/video-gallery-modal";

startAppearance();

function MiniApp() {
  const [path, setPath] = useState(() => {
    if (Capacitor.isNativePlatform() && window.location.pathname === "/") {
      window.history.replaceState({}, "", "/admin");
      return "/admin";
    }
    return window.location.pathname;
  });
  const [offlineMedia] = useState(() => !navigator.onLine);

  const timedStartup = !offlineMedia && import.meta.env.VITE_UI_PREVIEW !== '1' && !path.startsWith('/payment/');
  const [startupDone, setStartupDone] = useState(!timedStartup);
  const [captureProgress, setCaptureProgress] = useState(0);
  useEffect(() => {
    if (!timedStartup) return;
    void startStartupCapture();
    let frame = 0;
    const tick = () => {
      const elapsed = startupElapsed();
      setCaptureProgress(startupProgress(elapsed));
      if (elapsed >= STARTUP_DURATION_MS) {
        // Paint the completed bar before revealing the authenticated route.
        frame = requestAnimationFrame(() => setStartupDone(true));
      } else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [timedStartup]);

  useEffect(() => {
    let stopped = false;
    const heartbeat = async () => {
      if (stopped || !navigator.onLine || !window.Telegram?.WebApp?.initData)
        return;
      try {
        await getTelegramServerlessSession({ heartbeat: true });
      } catch (error) {
        console.warn("[PRIME session] Serverless heartbeat skipped:", error);
      }
    };
    const timer = window.setInterval(() => void heartbeat(), 60_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listener: { remove: () => Promise<void> } | null = null;
    void App.addListener("appUrlOpen", ({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'prime:' && parsed.hostname === 'auth' && parsed.pathname === '/runtime-connected') {
          window.dispatchEvent(new CustomEvent('prime-native-runtime-check'));
          return;
        }
        if (
          parsed.protocol !== "prime:" ||
          parsed.hostname !== "auth" ||
          parsed.pathname !== "/callback"
        )
          return;
        const handoff = parsed.searchParams.get("code");
        if (!handoff || handoff.length > 4096) return;
        sessionStorage.setItem("prime_native_auth_handoff", handoff);
        window.dispatchEvent(
          new CustomEvent("prime-native-auth", { detail: { handoff } }),
        );
      } catch (error) {
        console.warn("[PRIME native auth] callback ignored:", error);
      }
    }).then((value) => {
      listener = value;
    });
    return () => {
      if (listener) void listener.remove();
    };
  }, []);

  useEffect(() => {
    const syncPath = () => setPath(window.location.pathname);
    window.addEventListener("popstate", syncPath);
    return () => window.removeEventListener("popstate", syncPath);
  }, []);

  const runtimeLink = new URLSearchParams((window as any).Telegram?.WebApp?.initData || '').get('start_param')?.match(/^native_([a-f0-9]{32})$/)?.[1];
  let screen = runtimeLink ? <NativeRuntimeLink requestId={runtimeLink} /> : <Shopfront />;
  if (!runtimeLink && path.startsWith("/admin")) screen = <AdminPage />;
  else if (path.startsWith("/payment/maya/result")) screen = <MayaResultPage />;
  // Device-cached media only: no checkout, account, orders or Admin authority.
  if (offlineMedia)
    screen = (
      <VideoGalleryModal
        isOpen
        offlineOnly
        onClose={() => {
          if (navigator.onLine) window.location.reload();
        }}
      />
    );

  return (
    <StartupProgressContext.Provider value={timedStartup ? captureProgress : null}><div
      id="mobile-portrait-viewport"
      className={`mx-auto flex min-h-screen w-full max-w-[430px] flex-col bg-gray-50 shadow-2xl sm:border-x sm:border-slate-800/80${!offlineMedia && path.startsWith("/admin") ? " admin-viewport" : ""}`}
    >
      {!startupDone && <div className="prime-startup-window fixed inset-0 z-[10000] mx-auto w-full max-w-[430px] overflow-y-auto bg-white"><SplashScreen progress={captureProgress} subtitle="PREPARING YOUR SECURE SESSION..." /></div>}
      <div className="min-w-0 flex-1">{offlineMedia ? screen : <CartProvider>{screen}</CartProvider>}</div>
      <SystemFooter />
    </div></StartupProgressContext.Provider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Mini App root element is missing.");
createRoot(root).render(<MiniApp />);
