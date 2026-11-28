"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, CircleAlert, Activity, Bot, CalendarClock, Cloud, Code2, Database, Fingerprint, Globe, HardDrive, KeyRound, Layers, LocateFixed, MapPin, MessageSquare, Network, Package, ScanText, Truck, UserCheck, ArrowLeft, Loader2, RefreshCw, Save, ShieldCheck, Unplug } from "lucide-react";
import { checkR2Connection } from "@/lib/r2-media-client";
import { callServerless } from "@/lib/telegram-serverless-client";

const monitorIcons: Record<string, typeof Activity> = {
  "TGCloud DB": Database, "TGCloud Endpoints": Code2, "PRIME App Status": Activity,
  "Cloudflare R2": Cloud, "Cloudflare D1": Database, "Cloudflare KV": Layers,
  "Cloudflare Auth": KeyRound, "Telegram Bot": Bot, Catalogue: Package,
  Geocoding: MapPin, "Delivery Engine": Truck, "IP Locator": LocateFixed,
  "Device Fingerprinting": Fingerprint, "Image Analysis": ScanText, "SMS Bridge": MessageSquare,
  Scheduler: CalendarClock, "TGCloud Storage": HardDrive, "Customer Auth": UserCheck,
  "Admin Auth": ShieldCheck, Domain: Globe, Subdomains: Network,
};
function MonitorIcon({ name }: { name: string }) {
  const Icon = monitorIcons[name] || Activity;
  return <Icon aria-hidden="true" className={`prime-monitor-icon ${name.startsWith("Cloudflare") ? "text-orange-500" : "text-blue-600"}`} />;
}

type DiagnosticResult = { name: string; status: "ok" | "degraded" | "error"; ms: number; detail: string; label?: string };
const diagnosticColor = (status: DiagnosticResult["status"]) => status === "ok" ? "text-emerald-800" : status === "degraded" ? "text-orange-700" : "text-red-700";
const diagnosticLabel = (item: DiagnosticResult) => item.status === "ok" ? (item.label || "Online") : item.status === "degraded" ? "Degraded" : "Failed";

