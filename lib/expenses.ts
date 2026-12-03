import { callServerless } from './telegram-serverless-client';
export type ExpenseEntry = {id:string;type:'expense'|'income';amount_cents:number;category:string;entry_date:string;entry_time:string;payee:string;method:string;reference:string;notes:string;receipt_id:string|null;status:'active'|'voided';void_reason:string;version:number;created_by:string;updated_by:string;created_at:number;updated_at:number;history?:Array<{action:string;by:string;at:number;version:number;values:Record<string,unknown>}>};
export type ExpensePage = {entries:ExpenseEntry[];summary:{count:number;expenses:number;income:number;net:number};categories:string[];breakdown:Array<{category:string;type:string;amount_cents:number}>;page:number;pageSize:number;from:string;to:string};
export type ExpenseFilters = {from:string;to:string;type:string;category:string;status:string;search:string};
export const EXPENSE_CATEGORIES=['Supplies','Rent','Utilities','Payroll','Transportation','Delivery','Repairs','Marketing','Fees','Taxes','Other'];
export const INCOME_CATEGORIES=['Additional Income','Reimbursement','Interest','Other'];
export const EXPENSE_METHODS:Record<string,string>={cash:'Cash',bank_transfer:'Bank Transfer',e_wallet:'E-Wallet',other:'Other'};
export function peso(cents:number){return '₱'+(cents/100).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});}
export function expenseClock(now=Date.now()){return new Date(now+8*3600000).toISOString().slice(0,16).split('T');}
export function expenseRange(period:string,now=Date.now()){
 const [to]=expenseClock(now);const date=new Date(to+'T00:00:00Z');
 if(period==='week')date.setUTCDate(date.getUTCDate()-6);
 return {from:period==='month'?to.slice(0,7)+'-01':period==='week'?date.toISOString().slice(0,10):to,to};
}
export async function requestExpenses<T>(action:string,input:Record<string,unknown>={}):Promise<T>{return callServerless<T>('manageCharges',{...input,action:'expense.'+action},action==='uploadReceipt'||action==='export'?60000:20000);}
export async function prepareExpenseReceipt(file:File):Promise<{name:string;data:string}>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>12*1024*1024)throw new Error('Choose a JPEG, PNG or WebP photo up to 12 MiB.');
 const url=URL.createObjectURL(file);
 try {
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Receipt photo could not be opened.'));img.src=url;});
  if(!image.naturalWidth||!image.naturalHeight)throw new Error('Receipt photo is empty.');
  const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Receipt photo could not be prepared.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [.85,.7,.55,.4]){const data=canvas.toDataURL('image/jpeg',quality).split(',')[1];if(data&&data.length<=614400)return {name:file.name.replace(/\.[^.]+$/,'').slice(0,105)+'.jpg',data};}
  throw new Error('Receipt photo is still too large. Crop unnecessary margins and try again.');
 }finally{URL.revokeObjectURL(url);}
}
export async function exportExpenseRows(filters:ExpenseFilters){
 const page=await requestExpenses<ExpensePage>('export',filters);
 const {productCsv,saveProductSpreadsheet}=await import('./product-spreadsheet');
 const grid:unknown[][]=[['Date (Philippines)','Time (Philippines)','Type','Category','Amount (PHP)','Payee / Source','Payment Method','Reference','Notes','Status','Void Reason','Entered By','Updated By','Version']];
 for(const row of page.entries)grid.push([row.entry_date,row.entry_time,row.type,row.category,(row.amount_cents/100).toFixed(2),row.payee,EXPENSE_METHODS[row.method]||row.method,row.reference,row.notes,row.status,row.void_reason,row.created_by,row.updated_by,row.version]);
 await saveProductSpreadsheet(new Blob([productCsv(grid)],{type:'text/csv;charset=utf-8'}),`PRIME-Cash-Flow-${filters.from}-${filters.to}.csv`);
 return page.entries.length;
}
