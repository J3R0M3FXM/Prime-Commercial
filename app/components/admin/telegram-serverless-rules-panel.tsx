"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, Edit2, Loader2, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { callServerless, getTelegramServerlessSession } from "@/lib/telegram-serverless-client";
import VoucherGenerator, { makeVoucherCode } from "./voucher-generator";

type Row = Record<string, any>;
type Props = { mode: "charges" | "promos"; onBack: () => void };
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function blankCharge() { return { name: "", type: "fixed", rate: "0", isActive: true, isDefault: true, date: "", time: "", days: [] as number[], isTemporal: false, isOvernight: false, isRecurring: false }; }
function blankPromo() { return { code: "", title: "", description: "", voucherType: "shop_voucher", discountType: "fixed", freeItemMode:"cart_items", freeItems: [] as Row[], feeTarget: "both", feeDiscountMode: "fixed", discountValue: "0", maxDiscountAmount: "", cappedShippingDiscount: "", cashbackPercentage: "", minSpend: "0", minItemQuantity: "", requiredItemsMatch: "any", requiredItems: [] as Array<{ productId: string; variantId: string; quantity: number }>, customerEligibility: "all", eligibleCustomerId: "", minPreviousOrders: "", eligibleTiers: [] as string[], allowedPaymentMethods: ["all"], allowedCourierIds: ["all"], activeDaysOfWeek: [0,1,2,3,4,5,6], isPaydayOnly: false, flashHourStart: "", flashHourEnd: "", totalUsageLimit: "", usageLimitPerCustomer: "1", isActive: true, startDate: "", endDate: "" }; }
function promoReward(row: Row) {
  if (row.discountType === "free_shipping") return "Free shipping";
  if (row.discountType === "shipping_discount") return `Up to ₱${Number(row.cappedShippingDiscount || row.discountValue || 0).toLocaleString()} shipping`;
  if (row.discountType === "percentage") return `${Number(row.discountValue || 0)}% off`;
  if (row.discountType === "coins_cashback") return `${Number(row.discountValue || row.cashbackPercentage || 0)}% points cashback`;
  if (row.discountType === "free_product") return `${(row.freeItems || []).reduce((n: number, item: Row) => n + Number(item.quantity || 1), 0) || 1} free item(s) · ${row.freeItemMode === "cart_items" ? "Cart Redemption" : "Bonus Gift"}`;
  if (["fee_discount", "fee_waiver"].includes(row.discountType)) return `${row.discountType === "fee_waiver" ? "Waive" : "Discount"} ${row.feeTarget === "delivery" ? "delivery" : row.feeTarget === "charges" ? "charges" : "fees & charges"}`;
  return `₱${Number(row.discountValue || 0).toLocaleString()} off`;
}

function chargeSchedule(row: Row) {
  if (row.schedules && typeof row.schedules === "object") return row.schedules;
  try { const parsed = typeof row.description === "string" ? JSON.parse(row.description) : {}; return parsed && typeof parsed === "object" ? parsed : {}; }
  catch { return {}; }
}

