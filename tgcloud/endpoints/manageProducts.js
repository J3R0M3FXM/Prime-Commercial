import { validateVolume } from '../lib/volume-pricing.js';
import { db, EndpointError } from 'sdk';
import { asc, eq } from 'sdk/db';
import { products } from '../schema.js';
import { requireAdmin } from '../lib/auth.js';
import { updateVariantPrices } from '../lib/product-price-update.js';

const writable = new Set([
  'name', 'price', 'stock', 'category', 'imageUrl', 'description',
  'isActive', 'active', 'isFeatured', 'sortOrder', 'bundleConfig',
  'variants', 'lowStockThreshold', 'tags', 'gallery',
]);

function validateBundle(bundleConfig, parentStock) {
  if (!bundleConfig || typeof bundleConfig !== 'object' || Array.isArray(bundleConfig)) {
    throw new EndpointError('bundleConfig must be an object.', { code: 'INVALID_INPUT' });
  }
  const variants = bundleConfig.variants;
  if (variants === undefined) return;
  if (!Array.isArray(variants)) throw new EndpointError('Options must be a list.', { code: 'INVALID_INPUT' });
  if (variants.length === 0) return;

  let total = 0;
  for (const variant of variants) {
    if (!variant || typeof variant !== 'object' || Array.isArray(variant)) {
      throw new EndpointError('Each bundle option must be an object.', { code: 'INVALID_INPUT' });
    }
    const stock = Number(variant.stock);
    if (!Number.isSafeInteger(stock) || stock < 0) {
      throw new EndpointError('Bundle option stock must be a non-negative integer.', { code: 'INVALID_INPUT' });
    }
    total += stock;
  }
  if (!Number.isSafeInteger(parentStock) || parentStock < 0 || total !== parentStock) {
    throw new EndpointError('Product stock must equal the sum of bundle option stock.', { code: 'BUNDLE_STOCK_MISMATCH' });
  }
}

function numeric(value, field, integerOnly = false) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || (integerOnly && !Number.isSafeInteger(n))) {
    throw new EndpointError(field + ' must be a non-negative ' + (integerOnly ? 'integer' : 'number') + '.', { code: 'INVALID_INPUT' });
  }
  return n;
}

function normalize(input, creating, current = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new EndpointError('Invalid product payload.', { code: 'INVALID_INPUT' });
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'action' || key === 'id' || key === 'reorder') continue;
    if (!writable.has(key)) throw new EndpointError('Unsupported product field: ' + key, { code: 'INVALID_FIELD' });
    if (key === 'name') {
      if (typeof value !== 'string' || !value.trim() || value.length > 240) throw new EndpointError('name must be a non-empty string.', { code: 'INVALID_INPUT' });
      output.name = value.trim();
    } else if (key === 'price') {
      output.price = numeric(value, 'price');
    } else if (key === 'stock') {
      output.stock = numeric(value, 'stock', true);
    } else if (key === 'sortOrder') {
      const n = Number(value);
      if (!Number.isSafeInteger(n)) throw new EndpointError('sortOrder must be an integer.', { code: 'INVALID_INPUT' });
      output.sortOrder = n;
    } else if (key === 'isActive' || key === 'active' || key === 'isFeatured') {
      if (typeof value !== 'boolean') throw new EndpointError(key + ' must be a boolean.', { code: 'INVALID_INPUT' });
      output[key === 'active' ? 'isActive' : key] = value;
    } else if (key === 'category' || key === 'imageUrl' || key === 'description') {
      if (value !== null && typeof value !== 'string') throw new EndpointError(key + ' must be text or null.', { code: 'INVALID_INPUT' });
      output[key] = value;
    } else if (key === 'tags' || key === 'gallery') {
      if (!Array.isArray(value)) throw new EndpointError(key + ' must be an array.', { code: 'INVALID_INPUT' });
      output[key] = value;
    } else if (key === 'bundleConfig') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new EndpointError('bundleConfig must be an object.', { code: 'INVALID_INPUT' });
      output.bundleConfig = value;
    } else if (key === 'variants') {
      if (!Array.isArray(value)) throw new EndpointError('options must be an array.', { code: 'INVALID_INPUT' });
    } else if (key === 'lowStockThreshold') {
      numeric(value, 'lowStockThreshold', true);
    }
  }

  const currentBundle = current?.bundleConfig && typeof current.bundleConfig === 'object' && !Array.isArray(current.bundleConfig)
    ? current.bundleConfig : {};
  if (input.bundleConfig !== undefined) {
    output.bundleConfig = input.bundleConfig;
  }
  if (input.variants !== undefined || input.lowStockThreshold !== undefined) {
    output.bundleConfig = {
      ...currentBundle,
      ...(input.bundleConfig && typeof input.bundleConfig === 'object' && !Array.isArray(input.bundleConfig) ? input.bundleConfig : {}),
      ...(input.variants !== undefined ? { variants: input.variants } : {}),
      ...(input.lowStockThreshold !== undefined ? { lowStockThreshold: numeric(input.lowStockThreshold, 'lowStockThreshold', true) } : {}),
    };
  }
  const finalStock = output.stock !== undefined ? output.stock : Number(current?.stock ?? 0);
  const finalBundle = output.bundleConfig !== undefined ? output.bundleConfig : currentBundle;
  validateBundle(finalBundle, finalStock);
  if (input.action!=='saveCatalog' && finalBundle.volumePricing && (input.price!==undefined || input.bundleConfig || input.variants))
    validateVolume(finalBundle, finalBundle.variants?.length?finalBundle.variants.map(v=>v.price):[output.price??current?.price]);

  if (creating && (!output.name || output.price === undefined || output.stock === undefined)) {
    throw new EndpointError('name, price, and stock are required.', { code: 'INVALID_INPUT' });
  }
  if (!creating && Object.keys(output).length === 0) throw new EndpointError('No editable product fields supplied.', { code: 'INVALID_INPUT' });
  output.updatedAt = new Date();
  return output;
}

