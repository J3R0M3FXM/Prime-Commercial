export const PRODUCT_COLUMNS = ['product_key','product_id','revision','name','category','description','image_url','active','featured','sort_order','low_stock_threshold','price','stock','tags','gallery','variant_key','variant_id','variant_name','variant_price','variant_stock','variant_tag','variant_image'] as const;
export type ProductSheetRow = {row:number;cells:Record<string,string|number|boolean>};
export type ProductSheetPlan = {id:string;name:string;kind:'create'|'update'|'unchanged';rows:number[];expected:Record<string,unknown>|null;values:Record<string,any>};
export type ProductSheetPreview = {plan:ProductSheetPlan[];errors:{row:number;message:string}[];warnings:{row:number;message:string}[];createCount:number;updateCount:number;unchangedCount:number};
export const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const SHEET_INSTRUCTIONS = [
  'Use Excel or Google Sheets. Import .xlsx or UTF-8 CSV; export Google Sheets as .xlsx or CSV.',
  'For mass edits, export first. Keep product_id, revision and option_id unchanged. A stale export is rejected.',
  'For new products, leave product_id/revision blank and set a unique product_key (for example BRAND-ITEM-10ML). Reusing a key does not create another copy.',
  'Repeat product_key or product_id on every option row. Repeat common product fields consistently or leave repeated cells blank.',
  'For new options, leave option_id blank. Set option_key when adding to an existing product. For new products option_name can serve as the key.',
  'Simple products: fill name, price and stock. Products with options: leave price/stock blank and fill option_name, option_price and option_stock instead.',
  'Option totals and minimum price are calculated automatically. Omitted options and unlisted product metadata are preserved; imports do not delete products or options.',
  'Blank cells preserve existing values. Use [CLEAR] to clear description, category, image_url, option_image, tags or gallery. Use 0 for zero stock or price.',
  'active and featured accept TRUE/FALSE, YES/NO or 1/0. Newly created products default to hidden unless active is TRUE.',
  'Use image URLs or existing tgmedia: asset references. Local photos must first be uploaded through Assets; embedded spreadsheet images are not imported.',
  'tags/gallery use JSON arrays of text, such as ["New","Premium"]. Keep 10 ml / 20 ml products and different formulas on distinct keys or option rows.',
  'Use the Products worksheet. A single-sheet workbook is also accepted. Hidden rows are included. Do not use formulas.',
  'Import limits: 1000 rows, 200 products, 5 MB file, 20 MB expanded workbook. All rows must pass preview before any changes are applied.',
  'CSV export prefixes formula-like text with an apostrophe for Excel safety; import reverses this export escape. XLSX stores text as literal strings.',
];
const sheetLibrary=()=>import('xlsx');
const displayColumns=PRODUCT_COLUMNS.map(key=>key.replace(/^variant_/,'option_'));
const validHeaders=new Set<string>(PRODUCT_COLUMNS);
function rowsFromGrid(grid:unknown[][]):ProductSheetRow[]{
  if(grid.length>1001)throw new Error('Import at most 1000 data rows per file.');
  if(!grid.length)throw new Error('The spreadsheet is empty.');
  const headers=grid[0].map(value=>String(value??'').replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[\s-]+/g,'_').replace(/^option_/,'variant_'));
  const seen=new Set<string>();for(const header of headers){if(!validHeaders.has(header))throw new Error(`Unknown or blank column: ${header||'(blank)'}. Use the template headers.`);if(seen.has(header))throw new Error(`Duplicate column: ${header}.`);seen.add(header);}
  if(!seen.has('product_key')&&!seen.has('product_id'))throw new Error('Include product_key for new products, or product_id and revision for edits.');
  const rows:ProductSheetRow[]=[];
  grid.slice(1).forEach((values,index)=>{
    if(!values.some(value=>String(value??'').trim()))return;
    if(values.length>headers.length&&values.slice(headers.length).some(value=>String(value??'').trim()))throw new Error(`Row ${index+2} has more cells than the header.`);
    const cells:Record<string,string|number|boolean>={};headers.forEach((header,column)=>{
      const value=values[column]??'';if(!['string','number','boolean'].includes(typeof value))throw new Error(`Row ${index+2}: unsupported cell value.`);
      if(typeof value==='string'&&value.length>20000)throw new Error(`Row ${index+2}: cell is too long.`);
      cells[header]=value as string|number|boolean;
    });rows.push({row:index+2,cells});
  });
  if(!rows.length)throw new Error('Fill in at least one product row before importing.');return rows;
}
export function parseProductCsv(text:string):ProductSheetRow[]{
  text=text.replace(/^\uFEFF/,'');let delimiter=',';
  if(/^sep=[,;\t]\r?\n/i.test(text)){delimiter=text[4];text=text.slice(text.indexOf('\n')+1);}else{
    const first=text.split(/\r?\n/,1)[0];const counts=new Map<string,number>([[',',0],[';',0],['\t',0]]);let quote=false;
    for(let i=0;i<first.length;i++){if(first[i]==='"')quote=!quote;else if(!quote&&counts.has(first[i]))counts.set(first[i],counts.get(first[i])!+1);}
    delimiter=[...counts].sort((a,b)=>b[1]-a[1])[0][0];
  }
  const grid:string[][]=[];let row:string[]=[];let cell='';let quoted=false;let closed=false;
  const pushCell=()=>{row.push(cell.startsWith("''")||/^'[\s]*[=+\-@\t\r]/.test(cell)?cell.slice(1):cell);cell='';closed=false;if(row.length>PRODUCT_COLUMNS.length)throw new Error('Too many spreadsheet columns.');};
  for(let i=0;i<text.length;i++){
    const char=text[i];if(quoted){if(char==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=char;}
    else if(char==='"'){if(cell||closed)throw new Error('Invalid CSV quoting. Export as UTF-8 CSV again.');quoted=true;}
    else if(char===delimiter){pushCell();}
    else if(char==='\r'||char==='\n'){if(char==='\r'&&text[i+1]==='\n')i++;pushCell();grid.push(row);row=[];if(grid.length>1002)throw new Error('Import at most 1000 data rows per file.');}
    else {if(closed&&char.trim())throw new Error('Unexpected characters after a quoted CSV cell.');if(!closed)cell+=char;}
  }
  if(quoted)throw new Error('A CSV quoted cell was not closed.');if(cell||row.length||closed){pushCell();grid.push(row);}while(grid.length&&grid.at(-1)!.every(value=>value===''))grid.pop();
  return rowsFromGrid(grid);
}
function boundWorkbook(data:ArrayBuffer){
  const v=new DataView(data);let end=-1;for(let i=v.byteLength-22;i>=Math.max(0,v.byteLength-65557);i--)if(v.getUint32(i,true)===0x06054b50){end=i;break;}
  if(end<0||v.getUint16(end+4,true)||v.getUint16(end+6,true))throw new Error('Use a standard .xlsx workbook.');
  const count=v.getUint16(end+10,true);let at=v.getUint32(end+16,true);if(count>128||at>=end)throw new Error('Workbook contains too many parts.');let expanded=0;
  for(let i=0;i<count;i++){
    if(at+46>end||v.getUint32(at,true)!==0x02014b50)throw new Error('Workbook ZIP structure is invalid.');
    if(v.getUint16(at+8,true)&1)throw new Error('Password-protected workbooks are not supported.');expanded+=v.getUint32(at+24,true);if(expanded>20*1024*1024)throw new Error('Workbook expands beyond 20 MB; remove embedded images or split it.');
    const length=v.getUint16(at+28,true);const name=new TextDecoder().decode(new Uint8Array(data,at+46,length));if(/vbaProject\.bin$/i.test(name))throw new Error('Use a macro-free .xlsx workbook.');at+=46+length+v.getUint16(at+30,true)+v.getUint16(at+32,true);
  }
}
export async function readProductSpreadsheet(file:File):Promise<ProductSheetRow[]>{
  if(file.size>5*1024*1024)throw new Error('Choose a spreadsheet no larger than 5 MB.');
  if(!file.size)throw new Error('The selected file is empty.');
  const bytes=await file.arrayBuffer();
  if(/\.csv$/i.test(file.name)){
    let encoding='utf-8';const b=new Uint8Array(bytes);if(b[0]===255&&b[1]===254)encoding='utf-16le';if(b[0]===254&&b[1]===255)encoding='utf-16be';
    try{return parseProductCsv(new TextDecoder(encoding,{fatal:true}).decode(bytes));}catch(error){if(error instanceof TypeError)throw new Error('Save the CSV using UTF-8 encoding, or import an .xlsx file.');throw error;}
  }
  if(!/\.xlsx$/i.test(file.name))throw new Error('Choose .xlsx or .csv. Google Sheets can download either format.');boundWorkbook(bytes);
  const XLSX=await sheetLibrary();const info=XLSX.read(bytes,{type:'array',bookSheets:true});const name=info.SheetNames.includes('Products')?'Products':info.SheetNames.length===1?info.SheetNames[0]:'';
  if(!name)throw new Error('Name the product worksheet Products, or use a workbook with one sheet.');
  const book=XLSX.read(bytes,{type:'array',sheets:[name],sheetRows:1002,cellFormula:true,cellHTML:false,cellDates:false});const sheet=book.Sheets[name];
  if(!sheet)throw new Error('The product worksheet could not be read.');
  const range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']||'A1');if(range.e.r>1000||range.e.c>=PRODUCT_COLUMNS.length)throw new Error('Import at most 1000 rows and the template columns. Remove unused formatted rows/columns.');
  for(const [address,cell] of Object.entries(sheet))if(!address.startsWith('!')&&cell?.f)throw new Error(`Cell ${address} contains a formula. Paste values only before importing.`);
  return rowsFromGrid(XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',raw:true}));
}
export function productExportGrid(products:any[]):unknown[][]{
  const rows:unknown[][]=[Array.from(displayColumns)];
  for(const p of products){
    const variants=Array.isArray(p.bundleConfig?.variants)?p.bundleConfig.variants:Array.isArray(p.variants)?p.variants:[];
    for(const v of variants.length?variants:[null]){
      const row:Record<string,unknown>={product_key:'',product_id:p.id,revision:p.sheetRevision||'',name:p.name,category:p.category||'',description:p.description||'',image_url:p.imageUrl||'',active:(p.isActive??p.active)!==false,featured:p.isFeatured===true,sort_order:p.sortOrder??0,low_stock_threshold:p.bundleConfig?.lowStockThreshold??p.lowStockThreshold??10,price:v?'':p.price,stock:v?'':p.stock,tags:JSON.stringify(p.tags||[]),gallery:JSON.stringify(p.gallery||[]),variant_key:'',variant_id:v?.id||'',variant_name:v?.name||'',variant_price:v?.price??'',variant_stock:v?.stock??'',variant_tag:v?.tag||'',variant_image:v?.imageUrl||v?.image_url||''};
      rows.push(PRODUCT_COLUMNS.map(column=>row[column]??''));
    }
  }return rows;
}
export function productCsv(grid:unknown[][]):string{return '\uFEFF'+grid.map(row=>row.map(value=>{let text=String(value??'');if(typeof value==='string'&&(text.startsWith("'")||/^[\s]*[=+\-@\t\r]/.test(text)))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');}
export async function productSpreadsheetBlob(products:any[],format:'xlsx'|'csv',template=false):Promise<Blob>{
  const grid=template?[Array.from(displayColumns)]:productExportGrid(products);
  if(format==='csv')return new Blob([productCsv(grid)],{type:'text/csv'});
  const XLSX=await sheetLibrary();const book=XLSX.utils.book_new();const sheet=XLSX.utils.aoa_to_sheet(grid);sheet['!cols']=PRODUCT_COLUMNS.map(column=>({wch:['name','description','image_url','variant_image'].includes(column)?35:18}));
  XLSX.utils.book_append_sheet(book,sheet,'Products');XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['PRIME Product Spreadsheet'],...SHEET_INSTRUCTIONS.map(text=>[text])]),'Instructions');
  return new Blob([XLSX.write(book,{type:'array',bookType:'xlsx',compression:true})],{type:XLSX_MIME});
}
export async function saveProductSpreadsheet(blob:Blob,name:string):Promise<void>{
  if(blob.size>5*1024*1024)throw new Error('Export is larger than 5 MB; reduce the catalog export size.');
  const {nativeSupportDownloads,saveSupportAttachment}=await import('./support-file-export');
  if(nativeSupportDownloads()){await saveSupportAttachment(blob,name);return;}
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
