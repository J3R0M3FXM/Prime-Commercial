import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {productSpreadsheetBlob,readProductSpreadsheet} from '../lib/product-spreadsheet.ts';
import {generatePricingMatrix,describePricingMatrix,applyPricingMatrix,suggestPricingTargets} from '../lib/pricing-matrix.ts';
for(const [start,base] of [[100,1000],[100,500],[10,20],[1,10],[0.01,0.1],[10000000,100000000],[149,999],[0.01,0.06]]){
 const rows=generatePricingMatrix(start,base);assert.equal(rows.length,10);assert.equal(rows[0].price,start);assert.equal(rows[5].price,base);
 for(let i=1;i<rows.length;i++) {assert.ok(rows[i].price>rows[i-1].price);assert.ok(rows[i].price* Math.round(rows[i-1].quantity*100)<=rows[i-1].price*Math.round(rows[i].quantity*100)+1e-7);}
 for(const row of rows.filter(r=>r.category==='BULK')){assert.ok(row.savings>=0);assert.ok(row.price<=row.regularPrice);assert.equal(row.discount,Math.round(row.savings/row.regularPrice*10000)/100);}
}
const bulk=generatePricingMatrix(950,4800);assert.deepEqual(bulk.slice(6).map(row=>row.pricingQuantity),[1.3,1.7,2.2,4.7]);for(const row of bulk.slice(6))assert.equal(row.regularPrice,Math.round(4800*row.pricingQuantity*100)/100);
const linear=generatePricingMatrix(100,1000);assert.equal(linear[1].price,200,'0.20 price cannot charge more per gram than 0.10');
for(const args of [[10,10],[0,10],[10,101],[10,9],['',10],[NaN,20],[1.001,2],['1e2',200],[1,1.01],[Infinity,100]])assert.throws(()=>generatePricingMatrix(...args));
const rows=generatePricingMatrix(100,500),original=structuredClone(rows);assert.deepEqual(rows,original);
const bad=rows.map(r=>r.price);bad[1]=999;assert.throws(()=>describePricingMatrix(bad,100,500),/unit|preceding|Reference/);
bad[1]=0;assert.throws(()=>describePricingMatrix(bad,100,500),/positive/);
const originalVariants=[{id:'v10',name:'Amyl 10ml',price:10,stock:7,imageUrl:'tgmedia:10',tag:'SALE',custom:{formula:'amyl'}},{id:'v20',name:'Pentyl 20ml',price:20,stock:3,image_url:'/20.png'}];
const targets=rows.map(()=> '');targets[1]='variant:0';targets[2]='new';let count=0;
assert.throws(()=>applyPricingMatrix(originalVariants,rows,targets,'ml',false,()=>`new${count++}`),/Confirm/);
const next=applyPricingMatrix(originalVariants,rows,targets,'ml',true,()=>`new${count++}`);
assert.deepEqual(next[0],{...originalVariants[0],price:rows[1].price});assert.deepEqual(next[1],originalVariants[1]);assert.equal(next[2].name,'0.30 ml');assert.equal(next[2].stock,0);assert.equal(next[2].price,rows[2].price);assert.equal(originalVariants[0].price,10,'Original draft not mutated');
assert.throws(()=>applyPricingMatrix(originalVariants,rows,rows.map(()=>''),'g',true,()=>''),/at least one/);
const duplicate=rows.map(()=> '');duplicate[0]='variant:0';duplicate[1]='variant:0';assert.throws(()=>applyPricingMatrix(originalVariants,rows,duplicate,'g',true,()=>''),/only once/);
duplicate[1]='variant:100';assert.throws(()=>applyPricingMatrix(originalVariants,rows,duplicate,'g',true,()=>''),/only once/);
const create=rows.map(()=> '');create[0]='new';assert.throws(()=>applyPricingMatrix([{id:'x',name:'0.10 g'}],rows,create,'g',true,()=>''),/already exists/);
assert.throws(()=>applyPricingMatrix(originalVariants,rows,create,'g',true,()=>originalVariants[0].id),/unique/);
// Generated variant prices remain ordinary catalog fields in both spreadsheet formats.
for(const format of ['xlsx','csv']){const blob=await productSpreadsheetBlob([{id:'pricing-product',name:'Matrix',sheetRevision:'a'.repeat(64),price:next[0].price,stock:10,bundleConfig:{variants:next}}],format);const exported=await readProductSpreadsheet(new File([await blob.arrayBuffer()],'matrix.'+format));assert.equal(exported.length,3);assert.equal(Number(exported[0].cells.variant_price),next[0].price);assert.equal(exported[0].cells.variant_id,'v10');assert.equal(Number(exported[2].cells.variant_stock),0);assert.equal(exported[2].cells.variant_name,'0.30 ml');}
// Broad coverage of cent-level and typical anchors: every returned matrix obeys the invariants.
let passed=0,rejected=0;
for(let a=1;a<=300;a+=3)for(let b=a+5;b<=a*10;b+=7){try{const matrix=generatePricingMatrix(a/100,b/100);describePricingMatrix(matrix.map(r=>r.price),a/100,b/100);passed++;}catch(err){assert.match(err.message,/cent precision|reference prices|0.05/);rejected++;}}
console.log(`PASS: ${passed} anchor pairs, ${rejected} precision conflicts; fixed anchors, monotonic totals/unit rates, nonnegative actual savings, manual edits, explicit mappings, stock/image/metadata preservation, new-variant confirmation and duplicate guards.`);

const matches=suggestPricingTargets([{id:'a',name:'Amyl 0.10g'},{id:'b',name:'1.00'},{id:'c',name:'0.10 ml'},{id:'d',name:'0.20g A'},{id:'e',name:'0.20g B'}],generatePricingMatrix(100,1000),'g');assert.equal(matches[0],'variant:0');assert.equal(matches[5],'variant:1');assert.equal(matches[1],'','Ambiguous same-size formulas must be selected manually');