// Spreadsheet operations live in this existing module to preserve the platform's module capacity.
const sheetColumns = new Set(['product_key','product_id','revision','name','category','description','image_url','active','featured','sort_order','low_stock_threshold','price','stock','tags','gallery','variant_key','variant_id','variant_name','variant_price','variant_stock','variant_tag','variant_image']);
const sheetFields = {name:'name',category:'category',description:'description',image_url:'imageUrl',active:'isActive',featured:'isFeatured',sort_order:'sortOrder',low_stock_threshold:'lowStockThreshold',price:'price',stock:'stock',tags:'tags',gallery:'gallery'};
const sheetStateFields = ['name','price','stock','category','imageUrl','description','isActive','isFeatured','sortOrder','bundleConfig','tags','gallery'];
function sheetState(row) {
  return {name:row.name,price:Number(row.price),stock:Number(row.stock),category:row.category??null,imageUrl:row.imageUrl??null,description:row.description??null,isActive:row.isActive!==false&&row.isActive!==0,isFeatured:row.isFeatured===true||row.isFeatured===1,sortOrder:Number(row.sortOrder)||0,bundleConfig:row.bundleConfig||{},tags:row.tags||[],gallery:row.gallery||[]};
}
function sheetCanonical(value) {
  if(Array.isArray(value))return value.map(sheetCanonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,sheetCanonical(value[key])]));
  return value;
}
async function sheetHash(value) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(sheetCanonical(value))));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function sheetHas(value){return value!==undefined&&value!==null&&String(value).trim()!=='';}
function sheetNumber(value,field,integer=false,negative=false){
  const text=String(value).trim();if(!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text))throw new Error(field+' must contain a number, without currency symbols or formulas.');
  const number=Number(text);if(!Number.isFinite(number)||(!negative&&number<0)||(integer&&!Number.isSafeInteger(number)))throw new Error(field+' has an invalid number.');return number;
}
function sheetBoolean(value,field){const text=String(value).trim().toLowerCase();if(['true','yes','1'].includes(text))return true;if(['false','no','0'].includes(text))return false;throw new Error(field+' must be TRUE or FALSE.');}
function sheetText(value,field,max=10000){if(typeof value!=='string'&&typeof value!=='number')throw new Error(field+' must be text.');const text=String(value).trim();if(text.length>max)throw new Error(field+' is too long.');return text;}
function sheetImage(value,field){const text=sheetText(value,field,2000);if(text&&!(text.startsWith('https://')||text.startsWith('tgmedia:')||(/^\/(?!\/)/.test(text))))throw new Error(field+' must be an HTTPS image URL, /public path or existing tgmedia: asset reference.');return text;}
function sheetArray(value,field){let parsed;try{parsed=typeof value==='string'?JSON.parse(value):value;}catch{throw new Error(field+' must be a JSON array, for example ["New"].');}if(!Array.isArray(parsed)||parsed.some(x=>typeof x!=='string')||parsed.length>100)throw new Error(field+' must be an array of at most 100 text values.');return parsed;}
function sheetPatch(field,value){
  if(value==='[CLEAR]') {if(['category','description','image_url'].includes(field))return '';if(['tags','gallery'].includes(field))return [];throw new Error('[CLEAR] is not allowed for '+field+'.');}
  if(['active','featured'].includes(field))return sheetBoolean(value,field);
  if(['price','stock','low_stock_threshold','sort_order'].includes(field))return sheetNumber(value,field,field!=='price',field==='sort_order');
  if(field==='tags'||field==='gallery')return sheetArray(value,field);
  if(field==='image_url')return sheetImage(value,field);
  const text=sheetText(value,field,field==='name'?240:10000);if(field==='name'&&!text)throw new Error('name is required.');return text;
}
function sheetValidateVariants(values){
  const variants=values.bundleConfig?.variants;if(!Array.isArray(variants)||!variants.length)return;
  const seen=new Set();for(const v of variants){if(!v||typeof v.id!=='string'||!v.id||seen.has(v.id)||typeof v.name!=='string'||!v.name.trim())throw new Error('Every option needs a unique ID and non-empty name.');seen.add(v.id);numeric(v.price,'variant_price');numeric(v.stock,'variant_stock',true);}
  validateBundle(values.bundleConfig,values.stock);
}
async function sheetPreview(input){
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>1000||JSON.stringify(input.rows).length>1500000)throw new EndpointError('Import 1–1000 rows (up to 200 products) per file.',{code:'INVALID_INPUT'});
  const catalog=await db.select().from(products).all();const byId=new Map(catalog.map(row=>[String(row.id),row]));const groups=new Map();const errors=[];const warnings=[];
  for(let n=0;n<input.rows.length;n++){
    const record=input.rows[n];const row=Number(record?.row)||n+2;const cells=record?.cells;
    if(!cells||typeof cells!=='object'||Array.isArray(cells)){errors.push({row,message:'Invalid row.'});continue;}
    try{
      for(const key of Object.keys(cells))if(!sheetColumns.has(key))throw new Error('Unknown column: '+key);
      const id=sheetHas(cells.product_id)?sheetText(cells.product_id,'product_id',120):'';
      const key=sheetHas(cells.product_key)?sheetText(cells.product_key,'product_key',120):'';
      if(!id&&!key)throw new Error('Set product_key for a new product, or retain product_id and revision for an edit.');
      const groupKey=id?'id:'+id:'key:'+key;
      if(!groups.has(groupKey))groups.set(groupKey,{id,key,records:[]});groups.get(groupKey).records.push({row,cells});
    }catch(error){errors.push({row,message:String(error.message||error).replace(/variant_/g,'option_')});}
  }
  if(groups.size>200)throw new EndpointError('Import at most 200 products per file.',{code:'INVALID_INPUT'});
  const plan=[];
  for(const group of groups.values()){
    const first=group.records[0].row;
    try{
      const id=group.id||'sheet-'+(await sheetHash('product:'+group.key)).slice(0,40);const current=byId.get(id);
      if(group.id&&!current)throw new Error('Unknown product_id. To create a product, leave product_id blank and use a unique product_key.');
      const expected=current?sheetState(current):null;
      const base=group.id?expected:{name:'',price:0,stock:0,category:'General',imageUrl:'',description:'',isActive:false,isFeatured:false,sortOrder:0,bundleConfig:{lowStockThreshold:10},tags:[],gallery:[]};
      const values=JSON.parse(JSON.stringify(base));const common={};const seenVariants=new Set();const variants=Array.isArray(values.bundleConfig.variants)?values.bundleConfig.variants.map(v=>({...v})):[];
      let variantChanged=false;let hasVariantRows=false;
      const revision=current?await sheetHash(expected):null;
      for(const {row,cells} of group.records){
        if(group.id&&(!sheetHas(cells.revision)||String(cells.revision).trim()!==revision))throw new Error('Row '+row+': product changed since export, or revision is missing. Export again before editing.');
        for(const [column,field] of Object.entries(sheetFields))if(sheetHas(cells[column])){
          const value=sheetPatch(column,cells[column]);if(common[column]!==undefined&&JSON.stringify(common[column])!==JSON.stringify(value))throw new Error('Row '+row+': conflicting '+column+' values for the same product.');common[column]=value;
          if(field==='lowStockThreshold')values.bundleConfig={...values.bundleConfig,lowStockThreshold:value};else values[field]=value;
        }
        const variantColumns=['variant_id','variant_key','variant_name','variant_price','variant_stock','variant_tag','variant_image'];
        if(!variantColumns.some(key=>sheetHas(cells[key])))continue;
        hasVariantRows=true;
        const suppliedId=sheetHas(cells.variant_id)?sheetText(cells.variant_id,'variant_id',120):'';
        const vkey=sheetHas(cells.variant_key)?sheetText(cells.variant_key,'variant_key',120):!group.id&&sheetHas(cells.variant_name)?sheetText(cells.variant_name,'variant_name',240):'';
        if(!suppliedId&&!vkey)throw new Error('Row '+row+': retain variant_id for an edit, or set variant_key to add an option.');
        const vid=suppliedId||'sv-'+(await sheetHash(id+':'+vkey)).slice(0,36);
        if(seenVariants.has(vid))throw new Error('Row '+row+': duplicate option ID/key in this product.');seenVariants.add(vid);
        const at=variants.findIndex(v=>String(v.id)===vid);
        if(suppliedId&&at<0)throw new Error('Row '+row+': unknown variant_id; clear it and supply variant_key to add an option.');
        const old=at>=0?variants[at]:null;const next=old?{...old}:{id:vid,name:'',price:0,stock:0,tag:'NONE',imageUrl:''};
        for(const [column,field] of [['variant_name','name'],['variant_price','price'],['variant_stock','stock'],['variant_tag','tag'],['variant_image','imageUrl']])if(sheetHas(cells[column])){
          const cell=cells[column];let value;
          if(column==='variant_image')value=cell==='[CLEAR]'?'':sheetImage(cell,column);
          else if(column==='variant_price'||column==='variant_stock')value=sheetNumber(cell,column,column==='variant_stock');
          else value=sheetText(cell,column,240);
          next[field]=value;if(field==='imageUrl'&&Object.prototype.hasOwnProperty.call(next,'image_url'))next.image_url=value;
        }
        if(!old&&(!sheetHas(cells.variant_name)||!sheetHas(cells.variant_price)||!sheetHas(cells.variant_stock)))throw new Error('Row '+row+': new options need variant_name, variant_price and variant_stock (0 is allowed).');
        if(!next.name)throw new Error('Row '+row+': variant_name is required.');
        if(at>=0)variants[at]=next;else variants.push(next);variantChanged=true;
      }
      if(variants.length){
        if(common.price!==undefined||common.stock!==undefined)throw new Error('For products with options, leave price/stock blank and edit variant_price/variant_stock.');
        if(variantChanged){values.bundleConfig={...values.bundleConfig,variants};values.stock=variants.reduce((n,v)=>n+Number(v.stock),0);values.price=Math.min(...variants.map(v=>Number(v.price)));}
      }else if(!group.id&&(common.price===undefined||common.stock===undefined))throw new Error('New products without options need price and stock (0 is allowed).');
      if(!values.name)throw new Error('name is required for a new product.');
      const normalized=normalize(values,true,current);delete normalized.updatedAt;sheetValidateVariants(normalized);
      const desired=sheetState(normalized);const unchanged=current&&await sheetHash(expected)===await sheetHash(desired);
      if(!group.id&&current&&!unchanged)throw new Error('product_key already belongs to an imported product. Export it and use product_id/revision to edit; use a new key for a different size/product.');
      if(!group.id&&!current&&catalog.some(p=>String(p.name).toLowerCase()===values.name.toLowerCase()))warnings.push({row:first,message:'Another product has this name. This will be a separate product; check sizes and product_key.'});
      plan.push({id,expected,values:desired,rows:group.records.map(r=>r.row),kind:unchanged?'unchanged':current?'update':'create',name:desired.name});
    }catch(error){errors.push({row:first,message:String(error.message||error).replace(/variant_/g,'option_')});}
  }
  return {plan,errors,warnings,createCount:plan.filter(p=>p.kind==='create').length,updateCount:plan.filter(p=>p.kind==='update').length,unchangedCount:plan.filter(p=>p.kind==='unchanged').length};
}
const sheetSqlColumns={name:'name',price:'price',stock:'stock',category:'category',imageUrl:'image_url',description:'description',isActive:'is_active',isFeatured:'is_featured',sortOrder:'sort_order',bundleConfig:'bundle_config',tags:'tags',gallery:'gallery'};
function sheetSqlMatch(alias,path){return Object.entries(sheetSqlColumns).map(([field,column])=>['bundleConfig','tags','gallery'].includes(field)?`json(coalesce(${alias}.${column},'${field==='bundleConfig'?'{}':'[]'}')) IS json(json_extract(x.value,'$.${path}.${field}'))`:`${alias}.${column} IS json_extract(x.value,'$.${path}.${field}')`).join(' AND ');}
async function sheetApply(input){
  if(!Array.isArray(input.plan)||!input.plan.length||input.plan.length>200||JSON.stringify(input.plan).length>3000000)throw new EndpointError('Import preview is missing or too large.',{code:'INVALID_INPUT'});
  const seen=new Set();const plan=[];const current=await db.select().from(products).all();const byId=new Map(current.map(p=>[String(p.id),p]));
  for(const item of input.plan){
    if(!item||typeof item.id!=='string'||!item.id||item.id.length>120||seen.has(item.id))throw new EndpointError('Invalid or duplicate import product ID.',{code:'INVALID_INPUT'});seen.add(item.id);
    if(!item.values||sheetStateFields.some(key=>!Object.prototype.hasOwnProperty.call(item.values,key))||item.expected!==null&&(!item.expected||sheetStateFields.some(key=>!Object.prototype.hasOwnProperty.call(item.expected,key))))throw new EndpointError('Import snapshot is incomplete.',{code:'INVALID_INPUT'});
    const values=normalize(item.values,true,item.expected);delete values.updatedAt;sheetValidateVariants(values);const desired=sheetState(values);
    const actual=byId.has(item.id)?sheetState(byId.get(item.id)):null;
    if(await sheetHash(actual)!==await sheetHash(item.expected)&&await sheetHash(actual)!==await sheetHash(desired))throw new EndpointError('Products changed after preview. Preview the file again; nothing was imported.',{code:'BULK_CONFLICT'});
    plan.push({id:item.id,expected:item.expected,values:desired});
  }
  const invalid=`SELECT 1 FROM json_each(:plan) x LEFT JOIN products p ON p.id=json_extract(x.value,'$.id') WHERE (p.id IS NULL AND json_type(x.value,'$.expected')!='null') OR (p.id IS NOT NULL AND NOT (${sheetSqlMatch('p','values')}) AND (json_type(x.value,'$.expected')='null' OR NOT (${sheetSqlMatch('p','expected')})))`;
  const columns=Object.values(sheetSqlColumns);const fields=Object.keys(sheetSqlColumns);
  // One SQLite statement: the global snapshot guard either permits the entire file or writes nothing.
  const result=await db.run(`INSERT INTO products(id,${columns.join(',')},created_at,updated_at)
    SELECT json_extract(x.value,'$.id'),${fields.map(field=>`json_extract(x.value,'$.values.${field}')`).join(',')},:now,:now FROM json_each(:plan) x
    WHERE NOT EXISTS (${invalid}) AND NOT EXISTS (SELECT 1 FROM products p WHERE p.id=json_extract(x.value,'$.id') AND ${sheetSqlMatch('p','values')})
    ON CONFLICT(id) DO UPDATE SET ${columns.map(column=>column+'=excluded.'+column).join(',')},updated_at=excluded.updated_at RETURNING id`,{':plan':JSON.stringify(plan),':now':Math.floor(Date.now()/1000)});
  const after=await db.select().from(products).all();const afterMap=new Map(after.map(p=>[String(p.id),p]));
  for(const item of plan)if(!afterMap.has(item.id)||await sheetHash(sheetState(afterMap.get(item.id)))!==await sheetHash(item.values))throw new EndpointError('Import could not be confirmed against current products. Refresh and export/preview again before further edits.',{code:'BULK_CONFLICT'});
  return {success:true,count:plan.length,changed:Number(result?.rowsAffected??result?.rows?.length??0),ids:plan.map(p=>p.id)};
}