export default function TelegramServerlessRulesPanel({ mode, onBack }: Props) {
  const isCharge = mode === "charges";
  const endpoint = isCharge ? "manageCharges" : "managePromos";
  const [products, setProducts] = useState<Row[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState("");
  const [search, setSearch] = useState("");
  const loadProducts = async () => {
    setProductsLoading(true); setProductsError("");
    try { const result = await callServerless<Row[]>("manageProducts", { action: "promoOptions" });
      if (!Array.isArray(result)) throw new Error("Product choices are unavailable.");
      setProducts(result);
    } catch (error: any) { setProductsError(error?.message || "Could not load products."); }
    finally { setProductsLoading(false); }
  };
  const [authorized, setAuthorized] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => { if (formOpen && !isCharge) void loadProducts(); }, [formOpen, isCharge]);
  const [form, setForm] = useState<Row>(isCharge ? blankCharge() : blankPromo());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [voucher, setVoucher] = useState<{ code: string; active: boolean } | null>(null);

  const load = async () => {
    setBusy(true); setError("");
    try {
      const result = await callServerless<Row[]>(endpoint, { action: "list" });
      setRows(Array.isArray(result) ? result : []);
    } catch (err: any) { setError(err?.message || `Could not load ${mode}.`); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    let active = true;
    getTelegramServerlessSession().then((session) => {
      if (!active) return;
      if (!session?.authenticated || !session?.isAdmin) { setError(session?.error || "Verified Telegram admin access is required."); return; }
      setAuthorized(true);
    }).catch((err: any) => { if (active) setError(err?.message || "Open the Admin panel from Telegram."); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (authorized) void load(); }, [authorized]);

  const reset = () => { setEditingId(""); setForm(isCharge ? blankCharge() : blankPromo()); setFormOpen(false); };
  const startAdd = () => { setEditingId(""); setForm(isCharge ? blankCharge() : blankPromo()); setError(""); setNotice(""); setFormOpen(true); };
  const edit = (row: Row) => {
    setFormOpen(true);
    setEditingId(String(row.id));
    if (isCharge) {
      let metadata: Row = {};
      const schedule = chargeSchedule(row);
      setForm({ name: row.name || "", type: row.type || "fixed", rate: String(row.rate ?? row.amount ?? 0), isActive: row.isActive !== false, isDefault: typeof schedule.isDefault === "boolean" ? schedule.isDefault : row.isDefault !== false, date: schedule.date || "", time: schedule.time || "", days: Array.isArray(schedule.days) ? schedule.days : Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [], isTemporal: Boolean(schedule.isTemporal ?? schedule.temporal), isOvernight: Boolean(schedule.isOvernight ?? schedule.overnight), isRecurring: Boolean(schedule.isRecurring ?? schedule.recurring) });
    } else setForm({ ...blankPromo(), ...row, freeItemMode:row.freeItemMode || "bonus_items", freeItems: row.freeItems?.length ? row.freeItems : row.freeProductId ? [{productId:row.freeProductId, variantId:row.freeVariantId || "default", quantity:1}] : [], requiredItemsMatch: row.requiredItemsMatch ?? "all", discountValue: String(row.discountValue ?? 0), minSpend: String(row.minSpend ?? 0), maxDiscountAmount: row.maxDiscountAmount == null ? "" : String(row.maxDiscountAmount), cappedShippingDiscount: row.cappedShippingDiscount == null ? "" : String(row.cappedShippingDiscount), cashbackPercentage: row.cashbackPercentage == null ? "" : String(row.cashbackPercentage), minItemQuantity: row.minItemQuantity == null ? "" : String(row.minItemQuantity), minPreviousOrders: row.minPreviousOrders == null ? "" : String(row.minPreviousOrders), flashHourStart: row.flashHourStart == null ? "" : String(row.flashHourStart), flashHourEnd: row.flashHourEnd == null ? "" : String(row.flashHourEnd), totalUsageLimit: row.totalUsageLimit == null ? "" : String(row.totalUsageLimit), usageLimitPerCustomer: String(row.usageLimitPerCustomer ?? 1), startDate: dateInput(row.startDate), endDate: dateInput(row.endDate) });
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      let payload: Row;
      if (isCharge) {
        const { date, time, days, isTemporal, isOvernight, isRecurring, isDefault, ...base } = form;
        if (isTemporal && !date) throw new Error("Choose a date for a temporal charge.");
        if (isRecurring && days.length === 0) throw new Error("Select at least one weekday for a recurring charge.");
        const description = JSON.stringify({ isDefault, date, time, days, daysOfWeek: days, isTemporal, temporal: isTemporal, isOvernight, isRecurring });
        payload = { ...base, rate: Number(form.rate), description };
      } else {
        const asNumberOrNull = (value: any) => value === "" || value == null ? null : Number(value);
        if (form.customerEligibility === "specific_customer" && !String(form.eligibleCustomerId || "").trim()) throw new Error("Enter the customer's Prime Member ID or Telegram ID for a customer-specific promo.");
        if (!form.activeDaysOfWeek.length) throw new Error("Select at least one day when this promo can be used.");
        if ((form.flashHourStart === "") !== (form.flashHourEnd === "")) throw new Error("Enter both flash hours or leave both blank.");
        if (form.flashHourStart !== "" && Number(form.flashHourEnd) <= Number(form.flashHourStart)) throw new Error("Flash end hour must be later than the start hour.");
        if (form.startDate && form.endDate && form.endDate < form.startDate) throw new Error("Expiry date must be on or after the start date.");
        if ((form.requiredItems || []).some((rule: Row) => !rule.productId || !Number.isSafeInteger(Number(rule.quantity)) || Number(rule.quantity) < 1)) throw new Error("Choose a product and a positive whole quantity for each requirement.");
        if (form.discountType === "free_product" && (!(form.freeItems || []).length || form.freeItems.some((item: Row) => !item.productId || !item.variantId || !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity)<1))) throw new Error("Select each free item, its variant, and a whole quantity.");
        payload = { freeItemMode:form.freeItemMode, freeItems: (form.freeItems || []).map((item: Row) => ({productId:item.productId, variantId:item.variantId, quantity:Number(item.quantity)})), feeTarget:form.feeTarget, feeDiscountMode:form.feeDiscountMode, requiredItemsMatch: form.requiredItemsMatch, requiredItems: (form.requiredItems || []).map((rule: Row) => ({productId: rule.productId, variantId: rule.variantId || "", quantity: Number(rule.quantity)})), code: String(form.code).trim().toUpperCase(), title: form.title, description: form.description, voucherType: form.voucherType, discountType: form.discountType, discountValue: Number(form.discountValue), maxDiscountAmount: asNumberOrNull(form.maxDiscountAmount), cappedShippingDiscount: asNumberOrNull(form.cappedShippingDiscount), cashbackPercentage: asNumberOrNull(form.cashbackPercentage), minSpend: Number(form.minSpend), minItemQuantity: asNumberOrNull(form.minItemQuantity), customerEligibility: form.customerEligibility, eligibleCustomerId: String(form.eligibleCustomerId || "").trim(), minPreviousOrders: asNumberOrNull(form.minPreviousOrders), eligibleTiers: form.eligibleTiers, allowedPaymentMethods: form.allowedPaymentMethods, allowedCourierIds: form.allowedCourierIds, activeDaysOfWeek: form.activeDaysOfWeek, isPaydayOnly: form.isPaydayOnly, flashHourStart: asNumberOrNull(form.flashHourStart), flashHourEnd: asNumberOrNull(form.flashHourEnd), totalUsageLimit: asNumberOrNull(form.totalUsageLimit), usageLimitPerCustomer: Number(form.usageLimitPerCustomer), isActive: form.isActive, startDate: form.startDate ? new Date(`${form.startDate}T00:00:00+08:00`).toISOString() : null, endDate: form.endDate ? new Date(`${form.endDate}T23:59:59+08:00`).toISOString() : null };
      }
      await callServerless(endpoint, { ...payload, action: editingId ? "update" : "create", ...(editingId ? { id: editingId } : {}) });
      setNotice(editingId ? "Configuration updated." : "Configuration created."); reset(); await load();
    } catch (err: any) { setError(err?.message || `Could not save ${mode}.`); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!window.confirm(`Delete this ${isCharge ? "charge" : "promo"}?`)) return;
    setBusy(true); setError("");
    try { await callServerless(endpoint, { action: "delete", id }); setNotice("Configuration deleted."); if (editingId === id) reset(); await load(); }
    catch (err: any) { setError(err?.message || "Could not delete configuration."); }
    finally { setBusy(false); }
  };
  const toggleActive = async (row: Row) => {
    setBusy(true); setError(""); setNotice("");
    try { await callServerless(endpoint, { action:"update", id:row.id, isActive:!row.isActive }); setNotice(row.isActive ? "Configuration disabled." : "Configuration enabled."); await load(); }
    catch (err:any) { setError(err?.message || "Could not change configuration status."); }
    finally { setBusy(false); }
  };
  const patch = (key: string, value: any) => setForm((current) => ({ ...current, [key]: value }));

  const setCsv = (key: string, value: string) => patch(key, value.split(",").map((part)=>part.trim()).filter(Boolean));
  const csv = (value: any) => Array.isArray(value) ? value.join(", ") : "";
  const toggleDay = (key: string, days: number[], index: number, checked: boolean) => patch(key, checked ? [...days,index].sort() : days.filter((day)=>day!==index));

  const visibleRows = isCharge || !search.trim() ? rows : rows.filter(row => `${row.code} ${row.title} ${row.description}`.toLowerCase().includes(search.trim().toLowerCase()));

  return <main className={`serverless-admin-panel ${isCharge ? "" : "promo-module"}`} aria-label={`Serverless ${mode} configuration`}>
    <header className="serverless-panel-header"><button type="button" onClick={onBack} className="serverless-action" aria-label="Back to Admin modules"><ArrowLeft className="h-4 w-4"/></button><div className="serverless-panel-header__copy"><h1>{isCharge?"Charges":"Promos"}</h1><p>{isCharge ? "Saved configuration" : "Vouchers, gifts & fee rewards"}</p></div><button type="button" disabled={!authorized} onClick={startAdd} className="serverless-action serverless-action--primary"><Plus className="h-4 w-4"/>Add</button><button type="button" disabled={busy} onClick={()=>void load()} className="serverless-action" aria-label="Refresh list"><RefreshCw className="h-4 w-4"/></button></header>
    {error&&!formOpen&&<div role="alert" className="my-2 border border-red-300 bg-red-50 p-2 text-xs text-red-800">{error}</div>}{notice&&<div role="status" className="my-2 border border-emerald-300 bg-emerald-50 p-2 text-xs text-emerald-800">{notice}</div>}
    {!isCharge && authorized && <div className="promo-overview" aria-label="Promotion overview">{[["Total",rows.length],["Enabled",rows.filter(row=>row.isActive).length],["Disabled",rows.filter(row=>!row.isActive).length]].map(([label,value])=><div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>}
    {!authorized?<div className="my-2 border bg-white p-5 text-center text-xs">Verifying Telegram administrator…</div>:<>
      {!isCharge && <label className="serverless-search my-2"><input aria-label="Search promotions" placeholder="Search code or promotion" value={search} onChange={event => setSearch(event.target.value)}/></label>}
      <div className="serverless-panel-toolbar"><strong className="flex-1 text-xs uppercase">{isCharge?"Saved charges":"Saved promotions"} · {rows.length}</strong>{busy&&<Loader2 className="h-4 w-4 animate-spin"/>}</div>
      {!isCharge && rows.length > 0 && visibleRows.length === 0 && <p className="p-5 text-center text-xs text-slate-500">No promotions match your search.</p>}
      {rows.length===0?<p className="border bg-white p-4 text-center text-xs text-slate-600">No {isCharge?"charges":"promotions"} configured.</p>:<div className="serverless-record-list">{visibleRows.map((row)=><article key={row.id} className="serverless-record">
        <div className="serverless-record__summary"><div className="serverless-record__copy"><strong>{isCharge?row.name:row.code}</strong>{!isCharge && <p className="mt-1 text-xs text-slate-600">{row.title}</p>}<small>{isCharge?`${row.type} · ${row.rate} · ${chargeSchedule(row).isDefault===true?"Default":chargeSchedule(row).isTemporal||chargeSchedule(row).temporal?"Temporal":chargeSchedule(row).isRecurring||chargeSchedule(row).recurring?"Recurring":"Scheduled"}`:`${promoReward(row)} · ${row.usageLimitPerCustomer || 1} per customer`}</small></div><button type="button" disabled={busy} onClick={()=>edit(row)} className="serverless-action" aria-label="Edit configuration"><Edit2 className="h-4 w-4"/></button></div>
        <div className="serverless-record__summary border-t border-slate-100"><label className="serverless-switch flex-1"><span>{row.isActive?"Enabled":"Disabled"}</span><input type="checkbox" checked={row.isActive!==false} disabled={busy} onChange={()=>void toggleActive(row)}/><span className="serverless-switch__track"/></label>{!isCharge&&<button type="button" className="serverless-action" disabled={busy || !row.code} onClick={()=>setVoucher({code:String(row.code),active:row.isActive!==false})}>Voucher</button>}<button type="button" disabled={busy} onClick={()=>void remove(String(row.id))} className="serverless-action serverless-action--danger" aria-label="Delete"><Trash2 className="h-4 w-4"/></button></div>
        <details className="serverless-disclosure border-x-0 border-b-0"><summary>Configuration Details <ChevronDown className="float-right h-4 w-4"/></summary><div className="serverless-disclosure__body text-[10px] text-slate-600">{isCharge?<p>{row.isDefault?"Default checkout charge":"Scheduled charge"} · {row.isActive?"Enabled":"Disabled"}</p>:<><p>{row.description || "No description"}</p><p className="mt-2">Minimum spend: ₱{Number(row.minSpend || 0).toLocaleString()} · Minimum items: {row.minItemQuantity || "None"}</p><p className="mt-1">{row.requiredItems?.length || 0} product requirements · {row.requiredItemsMatch === "any" ? "Any one qualifies" : "All items required"} · {row.totalUsageLimit == null ? "Unlimited total uses" : `${row.totalUsageLimit} total uses`}</p></>}</div></details>
      </article>)}</div>}
    </>}

    {formOpen&&<div className="serverless-dialog-backdrop" onMouseDown={(e)=>{if(e.target===e.currentTarget&&!busy)reset();}}><section role="dialog" aria-modal="true" aria-labelledby="rules-dialog-title" className={`serverless-dialog rules-dialog ${isCharge ? "" : "promo-editor"}`}>
      <header className="serverless-dialog__header"><h2 id="rules-dialog-title">{editingId?"Edit":"Add"} {isCharge?"Charge":"Promotion"}</h2><button type="button" disabled={busy} onClick={reset} className="serverless-action" aria-label="Close"><X className="h-4 w-4"/></button></header>
      <form onSubmit={save} className="serverless-dialog__form"><div className="serverless-dialog__body space-y-2">
        {error&&<div role="alert" className="border border-red-300 bg-red-50 p-2 text-xs text-red-800">{error}</div>}
        {isCharge?<>
          <div className="serverless-fields"><label className="serverless-field">Charge Name<input required maxLength={120} value={form.name} onChange={(e)=>patch("name",e.target.value)}/></label><label className="serverless-field">Value Type<select value={form.type} onChange={(e)=>patch("type",e.target.value)}><option value="fixed">Fixed PHP</option><option value="percentage">Percent</option></select></label><label className="serverless-field">{form.type==="fixed"?"Amount (PHP)":"Rate (%)"}<input required type="number" min="0" step="0.01" value={form.rate} onChange={(e)=>patch("rate",e.target.value)}/></label><label className="serverless-switch"><span>Enabled</span><input type="checkbox" checked={form.isActive} onChange={(e)=>patch("isActive",e.target.checked)}/><span className="serverless-switch__track"/></label><label className="serverless-switch col-span-2"><span>Always Add to Bill (No Schedule)</span><input type="checkbox" checked={form.isDefault} onChange={(e)=>patch("isDefault",e.target.checked)}/><span className="serverless-switch__track"/></label></div>
          {!form.isDefault&&<details className="serverless-disclosure" open><summary>Schedule</summary><div className="serverless-disclosure__body space-y-2"><div className="serverless-fields">{form.isTemporal&&<label className="serverless-field">Date · Required for Temporal<input type="date" required value={form.date} onChange={(e)=>patch("date",e.target.value)}/></label>}<label className="serverless-field">Start Time<input type="time" value={form.time} onChange={(e)=>patch("time",e.target.value)}/></label></div><div className="serverless-fields"><label className="serverless-switch"><span>Temporal · Selected Date Only</span><input type="checkbox" checked={form.isTemporal} onChange={(e)=>setForm((current)=>({...current,isTemporal:e.target.checked,isRecurring:e.target.checked?false:current.isRecurring,date:e.target.checked?current.date:""}))}/><span className="serverless-switch__track"/></label><label className="serverless-switch"><span>Recurring · Selected Weekdays</span><input type="checkbox" checked={form.isRecurring} onChange={(e)=>setForm((current)=>({...current,isRecurring:e.target.checked,isTemporal:e.target.checked?false:current.isTemporal,date:e.target.checked?"":current.date}))}/><span className="serverless-switch__track"/></label><label className="serverless-switch"><span>Overnight · 10 PM–6 AM</span><input type="checkbox" checked={form.isOvernight} onChange={(e)=>patch("isOvernight",e.target.checked)}/><span className="serverless-switch__track"/></label></div>{form.isRecurring&&<div className="serverless-fields">{weekdays.map((day,index)=><label key={day} className="serverless-switch justify-start"><input type="checkbox" checked={form.days.includes(index)} onChange={(e)=>toggleDay("days",form.days,index,e.target.checked)}/><span>{day}</span></label>)}</div>}<p className="text-[9px] text-slate-500">Temporal applies on the selected date; recurring uses selected weekdays. Overnight is an additional 10:00 PM–6:00 AM Philippine-time restriction.</p></div></details>}
        </>:<>
          <section className="promo-basics" aria-label="Voucher and reward setup">
            <div className="promo-section-heading"><h3>Voucher &amp; Reward</h3><button type="button" className="serverless-action" onClick={()=>{try{patch("code",makeVoucherCode());setError("");}catch{setError("Secure code generation is unavailable on this device.");}}}>Generate Code</button></div>
            <div className="serverless-fields">
              <label className="serverless-field">Voucher Code<input required maxLength={80} className="uppercase" value={form.code} onChange={e=>patch("code",e.target.value.toUpperCase())}/></label>
              <label className="serverless-field">Promotion Title<input required value={form.title} onChange={e=>patch("title",e.target.value)}/></label>
              <label className="serverless-field">Voucher Type<select aria-label="Voucher Type" value={form.voucherType} onChange={e=>{patch("voucherType",e.target.value);if(e.target.value==="new_buyer_voucher")patch("customerEligibility","new_customer");}}><option value="shop_voucher">Shop Voucher</option><option value="shipping_voucher">Delivery Voucher</option><option value="new_buyer_voucher">New Buyer Voucher</option><option value="category_voucher">Product Voucher</option><option value="cashback_voucher">Cashback Voucher</option></select></label>
              <label className="serverless-field">Reward Type<select aria-label="Reward Type" value={form.discountType} onChange={e=>patch("discountType",e.target.value)}><option value="fixed">Fixed Discount</option><option value="percentage">Percentage Discount</option><option value="free_product">Free Item(s)</option><option value="fee_discount">Discount Fees &amp; Charges</option><option value="fee_waiver">Waive Fees &amp; Charges</option><option value="free_shipping">Free Delivery</option><option value="shipping_discount">Delivery Discount</option><option value="coins_cashback">Points Cashback</option></select></label>
              {["fee_discount","fee_waiver"].includes(form.discountType) && <label className="serverless-field">Apply To<select aria-label="Fee Target" value={form.feeTarget} onChange={e=>patch("feeTarget",e.target.value)}><option value="both">Delivery + All Charges</option><option value="delivery">Delivery Fee Only</option><option value="charges">All Checkout Charges</option></select></label>}
              {form.discountType === "fee_discount" && <label className="serverless-field">Discount Method<select aria-label="Fee Discount Method" value={form.feeDiscountMode} onChange={e=>patch("feeDiscountMode",e.target.value)}><option value="fixed">Fixed Amount</option><option value="percentage">Percentage</option></select></label>}
              {!["free_shipping","free_product","fee_waiver"].includes(form.discountType) && <label className="serverless-field">{["percentage","coins_cashback"].includes(form.discountType) || (form.discountType === "fee_discount" && form.feeDiscountMode === "percentage") ? "Reward (%)" : "Reward (₱)"}<input required type="number" min="0.01" step="0.01" max={["percentage","coins_cashback"].includes(form.discountType) || (form.discountType === "fee_discount" && form.feeDiscountMode === "percentage") ? 100 : undefined} value={form.discountValue} onChange={e=>patch("discountValue",e.target.value)}/></label>}
              <label className="serverless-field">Minimum Spend (₱)<input type="number" min="0" step="0.01" value={form.minSpend} onChange={e=>patch("minSpend",e.target.value)}/><small>0 allows any spend.</small></label>
            </div>
            {["fee_discount","fee_waiver"].includes(form.discountType) && <p className="promo-hint">Applies only to the selected fees, never the product subtotal. A fixed discount is shared across delivery first, then charges.</p>}
          </section>
          {form.discountType === "free_product" && <section className="promo-gifts" aria-label="Free item rewards"><div className="promo-section-heading"><h3>Free Items</h3><span>{form.freeItems.length}/20</span></div><label className="serverless-field">Free Item Application<select aria-label="Free Item Application" value={form.freeItemMode} onChange={e=>patch("freeItemMode",e.target.value)}><option value="cart_items">Make Cart Item(s) Free</option><option value="bonus_items">Add Extra Bonus Gift(s)</option></select></label><p className="promo-hint">{form.freeItemMode === "cart_items" ? "Deduct the selected quantity from matching cart items. The exact product and variant must be in the basket. No duplicate gift is added." : "Add the selected gifts in addition to paid cart items. The paid basket amount stays unchanged."}</p>
            {productsLoading && <p role="status">Loading products…</p>}{productsError && <p role="alert">{productsError} <button type="button" className="serverless-action" onClick={()=>void loadProducts()}>Retry products</button></p>}
            {form.freeItems.map((item: Row,index: number)=>{const product=products.find(product=>product.id===item.productId);const update=(values:Row)=>patch("freeItems",form.freeItems.map((line:Row,i:number)=>i===index?{...line,...values}:line));return <div className="promo-gift" key={index}><div className="promo-section-heading"><span>Free Item {index+1}</span><button type="button" className="serverless-action" aria-label={`Remove free item ${index+1}`} onClick={()=>patch("freeItems",form.freeItems.filter((_:Row,i:number)=>i!==index))}><X className="h-4 w-4"/></button></div><label className="serverless-field">Product<select required aria-label={`Free product ${index+1}`} value={item.productId} onChange={e=>update({productId:e.target.value,variantId:""})}><option value="">Select Product</option>{item.productId&&!product&&<option value={item.productId}>Unavailable Product</option>}{products.map(product=><option key={product.id} value={product.id}>{product.name}{product.isActive===false?" (inactive)":""}</option>)}</select></label><div className="serverless-fields"><label className="serverless-field">Variant<select required aria-label={`Free variant ${index+1}`} value={item.variantId} onChange={e=>update({variantId:e.target.value})}><option value="">Select Variant</option>{item.variantId&&!(product?.variants||[]).some((variant:Row)=>variant.id===item.variantId)&&<option value={item.variantId}>{item.variantId==="default"?"Default": "Unavailable Variant"}</option>}{product && !product.variants?.length&&item.variantId!=="default"&&<option value="default">Default</option>}{(product?.variants||[]).map((variant:Row)=><option key={variant.id} value={variant.id}>{variant.name}</option>)}</select></label><label className="serverless-field">Quantity<input required aria-label={`Free quantity ${index+1}`} type="number" min="1" max="1000" step="1" value={item.quantity} onChange={e=>update({quantity:e.target.value})}/></label></div></div>})}
            <button type="button" className="serverless-action" disabled={productsLoading||form.freeItems.length>=20} onClick={()=>patch("freeItems",[...form.freeItems,{productId:"",variantId:"",quantity:1}])}><Plus className="h-4 w-4"/>Add Free Item</button>
          </section>}
          <details className="serverless-disclosure"><summary>Purchase Requirements <ChevronDown className="float-right h-4 w-4"/></summary><div className="serverless-disclosure__body">
          <fieldset className="promo-requirements"><legend>Item &amp; product requirements</legend>
            <label className="serverless-field">Qualify with<select aria-label="Product requirement matching" value={form.requiredItemsMatch} onChange={event => patch("requiredItemsMatch", event.target.value)}><option value="any">Require any of the following</option><option value="all">Require all selected</option></select></label>
            <p className="text-xs text-slate-500">{form.requiredItemsMatch === "any" ? "Buy the required quantity of at least one option below. Weight variants set a minimum: equal or larger weights of that product qualify. Other variants must match exactly." : "Buy the required quantity of every option below. Weight variants set a minimum; other variants must match exactly."} Leave the list empty to allow any products. Other promo conditions still apply.</p>
            <label className="serverless-field mt-2">Minimum total items<input type="number" min="0" step="1" value={form.minItemQuantity} onChange={event => patch("minItemQuantity", event.target.value)}/><small>Counts all purchased items in the basket.</small></label>
            {productsLoading && <p role="status" className="text-xs">Loading products…</p>}
            {productsError && <p role="alert" className="text-xs text-red-700">{productsError} <button type="button" onClick={() => void loadProducts()} className="underline">Retry products</button></p>}
            {(form.requiredItems || []).map((rule: Row, index: number) => {
              const product = products.find(product => product.id === rule.productId);
              const update = (values: Row) => patch("requiredItems", form.requiredItems.map((item: Row, i: number) => i === index ? {...item, ...values} : item));
              return <div key={index} className="promo-requirement" aria-label={`Product requirement ${index + 1}`}>
                <div className="flex items-center justify-between"><span className="text-xs text-slate-500">{form.requiredItemsMatch === "any" ? "Eligible option" : "Required item"} {index + 1}</span><button type="button" className="serverless-action" aria-label={`Remove requirement ${index + 1}`} onClick={() => patch("requiredItems", form.requiredItems.filter((_: Row, i: number) => i !== index))}><X className="h-4 w-4"/></button></div>
                <label className="serverless-field">Product<select required aria-label={`Required product ${index + 1}`} value={rule.productId} onChange={event => update({productId: event.target.value, variantId: ""})}><option value="">Select a product</option>{rule.productId && !product && <option value={rule.productId}>Unavailable product · {rule.productId}</option>}{products.map(product => <option key={product.id} value={product.id}>{product.name}{product.isActive === false ? " (inactive)" : ""}</option>)}</select></label>
                <div className="serverless-fields"><label className="serverless-field">Variant<select aria-label={`Required variant ${index + 1}`} value={rule.variantId || ""} onChange={event => update({variantId: event.target.value})}><option value="">Any variant</option>{rule.variantId && !(product?.variants || []).some((variant: Row) => variant.id === rule.variantId) && <option value={rule.variantId}>Unavailable variant · {rule.variantId}</option>}{(product?.variants || []).map((variant: Row) => <option key={variant.id} value={variant.id}>{variant.name}</option>)}</select></label><label className="serverless-field">Quantity<input aria-label={`Required quantity ${index + 1}`} required type="number" min="1" max="9999" step="1" value={rule.quantity} onChange={event => update({quantity: event.target.value})}/></label></div>
              </div>;
            })}
            <button type="button" className="serverless-action mt-2" disabled={productsLoading || (form.requiredItems || []).length >= 20} onClick={() => patch("requiredItems", [...(form.requiredItems || []), {productId: "", variantId: "", quantity: 1}])}><Plus className="h-4 w-4"/>Add product requirement</button>
          </fieldset></div></details>
          {["percentage", "shipping_discount", "coins_cashback"].includes(form.discountType) && <details className="serverless-disclosure"><summary>Reward caps</summary><div className="serverless-disclosure__body serverless-fields">
            {form.discountType !== "shipping_discount" && <label className="serverless-field">{form.discountType === "coins_cashback" ? "Maximum Points" : "Maximum Discount (PHP)"}<input type="number" min="0" step="0.01" value={form.maxDiscountAmount} onChange={event => patch("maxDiscountAmount",event.target.value)}/><small>Leave blank for no cap.</small></label>}
            {form.discountType === "shipping_discount" && <label className="serverless-field">Shipping Subsidy Cap (PHP)<input type="number" min="0" step="0.01" value={form.cappedShippingDiscount} onChange={event => patch("cappedShippingDiscount",event.target.value)}/><small>Maximum shipping fee covered.</small></label>}
          </div></details>}

          <details className="serverless-disclosure"><summary>Audience and Checkout Restrictions</summary><div className="serverless-disclosure__body space-y-2"><div className="serverless-fields"><label className="serverless-field">Who can use this promo?<select value={form.customerEligibility} onChange={(e)=>patch("customerEligibility",e.target.value)}><option value="all">All Customers</option><option value="new_customer">New Customers (No Completed Orders)</option><option value="min_orders">Customers with a Minimum Order Count</option><option value="tier_restricted">Selected Loyalty Tiers</option><option value="specific_customer">One Specific Customer</option></select><small>Controls which customer accounts pass checkout validation.</small></label>{form.customerEligibility==="specific_customer"&&<label className="serverless-field">Eligible customer's Prime Member ID or Telegram ID<input required placeholder="e.g. PRIME member ID or Telegram numeric ID" value={form.eligibleCustomerId} onChange={(e)=>patch("eligibleCustomerId",e.target.value.trim())}/><small>Find the customer in Admin → Customers. Use their displayed Prime Member ID or Telegram ID. Only that account can redeem this code.</small></label>}{form.customerEligibility==="min_orders"&&<label className="serverless-field">Minimum Completed Orders<input type="number" min="1" value={form.minPreviousOrders} onChange={(e)=>patch("minPreviousOrders",e.target.value)}/><small>Counts completed/delivered orders only.</small></label>}{form.customerEligibility==="tier_restricted"&&<label className="serverless-field">Eligible Tiers<input placeholder="VIP, Gold" value={csv(form.eligibleTiers)} onChange={(e)=>patch("eligibleTiers",e.target.value.split(",").map((x)=>x.trim()).filter(Boolean))}/><small>Comma-separated loyalty tier names.</small></label>}<label className="serverless-field">Payment Method Ids<input placeholder="all or IDs, comma separated" value={csv(form.allowedPaymentMethods)} onChange={(e)=>setCsv("allowedPaymentMethods",e.target.value)}/><small>Use `all` for any payment method, or enter the configured IDs separated by commas.</small></label><label className="serverless-field">Courier Ids<input placeholder="all or IDs, comma separated" value={csv(form.allowedCourierIds)} onChange={(e)=>setCsv("allowedCourierIds",e.target.value)}/><small>Use `all` for any courier, or enter configured courier IDs separated by commas.</small></label></div></div></details>
          <details className="serverless-disclosure"><summary>Schedule, redemption limits and description</summary><div className="serverless-disclosure__body space-y-2"><div className="serverless-fields">{weekdays.map((day,index)=><label key={day} className="serverless-switch justify-start"><input type="checkbox" checked={form.activeDaysOfWeek.includes(index)} onChange={(e)=>toggleDay("activeDaysOfWeek",form.activeDaysOfWeek,index,e.target.checked)}/><span>{day}</span></label>)}<p className="col-span-2 text-[11px] text-slate-500">Select the Philippine weekdays when the code can be used. Leave all selected for every day.</p><label className="serverless-switch col-span-2"><span>Philippine Payday Only</span><input type="checkbox" checked={form.isPaydayOnly} onChange={(e)=>patch("isPaydayOnly",e.target.checked)}/><span className="serverless-switch__track"/></label><p className="col-span-2 text-[11px] text-slate-500">Restricts use to the 15th and the 28th through month-end.</p><label className="serverless-field">Flash Start Hour (PHT)<input type="number" min="0" max="23" value={form.flashHourStart} onChange={(e)=>patch("flashHourStart",e.target.value)}/><small>Optional 24-hour start, 0–23. Set together with end hour.</small></label><label className="serverless-field">Flash End Hour (PHT)<input type="number" min="0" max="23" value={form.flashHourEnd} onChange={(e)=>patch("flashHourEnd",e.target.value)}/><small>Optional exclusive end hour; e.g. 9 means use ends at 9:00 AM.</small></label><label className="serverless-field">Start Date · PHT<input type="date" value={form.startDate} onChange={(e)=>patch("startDate",e.target.value)}/><small>First calendar day the promo is active; blank means no start date.</small></label><label className="serverless-field">Expiry Date · PHT<input type="date" value={form.endDate} onChange={(e)=>patch("endDate",e.target.value)}/><small>Last calendar day the promo is active; blank means no expiry.</small></label><label className="serverless-field">Total Promo Uses<input type="number" min="1" value={form.totalUsageLimit} onChange={(e)=>patch("totalUsageLimit",e.target.value)}/><small>Maximum successful redemptions across all customers. With 1 use per customer, this is also the maximum number of customers. Blank means unlimited.</small></label><label className="serverless-field">Uses Allowed Per Customer<input type="number" min="1" value={form.usageLimitPerCustomer} onChange={(e)=>patch("usageLimitPerCustomer",e.target.value)}/><small>1 = single use by each customer; 2 or more allows repeat use. This does not set the total use count.</small></label></div><label className="serverless-field">Promotion Description<textarea value={form.description} onChange={(e)=>patch("description",e.target.value)}/><small>This description can be shown to customers. Do not put private or internal notes here.</small></label></div></details>
          <label className="serverless-switch"><span>Promotion Enabled</span><input type="checkbox" checked={form.isActive} onChange={(e)=>patch("isActive",e.target.checked)}/><span className="serverless-switch__track"/></label>
        </>}
      </div><footer className="serverless-dialog__footer"><button type="button" disabled={busy} onClick={reset} className="serverless-action">Cancel</button><button disabled={busy} className="serverless-action serverless-action--primary">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Save className="h-4 w-4"/>}{editingId?"Save Changes":"Save"}</button></footer></form>
    </section></div>}
    {voucher && <VoucherGenerator code={voucher.code} active={voucher.active} onClose={()=>setVoucher(null)}/>}
  </main>;
}

function dateInput(value: any) {
  if (!value) return "";
  const parsed = value instanceof Date ? value : new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value);
  const date = new Date(parsed.getTime() + 8 * 60 * 60 * 1000);
  return Number.isFinite(date.getTime()) ? `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,"0")}-${String(date.getUTCDate()).padStart(2,"0")}` : "";
}
