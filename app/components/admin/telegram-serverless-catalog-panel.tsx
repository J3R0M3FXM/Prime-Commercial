"use client";
import VolumeEditor from "./volume-editor";
import {validateVolume} from "@/tgcloud/lib/volume-pricing.js";
import JsBarcode from "jsbarcode";
import { announceCatalogUpdate } from "@/lib/catalog-revision";

import PricingMatrixPanel from "./pricing-matrix-panel";
import ProductSpreadsheetPanel from "./product-spreadsheet-panel";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Edit2,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  callServerless,
  getTelegramServerlessSession,
  uploadProductImage,
} from "@/lib/telegram-serverless-client";
import { AssetPickerButton } from "./asset-library-panel";
import TelegramMediaImage from "@/app/components/telegram-media-image";
import { formatPHP } from "@/lib/currency";

type CatalogProduct = {
  id: string;
  profile?: Profile;
  revision?: number;
  received?: number;
  name: string;
  price: number;
  stock: number;
  category?: string;
  description?: string;
  isActive?: boolean;
  active?: boolean;
  imageUrl?: string;
  variants?: Array<Record<string, any>>;
  bundleConfig?: { variants?: Array<Record<string, any>>; [key: string]: any };
  lowStockThreshold?: number;
  sortOrder?: number;
  isFeatured?: boolean;
  tags?: string[];
};

function productVariants(product: CatalogProduct) {
  if (Array.isArray(product.variants)) return product.variants;
  return Array.isArray(product.bundleConfig?.variants)
    ? product.bundleConfig.variants
    : [];
}

type Profile = {
  sku?: string;
  barcode?: string;
  cost?: string | number;
  regular?: string | number;
  special?: string | number;
  unit?: string;
  alerts?: boolean;
  categories?: string[];
};
type Row = Record<string, any>;
const units = (p: CatalogProduct): Row[] =>
  productVariants(p).length ? productVariants(p) : [p];
const categories = (p: CatalogProduct) => [
  p.category || "General",
  ...(p.profile?.categories || []),
];
const hasCost = (p: CatalogProduct) =>
  p.profile?.cost != null && p.profile.cost !== "";
const retail = (p: CatalogProduct) =>
  units(p).reduce((a, v) => a + Math.round(v.price * 100) * v.stock, 0) / 100;