// Matches activeReservationTotals. Evaluate inside the write to close the checkout race.
const reservedLines = `SELECT r.variant_id FROM inventory_reservations r
 LEFT JOIN orders o ON o.id=r.order_id
 WHERE r.product_id=:id AND r.status<>'released'
 AND ((o.id IS NULL AND r.status='held' AND r.expires_at>unixepoch())
 OR (o.id IS NOT NULL AND lower(coalesce(o.status,'')) NOT IN ('cancelled','canceled','expired','rejected')))
 GROUP BY r.variant_id`;

// Staff-only data stays outside the public catalog and spreadsheet payloads.
// A single guarded ledger insert commits stock, pricing and codes together.
async function ensureMerchandising() {
  await db.run(
    "CREATE TABLE IF NOT EXISTS product_journal(seq INTEGER PRIMARY KEY, product TEXT NOT NULL, staff TEXT NOT NULL, stamp INTEGER NOT NULL, operation TEXT NOT NULL, note TEXT, previous TEXT, desired TEXT NOT NULL, profile TEXT NOT NULL)",
  );
  await db.run(
    "CREATE INDEX IF NOT EXISTS product_journal_lookup ON product_journal(product,seq)",
  );
  await db.run(
    "CREATE TABLE IF NOT EXISTS product_codes(code TEXT PRIMARY KEY COLLATE NOCASE, product TEXT NOT NULL)",
  );
  const cols = Object.values(sheetSqlColumns);
  await db.run(`CREATE TRIGGER IF NOT EXISTS product_commit_v1 AFTER INSERT ON product_journal BEGIN
 DELETE FROM product_codes WHERE product=NEW.product;
 INSERT INTO product_codes SELECT value,NEW.product FROM json_each(NEW.profile) WHERE key IN ('sku','barcode') AND value<>'';
 INSERT INTO products(id,${cols.join(",")},created_at,updated_at)
 VALUES(NEW.product,${Object.keys(sheetSqlColumns)
   .map((k) => "json_extract(NEW.desired,'$." + k + "')")
   .join(",")},NEW.stamp,NEW.stamp)
 ON CONFLICT(id) DO UPDATE SET ${cols.map((c) => c + "=excluded." + c).join(",")},updated_at=excluded.updated_at;
 END`);
  await db.run(
    "CREATE TRIGGER IF NOT EXISTS product_clear_codes_v1 AFTER DELETE ON products BEGIN DELETE FROM product_codes WHERE product=OLD.id; END",
  );
}
function merchandisingError(message) {
  throw new EndpointError(message, { code: "PRODUCT_CONFLICT" });
}
async function manageCatalog(input, staff) {
  // Existing installations require no schema writes during catalog reads.
  const schema = await db.all("SELECT name FROM sqlite_master WHERE name IN ('product_journal','product_journal_lookup','product_codes','product_commit_v1','product_clear_codes_v1')");
  if (schema.length !== 5) await ensureMerchandising();
  if (input.action === "journal") {
    const result = await db.all(
      `SELECT seq,staff,stamp,operation,note,json_extract(previous,'$.stock') AS oldStock,json_extract(desired,'$.stock') AS stock,json_extract(previous,'$.price') AS oldPrice,json_extract(desired,'$.price') AS price FROM product_journal WHERE product=:id ORDER BY seq DESC LIMIT 50`,
      { ":id": input.id },
    );
    return result;
  }
  if (input.action === "catalog") {
    const rows = await db
      .select()
      .from(products)
      .orderBy(asc(products.sortOrder))
      .all();
    const meta = await db.all(
      `SELECT product,profile,seq,(SELECT max(stamp) FROM product_journal b WHERE b.product=a.product AND (operation='Receive' OR json_extract(desired,'$.stock')>coalesce(json_extract(previous,'$.stock'),0))) AS received FROM product_journal a WHERE seq=(SELECT max(seq) FROM product_journal WHERE product=a.product)`,
    );
    const profiles = new Map(meta.map((r) => [r.product, r]));
    return rows.map((p) => {
      const m = profiles.get(p.id),
        profile = JSON.parse(m?.profile || "{}");
      if (profile.special != null && Number(p.price) !== profile.special) {
        delete profile.special;
        delete profile.regular;
      }
      return { ...p, profile, revision: m?.seq || 0, received: m?.received };
    });
  }
  const id = input.id || crypto.randomUUID();
  const current = input.id
    ? await db.select().from(products).where(eq(products.id, id)).get()
    : null;
  const expected = current ? sheetState(current) : null;
  if (
    Boolean(input.id) !== Boolean(current) ||
    (await sheetHash(expected)) !==
      (await sheetHash(input.expected ? sheetState(input.expected) : null))
  )
    merchandisingError("This product changed. Refresh before saving.");
  const values = normalize({...input.values,action:"saveCatalog"}, !current, current);
  const desired = sheetState({ ...current, ...values });
  sheetValidateVariants(desired);
  const info = input.profile || {};
  const profile = {
    sku: String(info.sku || "").trim(),
    barcode: String(info.barcode || "").trim(),
    unit: String(info.unit || "pc").trim(),
    alerts: info.alerts !== false,
    categories: info.categories || [],
  };
  if (
    !Array.isArray(profile.categories) ||
    profile.categories.some((c) => typeof c !== "string" || c.length > 100) ||
    profile.unit.length > 24 ||
    [profile.sku, profile.barcode].some((c) => !/^[ -~]{0,64}$/.test(c))
  )
    merchandisingError(
      "Check unit, categories and codes. Use up to 64 printable ASCII characters per code.",
    );
  if (
    profile.sku &&
    profile.sku.toLowerCase() === profile.barcode.toLowerCase()
  )
    merchandisingError("Choose different SKU and barcode values.");
  const money = (n) => {
    if (
      !sheetHas(n) ||
      !Number.isSafeInteger(Math.round(Number(n) * 100)) ||
      Math.abs(n * 100 - Math.round(n * 100)) > 0.000001
    )
      merchandisingError("Enter a price with up to two decimals.");
    return numeric(n, "Amount");
  };
  if (sheetHas(info.cost)) profile.cost = money(info.cost);
  const variants = desired.bundleConfig.variants || [];
  if (variants.length)
    desired.price = Math.min(...variants.map((v) => money(v.price)));
  else if (sheetHas(info.special)) {
    profile.special = money(info.special);
    profile.regular = money(info.regular);
    if (profile.special >= profile.regular)
      merchandisingError("Special price must be lower than regular price.");
    desired.price = profile.special;
  } else desired.price = money(desired.price);
  try { validateVolume(desired.bundleConfig,variants.length?variants.map(v=>v.price):[desired.price]); }
  catch(error){merchandisingError(error.message);}
  const operation = input.operation || "Edit";
  if (
    !["Edit", "Receive", "Deduct", "Set", "Price", "Visibility"].includes(
      operation,
    )
  )
    merchandisingError("Unknown operation.");
  const result = await db.run(
    `INSERT INTO product_journal(product,staff,stamp,operation,note,previous,desired,profile)
 SELECT :id,:staff,unixepoch(),:operation,:note,json_extract(x.value,'$.expected'),:desired,:profile
 FROM json_each(:plan) x LEFT JOIN products p ON p.id=:id
 WHERE ((p.id IS NULL AND json_type(x.value,'$.expected')='null') OR (p.id IS NOT NULL AND ${sheetSqlMatch("p", "expected")}))
 AND NOT EXISTS(${reservedLines} HAVING SUM(r.quantity)>CASE
 WHEN coalesce(json_array_length(:desired,'$.bundleConfig.variants'),0)>0 THEN
 coalesce((SELECT CAST(json_extract(v.value,'$.stock') AS INTEGER) FROM json_each(:desired,'$.bundleConfig.variants') v WHERE json_extract(v.value,'$.id')=r.variant_id),0)
 WHEN r.variant_id='default' THEN json_extract(:desired,'$.stock') ELSE 0 END)
 AND coalesce((SELECT max(seq) FROM product_journal WHERE product=:id),0)=:revision
 AND NOT EXISTS(SELECT 1 FROM product_codes WHERE product<>:id AND code IN (:sku,:barcode))
 RETURNING seq`,
    {
      ":id": id,
      ":staff": String(staff.id),
      ":operation": operation,
      ":note": String(input.note || "").slice(0, 240),
      ":desired": JSON.stringify(desired),
      ":profile": JSON.stringify(profile),
      ":plan": JSON.stringify([{ expected }]),
      ":revision": input.revision || 0,
      ":sku": profile.sku,
      ":barcode": profile.barcode,
    },
  );
  if (!result.rows?.length && !result.rowsAffected)
    merchandisingError(
      "SKU or barcode already used, stock reserved, or product changed. Refresh and check the entry.",
    );
  return { success: true, product: { id } };
}

