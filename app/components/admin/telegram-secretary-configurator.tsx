"use client";

import { useEffect, useState } from "react";
import { ArrowRight, ChevronRight, ImagePlus, Loader2, MessageSquare, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { AdminDisclosure, AdminSwitch } from "./admin-ui";
import { callServerless, uploadStaffImage } from "@/lib/telegram-serverless-client";
import TelegramMediaImage from "@/app/components/telegram-media-image";
import "./secretary-configurator.css";
import SecretaryMenuTree from "./secretary-menu-tree";
import { createSecretaryStarter, SECRETARY_STARTER_ID, secretaryLevelLabel, secretaryMenuPath, secretaryMenuProblems } from "@/lib/secretary-menu-template";
import SecretaryBroadcastPanel from "./secretary-broadcast-panel";
import SecretarySchedulerPanel from "./secretary-scheduler-panel";

type Action = "flow" | "reply" | "url";

type Button = {
  id: string;
  text: string;
  action: Action;
  response: string;
  url: string;
  targetFlowId: string;
};

type Flow = {
  id: string;
  name: string;
  active: boolean;
  triggerType: "message" | "callback";
  triggerValue: string;
  matchMode: "exact" | "contains" | "starts_with";
  responseText: string;
  mediaUrl: string;
  buttons: Button[];
  priority: number;
};

type Settings = {
  enabled: boolean;
  fallbackEnabled: boolean;
  fallbackResponse: string;
  welcomeFlowId: string;
  businessConnectionId: string;
  businessUserId: string;
  businessUserChatId: string;
};

const DEFAULT_SETTINGS: Settings = {
  enabled: false,
  fallbackEnabled: false,
  fallbackResponse: "",
  welcomeFlowId: "",
  businessConnectionId: "",
  businessUserId: "",
  businessUserChatId: "",
};

const FLOW_MEDIA_MARKER = "__secretary_step_media__";

function makeButton(index: number): Button {
  return {
    id: "b_" + Date.now().toString(36) + "_" + index,
    text: "New Button",
    action: "flow",
    response: "",
    url: "",
    targetFlowId: "",
  };
}

function makeFlow(): Flow {
  return {
    id: "",
    name: "New Menu",
    active: true,
    triggerType: "message",
    triggerValue: "",
    matchMode: "contains",
    responseText: "Enter the message shown in this bubble.",
    mediaUrl: "",
    buttons: [],
    priority: 100,
  };
}

function normalizeButton(raw: any, index: number): Button {
  const action = raw?.url
    ? "url"
    : raw?.action === "flow"
      ? "flow"
      : "reply";

  return {
    id: String(raw?.id || makeButton(index).id),
    text: String(raw?.text || "Option"),
    action,
    response: String(raw?.response || ""),
    url: String(raw?.url || ""),
    targetFlowId: String(raw?.targetFlowId || ""),
  };
}

function normalizeFlow(raw: any): Flow {
  const rawButtons = Array.isArray(raw?.buttons) ? raw.buttons : [];
  const mediaMarker = rawButtons.find((button: any) => button?.id === FLOW_MEDIA_MARKER);
  return {
    id: String(raw?.id || ""),
    name: String(raw?.name || "Menu"),
    active: raw?.active !== false,
    triggerType: raw?.triggerType === "callback" ? "callback" : "message",
    triggerValue: String(raw?.triggerValue || ""),
    matchMode: raw?.matchMode === "exact" || raw?.matchMode === "starts_with"
      ? raw.matchMode
      : "contains",
    responseText: String(raw?.responseText || ""),
    mediaUrl: String(raw?.mediaUrl || mediaMarker?.mediaUrl || ""),
    buttons: rawButtons.filter((button: any) => button?.id !== FLOW_MEDIA_MARKER)
      .map((button: any, index: number) => normalizeButton(button, index)),
    priority: Number(raw?.priority) || 100,
  };
}

function callbackBytes(flowId: string, buttonId: string) {
  return new TextEncoder().encode("sec:" + flowId + ":" + buttonId).length;
}

function normalizeChat(raw: any) {
  return {
    ...raw,
    business_connection_id: String(raw?.businessConnectionId ?? raw?.business_connection_id ?? ""),
    chat_id: raw?.chatId ?? raw?.chat_id,
    last_customer_message_at: raw?.lastCustomerMessageAt ?? raw?.last_customer_message_at,
    bot_paused: raw?.botPaused ?? raw?.bot_paused ?? false,
  };
}

export default function TelegramSecretaryConfigurator({ serverless = false, onBack }: { serverless?: boolean; onBack?: () => void }) {
  const [pendingParentId, setPendingParentId] = useState("");
  const [flows, setFlows] = useState<Flow[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [chats, setChats] = useState<any[]>([]);
  const [selected, setSelected] = useState<Flow | null>(null);
  const [stepTab, setStepTab] = useState<"trigger" | "reply" | "buttons">("reply");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [outlineRootId, setOutlineRootId] = useState("");
  const [monoMode, setMonoMode] = useState(false);
  const [section, setSection] = useState<"steps" | "settings" | "preview" | "broadcast">("steps");
  const [workspace, setWorkspace] = useState<"tree" | "editor" | "buttons">("tree");

  async function requestAutomation(action: string, payload: Record<string, unknown> = {}, _legacyRequest?: RequestInit, _legacyUrl?: string) {
    if (!serverless) throw new Error("Telegram Serverless Secretary access is required.");
    return await callServerless<any>("manageAutomation", { action, ...payload }, 20_000);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      try {
        setLoading(true);
        const data = await requestAutomation("list", {}, { method: "GET" });
        if (cancelled) return;

        const loaded = Array.isArray(data?.flows)
          ? data.flows.map((flow: any) => normalizeFlow(flow))
          : [];

        setFlows(loaded);
        setChats(Array.isArray(data?.chats) ? data.chats.map(normalizeChat) : []);
        setSettings({ ...DEFAULT_SETTINGS, ...(data?.settings || {}) });

      } catch (error: any) {
        if (!cancelled) setNotice(error?.message || error?.description || "Failed to load configuration.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadData();

    return () => {
      cancelled = true;
    };
  }, []);

  function updateSelected(patch: Partial<Flow>) {
    setSelected((current) => (current ? { ...current, ...patch } : current));
  }

  function updateButton(index: number, patch: Partial<Button>) {
    setSelected((current) => {
      if (!current) return current;
      return {
        ...current,
        buttons: current.buttons.map((button, itemIndex) =>
          itemIndex === index ? { ...button, ...patch } : button,
        ),
      };
    });
  }

  function addButton() {
    setSelected((current) =>
      current
        ? { ...current, buttons: [...current.buttons, makeButton(current.buttons.length + 1)] }
        : current,
    );
  }

  function removeButton(index: number) {
    setSelected((current) =>
      current
        ? { ...current, buttons: current.buttons.filter((_, itemIndex) => itemIndex !== index) }
        : current,
    );
  }

  async function createStarter() {
    setBusy(true); setNotice("");
    try {
      // Reload before every attempt: retrying an interrupted setup reuses saved IDs.
      const data = await requestAutomation("list");
      const current: Flow[] = (data?.flows || []).map(normalizeFlow);
      setFlows(current);
      for (const template of createSecretaryStarter()) {
        const existing = current.find(flow => flow.id === template.id);
        if (existing) {
          if (existing.triggerValue !== template.triggerValue) throw new Error("A saved menu uses a starter ID. Existing content was preserved.");
          continue;
        }
        const saved = normalizeFlow(await requestAutomation("create", template));
        current.push(saved); setFlows([...current]);
      }
      setOutlineRootId(SECRETARY_STARTER_ID); setSelected(null); setWorkspace("tree"); setSection("steps");
      setNotice("PRIME menu saved. Add replies to the items marked Add reply. Choose Main Menu in Settings when ready to use it.");
    } catch (error: any) {
      setNotice((error?.message || error?.description || "Setup interrupted.") + " Tap Set up PRIME menu to resume; saved replies will be kept.");
    } finally { setBusy(false); }
  }

  async function saveSettings() {
    if (settings.welcomeFlowId && settings.enabled) {
      const problems = secretaryMenuProblems(flows, settings.welcomeFlowId);
      if (problems.length) { setNotice("Finish these replies before using this Main Menu: " + problems.join(", ")); return; }
    }
    setBusy(true);
    setNotice("");
    try {
      const data = await requestAutomation("settings", settings, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "settings", ...settings }),
      });
      setSettings({ ...DEFAULT_SETTINGS, ...data });
      setNotice("Settings saved.");
    } catch (error: any) {
      setNotice(error?.message || error?.description || "Failed to save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function saveFlow() {
    if (!selected) return;

    const name = selected.name.trim();
    const responseText = selected.responseText.trim();

    if (!name || (!responseText && !selected.mediaUrl.trim())) {
      setNotice("Add a menu name and either a message or an image.");
      return;
    }

    const unfinished = selected.buttons.find(button => button.action === "url" ? !button.url.trim().toLowerCase().startsWith("https://") : button.action === "reply" && !button.response.trim());
    if (unfinished) { setNotice("Add " + (unfinished.action === "url" ? "an HTTPS link" : "a reply") + " for " + unfinished.text + "."); return; }

    const invalidTarget = selected.buttons.find(
      (button) => button.action === "flow" && (!button.targetFlowId || button.targetFlowId === selected.id),
    );
    if (invalidTarget) {
      setNotice("Choose a submenu for " + invalidTarget.text + ".");
      return;
    }

    const longCallback = selected.buttons.find(
      (button) => callbackBytes(selected.id || "new", button.id) > 64,
    );
    if (longCallback) {
      setNotice("Callback data is over 64 bytes for " + longCallback.text + ".");
      return;
    }

    setBusy(true);
    setNotice("");

    try {
      const flowPayload = {
          ...selected,
          name,
          responseText,
          buttons: [
            ...selected.buttons.map((button) => ({
              ...button,
              text: String(button.text || "Option").trim().slice(0, 64),
              response: String(button.response || ""),
              url: String(button.url || "").trim(),
              targetFlowId: String(button.targetFlowId || "").trim(),
            })),
            ...(selected.mediaUrl.trim() ? [{ id: FLOW_MEDIA_MARKER, mediaUrl: selected.mediaUrl.trim() }] : []),
          ],
        };
      const data = await requestAutomation(selected.id ? "update" : "create", flowPayload, {
        method: selected.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(flowPayload),
      });

      const saved = normalizeFlow(data);
      setFlows((current) =>
        selected.id
          ? current.map((flow) => (flow.id === saved.id ? saved : flow))
          : [...current, saved],
      );
      setSelected(saved);
      if (pendingParentId) {
        const source = flows.find(flow => flow.id === pendingParentId);
        if (!source) throw new Error("Submenu Saved. Parent Menu Is Missing.");
        const linked = {...source, buttons: [...source.buttons.filter(button => button.targetFlowId !== saved.id), {...makeButton(source.buttons.length), text: saved.name, targetFlowId: saved.id}]};
        const linkedPayload = {...linked, buttons:[...linked.buttons, ...(linked.mediaUrl ? [{id:FLOW_MEDIA_MARKER,mediaUrl:linked.mediaUrl}] : [])]};
        try {
          const parentSaved = normalizeFlow(await requestAutomation("update", linkedPayload));
          setFlows(current => current.map(flow => flow.id === parentSaved.id ? parentSaved : flow));
          setPendingParentId("");
        } catch { throw new Error("Submenu Saved. Could Not Link Parent. Retry Save Step To Finish Linking."); }
      }
      setNotice("Reply saved.");
    } catch (error: any) {
      setNotice(error?.message || error?.description || "Failed to save step.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteFlow() {
    if (!selected?.id) return;
    if (!window.confirm("Delete Secretary step " + selected.name + "?")) return;

    setBusy(true);
    try {
      await requestAutomation("delete", { id: selected.id });

      setFlows((current) => current.filter((flow) => flow.id !== selected.id));
      setSelected(null);
      if (settings.welcomeFlowId === selected.id) setSettings((current) => ({ ...current, welcomeFlowId: "" }));
      setNotice("Secretary step deleted.");
    } catch (error: any) {
      setNotice(error?.message || error?.description || "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleChat(chat: any) {
    const paused = !Boolean(chat?.bot_paused);
    try {
      await requestAutomation("pauseChat", {
        businessConnectionId: chat.business_connection_id,
        chatId: chat.chat_id,
        paused,
      }, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "chat_pause", businessConnectionId: chat.business_connection_id, chatId: chat.chat_id, paused }),
      });

      setChats((current) =>
        current.map((item) =>
          item.business_connection_id === chat.business_connection_id &&
          item.chat_id === chat.chat_id
            ? { ...item, bot_paused: paused }
            : item,
        ),
      );
    } catch (error: any) {
      setNotice(error?.message || error?.description || "Failed to update chat.");
    }
  }

  const displayedFlows = selected ? [selected] : [];
  const menuRoot = outlineRootId || settings.welcomeFlowId || (flows.some(flow => flow.id === SECRETARY_STARTER_ID) ? SECRETARY_STARTER_ID : "");
  const selectedPath = selected ? secretaryMenuPath(flows, menuRoot, selected.id) : [];
  const parentId = pendingParentId || selectedPath.at(-2);
  const parent = flows.find(flow=>flow.id===parentId) || null;
  const level = pendingParentId ? secretaryMenuPath(flows,menuRoot,pendingParentId).length : Math.max(0,selectedPath.length-1);
  function leaveEditor(action: () => void) {
    const saved = flows.find(flow=>flow.id===selected?.id);
    if (selected && (!saved || JSON.stringify(selected)!==JSON.stringify(saved)) && !window.confirm("Leave without saving this reply?")) return;
    action();
  }

  return (
    <div className={`admin-feature-module secretary-configurator w-full min-w-0 space-y-3 text-slate-900${monoMode ? " is-mono" : ""}`}>
      <header className="secretary-configurator__header">
        <div className="min-w-0">
          {onBack && <button type="button" onClick={()=>leaveEditor(onBack)} className="mb-2 border border-slate-300 bg-white px-3 py-2 text-xs font-bold uppercase text-slate-700">← Admin</button>}
          <div className="secretary-eyebrow">Telegram Business · {serverless ? "Serverless Secretary" : "Automation"}</div>
          <h1>Telegram Secretary</h1>
          <p>Your customer menu, replies, and links in one place.</p>
        </div>
      </header>

      <nav className="secretary-section-tabs" aria-label="Secretary workspace">
        {([ ["steps", "Menu"], ["preview", "Preview"], ["settings", "Settings"], ["broadcast", "Broadcast"] ] as const).filter(([id]) => serverless || id !== "broadcast").map(([id,label]) => <button type="button" key={id} disabled={busy || uploadingPhoto} aria-current={section===id?"page":undefined} onClick={()=>leaveEditor(()=>{setSection(id);if(id==="steps"){setWorkspace("tree");setSelected(null);setPendingParentId("");}})}>{label}</button>)}
      </nav>
      {section === "broadcast" && serverless && <SecretaryBroadcastPanel/>}

      <div hidden={section !== "preview"}>
      <details><summary>Preview appearance</summary><section className="secretary-display-option" aria-label="Text Display Options">
        <div><strong>Preview Formatting</strong><span>Adjust preview density without changing saved messages or their formatting in Telegram.</span></div>
        <AdminSwitch checked={monoMode} onChange={setMonoMode} label="Compact Text" description={monoMode ? "Compact preview is on" : "Compact preview is off"} />
      </section></details>
      </div>

      {notice && <div role="status" className="border border-slate-200 bg-slate-50 px-2 py-2 text-[10px] font-mono uppercase break-words">{notice}</div>}
      {error && <div role="alert" className="border border-red-200 bg-red-50 px-2 py-2 text-[10px] text-red-800 break-words">{error}</div>}

      <section className={`secretary-status ${settings.businessConnectionId ? "is-connected" : "is-disconnected"}`} role="status">
        <span className="secretary-status__dot" />
        <p>{settings.businessConnectionId ? `Business Account Connected · Auto Replies ${settings.enabled ? "On" : "Off"}` : "Business Account Not Connected · Connect Telegram Business And Grant Reply Permission"}</p>
        <button type="button" onClick={() => window.location.reload()}>Refresh Status</button>
      </section>

      <div hidden={section !== "settings"}>
        <label className="secretary-main-menu block"><span className="label-mini">Customer Main Menu</span><span className="secretary-help">Choose the first message to send when a customer becomes eligible again, or leave it off.</span><select value={settings.welcomeFlowId} onChange={(event) => setSettings((current) => ({ ...current, welcomeFlowId: event.target.value }))} className="control-mini w-full"><option value="">No Main Menu</option>{flows.filter((flow) => flow.active).map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}</select></label>
      <AdminDisclosure title="Auto Reply Settings" meta={settings.enabled ? "Enabled" : "Disabled"} defaultOpen>
        <section className="secretary-panel secretary-panel--inside">
        <p className="secretary-help">These options control whether saved menus can reply automatically and what to say when no menu matches.</p>
        <div className="secretary-panel__heading"><h2>Auto Reply</h2></div>
        <AdminSwitch checked={settings.enabled} onChange={(enabled) => setSettings((current) => ({ ...current, enabled }))} label="Secretary Enabled" description="Welcome messages have a 12-hour cooldown from the last welcome sent, regardless of staff replies." />
        <label className="block"><span className="label-mini">Fallback Behavior</span><span className="secretary-help">Enable an optional reply when no active menu matches.</span><select value={settings.fallbackEnabled ? "enabled" : "disabled"} onChange={(event) => setSettings((current) => ({ ...current, fallbackEnabled: event.target.value === "enabled" }))} className="control-mini w-full"><option value="disabled">Disabled</option><option value="enabled">Enabled</option></select></label>
        <label className="block" hidden={!settings.fallbackEnabled}><span className="label-mini">Fallback Reply</span><span className="secretary-help">Message sent when no active reply menu matches. Disabling fallback preserves this message.</span><textarea value={settings.fallbackResponse} onChange={(event) => setSettings((current) => ({ ...current, fallbackResponse: event.target.value }))} className="control-mini min-h-[92px] w-full resize-y" placeholder="Thanks for your message. How can I help you?" /></label>
        <div className="flex justify-end border-t border-slate-200 pt-2"><button type="button" onClick={() => void saveSettings()} disabled={busy} className="h-9 px-3 bg-slate-900 text-white text-[10px] font-bold uppercase tracking-widest disabled:opacity-50">{busy ? "Saving…" : "Save Settings"}</button></div>
        </section>
      </AdminDisclosure>
      </div>

      <section className={`secretary-steps-section ${workspace === "tree" ? "" : "is-focused"}`} hidden={section !== "steps"}>
        <div className="flex items-center justify-between gap-2 px-0.5">
            <div><h2 className="text-lg font-normal">{workspace === "tree" ? "Customer menu" : selected?.name || "Edit menu"}</h2></div>
          <span className="shrink-0 text-[10px] font-mono text-slate-500">{flows.length} saved</span>
        </div>
        {workspace === "tree" && <div className="secretary-menu-actions"><button type="button" disabled={busy || loading} onClick={()=>void createStarter()}>{busy ? "Setting up…" : "Set up PRIME menu"}</button><button type="button" disabled={busy || loading} onClick={()=>{setSelected({...makeFlow(),name:"New Menu",triggerType:"callback"});setWorkspace("editor");setStepTab("reply");}}>+ New menu</button></div>}
        {workspace !== "tree" && <button type="button" className="secretary-outline-return" onClick={()=>leaveEditor(()=>{setWorkspace("tree");setSelected(null);setPendingParentId("");})}>← Menu outline</button>}
        {workspace === "tree" && loading && <p role="status">Loading menu…</p>}
        {workspace === "tree" && !loading && <SecretaryMenuTree flows={flows} mainMenuId={menuRoot} onNavigate={setOutlineRootId} onEdit={(id,buttonId) => { if(busy) return; setPendingParentId(""); setSelected(flows.find(flow => flow.id === id) || null); setWorkspace("editor"); setStepTab(buttonId?"buttons":"reply"); }} onAdd={id => { if(busy) return; setPendingParentId(id); setSelected({...makeFlow(),name:"New Submenu",triggerType:"callback",buttons:[{...makeButton(0),text:"Back",targetFlowId:id},...(menuRoot && menuRoot!==id?[{...makeButton(1),text:"Main Menu",targetFlowId:menuRoot}]:[])]}); setWorkspace("editor"); setStepTab("reply"); }} />}

        {workspace !== "tree" && (loading ? <div className="admin-empty"><p>Loading menus…</p></div> : displayedFlows.length === 0 ? <div className="admin-empty"><MessageSquare className="admin-empty__icon" /><strong>No menus yet</strong><p>Add a menu to begin.</p></div> : displayedFlows.map((flow) => {
          const isOpen = selected?.id === flow.id;

          return <details key={flow.id} open={isOpen} className="secretary-step-card" onToggle={(event) => { const open = event.currentTarget.open; if (open && selected?.id !== flow.id) { setSelected(flow); setWorkspace("editor"); setStepTab("reply"); } else if (!open && selected?.id === flow.id) setSelected(null); }}>
            <summary className="secretary-step-summary">
              <span className={`secretary-step-indicator ${flow.active ? "is-active" : ""}`} />
              <span className="min-w-0 flex-1"><strong>{flow.name}</strong><small>{secretaryLevelLabel(level)}{parent ? " in " + parent.name : ""}</small></span>
              <ChevronRight className="h-4 w-4 shrink-0 transition-transform" />
            </summary>
            {isOpen && selected && <div className="secretary-step-content">
              {pendingParentId && <p className="secretary-help">New submenu in {flows.find(flow => flow.id === pendingParentId)?.name} · Save to add it to this menu</p>}
              <nav className="secretary-step-tabs" role="tablist" aria-label="Secretary menu settings">
                {([
                  ["reply", "Reply"],
                  ["buttons", "Submenus"],
                  ["trigger", "Advanced"],
                ] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={stepTab === id} onClick={() => { setStepTab(id); setWorkspace(id === "buttons" ? "buttons" : "editor"); }} className={stepTab === id ? "is-active" : ""}>{label}</button>)}
              </nav>

              {stepTab === "trigger" && <section className="secretary-step-fields secretary-trigger-grid" role="tabpanel">
                <div className="secretary-step-intro"><strong>Choose when this reply runs</strong><p>Set the internal name and the customer message or button event that should activate this step.</p></div>

                <label className="block"><span className="label-mini">Priority</span><span className="secretary-help">When multiple steps match, the lower number is checked first.</span><input type="number" min="1" value={selected.priority} onChange={(event) => updateSelected({ priority: Number(event.target.value) || 100 })} className="control-mini w-full" /></label>
                <AdminSwitch checked={selected.active} onChange={(active) => updateSelected({ active })} label="Menu Active" description="Inactive steps are skipped by the reply engine." />
                <label className="block"><span className="label-mini">Trigger Type</span><span className="secretary-help">Choose a customer message for normal replies, or a button callback when another button should return to this step.</span><select value={selected.triggerType} onChange={(event) => updateSelected({ triggerType: event.target.value as Flow["triggerType"] })} className="control-mini w-full"><option value="message">Incoming Message</option><option value="callback">Button Callback</option></select></label>
                {selected.triggerType === "message" ? <>
                  <label className="block"><span className="label-mini">Message Matching</span><span className="secretary-help">Contains matches a phrase anywhere; Exact requires the whole message; Starts with checks only its beginning.</span><select value={selected.matchMode} onChange={(event) => updateSelected({ matchMode: event.target.value as Flow["matchMode"] })} className="control-mini w-full"><option value="contains">Contains</option><option value="exact">Exact Match</option><option value="starts_with">Starts With</option></select></label>
                  <label className="block"><span className="label-mini">Customer Message To Match</span><span className="secretary-help">Enter a word or phrase customers may send. Leave blank only when this step should match any incoming message.</span><input value={selected.triggerValue} onChange={(event) => updateSelected({ triggerValue: event.target.value })} className="control-mini w-full" placeholder="For example: product list" /></label>
                </> : <p className="secretary-step-intro">This step runs when a reply button routes to it. Set that button’s target in the Buttons section.</p>}
              </section>}

              {stepTab === "reply" && <section className="secretary-step-fields" role="tabpanel">
                <label className="block"><span className="label-mini">Menu name</span><input value={selected.name} onChange={event=>updateSelected({name:event.target.value})} className="control-mini w-full" /></label>
                <label className="block"><span className="label-mini">Reply Message</span><span className="secretary-help">Text customers receive for this step. Use {'{{name}}'} to insert their Telegram first name.</span><textarea value={selected.responseText} onChange={(event) => updateSelected({ responseText: event.target.value })} className="control-mini min-h-[110px] w-full resize-y" placeholder="Hi {{name}}, welcome to PRIME." /></label>
                <div className="block"><span className="label-mini">Reply Photo · Optional</span><span className="secretary-help">Choose an image file from this device. The uploaded photo is sent with this reply; it is not a URL field.</span><div className="mt-2 flex items-center gap-2">{selected.mediaUrl && <TelegramMediaImage src={selected.mediaUrl} alt="Secretary photo preview" className="h-16 w-24 shrink-0 border border-slate-200 object-cover"/>}<label className="control-mini flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5">{uploadingPhoto ? <Loader2 className="h-3.5 w-3.5 animate-spin"/> : <ImagePlus className="h-3.5 w-3.5"/>}{uploadingPhoto ? "Uploading photo…" : selected.mediaUrl ? "Replace Photo" : "Choose Image File"}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy || uploadingPhoto} onChange={async (event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (!file) return; setUploadingPhoto(true); setError(""); setNotice(""); try { const mediaUrl = await uploadStaffImage(file, "media-gallery"); updateSelected({ mediaUrl }); setNotice("Secretary photo uploaded and ready to save."); } catch (err: any) { setError(err?.message || "Could not upload Secretary photo."); } finally { setUploadingPhoto(false); } }}/></label>{selected.mediaUrl && <button type="button" className="control-mini" disabled={busy || uploadingPhoto} onClick={() => updateSelected({ mediaUrl: "" })}>Remove</button>}</div></div>
                <div className="secretary-message-preview rounded-md bg-slate-950 p-3 text-white"><span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-300">Preview</span>{selected.mediaUrl && <TelegramMediaImage src={selected.mediaUrl} alt="Reply photo preview" className="secretary-message-preview__image" />}<div className="whitespace-pre-wrap break-words text-xs">{selected.responseText || "Your reply text will appear here."}</div></div>
              </section>}

              {stepTab === "buttons" && <section className="secretary-step-fields" role="tabpanel">
                <div className="secretary-step-intro"><strong>Submenus and links</strong><p>Each option opens a submenu, shows a reply, or opens a link.</p></div>
                <div className="secretary-tree-nav">
                  <button type="button" disabled={!parent} onClick={() => { if(parent) updateSelected({buttons:[...selected.buttons,{...makeButton(selected.buttons.length),text:"Back",targetFlowId:parent.id}]}); }}>Add Back Button</button>
                  <button type="button" disabled={!settings.welcomeFlowId || settings.welcomeFlowId === selected.id} onClick={() => updateSelected({buttons:[...selected.buttons,{...makeButton(selected.buttons.length),text:"Main Menu",targetFlowId:settings.welcomeFlowId}]})}>Add Main Menu Button</button>
                </div>
                <div className="space-y-2">
                  {selected.buttons.map((button, index) => {
                    const bytes = callbackBytes(selected.id || "new", button.id);
                    return <div key={button.id} className="secretary-button-card">
                      <div className="secretary-button-card__heading"><strong>Button {index + 1}</strong><span>Telegram reply control</span></div>
                      <div className="secretary-button-card__basics">
                        <label className="block"><span className="label-mini">Label</span><input value={button.text} onChange={(event) => updateButton(index, { text: event.target.value })} className="control-mini w-full" placeholder="Button label" /></label>
                        <label className="block"><span className="label-mini">Action</span><select value={button.action} onChange={(event) => updateButton(index, { action: event.target.value as Action })} className="control-mini w-full"><option value="flow">Open a submenu</option><option value="reply">Show a reply</option><option value="url">Open A Link</option></select></label>
                      </div>
                      <div className="secretary-button-card__action">
                        {button.action === "flow" && <label className="block"><span className="label-mini">Submenu</span><select value={button.targetFlowId} onChange={(event) => updateButton(index, { targetFlowId: event.target.value })} className="control-mini w-full"><option value="">Choose a submenu</option>{flows.filter((item) => item.id !== selected.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
                        {button.action === "reply" && <label className="block"><span className="label-mini">Replacement Reply</span><textarea value={button.response} onChange={(event) => updateButton(index, { response: event.target.value })} className="control-mini min-h-[72px] w-full resize-y" placeholder="The same message bubble is edited." /></label>}
                        {button.action === "url" && <label className="block"><span className="label-mini">Destination URL</span><input value={button.url} onChange={(event) => updateButton(index, { url: event.target.value })} className="control-mini w-full" placeholder="https://…" /></label>}
                      </div>
                      <div className="secretary-button-card__footer"><span className={`text-[10px] font-mono ${bytes > 64 ? "text-red-600 font-bold" : "text-slate-400"}`}>{bytes > 64 ? "Button identifier is too long" : ""}</span><button type="button" onClick={() => removeButton(index)} className="h-7 px-2 border border-red-200 text-red-600 text-[10px] font-bold uppercase">Remove</button></div>
                    </div>;
                  })}
                  <button type="button" onClick={addButton} className="h-9 w-full border border-dashed border-slate-300 text-[10px] font-bold uppercase flex items-center justify-center gap-1"><Plus className="h-3 w-3" /> Add option</button>
                </div>
              </section>}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <div className="min-w-0 text-[10px] font-mono text-slate-400">{parent ? <span className="inline-flex items-center gap-1">From {parent.name}<ArrowRight className="h-2.5 w-2.5" />{selected.name}</span> : "Main Menu"}</div>
                <div className="flex items-center gap-1.5"><button type="button" onClick={() => void deleteFlow()} disabled={!selected.id || busy} className="h-8 px-2 border border-red-200 text-red-600 text-[10px] font-bold uppercase disabled:opacity-40"><Trash2 className="mr-1 inline h-3 w-3" />Delete</button><button type="button" onClick={() => void saveFlow()} disabled={busy || uploadingPhoto} className="h-8 px-3 bg-slate-900 text-white text-[10px] font-bold uppercase tracking-widest flex items-center gap-1 disabled:opacity-50">{busy ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}Save reply</button></div>
              </div>
            </div>}
          </details>;
        }))}
      </section>

      <div hidden={section !== "preview"}>
      <label className="block"><span className="label-mini">Preview a reply</span><select className="control-mini w-full" value={selected?.id || ""} onChange={event=>setSelected(flows.find(flow=>flow.id===event.target.value)||null)}><option value="">Choose a menu item</option>{flows.map(flow=><option key={flow.id} value={flow.id}>{flow.name}</option>)}</select></label>
      <AdminDisclosure title="Message Preview" meta="Telegram Message Bubble" defaultOpen>
        <div className="secretary-message-preview rounded-md bg-slate-950 p-3 text-white">
          {selected?.mediaUrl && <TelegramMediaImage src={selected.mediaUrl} alt="Secretary step preview" className="secretary-message-preview__image" />}
          <div className="whitespace-pre-wrap break-words text-xs">{selected?.responseText || "Choose a menu item to preview its reply."}</div>
          {selected?.buttons.length ? <div className="mt-2 grid grid-cols-2 gap-1 border-t border-white/10 pt-2">{selected.buttons.map((button) => <button type="button" key={button.id} disabled={button.action!=="flow"} onClick={()=>setSelected(flows.find(flow=>flow.id===button.targetFlowId)||null)} className="min-w-0 border border-white/10 px-2 py-1.5 text-[10px]"><span className="block truncate">{button.text}</span><span className="text-slate-400">{button.action === "flow" ? "Opens submenu" : button.action === "url" ? "Opens link" : "Edits message"}</span></button>)}</div> : <div className="mt-2 text-[10px] text-slate-500">No inline buttons.</div>}
        </div>
      </AdminDisclosure>
      </div>

      <div hidden={section !== "settings"}>
      <AdminDisclosure title="Recent Customer Chats" meta={`${chats.length} tracked`}>
        {chats.length === 0 ? <p className="text-[10px] text-slate-500">No customer chats yet.</p> : <div className="space-y-1.5">{chats.map((chat) => <div key={chat.business_connection_id + ":" + chat.chat_id} className="secretary-chat-card"><div className="min-w-0 flex-1"><strong>Chat {chat.chat_id}</strong><small>Last customer: {chat.last_customer_message_at ? new Date(chat.last_customer_message_at).toLocaleString() : "—"}</small></div><button type="button" onClick={() => void toggleChat(chat)} className="shrink-0"><span>{chat.bot_paused ? "Resume" : "Pause"}</span></button></div>)}</div>}
      </AdminDisclosure>
      </div>
      {section === "settings" && serverless && <SecretarySchedulerPanel/>}
    </div>
  );
}