const purchase = (p: CatalogProduct) => Number(p.profile?.cost || 0) * p.stock;
function Scan({ onRead }: { onRead: (s: string) => void }) {
  const [message, setMessage] = useState("");
  return (
    <label className="serverless-action cursor-pointer">
      Scan
      <input
        className="hidden"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const detector = new (window as any).BarcodeDetector();
            const image = await createImageBitmap(file);
            try {
              const [match] = await detector.detect(image);
              if (!match) throw Error();
              onRead(match.rawValue);
              setMessage("");
            } finally {
              image.close();
            }
          } catch {
            setMessage("Enter the code manually.");
          }
        }}
      />
      {message && <small role="status">{message}</small>}
    </label>
  );
}
function printItems(items: CatalogProduct[], label = false) {
  const page = window.open("", "_blank");
  if (!page) {
    window.alert("Allow pop-ups or open Admin in a browser to print.");
    return;
  }
  const doc = page.document;
  doc.title = label ? "Product Label" : "Inventory Report";
  const line = (s: string) => {
    const el = doc.createElement("div");
    el.textContent = s;
    doc.body.append(el);
  };
  doc.body.style.cssText =
    "font:14px 'Lato Condensed', Lato, sans-serif;line-height:1.6";
  if (!label) line("Inventory · " + new Date().toLocaleString());
  for (const p of items) {
    line(p.name + (p.profile?.sku ? " · " + p.profile.sku : ""));
    if (label) {
      const canvas = doc.createElement("canvas");
      JsBarcode(canvas, p.profile!.barcode!, {
        format: "CODE128",
        height: 90,
        width: 3,
      });
      canvas.style.maxWidth = "100%";
      doc.body.append(canvas);
    } else {
      for (const v of units(p))
        line(
          (v === p ? "" : v.name + " · ") +
            v.stock +
            " × " +
            formatPHP(v.price),
        );
      line(
        "Cost " +
          (hasCost(p) ? formatPHP(purchase(p)) : "unknown") +
          " · Retail " +
          formatPHP(retail(p)),
      );
      doc.body.append(doc.createElement("hr"));
    }
  }
  page.focus();
  page.print();
}
function Valuation({ items }: { items: CatalogProduct[] }) {
  const unknown = items.filter((p) => p.stock && !hasCost(p)).length;
  return (
    <section className="my-3 bg-slate-900 p-3 text-xs text-white">
      <div className="grid grid-cols-2 gap-2">
        <div>
          Purchase Value
          <strong className="block break-all text-base">
            {formatPHP(items.reduce((a, p) => a + purchase(p), 0))}
          </strong>
        </div>
        <div>
          Retail Value
          <strong className="block break-all text-base">
            {formatPHP(items.reduce((a, p) => a + retail(p), 0))}
          </strong>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-slate-600 pt-2">
        <span>
          {items.reduce((a, p) => a + Number(p.stock), 0)} {items.reduce((a, p) => a + Number(p.stock), 0) === 1 ? "unit" : "units"} ·{" "}
          {items.length} {items.length === 1 ? "product" : "products"}
          {unknown > 0 && (
            <small className="block text-amber-200">
              {unknown} {unknown === 1 ? "product excluded" : "products excluded"} from purchase value due to missing costs.
            </small>
          )}
        </span>
        <button
          disabled={!items.length}
          onClick={() => printItems(items)}
          className="border border-slate-500 px-3 py-2"
        >
          Print Report
        </button>
      </div>
    </section>
  );
}
function QuickProduct({
  p,
  busy,
  save,
  copy,
}: {
  p: CatalogProduct;
  busy: boolean;
  save: (
    values: Row,
    profile: Profile,
    operation: string,
    note: string,
  ) => Promise<void>;
  copy: () => void;
}) {
  const [mode, setMode] = useState(""),
    [index, select] = useState(0),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState(""),
    [error, fail] = useState(""),
    [history, setHistory] = useState<Row[] | null>(null);
  const options = units(p),
    v = options[index] || options[0],
    price = mode === "Price",
    profile = p.profile || {};
  const next =
    mode === "Receive"
      ? Number(v.stock) + Number(amount)
      : mode === "Deduct"
        ? Number(v.stock) - Number(amount)
        : Number(amount);
  const invalid =
    !amount ||
    !Number.isFinite(next) ||
    Number(amount) < 0 ||
    next < 0 ||
    (!price && !Number.isSafeInteger(next));
  const commit = async () => {
    fail("");
    const update = price ? { price: next } : { stock: next };
    const variants = productVariants(p).map((row) =>
      row === v ? { ...row, ...update } : row,
    );
    const values = variants.length
      ? {
          variants,
          stock: variants.reduce((a, b) => a + Number(b.stock), 0),
          price: Math.min(...variants.map((x) => Number(x.price))),
        }
      : update;
    try {
      await save(
        values,
        price
          ? { ...profile, regular: undefined, special: undefined }
          : profile,
        mode,
        [
          variants.length ? v.name : "",
          price
            ? formatPHP(v.price) + " → " + formatPHP(next)
            : v.stock + " → " + next,
          note,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      setMode("");
    } catch (e: any) {
      fail(e.message);
    }
  };
  return (
    <div className="mt-2 space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600">
        <span>
          {profile.sku || p.category || "General"} · {profile.unit || "pc"}
        </span>
        {p.received && (
          <span>Received {new Date(p.received * 1000).toLocaleString()}</span>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1">
        {["Receive", "Deduct", "Set", "Price"].map((key) => (
          <button
            key={key}
            disabled={busy}
            aria-pressed={mode === key}
            className={
              "min-h-10 font-bold " +
              (key === mode
                ? "bg-teal-800 text-white"
                : "bg-slate-100 text-slate-800")
            }
            onClick={() => {
              setMode(key === mode ? "" : key);
              setAmount("");
              setNote("");
              fail("");
            }}
          >
            {key}
          </button>
        ))}
      </div>
      {mode && mode !== "History" && (
        <div className="space-y-2 bg-slate-50 p-2">
          {productVariants(p).length > 0 && (
            <label className="serverless-field">
              Option
              <select
                value={index}
                onChange={(e) => {
                  select(+e.target.value);
                  setAmount("");
                }}
              >
                {options.map((r, i) => (
                  <option key={r.id} value={i}>
                    {r.name} · {r.stock} · {formatPHP(r.price)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="serverless-field">
            {price ? "Selling Price (PHP)" : mode === "Set" ? "New Stock Level" : mode === "Receive" ? "Quantity Received" : "Quantity Deducted"} ·{" "}
            {price ? formatPHP(v.price) : v.stock}
            {!invalid && " → " + (price ? formatPHP(next) : next)}
            <input
              type="number"
              min="0"
              step={price ? "0.01" : "1"}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {price && profile.special != null && (
            <p>Saving replaces the current special and regular prices.</p>
          )}
          {next < 0 && <p role="alert">Insufficient Stock</p>}
          <label className="serverless-field">
            Reason (Optional)
            <input
              maxLength={120}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button
            className="serverless-action serverless-action--primary"
            disabled={busy || invalid}
            onClick={commit}
          >
            Save {price ? "Price" : "Stock"}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-4 text-teal-800">
        <button
          disabled={busy}
          onClick={async () => {
            fail("");
            if (mode === "History") {
              setMode("");
              return;
            }
            setMode("History");
            if (p.revision === 0) {
              setHistory([]);
              return;
            }
            setHistory(null);
            try {
              setHistory(
                await callServerless<Row[]>(
                  "manageProducts",
                  { action: "journal", id: p.id },
                  30000,
                ),
              );
            } catch (e: any) {
              fail(e.message);
            }
          }}
        >
          History
        </button>
        <button disabled={busy} onClick={copy}>
          Duplicate
        </button>
        {profile.barcode && (
          <button onClick={() => printItems([p], true)}>Print Label</button>
        )}
      </div>
      {mode === "History" && (
        <section>
          <strong>Recent Staff Changes</strong>
          {!history && !error
            ? " Loading…"
            : history?.length === 0
              ? " No edits yet."
              : history?.map((h) => (
                  <p className="border-t py-2" key={h.seq}>
                    {h.operation} · {h.staff} ·{" "}
                    {new Date(h.stamp * 1000).toLocaleString()}
                    <br />
                    Stock {h.oldStock ?? 0} → {h.stock} ·{" "}
                    {formatPHP(h.oldPrice || 0)} → {formatPHP(h.price)}
                    <br />
                    {h.note}
                  </p>
                ))}
        </section>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export default function TelegramServerlessCatalogPanel({
  onBack,
  inventoryMode = false,
}: {
  onBack: () => void;
  inventoryMode?: boolean;
}) {
  const [authorized, setAuthorized] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    price: "",
    stock: "",
    category: "Featured",
    description: "",
    imageUrl: "",
    lowStockThreshold: "10",
    sortOrder: "1",
    isActive: true,
    isFeatured: false,
  });
  const [draftBundleConfig, setDraftBundleConfig] = useState<
    Record<string, any>
  >({});
  const [variants, setVariants] = useState<Array<Record<string, any>>>([]);
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryFilter, setInventoryFilter] = useState<"all" | "low" | "out">(
    "all",
  );

  const [profile, setProfile] = useState<Profile>({}),
    [tags, setTags] = useState(""),
    [groups, setGroups] = useState(""),
    [category, setCategory] = useState("");
  const [original, setOriginal] = useState<CatalogProduct>();

  const [expanded, expand] = useState("");
  const [tools, showTools] = useState("");
  const [bundleMode,setBundleMode]=useState(false);
  const [section, selectSection] = useState("Details");
  useEffect(() => { expand(""); }, [category, inventorySearch, inventoryFilter]);
  const split = (s: string) =>
    Array.from(
      new Set(
        s
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await callServerless<CatalogProduct[]>(
        "manageProducts",
        { action: "catalog" },
        30_000,
      );
      if (!Array.isArray(rows))
        throw new Error("The product list could not be read.");
      setProducts(rows);
    } catch (err: any) {
      setError(err?.message || "Could not load products.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let current = true;
    getTelegramServerlessSession()
      .then((session) => {
        if (!current) return;
        if (!session?.authenticated || !session?.isAdmin) {
          setError(
            session?.error ||
              "Verified Telegram admin access is required to manage products.",
          );
          return;
        }
        setAuthorized(true);
      })
      .catch((err: any) => {
        if (current)
          setError(
            err?.message || "Open PRIME from Telegram to manage products.",
          );
      })
      .finally(() => {
        if (current) setAuthLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (authorized) void loadProducts();
  }, [authorized, loadProducts]);

  const resetForm = () => {
    setEditingId("");
    setDraftBundleConfig({});
    setVariants([]);
    setFormOpen(false);
    setForm({
      name: "",
      price: "",
      stock: "",
      category: "Featured",
      description: "",
      imageUrl: "",
      lowStockThreshold: "10",
      sortOrder: String(products.length + 1),
      isActive: true,
      isFeatured: false,
    });
  };

  const startNewProduct = () => {
    setEditingId("");
    setDraftBundleConfig({});
    setVariants([]);
    setError("");
    setNotice("");
    selectSection("Details");
    setProfile({});
    setOriginal(undefined);
    setTags("");
    setGroups("");
    setForm({
      name: "",
      price: "",
      stock: "",
      category: "Featured",
      description: "",
      imageUrl: "",
      lowStockThreshold: "10",
      sortOrder: String(products.length + 1),
      isActive: true,
      isFeatured: false,
    });
    setFormOpen(true);
  };

  const editProduct = (product: CatalogProduct) => {
    setEditingId(product.id);
    selectSection("Details");
    setOriginal(product);
    setProfile(product.profile || {});
    setTags((product.tags || []).join(", "));
    setGroups((product.profile?.categories || []).join(", "));
    setDraftBundleConfig(product.bundleConfig || {});
    setVariants(productVariants(product).map((variant) => ({ ...variant })));
    setForm({
      name: product.name || "",
      price: String(product.profile?.regular ?? product.price ?? 0),
      stock: String(product.stock ?? 0),
      category: product.category || "Featured",
      description: product.description || "",
      imageUrl: product.imageUrl || "",
      lowStockThreshold: String(
        product.lowStockThreshold ??
          product.bundleConfig?.lowStockThreshold ??
          10,
      ),
      sortOrder: String(product.sortOrder || 1),
      isActive: (product.isActive ?? product.active) !== false,
      isFeatured: product.isFeatured === true,
    });
    setFormOpen(true);
  };

  const applyMatrixPrices = async (
    next: Array<Record<string, any>>,
    ids: string[],
  ) => {
    if (!editingId) {
      setVariants(next);
      return;
    }
    const current = products.find((product) => product.id === editingId);
    if (!current) throw Error("Refresh the product before applying prices.");
    const original = productVariants(current),
      variantPrices: Array<Record<string, any>> = [],
      newVariants: Array<Record<string, any>> = [];
    for (const id of ids) {
      const value = next.find((v) => String(v.id) === id),
        old = original.find((v) => String(v.id) === id);
      if (!value) throw Error("A selected option is missing.");
      if (old)
        variantPrices.push({
          id,
          price: Number(value.price),
          expectedPrice: Number(old.price),
        });
      else {
        if (Number(value.stock) !== 0)
          throw Error(
            "Save new stock separately before applying matrix prices.",
          );
        newVariants.push({ id, name: value.name, price: Number(value.price) });
      }
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await callServerless<{
        success: boolean;
        variantPrices: Array<{ id: string; price: number }>;
      }>(
        "manageProducts",
        {
          action: "updateVariantPrices",
          id: editingId,
          variantPrices,
          newVariants,
        },
        30000,
      );
      if (!result?.success)
        throw Error("The product-price save was not confirmed.");
      const rows = await callServerless<CatalogProduct[]>(
        "manageProducts",
        { action: "catalog" },
        30000,
      );
      const saved = rows.find((row) => row.id === editingId);
      if (!saved) throw Error("The saved product could not be read back.");
      const actual = productVariants(saved);
      if (
        ids.some((id) => {
          const expected = next.find((v) => String(v.id) === id),
            found = actual.find((v) => String(v.id) === id);
          return (
            !found ||
            Math.round(Number(found.price) * 100) !==
              Math.round(Number(expected?.price) * 100)
          );
        })
      )
        throw Error(
          "Saved prices do not match the matrix. Refresh and review the product.",
        );
      setOriginal(saved);
      setProducts(rows);
      setVariants(actual.map((v) => ({ ...v })));
      setDraftBundleConfig(draft=>({...saved.bundleConfig, ...(draft.volumePricing !== undefined ? {volumePricing:draft.volumePricing,enabled:false}:{})}));
      setForm((form) => ({
        ...form,
        price: String(saved.price),
        stock: String(saved.stock),
      }));
      setNotice("Prices saved and verified in the product catalogue.");
      announceCatalogUpdate();
    } finally {
      setSaving(false);
    }
  };

  const saveProduct = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const stock = variants.length
        ? variants.reduce(
            (sum, variant) => sum + (Number(variant.stock) || 0),
            0,
          )
        : Number(form.stock);
      const price = variants.length
        ? Math.min(...variants.map((variant) => Number(variant.price) || 0))
        : Number(form.price);
      const values = {
        ...form,
        tags: split(tags),
        imageUrl: form.imageUrl,
        price,
        stock,
        sortOrder: Number(form.sortOrder),
        lowStockThreshold: Number(form.lowStockThreshold),
        variants,
        bundleConfig: {
          ...draftBundleConfig,
          variants,
          lowStockThreshold: Number(form.lowStockThreshold),
        },
      };

      try { validateVolume(draftBundleConfig,variants.length?variants.map(v=>Number(v.price)):[Number(profile.special==null||profile.special===""?price:profile.special)]); } catch(e){selectSection("Bundles");throw e;}
      const payload = {
        action: "saveCatalog",
        values,
        id: editingId || undefined,
        expected: original,
        revision: original?.revision,
        profile: {
          ...profile,
          categories: split(groups),
          regular: form.price,
          special: variants.length ? undefined : profile.special,
        },
      };
      const result = await callServerless<{
        success?: boolean;
        product?: CatalogProduct;
      }>("manageProducts", payload, 30_000);
      if (!result?.success || (!editingId && !result.product?.id))
        throw new Error("We could not confirm that the product was saved.");
      setNotice(editingId ? "Product updated." : "Product created.");
      announceCatalogUpdate();
      resetForm();
      await loadProducts();
    } catch (err: any) {
      setError(err?.message || "Could not save the product.");
    } finally {
      setSaving(false);
    }
  };

  const uploadDraftImage = async (
    file: File | undefined,
    variantIndex: number | null,
  ) => {
    if (!file) return;
    const target =
      variantIndex === null ? "draft:product" : `draft:variant:${variantIndex}`;
    setUploadingTarget(target);
    setError("");
    setNotice("");
    try {
      const imageUrl = await uploadProductImage(file);
      if (variantIndex === null)
        setForm((current) => ({ ...current, imageUrl }));
      else
        setVariants((current) =>
          current.map((variant, index) =>
            index === variantIndex ? { ...variant, imageUrl } : variant,
          ),
        );
      setNotice(
        variantIndex === null
          ? "Product image uploaded and ready to save."
          : "Option image uploaded and ready to save.",
      );
    } catch (err: any) {
      setError(err?.message || "Could not upload product image.");
    } finally {
      setUploadingTarget("");
    }
  };

  const quick = async (
    p: CatalogProduct,
    values: Row,
    profile: Profile,
    operation: string,
    note: string,
  ) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await callServerless<{ success: boolean }>(
        "manageProducts",
        {
          action: "saveCatalog",
          id: p.id,
          revision: p.revision,
          expected: p,
          values,
          profile,
          operation,
          note,
        },
        30000,
      );
      if (!result.success) throw Error("Save was not confirmed.");
      announceCatalogUpdate();
      await loadProducts();
      setNotice(p.name + " updated.");
    } finally {
      setSaving(false);
    }
  };

  const visibleProducts = products.filter((product) => {
    const variants = productVariants(product);
    const matches =
      `${product.name} ${product.profile?.sku || ""} ${product.profile?.barcode || ""} ${categories(product).join(" ")} ${(product.tags || []).join(" ")} ${product.category || ""} ${variants.map((variant) => variant.name || "").join(" ")}`
        .toLowerCase()
        .includes(inventorySearch.trim().toLowerCase());
    const threshold = Number(
      product.lowStockThreshold ??
        product.bundleConfig?.lowStockThreshold ??
        10,
    );
    const stock = Number(product.stock) || 0;
    if (!matches || (category && !categories(product).includes(category)))
      return false;
    if (inventoryFilter === "out")
      return units(product).some((v) => +v.stock === 0);
    if (inventoryFilter === "low")
      return (
        product.profile?.alerts !== false &&
        units(product).some((v) => +v.stock > 0 && +v.stock <= threshold)
      );
    return true;
  });

  const deleteProduct = async (product: CatalogProduct) => {
    if (!window.confirm(`Delete ${product.name} from the catalog?`))
      return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await callServerless(
        "manageProducts",
        { action: "delete", id: product.id },
        30_000,
      );
      announceCatalogUpdate();
      setNotice(`Deleted ${product.name}.`);
      await loadProducts();
    } catch (err: any) {
      setError(err?.message || "Could not delete the product.");
    } finally {
      setSaving(false);
    }
  };

  const setDemoVariant = async (product: CatalogProduct, add: boolean) => {
    if (!product.name.startsWith("SERVERLESS CATALOG TEST")) {
      setError(
        "Test option changes are limited to the clearly labeled Serverless catalog test item.",
      );
      return;
    }
    const currentVariants = productVariants(product);
    if (add && currentVariants.length > 0) return;
    if (
      !add &&
      (currentVariants.length !== 1 ||
        currentVariants[0]?.id !== "serverless-test-variant")
    )
      return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const variants = add
        ? [
            {
              id: "serverless-test-variant",
              name: "Serverless Test Option",
              price: Number(product.price) || 0,
              stock: Number(product.stock) || 0,
              imageUrl: "",
            },
          ]
        : [];
      const result = await callServerless<{ success?: boolean }>(
        "manageProducts",
        {
          action: "update",
          id: product.id,
          bundleConfig: { ...(product.bundleConfig || {}), variants },
        },
        30_000,
      );
      if (!result?.success)
        throw new Error("The test option update was not confirmed.");
      setNotice(
        add
          ? "Added a removable test option to the demo product."
          : "Removed the test option from the demo product.",
      );
      await loadProducts();
    } catch (err: any) {
      setError(err?.message || "Could not update the test option.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main
      className="serverless-admin-panel product-manager"
      aria-label={`PRIME ${inventoryMode ? "inventory" : "product"} management`}
    >
      <header className="serverless-panel-header">
        <button
          type="button"
          onClick={onBack}
          className="serverless-action"
          aria-label="Back to Admin modules"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="serverless-panel-header__copy">
          <h1>{inventoryMode ? "Inventory" : "Products"}</h1>
        </div>
        {
          <button
            type="button"
            disabled={!authorized}
            onClick={startNewProduct}
            className="serverless-action serverless-action--primary"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        }
        <button
          type="button"
          onClick={() => void loadProducts()}
          disabled={!authorized || loading || saving}
          className="serverless-action"
          aria-label="Refresh list"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </header>

      {error && (
        <div
          role="alert"
          className="my-2 border border-red-200 bg-red-50 p-2 text-xs text-red-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="my-2 border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-800"
        >
          {notice}
        </div>
      )}
      {authLoading && (
        <div className="my-2 flex justify-center border bg-white p-5">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {authorized && (
        <>
          <div className="flex items-end gap-2">
            <label className="serverless-field flex-1">
              <span className="sr-only">Find Products</span>
              <input
                type="search"
                list="catalog-suggestions"
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                placeholder="Search Products"
              />
            </label>
            <datalist id="catalog-suggestions">
              {products.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
            <Scan onRead={setInventorySearch} />
            <button className="serverless-action" aria-expanded={tools==="Filters"} onClick={()=>showTools(tools==="Filters"?"":"Filters")}>
              Filters{category || inventoryFilter !== "all" ? " (On)" : ""}
            </button>
          </div>
          <div hidden={tools!=="Filters"}>
          <div className="my-2 grid grid-cols-2 gap-2">
            <label className="serverless-field">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All Categories</option>
                {Array.from(new Set(products.flatMap(categories)))
                  .sort()
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </select>
            </label>
            <label className="serverless-field">
              Stock Filter
              <select
                value={inventoryFilter}
                onChange={(e) =>
                  setInventoryFilter(e.target.value as typeof inventoryFilter)
                }
              >
                <option value="all">All Stock</option>
                <option value="low">Low Stock</option>
                <option value="out">Out of Stock</option>
              </select>
            </label>
          </div>
          </div>
          {!loading && !visibleProducts.length && products.length > 0 && (
            <button
              className="serverless-action"
              onClick={() => {
                setInventorySearch("");
                setCategory("");
                setInventoryFilter("all");
              }}
            >
              No Matches · Clear Filters
            </button>
          )}{" "}
          <button type="button" className="flex min-h-11 w-full items-center justify-between border-b text-left text-sm font-semibold text-blue-800"
            aria-pressed={bundleMode} onClick={()=>{setBundleMode(!bundleMode);expand("");showTools("");}}>
            {bundleMode?"← All Products":"Bundles · Buy More, Save More"}<span aria-hidden="true">{bundleMode?"":"›"}</span>
          </button>
          {bundleMode&&<p className="py-2 text-xs">Select a product to set bundle quantities and prices. Combine options of one product or price each option separately.</p>}
          <div className="product-tools flex items-center justify-between text-slate-600">
            <span>{!products.length && (error || loading) ? "—" : visibleProducts.length} {inventoryMode ? (visibleProducts.length === 1 ? "Stock Record" : "Stock Records") : (visibleProducts.length === 1 ? "Product" : "Products")} {loading?"…":""}</span>
            <div className="flex gap-4">
              {["Report","Spreadsheet"].map(key=><button className="min-h-10 text-teal-800" key={key}
                aria-expanded={tools===key} onClick={()=>showTools(tools===key?"":key)}>{key}</button>)}
            </div>
          </div>
          {tools==="Report" && <Valuation items={visibleProducts} />}
          <div hidden={tools!=="Spreadsheet"}>
          <ProductSpreadsheetPanel
            disabled={loading || saving}
            onBusyChange={setSaving}
            onApplied={loadProducts}
          />
          </div>
          {products.length === 0 && (loading || error) ? null : products.length === 0 ? (
            <p className="border bg-white p-4 text-center text-xs text-slate-600">
              No products yet. Select Add to create one.
            </p>
          ) : (
            <div className="serverless-record-list">
              {visibleProducts.map((product) => {
                const itemVariants = productVariants(product);
                const active = (product.isActive ?? product.active) !== false;
                const threshold =
                  product.lowStockThreshold ??
                  product.bundleConfig?.lowStockThreshold ??
                  10;
                return (
                  <article key={product.id} className="serverless-record">
                    <div className="serverless-record__summary">
                      <button className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        aria-expanded={bundleMode?undefined:expanded===product.id} aria-label={(bundleMode?"Manage Bundles for ":"Manage ")+product.name}
                        disabled={saving} onClick={()=>{if(bundleMode){editProduct(product);selectSection("Bundles");}else expand(expanded===product.id?"":product.id)}}>
                      <ProductImagePreview
                        reference={product.imageUrl || ""}
                        alt={product.name}
                      />
                      <span className="serverless-record__copy">
                        <strong>{product.name}</strong>
                        <small>
                          {!active?"Hidden · ":""}{itemVariants.length ? "From " : ""}
                          {formatPHP(Number(product.price) || 0)} ·{" "}
                          Stock {Number(product.stock) || 0}
                          {units(product).some((v) => +v.stock === 0)
                            ? (itemVariants.length ? " · Option Out of Stock" : " · Out of Stock")
                            : product.profile?.alerts === false
                          ? ""
                              : units(product).some(
                                    (v) => +v.stock <= threshold,
                                  )
                          ? " · Low Stock"
                          : ""}
                          {product.profile?.special != null ? " · Special" : ""}
                          {bundleMode ? (product.bundleConfig?.volumePricing?.tiers?.length ? " · "+product.bundleConfig.volumePricing.tiers.length+" Pricing Levels" : " · Set Up") : product.bundleConfig?.volumePricing && " · Buy More, Save More"}
                        </small>
                      </span>
                      <ChevronDown className={"h-4 w-4 shrink-0 "+(expanded===product.id?"rotate-180":"")}/>
                      </button>
                      {
                        <div className="serverless-record__actions">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {editProduct(product);if(bundleMode)selectSection("Bundles");}}
                            className="serverless-action"
                            aria-label={`Edit ${product.name}`}
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>

                        </div>
                      }
                    </div>
                    {expanded===product.id && <div className="mt-2 border-t border-slate-100">
                      <label className="serverless-switch flex-1">
                        <span>
                          {active ? "Visible in Shop" : "Hidden from Shop"}
                        </span>
                        <input
                          type="checkbox"
                          checked={active}
                          disabled={saving}
                          onChange={() =>
                            void quick(
                              product,
                              { isActive: !active },
                              product.profile || {},
                              "Visibility",
                              "",
                            ).catch((err: any) =>
                              setError(
                                err?.message || "Could not update visibility.",
                              ),
                            )
                          }
                        />
                      </label>
                      {itemVariants.length > 0 && (
                        <details className="serverless-disclosure flex-1">
                          <summary className="flex items-center justify-between">
                            {itemVariants.length} {itemVariants.length === 1 ? "Option" : "Options"}{" "}
                            <ChevronDown className="h-4 w-4" />
                          </summary>
                          <div className="serverless-disclosure__body space-y-1">
                            {itemVariants.map((variant, index) => (
                              <div
                                key={`${variant.id || "v"}-${index}`}
                                className="flex min-w-0 items-center gap-2 border-b border-slate-100 py-1 last:border-0"
                              >
                                <ProductImagePreview
                                  reference={
                                    variant.imageUrl || variant.image_url || ""
                                  }
                                  alt={variant.name || `Option ${index + 1}`}
                                />
                                <span className="min-w-0 flex-1 break-words text-[11px]">
                                  {variant.name || `Option ${index + 1}`} ·{" "}
                                  {formatPHP(Number(variant.price) || 0)} ·{" "}
                                  Stock {Number(variant.stock) || 0}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    <QuickProduct
                      key={JSON.stringify([
                        product.revision,
                        product.stock,
                        product.price,
                        itemVariants,
                      ])}
                      p={product}
                      busy={saving}
                      save={(values, profile, operation, note) =>
                        quick(product, values, profile, operation, note)
                      }
                      copy={() => {
                        editProduct({
                          ...product,
                          id: "",
                          name: product.name + " copy",
                          stock: 0,
                          isActive: false,
                          variants: itemVariants.map((v, i) => ({
                            ...v,
                            id: "copy_" + Date.now() + "_" + i,
                            stock: 0,
                          })),
                          profile: { ...product.profile, sku: "", barcode: "" },
                        });
                        setOriginal(undefined);
                      }}
                    />
                      <div className="mt-3 flex justify-end border-t pt-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void deleteProduct(product)}
                            className="serverless-action serverless-action--danger"
                            aria-label={`Delete ${product.name}`}
                          >
                            <Trash2 className="h-4 w-4" /> Delete
                          </button>
                      </div>
                    </div>}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {formOpen && (
        <div
          className="serverless-dialog-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !saving &&
              !uploadingTarget
            )
              resetForm();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-dialog-title"
            className="serverless-dialog"
          >
            <header className="serverless-dialog__header">
              <div className="flex min-w-0 items-center gap-2">
                <PackagePlus className="h-4 w-4" />
                <h2 id="product-dialog-title">
                  {editingId ? "Edit Product" : "Add Product"}
                </h2>
              </div>
              <button
                type="button"
                onClick={resetForm}
                disabled={saving || Boolean(uploadingTarget)}
                className="serverless-action"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <form onSubmit={saveProduct} className="serverless-dialog__form">
              <div className="serverless-dialog__body space-y-2">
                {error && (
                  <p role="alert" className="text-red-700 text-xs">
                    {error}
                  </p>
                )}
                <div className="grid grid-cols-4 border-b text-xs" role="group" aria-label="Product sections">
                  {["Details","Pricing","Options","Bundles"].map(key=><button key={key} type="button"
                    className={"min-h-11 border-b-2 "+(key===section?"border-teal-700 text-teal-800":"border-transparent text-slate-500")}
                    aria-pressed={section===key} onClick={()=>selectSection(key)}>{key}{key==="Options"&&variants.length?" ("+variants.length+")":""}</button>)}
                </div>
                <div hidden={section!=="Details"} onInvalidCapture={()=>selectSection("Details")}>
                <div className="serverless-fields">
                  <label className="serverless-field">
                    Product Name
                    <input
                      required
                      maxLength={240}
                      value={form.name}
                      onChange={(e) =>
                        setForm({ ...form, name: e.target.value })
                      }
                    />
                  </label>
                  <label className="serverless-field">
                    Category
                    <input
                      value={form.category}
                      onChange={(e) =>
                        setForm({ ...form, category: e.target.value })
                      }
                    />
                  </label>
                </div></div>
                <div hidden={section!=="Pricing"} onInvalidCapture={()=>selectSection("Pricing")}>
                <div className="serverless-fields">
                  {!variants.length && (
                    <label className="serverless-field">
                      Regular Price (PHP)
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.price}
                        onChange={(e) =>
                          setForm({ ...form, price: e.target.value })
                        }
                      />
                    </label>
                  )}
                  {!variants.length && (
                    <label className="serverless-field">
                      Stock
                      <input
                        required
                        type="number"
                        min="0"
                        step="1"
                        value={form.stock}
                        onChange={(e) =>
                          setForm({ ...form, stock: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <label className="serverless-field">
                    Sort Priority
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      value={form.sortOrder}
                      onChange={(e) =>
                        setForm({ ...form, sortOrder: e.target.value })
                      }
                    />
                  </label>
                  <label className="serverless-field">
                    Low Stock Alert
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={form.lowStockThreshold}
                      onChange={(e) =>
                        setForm({ ...form, lowStockThreshold: e.target.value })
                      }
                    />
                  </label>
                </div>
                <section className="space-y-2 border-t bg-white pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="serverless-field">
                      Unit Cost (PHP)
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={profile.cost ?? ""}
                        onChange={(e) =>
                          setProfile({ ...profile, cost: e.target.value })
                        }
                      />
                    </label>
                    <label className="serverless-field">
                      Selling Unit
                      <input
                        maxLength={24}
                        placeholder="pc"
                        value={profile.unit ?? ""}
                        onChange={(e) =>
                          setProfile({ ...profile, unit: e.target.value })
                        }
                      />
                    </label>
                    {!variants.length && (
                      <label className="serverless-field">
                        Special Price (PHP)
                        <input
                          placeholder="Optional"
                          type="number"
                          min="0"
                          step="0.01"
                          value={profile.special ?? ""}
                          onChange={(e) =>
                            setProfile({ ...profile, special: e.target.value })
                          }
                        />
                      </label>
                    )}
                  </div>
                  {variants.length > 0 && (
                    <p className="text-xs">
                      Unit cost applies to all options. Edit prices and stock in the Options tab.
                    </p>
                  )}
                  {profile.cost != null && profile.cost !== "" && (
                    <p className="bg-teal-50 p-2 text-xs text-teal-900">
                      Gross Profit per Unit {variants.length ? "from " : ""}
                      {formatPHP(
                        (variants.length
                          ? Math.min(...variants.map((v) => Number(v.price)))
                          : Number(
                              profile.special == null || profile.special === ""
                                ? form.price
                                : profile.special,
                            )) - Number(profile.cost),
                      )}
                    </p>
                  )}
                  <label className="serverless-switch">
                    <span>Monitor Low Stock</span>
                    <input
                      type="checkbox"
                      checked={profile.alerts !== false}
                      onChange={(e) =>
                        setProfile({ ...profile, alerts: e.target.checked })
                      }
                    />
                  </label>
                </section>
                  <button className="serverless-action w-full" type="button" onClick={()=>selectSection("Bundles")}>Bundles · Buy More, Save More</button>
                </div>
                <div hidden={section!=="Bundles"} onInvalidCapture={()=>selectSection("Bundles")}>
                <VolumeEditor bundle={draftBundleConfig} update={setDraftBundleConfig}
                  prices={variants.length ? variants.map(v=>Number(v.price)) : [Number(profile.special==null||profile.special==="" ? form.price : profile.special)]}/>
                </div>
                <div hidden={section!=="Details"} onInvalidCapture={()=>selectSection("Details")}>
                <details className="serverless-disclosure">
                  <summary>Product Codes and Tags</summary>
                  <div className="serverless-disclosure__body space-y-2">
                    <label className="serverless-field">
                      SKU
                      <input
                        maxLength={64}
                        value={profile.sku || ""}
                        onChange={(e) =>
                          setProfile({ ...profile, sku: e.target.value })
                        }
                      />
                    </label>
                    <label className="serverless-field">
                      Barcode
                      <input
                        maxLength={64}
                        value={profile.barcode || ""}
                        onChange={(e) =>
                          setProfile({ ...profile, barcode: e.target.value })
                        }
                      />
                    </label>
                    <div className="flex gap-2">
                      <Scan
                        onRead={(barcode) =>
                          setProfile((p) => ({ ...p, barcode }))
                        }
                      />
                      <button
                        type="button"
                        className="serverless-action"
                        onClick={() =>
                          setProfile({
                            ...profile,
                            barcode: String(Date.now()),
                          })
                        }
                      >
                        Generate Code 128
                      </button>
                    </div>
                    <label className="serverless-field">
                      Additional Categories
                      <input
                        placeholder="Separate with commas"
                        value={groups}
                        onChange={(e) => setGroups(e.target.value)}
                      />
                    </label>
                    <label className="serverless-field">
                      Tags
                      <input
                        placeholder="Separate with commas"
                        value={tags}
                        onChange={(e) => setTags(e.target.value)}
                      />
                    </label>
                  </div>
                </details>
                <details className="serverless-disclosure">
                  <summary>Product Photo</summary>
                  <label className="serverless-action">
                    Camera
                    <input
                      hidden
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) =>
                        void uploadDraftImage(e.target.files?.[0], null)
                      }
                    />
                  </label>
                  <div className="serverless-disclosure__body flex flex-wrap items-center gap-2">
                    <ProductImagePreview
                      reference={form.imageUrl}
                      alt="Product image preview"
                      large
                    />
                    <label className="serverless-action flex-1 cursor-pointer justify-center">
                      {uploadingTarget === "draft:product"
                        ? "Uploading…"
                        : form.imageUrl
                          ? "Replace Image"
                          : "Upload Image"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        disabled={Boolean(uploadingTarget) || saving}
                        onChange={(e) => {
                          const file = e.currentTarget.files?.[0];
                          e.currentTarget.value = "";
                          void uploadDraftImage(file, null);
                        }}
                      />
                    </label>
                    <AssetPickerButton
                      disabled={saving || Boolean(uploadingTarget)}
                      onSelect={(imageUrl) =>
                        setForm((current) => ({ ...current, imageUrl }))
                      }
                    />
                  </div>
                </details>
                </div>
                <div hidden={section!=="Options"} onInvalidCapture={()=>selectSection("Options")}>
                <PricingMatrixPanel
                  variants={variants}
                  disabled={saving || Boolean(uploadingTarget)}
                  persisted={Boolean(editingId)}
                  onApply={applyMatrixPrices}
                />
                <div className="serverless-disclosure">
                  <div className="flex items-center gap-2 p-2">
                    <strong className="min-w-0 flex-1 text-sm">
                      Options · {variants.length}
                    </strong>
                    <button
                      type="button"
                      onClick={() =>
                        setVariants((current) => [
                          ...current,
                          {
                            id: `variant_${Date.now()}_${current.length}`,
                            name: "",
                            price: Number(form.price) || 0,
                            stock: 0,
                            tag: "NONE",
                            imageUrl: "",
                          },
                        ])
                      }
                      className="serverless-action serverless-action--primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                  <div className="serverless-disclosure__body space-y-2">
                    {variants.length === 0 && (
                      <p className="text-[10px] text-slate-500">
                        No options. Product price and stock apply to one item.
                      </p>
                    )}
                    {variants.map((variant, index) => (
                      <details
                        key={variant.id || index}
                        className="serverless-disclosure"
                        open={!original || !productVariants(original).some((item) => item.id === variant.id)}
                      >
                        <summary className="flex items-center justify-between">
                          {variant.name || `Option ${index + 1}`}
                          <ChevronDown className="h-4 w-4" />
                        </summary>
                        <div className="serverless-disclosure__body space-y-2">
                          <div className="serverless-fields">
                            <label className="serverless-field">
                              Option Name
                              <input
                                required
                                value={variant.name || ""}
                                onChange={(e) =>
                                  setVariants((current) =>
                                    current.map((item, i) =>
                                      i === index
                                        ? { ...item, name: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </label>
                            <label className="serverless-field">
                              Tag
                              <select
                                value={variant.tag || "NONE"}
                                onChange={(e) =>
                                  setVariants((current) =>
                                    current.map((item, i) =>
                                      i === index
                                        ? { ...item, tag: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              >
                                <option value="NONE">None</option>
                                <option value="NEW">New</option>
                                <option value="LOW STOCKS">Low Stock</option>
                                <option value="UNAVAILABLE">Unavailable</option>
                                <option value="BEST SELLER">Best Seller</option>
                                <option value="SALE">Sale</option>
                              </select>
                            </label>
                            <label className="serverless-field">
                              Price (PHP)
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={variant.price ?? 0}
                                onChange={(e) =>
                                  setVariants((current) =>
                                    current.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            price: Number(e.target.value),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </label>
                            <label className="serverless-field">
                              Stock
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={variant.stock ?? 0}
                                onChange={(e) =>
                                  setVariants((current) =>
                                    current.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            stock: Number(e.target.value),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-2 items-center gap-2">
                            <ProductImagePreview
                              reference={
                                variant.imageUrl || variant.image_url || ""
                              }
                              alt={`${variant.name || "Option"} image preview`}
                              large
                            />
                            <label className="serverless-action min-w-0 cursor-pointer justify-center">
                              {uploadingTarget === `draft:variant:${index}`
                                ? "Uploading…"
                                : variant.imageUrl || variant.image_url
                                  ? "Replace Image"
                                  : "Upload Image"}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="sr-only"
                                disabled={Boolean(uploadingTarget) || saving}
                                onChange={(e) => {
                                  const file = e.currentTarget.files?.[0];
                                  e.currentTarget.value = "";
                                  void uploadDraftImage(file, index);
                                }}
                              />
                            </label>
                            <AssetPickerButton
                              disabled={saving || Boolean(uploadingTarget)}
                              onSelect={(imageUrl) =>
                                setVariants((current) =>
                                  current.map((item, i) =>
                                    i === index ? { ...item, imageUrl } : item,
                                  ),
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setVariants((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                              className="serverless-action serverless-action--danger"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
                </div>
                <div hidden={section!=="Details"}>
                <details className="serverless-disclosure">
                  <summary>Description</summary>
                  <div className="serverless-disclosure__body">
                    <label className="serverless-field">
                      Product Details
                      <textarea
                        rows={3}
                        value={form.description}
                        onChange={(e) =>
                          setForm({ ...form, description: e.target.value })
                        }
                      />
                    </label>
                  </div>
                </details>
                </div>
                <div className="serverless-fields">
                  <label className="serverless-switch">
                    <span>Visible in Shop</span>
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) =>
                        setForm({ ...form, isActive: e.target.checked })
                      }
                    />
                  </label>
                  <label className="serverless-switch">
                    <span>Featured Product</span>
                    <input
                      type="checkbox"
                      checked={form.isFeatured}
                      onChange={(e) =>
                        setForm({ ...form, isFeatured: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </div>
              <footer className="serverless-dialog__footer">
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={saving || Boolean(uploadingTarget)}
                  className="serverless-action"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    !authorized ||
                    saving ||
                    Boolean(uploadingTarget) ||
                    !form.name.trim()
                  }
                  className="serverless-action serverless-action--primary"
                >
                  {saving
                    ? "Saving…"
                    : editingId
                      ? "Save Product"
                      : "Create Product"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

function ProductImagePreview({
  reference,
  alt,
  large = false,
}: {
  reference: string;
  alt: string;
  large?: boolean;
}) {
  return (
    <TelegramMediaImage
      src={reference}
      alt={alt}
      className={`${large ? "h-16 w-16" : "h-9 w-9"} shrink-0 border border-slate-200 bg-white object-contain`}
    />
  );
}
