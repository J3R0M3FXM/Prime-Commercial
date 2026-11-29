import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import * as XLSX from 'xlsx';
import {PRODUCT_COLUMNS,parseProductCsv,productCsv,productExportGrid,productSpreadsheetBlob,readProductSpreadsheet} from '../lib/product-spreadsheet.ts';
import {readFileSync} from 'node:fs';
const product={id:'prod-10-20',sheetRevision:'a'.repeat(64),name:'=Brand, "Name"\nLiteral',price:10,stock:4,category:'Premium',isActive:false,isFeatured:true,imageUrl:'tgmedia:asset:main',tags:['A','B'],gallery:['https://example.test/a.png'],bundleConfig:{lowStockThreshold:4,variants:[{id:'10ml',name:'10 ml Amyl',price:10,stock:0,tag:'SALE',image_url:'tgmedia:asset:v1'},{id:'20ml',name:'20 ml Pentyl',price:20,stock:4,tag:'NONE'}]}};
const grid=productExportGrid([product]);assert.equal(grid.length,3);assert.equal(grid[1][PRODUCT_COLUMNS.indexOf('price')],'');assert.equal(grid[1][PRODUCT_COLUMNS.indexOf('stock')],'');
for(const format of ['csv','xlsx']){
 const blob=await productSpreadsheetBlob([product],format);const rows=await readProductSpreadsheet(new File([await blob.arrayBuffer()],'products.'+format));assert.equal(rows.length,2);assert.equal(rows[0].cells.name,product.name);assert.equal(String(rows[0].cells.active).toLowerCase(),'false');assert.equal(String(rows[0].cells.variant_stock),'0');assert.equal(rows[1].cells.variant_name,'20 ml Pentyl');assert.equal(rows[0].cells.image_url,'tgmedia:asset:main');assert.equal(rows[0].cells.variant_image,'tgmedia:asset:v1');assert.equal(rows[0].cells.revision,product.sheetRevision);assert.deepEqual(JSON.parse(rows[0].cells.tags),['A','B']);
}
assert.match(productCsv([['name'],['=2+3']]),/'=2\+3/);
assert.equal(parseProductCsv(productCsv([['product_key','name','price','stock'],['x',"'=literal",1,0]]))[0].cells.name,"'=literal");
const semi=parseProductCsv('sep=;\r\nproduct_key;name;price;stock\r\nnew;"Text; multiline\nname";1;0');assert.equal(semi[0].cells.name,'Text; multiline\nname');
assert.throws(()=>parseProductCsv('product_key,name,name\nx,x,x'),/Duplicate/);assert.throws(()=>parseProductCsv('product_key,unknown\nx,x'),/Unknown/);assert.throws(()=>parseProductCsv('product_key,name\nx,"unfinished'),/not closed/);
const book=XLSX.utils.book_new();const sheet=XLSX.utils.aoa_to_sheet([['product_key','name','price','stock'],['new','New',1,1]]);sheet.C2={t:'n',v:2,f:'1+1'};XLSX.utils.book_append_sheet(book,sheet,'Products');const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'});await assert.rejects(readProductSpreadsheet(new File([bytes],'formula.xlsx')),/formula/);
const template=await productSpreadsheetBlob([],'xlsx',true);await assert.rejects(readProductSpreadsheet(new File([await template.arrayBuffer()],'template.xlsx')),/at least one/);
await assert.rejects(readProductSpreadsheet(new File([new Uint8Array(5*1024*1024+1)],'too-large.xlsx')),/5 MB/);
await assert.rejects(readProductSpreadsheet(new File(['not zip'],'invalid.xlsx')),/xlsx workbook/);
await assert.rejects(readProductSpreadsheet(new File(['x'],'unsupported.xls')),/xlsx or .csv/);
assert.throws(()=>parseProductCsv('product_key,name,price,stock\n'+Array.from({length:1001},(_,i)=>`p${i},name,1,0`).join('\n')),/1000/);
const normal=new Uint8Array(await (await productSpreadsheetBlob([product],'xlsx')).arrayBuffer());const view=new DataView(normal.buffer);for(let i=0;i<normal.length-46;i++)if(view.getUint32(i,true)===0x02014b50){view.setUint32(i+24,21*1024*1024,true);break;}await assert.rejects(readProductSpreadsheet(new File([normal],'expanded.xlsx')),/20 MB/);
const java=readFileSync('android/app/src/main/java/ph/primenetwork/prime/SecureAdminAuthPlugin.java','utf8');assert.match(java,/"text\/csv"/);assert.match(java,/application\/vnd.openxmlformats-officedocument.spreadsheetml.sheet/);assert.match(java,/ACTION_CREATE_DOCUMENT/);
console.log('PASS: XLSX/CSV export/import roundtrips, Sheets-compatible CSV, multiline/Unicode/literal formula text, variant IDs and 0 stock, hidden flags, asset references, templates, malformed headers/quotes, formula rejection, expanded ZIP/file/row limits and native save MIME support.');