export default function TelegramServerlessSystemPanel({ onBack }: { onBack: () => void }) {
  const [activeSection, setActiveSection] = useState<"diagnostics" | "api">("diagnostics");
  const [diagnostics, setDiagnostics] = useState<DiagnosticResult[] | null>(null);
  const [checkingSystem, setCheckingSystem] = useState(false);
  const checkingRef = useRef(false);
  const monitorGeneration = useRef(0);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [ocrSpaceConfigured, setOcrSpaceConfigured] = useState(false);
  const [googleVisionConfigured, setGoogleVisionConfigured] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [iplocationConfigured, setIplocationConfigured] = useState(false);
  const [iplocationApiKey, setIplocationApiKey] = useState("");
  const [tomtomConfigured, setTomtomConfigured] = useState(false);
  const [tomtomApiKey, setTomtomApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = async () => {
    setLoading(true);
    try {
      const [result, iplocate, tomtom] = await Promise.all([
        callServerless<{ googleVisionConfigured: boolean; ocrSpaceConfigured: boolean; provider: string }>("manageOcrSettings", { action: "status" }),
        callServerless<{ configured: boolean }>("manageIplocateSettings", { action: "status" }),
        callServerless<{ configured: boolean }>("manageTomtomSettings", { action: "status" }),
      ]);
      setGoogleVisionConfigured(Boolean(result?.googleVisionConfigured));
      setOcrSpaceConfigured(Boolean(result?.ocrSpaceConfigured));
      setIplocationConfigured(Boolean(iplocate?.configured));
      setTomtomConfigured(Boolean(tomtom?.configured));
    } catch (error: any) {
      setMessage(error?.message || "Could not load API configuration status.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (activeSection === "api") void refresh(); }, [activeSection]);

  const checkSystem = async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    const generation = monitorGeneration.current;
    setCheckingSystem(true);
    // Cache shared reads for this cycle: one response can support several monitors.
    const diagnosticCycle = Date.now();
    const reads = new Map<string, Promise<any>>();
    const once = (key: string, run: () => Promise<any>) => {
      if (!reads.has(key)) reads.set(key, run());
      return reads.get(key)!;
    };
    const rpc = (name: string, input: Record<string, unknown> = {}) => once(name + JSON.stringify(input), () => callServerless<any>(name, { ...input, diagnosticCycle }, 12_000));
    const health = (origin: string) => once(origin, async () => {
      const response = await fetch(origin + "/health", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`Health endpoint returned ${response.status}`);
      const value = await response.json();
      if (value?.ok !== true) throw new Error("Health endpoint did not report ready");
      return value;
    });
    const gateway = () => health("https://prime-admin-gateway.jerome-businessplatform.workers.dev");
    const auth = () => health("https://auth.codespacelabs.online");
    const r2 = () => once("r2", checkR2Connection);
    const session = () => rpc("manageDeviceSecurity", { action: "status" });
    const catalog = () => rpc("getCatalog", { resolveMedia: false });
    const requireCheck = (ok: boolean, detail: string, degraded = false) => { if (!ok) throw Object.assign(new Error(`Diagnostic condition not met. Expected: ${detail}`), { diagnosticCondition: true, degraded }); return detail; };
    const probes: Array<{ name: string; label?: string; run: () => Promise<string> }> = [
      { name: "TGCloud DB", run: async () => requireCheck(Array.isArray(await catalog()), "Catalog database read completed") },
      { name: "TGCloud Endpoints", run: async () => { const value = await rpc("getPublicOrderQueue"); return requireCheck(Boolean(value && typeof value === "object"), "Order queue endpoint responded"); } },
      { name: "PRIME App Status", run: async () => requireCheck(navigator.onLine !== false, "App running; network interface available. Endpoint checks verify connectivity separately.") },
      { name: "Cloudflare R2", run: async () => { const value = await r2(); requireCheck(value?.connected === true, "R2 bucket read succeeded"); return requireCheck(value?.multipart === true, "R2 multipart upload configuration ready", true); } },
      { name: "Cloudflare D1", run: async () => requireCheck((await gateway()).database === true, "Native gateway database SELECT probe succeeded") },
      { name: "Cloudflare KV", run: async () => requireCheck((await auth()).kv === true, "Authentication KV read probe succeeded") },
      { name: "Cloudflare Auth", run: async () => { await auth(); return "Authentication service health endpoint responded"; } },
      { name: "Telegram Bot", run: async () => requireCheck((await session())?.authenticated === true, "Verified Telegram bridge session responded; no message sent") },
      { name: "Catalogue", run: async () => { const value = await catalog(); return requireCheck(Array.isArray(value), `${value?.length ?? 0} active products; media not downloaded`); } },
      { name: "Geocoding", label: "Configured", run: async () => requireCheck((await rpc("manageTomtomSettings", { action: "status" }))?.configured === true, "TomTom key configured; no geocoding request submitted") },
      { name: "Delivery Engine", run: async () => { const value = await rpc("getPublicCouriers"); return requireCheck(Array.isArray(value), `${value?.length ?? 0} active delivery options; no delivery created`); } },
      { name: "IP Locator", label: "Configured", run: async () => requireCheck((await rpc("manageIplocateSettings", { action: "status" }))?.configured === true, "IPLocate key configured; no customer IP submitted") },
      { name: "Device Fingerprinting", label: "Available", run: async () => { const value = await rpc("manageDeviceSecurity", { action: "status" }); return requireCheck(value?.available === true, "Device-security module responded; no fingerprint collected by this check"); } },
      { name: "Image Analysis", label: "Configured", run: async () => { const value = await rpc("manageOcrSettings", { action: "status" }); return requireCheck(value?.provider === "ocr_space" && value?.ocrSpaceConfigured === true, "OCR.space selected and configured; no image scanned"); } },
      { name: "SMS Bridge", label: "Configured", run: async () => requireCheck((await rpc("manageSmsEvidence", { action: "status" }))?.configured === true, "SMS evidence integration configured; device forwarding and delivery are not tested") },
      { name: "Scheduler", run: async () => { const value = await gateway(); return requireCheck(Number(value.schedulerLastRunAt) > 0 && Date.now() - Number(value.schedulerLastRunAt) < 180_000, value.schedulerLastRunAt ? `Last scheduler completion: ${new Date(Number(value.schedulerLastRunAt)).toLocaleString()}` : "No completed scheduler run reported"); } },
      { name: "TGCloud Storage", label: "Configured", run: async () => requireCheck((await rpc("manageVideos", { action: "status" }))?.configured === true, "Telegram storage target configured; no upload submitted") },
      { name: "Customer Auth", run: async () => requireCheck((await session())?.authenticated === true, "Telegram user authentication valid for this session; other customer sessions not inspected") },
      { name: "Admin Auth", run: async () => { const value = await session(); return requireCheck(value?.authenticated === true && value?.isAdmin === true, "Verified Admin session responded"); } },
      { name: "Domain", run: async () => { await auth(); return "HTTPS request to auth.codespacelabs.online completed"; } },
      { name: "Subdomains", run: async () => { await Promise.all([auth(), gateway(), r2()]); return "Authentication, Admin gateway and media service hosts responded over HTTPS"; } },
    ];
    const results: NonNullable<typeof diagnostics> = [];

    for (let offset = 0; offset < probes.length; offset += 3) {
      const batch = await Promise.all(probes.slice(offset, offset + 3).map(async (probe) => {
        const started = performance.now();
        try {
          const detail = await probe.run();
          return { name: probe.name, status: "ok" as const, ms: Math.round(performance.now() - started), detail, label: probe.label };
        } catch (error: any) {
          const degraded = error?.diagnosticCondition === true && (error?.degraded === true || probe.label === "Configured" || probe.name === "Scheduler");
          return { name: probe.name, status: degraded ? "degraded" as const : "error" as const, ms: Math.round(performance.now() - started), detail: error?.message || "Request failed" };
        }
      }));
      results.push(...batch);
      // Publish one complete snapshot so old results never disappear during refresh.
      if (offset + 3 >= probes.length && generation === monitorGeneration.current) setDiagnostics([...results]);
    }
    checkingRef.current = false;
    if (generation === monitorGeneration.current) {
      setCheckingSystem(false);
      setLastChecked(new Date());
    }
  };

  useEffect(() => {
    if (activeSection !== "diagnostics") return;
    const update = () => { if (document.visibilityState !== "hidden") void checkSystem(); };
    update();
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      monitorGeneration.current += 1;
    };
  }, [activeSection]);

  useEffect(() => {
    if (selectedService) detailDialog.current?.showModal();
  }, [selectedService]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!apiKey.trim()) return;
    setSaving(true);
    setMessage("");
    try {
      await callServerless("manageOcrSettings", { action: "set", provider: "ocr_space", apiKey: apiKey.trim() });
      setApiKey("");
      setOcrSpaceConfigured(true);
      setMessage("OCR.space key saved. Receipt scanning now uses OCR.space.");
    } catch (error: any) {
      setMessage(error?.message || "Could not save the OCR.space API key.");
    } finally {
      setSaving(false);
    }
  };

  const disconnectGoogleVision = async () => {
    setSaving(true);
    setMessage("");
    try {
      await callServerless("manageOcrSettings", { action: "disconnectGoogleVision" });
      setGoogleVisionConfigured(false);
      setMessage("The saved Google Cloud Vision key has been deleted. The selected receipt scanner remains unchanged.");
    } catch (error: any) {
      setMessage(error?.message || "Could not delete the saved Google Cloud Vision key.");
    } finally {
      setSaving(false);
    }
  };

  const saveIplocationKey = async (event: FormEvent) => {
    event.preventDefault();
    if (!iplocationApiKey.trim()) return;
    setSaving(true);
    setMessage("");
    try {
      await callServerless("manageIplocateSettings", { action: "set", apiKey: iplocationApiKey.trim() });
      setIplocationApiKey("");
      setIplocationConfigured(true);
      setMessage("IPLocate.io key saved securely for order network and privacy investigation signals.");
    } catch (error: any) {
      setMessage(error?.message || "Could not save the IPLocate.io key.");
    } finally {
      setSaving(false);
    }
  };

  const saveTomtomKey = async (event: FormEvent) => {
    event.preventDefault();
    if (!tomtomApiKey.trim()) return;
    setSaving(true);
    setMessage("");
    try {
      await callServerless("manageTomtomSettings", { action: "set", apiKey: tomtomApiKey.trim() });
      setTomtomApiKey("");
      setTomtomConfigured(true);
      setMessage("TomTom key saved securely. The key is not shown again.");
    } catch (error: any) {
      setMessage(error?.message || "Could not save the TomTom API key.");
    } finally {
      setSaving(false);
    }
  };

  const disconnectTomtom = async () => {
    setSaving(true);
    setMessage("");
    try {
      await callServerless("manageTomtomSettings", { action: "disconnect" });
      setTomtomConfigured(false);
      setMessage("TomTom key removed. Warehouse address lookup and delivery estimates require a configured key.");
    } catch (error: any) {
      setMessage(error?.message || "Could not remove the TomTom API key.");
    } finally {
      setSaving(false);
    }
  };

  const hasFailure = diagnostics?.some(item => item.status === "error");
  const hasDegraded = diagnostics?.some(item => item.status === "degraded");
  return <main className="serverless-admin-panel serverless-system-panel text-slate-900">
    <div className="prime-system-content mx-auto max-w-[430px]">
      <header className="serverless-panel-header flex items-center gap-3 border bg-white p-4">
        <button type="button" onClick={onBack} className="border p-2" aria-label="Back to Admin"><ArrowLeft className="h-5 w-5" /></button>
        <div><h1 id="serverless-system-title" className="text-xl font-bold">{activeSection === "diagnostics" ? "Diagnostics" : "API"}</h1></div>
      </header>
      <div className="prime-system-tabs" role="tablist" aria-label="System submodules">
        <button type="button" role="tab" aria-selected={activeSection === "diagnostics"} onClick={() => { setActiveSection("diagnostics"); setMessage(""); }} className={`border px-3 py-3 text-sm font-bold ${activeSection === "diagnostics" ? "border-slate-900 bg-slate-900 text-white" : "bg-white text-slate-700"}`}><Activity aria-hidden="true" />Diagnostics</button>
        <button type="button" role="tab" aria-selected={activeSection === "api"} onClick={() => { setActiveSection("api"); setMessage(""); }} className={`border px-3 py-3 text-sm font-bold ${activeSection === "api" ? "border-slate-900 bg-slate-900 text-white" : "bg-white text-slate-700"}`}><Code2 aria-hidden="true" />API</button>
      </div>
      {activeSection === "diagnostics" && <section className="prime-monitor" aria-labelledby="serverless-system-title">
        <div className="prime-monitor-heading">
          <p role="status" className={`prime-monitor-summary ${hasFailure ? "text-red-700" : hasDegraded ? "text-orange-700" : "text-emerald-700"}`}>{!lastChecked ? <Loader2 aria-hidden="true" className="animate-spin" /> : (hasFailure || hasDegraded) ? <CircleAlert aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}{!lastChecked ? "Checking services…" : hasFailure ? "Some services need attention" : hasDegraded ? "Some services are degraded" : "All checked services responding"}</p>
          <div className="prime-monitor-toolbar">
            <span className="prime-monitor-updated font-mono"><RefreshCw aria-hidden="true" />Auto refresh · 15 seconds<br />{lastChecked ? `Updated ${lastChecked.toLocaleTimeString()}` : "First check in progress"}</span>
            <button type="button" onClick={() => void checkSystem()} disabled={checkingSystem} aria-label="Run read-only system checks" className="flex min-h-10 items-center gap-1 border px-2 disabled:opacity-50">{checkingSystem ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Refresh</button>
          </div>
        </div>
        <div className="prime-monitor-list">{diagnostics?.map((item, index) => <button key={item.name} type="button" onClick={() => setSelectedService(item.name)} className="prime-monitor-service" aria-label={`View ${item.name} diagnostics`}>
          <MonitorIcon name={item.name} />
          <span className="prime-monitor-service-copy"><span className="prime-monitor-service-name">{item.name}</span><span className={`prime-monitor-service-status ${diagnosticColor(item.status)}`}><span aria-hidden="true" className={`prime-monitor-light ${item.status === "ok" ? "prime-monitor-light--healthy" : item.status === "degraded" ? "prime-monitor-light--degraded" : ""}`} style={{ animationDelay: `${-(index * .37 % 2.4).toFixed(2)}s`, animationDuration: `${(1.8 + (index * 7 % 5) * .19).toFixed(2)}s` }} /> {diagnosticLabel(item)}</span></span>
        </button>)}</div>
      </section>}
      <dialog ref={detailDialog} onClose={() => setSelectedService(null)} onClick={event => { if (event.target === event.currentTarget) detailDialog.current?.close(); }} className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-24px)] max-w-[406px] overflow-y-auto rounded-none border border-slate-200 bg-white p-4 text-slate-900 backdrop:bg-black/60" aria-labelledby="service-detail-title">
        <div className="flex items-center justify-between gap-3"><h2 id="service-detail-title" className="text-lg font-normal">{selectedService}</h2><button autoFocus type="button" onClick={() => detailDialog.current?.close()} className="min-h-11 border px-3">Close</button></div>
        {(() => { const item = diagnostics?.find(result => result.name === selectedService); return item ? <div className="mt-4 space-y-3 text-sm"><p className={diagnosticColor(item.status)}>{diagnosticLabel(item)}</p><p className="break-words">{item.detail}</p><p className="font-mono">Response time: {item.ms} ms</p><p className="font-mono">Last checked: {lastChecked?.toLocaleString() || "Checking…"}</p><p className="text-xs text-slate-500">Read-only check. Updates every 15 seconds while Diagnostics is visible. Configuration checks confirm saved setup only.</p></div> : <p className="mt-4">Waiting for a diagnostic result.</p>; })()}
      </dialog>
      {activeSection === "api" && <section className="space-y-4 border bg-white p-4">
        <div className="space-y-3 border-b pb-4">
          <div><h2 className="font-bold">TomTom Address and Traffic Services</h2><p className="mt-1 text-sm text-slate-600">Used for warehouse address search and dropped-pin reverse lookup, checkout addresses, motorcycle routes, and traffic estimates. The key is stored on the Serverless backend and never shown here.</p></div>
          <p className="text-sm">TomTom key: {loading ? "Checking…" : tomtomConfigured ? <span className="font-bold text-emerald-700">Configured</span> : <span className="font-bold text-amber-700">Not Configured</span>}</p>
          <form onSubmit={saveTomtomKey} className="space-y-3">
            <label className="block text-sm font-semibold">TomTom API Key<input type="password" autoComplete="new-password" minLength={16} value={tomtomApiKey} onChange={(event) => setTomtomApiKey(event.target.value)} placeholder={tomtomConfigured ? "Enter a new key to replace the saved key" : "Paste TomTom API key"} className="mt-1 w-full border px-3 py-2 font-mono text-sm" /></label>
            <button type="submit" disabled={saving || !tomtomApiKey.trim()} className="inline-flex items-center gap-2 bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{tomtomConfigured ? "Replace TomTom Key" : "Save TomTom Key"}</button>
          </form>
          {tomtomConfigured && <button type="button" onClick={() => void disconnectTomtom()} disabled={saving} className="inline-flex items-center gap-2 border border-red-300 px-4 py-2 text-sm font-bold text-red-800 disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}Remove TomTom Key</button>}
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-700" />
          <div><h2 className="font-bold">Receipt text scanner</h2><p className="mt-1 text-sm text-slate-600">OCR.space extracts receipt references, amount and time alongside image fingerprints. Payment SMS corroboration remains subject to staff review.</p></div>
        </div>
        <p className="text-sm">OCR.space key: {loading ? "Checking…" : ocrSpaceConfigured ? <span className="font-bold text-emerald-700">Configured</span> : <span className="font-bold text-amber-700">Not Configured</span>}</p>
        <form onSubmit={save} className="space-y-3">
          <p className="border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">OCR.space offers a free API key without Google Cloud billing setup. Its free endpoint has rate limits and a 1 MB per-image limit; Receipt extraction uses Engine 2 when OCR.space is selected. Checkout compresses the scan copy while retaining the original for staff review. The key is write-only here. OCR never confirms or marks a payment as Paid.</p>
          <label className="block text-sm font-semibold">OCR.space API key<input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={ocrSpaceConfigured ? "Enter a new key to replace the saved key" : "Paste OCR.space API key"} className="mt-1 w-full border px-3 py-2 font-mono text-sm" /></label>
          <button type="submit" disabled={saving || !apiKey.trim()} className="inline-flex items-center gap-2 bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save OCR.space key</button>
        </form>
        {googleVisionConfigured && <div className="border-t pt-4"><p className="text-sm text-slate-700">Legacy Google Cloud Vision key: <span className="font-semibold text-amber-700">Present But Unused</span></p><button type="button" onClick={() => void disconnectGoogleVision()} disabled={saving} className="mt-3 inline-flex items-center gap-2 border border-red-300 px-4 py-2 text-sm font-bold text-red-800 disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}Delete Google Key</button></div>}
        <div className="border-t pt-4 space-y-3">
          <div><h2 className="font-bold">IPLocate.io</h2><p className="mt-1 text-sm text-slate-600">Used for network and privacy indicators on order investigation, and as an approximate IP-area fallback when the primary lookup is unavailable.</p></div>
          <p className="text-sm">Key: {loading ? "Checking…" : iplocationConfigured ? <span className="font-bold text-emerald-700">Configured</span> : <span className="font-bold text-slate-500">Not Configured</span>}</p>
          <form onSubmit={saveIplocationKey} className="space-y-3">
            <label className="block text-sm font-semibold">IPLocate.io API key<input type="password" autoComplete="new-password" value={iplocationApiKey} onChange={(event) => setIplocationApiKey(event.target.value)} placeholder={iplocationConfigured ? "Enter a new key to replace the saved key" : "Enter key to enable network investigation signals"} className="mt-1 w-full border px-3 py-2 font-mono text-sm" /></label>
            <button type="submit" disabled={saving || !iplocationApiKey.trim()} className="inline-flex items-center gap-2 border px-4 py-2 text-sm font-bold text-slate-800 disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save IPLocate.io key</button>
          </form>
        </div>
        {message && <p role="status" className="border bg-slate-50 p-3 text-sm">{message}</p>}
      </section>}
    </div>
  </main>;
}