export default async function (input, ctx) {
  const staff=await requireAdmin(ctx);
  if (["catalog","journal","saveCatalog"].includes(input?.action)) return manageCatalog(input, staff);
  const action = input?.action;
  if(action==='updateVariantPrices')return await updateVariantPrices(input);

  if (action === 'bulkPreview') return sheetPreview(input);
  if (action === 'bulkApply') return sheetApply(input);
  if (action === 'bulkExport') {
    const rows=await db.select().from(products).orderBy(asc(products.sortOrder)).all();
    const exported=[];for(const row of rows)exported.push({...row,sheetRevision:await sheetHash(sheetState(row))});
    return {products:exported};
  }

  if (action === 'promoOptions') {
    const rows = await db.select({ id: products.id, name: products.name,
      isActive: products.isActive, bundleConfig: products.bundleConfig })
      .from(products).orderBy(asc(products.sortOrder)).all();
    return rows.map(row => ({ id: row.id, name: row.name, isActive: row.isActive,
      variants: (Array.isArray(row.bundleConfig?.variants) ? row.bundleConfig.variants : [])
        .map(variant => ({ id: String(variant.id), name: String(variant.name || variant.id) })) }));
  }

  if (action === 'list') return await db.select().from(products).orderBy(asc(products.sortOrder)).all();

  if (action === 'reorder') {
    if (!Array.isArray(input?.reorder) || input.reorder.length > 500) throw new EndpointError('reorder must be an array of at most 500 items.', { code: 'INVALID_INPUT' });
    const seen = new Set();
    for (const item of input.reorder) {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || !Number.isSafeInteger(item.sortOrder) || seen.has(item.id)) {
        throw new EndpointError('Each reorder item needs a unique product ID and integer sortOrder.', { code: 'INVALID_INPUT' });
      }
      seen.add(item.id);
    }
    // Deliberately update only sort_order; never replace/delete the product collection.
    for (const item of input.reorder) {
      const result = await db.update(products).set({ sortOrder: item.sortOrder, updatedAt: new Date() }).where(eq(products.id, item.id)).returning().run();
      if (!result[0]) throw new EndpointError('Product not found while reordering: ' + item.id, { code: 'NOT_FOUND' });
    }
    return { success: true, count: input.reorder.length };
  }

  if (action === 'create') {
    const values = normalize(input, true);
    values.createdAt = new Date();
    const [product] = await db.insert(products).values(values).returning().run();
    return { success: true, product };
  }

  if (action === 'update') {
    if (typeof input?.id !== 'string' || !input.id.trim()) throw new EndpointError('A product ID is required.', { code: 'INVALID_INPUT' });
    const current = await db.select().from(products).where(eq(products.id, input.id)).get();
    if (!current) throw new EndpointError('Product not found.', { code: 'NOT_FOUND' });
    const values = normalize(input, false, current);
    const [product] = await db.update(products).set(values).where(eq(products.id, input.id)).returning().run();
    if (!product) throw new EndpointError('Product not found.', { code: 'NOT_FOUND' });
    return { success: true, product };
  }

  if (action === 'delete') {
    if (typeof input?.id !== 'string' || !input.id.trim()) throw new EndpointError('A product ID is required.', { code: 'INVALID_INPUT' });
    const deleted = await db.run(`DELETE FROM products WHERE id=:id AND NOT EXISTS(${reservedLines}) RETURNING id`, {':id':input.id});
    if (!deleted.rows?.length && !deleted.rowsAffected) merchandisingError('Product missing or reserved by an order. Hide it from the shop instead.');
    return { success: true, id: input.id };
  }

  throw new EndpointError('Unsupported product action.', { code: 'INVALID_ACTION' });
}
