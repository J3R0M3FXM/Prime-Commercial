"use client";
import {useState} from 'react';
import {Download,Upload,FileSpreadsheet,Loader2} from 'lucide-react';
import {callServerless} from '@/lib/telegram-serverless-client';
import {SHEET_INSTRUCTIONS,readProductSpreadsheet,productSpreadsheetBlob,saveProductSpreadsheet,productCsv,type ProductSheetPreview,type ProductSheetRow,type ProductSheetPlan} from '@/lib/product-spreadsheet';
function changes(item:ProductSheetPlan):string[]{
 const before=item.expected as Record<string,any>|null;const next=item.values;const result:string[]=[];
 for(const key of ['name','category','description','imageUrl','isActive','isFeatured','price','stock','sortOrder','tags','gallery'])if(!before||JSON.stringify(before[key])!==JSON.stringify(next[key]))result.push(`${key}: ${before?JSON.stringify(before[key]):'(new)'} → ${JSON.stringify(next[key])}`);
 const oldVariants=Array.isArray(before?.bundleConfig?.variants)?before!.bundleConfig.variants:[];
 for(const v of next.bundleConfig?.variants||[]){const old=oldVariants.find((x:any)=>x.id===v.id);if(!old||JSON.stringify(old)!==JSON.stringify(v))result.push(`Variant ${v.name}: ${old?`${old.price} PHP / ${old.stock} stock`:'(new)'} → ${v.price} PHP / ${v.stock} stock; tag ${v.tag||'NONE'}; image ${v.imageUrl||v.image_url||'(none)'}`);}
 if(before?.bundleConfig?.lowStockThreshold!==next.bundleConfig?.lowStockThreshold)result.push(`Low stock threshold: ${before?.bundleConfig?.lowStockThreshold??'(default)'} → ${next.bundleConfig?.lowStockThreshold??'(default)'}`);
 return result.length?result:['No changes.'];
}
export default function ProductSpreadsheetPanel({disabled,onBusyChange,onApplied}:{disabled:boolean;onBusyChange:(busy:boolean)=>void;onApplied:()=>Promise<void>}){
 const [format,setFormat]=useState<'xlsx'|'csv'>('xlsx');const [busy,setBusy]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [rows,setRows]=useState<ProductSheetRow[]>([]);const [filename,setFilename]=useState('');const [preview,setPreview]=useState<ProductSheetPreview|null>(null);const [showAll,setShowAll]=useState(false);
 const begin=(label:string)=>{setBusy(label);onBusyChange(true);setError('');setNotice('');};const finish=()=>{setBusy('');onBusyChange(false);};
 async function exportFile(template=false){begin(template?'Preparing template…':'Exporting catalog…');try{
  const data=template?[]:(await callServerless<{products:any[]}>('manageProducts',{action:'bulkExport'},30000)).products;
  if(!Array.isArray(data))throw new Error('Catalog export could not be read.');
  const blob=await productSpreadsheetBlob(data,format,template);await saveProductSpreadsheet(blob,`PRIME-Products-${template?'Template':new Date().toISOString().slice(0,10)}.${format}`);setNotice('File ready. Check your chosen save destination or browser Downloads.');
 }catch(err:any){setError(err?.message||'Export failed.');}finally{finish();}}
 async function loadFile(file:File|undefined){if(!file)return;begin('Reading spreadsheet…');setPreview(null);setRows([]);setShowAll(false);setFilename(file.name);try{
  const data=await readProductSpreadsheet(file);setRows(data);setBusy('Validating rows…');const result=await callServerless<ProductSheetPreview>('manageProducts',{action:'bulkPreview',rows:data},60000);if(!Array.isArray(result?.plan)||!Array.isArray(result?.errors))throw new Error('Import Preview was invalid.');setPreview(result);
 }catch(err:any){setError(err?.message||'Could not read the spreadsheet.');}finally{finish();}}
 async function revalidate(){begin('Validating rows…');try{setPreview(await callServerless<ProductSheetPreview>('manageProducts',{action:'bulkPreview',rows},60000));}catch(err:any){setError(err?.message||'Preview failed.');}finally{finish();}}
 async function apply(){if(!preview||preview.errors.length||!preview.plan.length)return;begin('Applying import…');try{
  const result=await callServerless<{success:boolean;count:number;changed:number}>('manageProducts',{action:'bulkApply',plan:preview.plan},60000);if(!result?.success)throw new Error('Import was not confirmed.');setNotice(`Import complete: ${result.count} products confirmed, ${result.changed} changed.`);setPreview(null);setRows([]);await onApplied();
 }catch(err:any){setError((err?.message||'Import was not confirmed.')+' Retry Apply to recover the same import, or preview again after refreshing the file.');}finally{finish();}}
 async function errorReport(){if(!preview)return;begin('Preparing errors…');try{await saveProductSpreadsheet(new Blob([productCsv([['row','message'],...preview.errors.map(e=>[e.row,e.message])])],{type:'text/csv'}),'PRIME-Product-Import-Errors.csv');}catch(err:any){setError(err?.message||'Could not save errors.');}finally{finish();}}
 return <section className="prime-product-sheets" aria-label="Product spreadsheet import and export">
  <div className="prime-product-sheets__heading"><span><FileSpreadsheet size={15}/>Spreadsheet</span><select aria-label="Spreadsheet format" value={format} disabled={disabled||Boolean(busy)} onChange={e=>setFormat(e.target.value as 'xlsx'|'csv')}><option value="xlsx">Excel .xlsx</option><option value="csv">Sheets / CSV</option></select></div>
  <div className="prime-product-sheets__actions"><button type="button" disabled={disabled||Boolean(busy)} onClick={()=>void exportFile(true)}><Download size={14}/>Template</button><button type="button" disabled={disabled||Boolean(busy)} onClick={()=>void exportFile()}><Download size={14}/>Export</button><label aria-disabled={disabled||Boolean(busy)}><Upload size={14}/>Import<input type="file" aria-label="Import product spreadsheet" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={disabled||Boolean(busy)} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void loadFile(file);}}/></label></div>
  <details className="prime-product-sheets__instructions"><summary>Excel and Google Sheets Instructions</summary>{SHEET_INSTRUCTIONS.map(text=><p key={text}>{text}</p>)}</details>
  {busy&&<p role="status" className="prime-product-sheets__message"><Loader2 size={13} className="animate-spin"/>{busy}</p>}
  {error&&<p role="alert" className="prime-product-sheets__error">{error}</p>}{notice&&<p role="status" className="prime-product-sheets__notice">{notice}</p>}
  {preview&&<div className="prime-product-sheets__preview"><h2>Import Preview</h2><p className="font-mono">{filename} · {rows.length} rows</p><p>{preview.createCount} new · {preview.updateCount} edits · {preview.unchangedCount} unchanged · {preview.errors.length} errors</p>
   {preview.errors.length>0&&<div role="alert"><p>Fix every error before applying. No changes have been saved.</p>{preview.errors.slice(0,50).map((e,i)=><p key={i}>Row {e.row}: {e.message}</p>)}{preview.errors.length>50&&<p>{preview.errors.length-50} more errors in the download.</p>}<button type="button" disabled={Boolean(busy)} onClick={()=>void errorReport()}>Download Row Errors</button></div>}
   {preview.warnings.map((e,i)=><p className="prime-product-sheets__warning" key={i}>Row {e.row}: {e.message}</p>)}
   {(showAll?preview.plan:preview.plan.slice(0,20)).map(item=><details className="prime-product-sheets__record" key={item.id}><summary>{item.name} <span>{item.kind}</span></summary><small>Rows {item.rows.join(', ')}</small>{changes(item).map((change,index)=><p key={index}>{change}</p>)}</details>)}
   {!showAll&&preview.plan.length>20&&<button type="button" onClick={()=>setShowAll(true)}>Show all {preview.plan.length} products</button>}
   <div className="prime-product-sheets__actions"><button type="button" disabled={Boolean(busy)} onClick={()=>{setPreview(null);setRows([]);setError('');}}>Cancel</button><button type="button" disabled={Boolean(busy)} onClick={()=>void revalidate()}>Preview Again</button><button type="button" className="prime-product-sheets__apply" disabled={Boolean(busy)||Boolean(preview.errors.length)||!preview.plan.length||preview.createCount+preview.updateCount===0} onClick={()=>void apply()}>Apply Import</button></div>
  </div>}
 </section>;
}
