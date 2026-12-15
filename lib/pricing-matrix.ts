export type PricingUnit = 'g' | 'ml';
export type PricingRow = {quantity:number;pricingQuantity:number;category:'RETAIL'|'BULK';price:number;regularPrice:number;discount:number;savings:number;pricePerUnit:number};
export const PRICING_QUANTITIES=[0.10,0.20,0.30,0.40,0.50,1,1.50,2,2.50,5] as const;
export const PRICING_BASE_QUANTITIES=[0.10,0.20,0.30,0.40,0.50,1,1.30,1.70,2.20,4.70] as const;
const discounts=[0,0,0,0,0,0,0.02,0.04,0.06,0.08];
const cents=(value:number)=>Math.round(value*100);
function money(value:unknown):number {
 if(typeof value!=='number'&&typeof value!=='string')throw Error('Enter valid reference prices.');
 const text=String(value).trim();const n=Number(text);
 if(!/^\d+(?:\.\d{1,2})?$/.test(text)||!Number.isFinite(n)||n<=0||n>1000000000)throw Error('Prices must be positive amounts with at most two decimal places (maximum PHP 1,000,000,000).');
 return cents(n);
}
function anchors(start:unknown,base:unknown):[number,number]{
 const a=money(start),b=money(base);
 if(a>10000000000||b>10000000000)throw Error('Reference prices must not exceed PHP 100,000,000.');
 if(b<=a||b>a*10)throw Error('The 1.00 price must exceed the 0.10 price and be no more than ten times it.');
 // There must be room for the four intermediate prices at one-cent precision.
 if(b-a<5)throw Error('The reference prices must differ by at least PHP 0.05.');
 return [a,b];
}
function preferNine(target:number,lo:number,hi:number):number {
 if(lo>hi)throw Error('These anchors cannot produce consistent prices at cent precision. Adjust the reference prices.');
 const first=Math.ceil((lo-900)/1000)*1000+900,last=Math.floor((hi-900)/1000)*1000+900;
 if(first<=last)return Math.max(first,Math.min(last,Math.round((target-900)/1000)*1000+900));
 return Math.max(lo,Math.min(hi,Math.round(target)));
}
export function generatePricingMatrix(price010:unknown,price100:unknown):PricingRow[]{
 const [start,base]=anchors(price010,price100);const prices:number[]=[];
 for(let i=0;i<PRICING_QUANTITIES.length;i++){
  const quantity=PRICING_QUANTITIES[i];let price:number;
  if(i===0)price=start;
  else if(i===5)price=base;
  else {
   const previous=prices[i-1],previousQuantity=PRICING_QUANTITIES[i-1];
   const minimum=Math.max(previous+1,i<5?Math.ceil(base*quantity-1e-7):0);
   // Reserve one cent for every remaining retail step, while never increasing the unit rate.
   const maximum=Math.floor(Math.min(previous*quantity/previousQuantity+1e-7,i<5?base-(5-i):base*PRICING_BASE_QUANTITIES[i]*(1-discounts[i])+1e-7));
   const target=i<5?start+(base-start)*Math.pow((quantity-0.1)/0.9,0.8):base*PRICING_BASE_QUANTITIES[i]*(1-discounts[i]);
   price=preferNine(target,minimum,maximum);
  }
  prices.push(price);
 }
 return describePricingMatrix(prices.map(p=>p/100),price010,price100);
}
export function describePricingMatrix(prices:unknown[],price010:unknown,price100:unknown):PricingRow[]{
 const [start,base]=anchors(price010,price100);
 if(prices.length!==PRICING_QUANTITIES.length)throw Error('The pricing preview is incomplete.');
 const amounts=prices.map(money);
 if(amounts[0]!==start||amounts[5]!==base)throw Error('Reference prices must remain unchanged.');
 return amounts.map((price,i)=>{
  const quantity=PRICING_QUANTITIES[i];
  if(i&&price<=amounts[i-1])throw Error(`The ${quantity.toFixed(2)} price must exceed the preceding quantity price.`);
  // Integer quantities in hundredths avoid floating-point unit-rate comparisons.
  if(i&&price*Math.round(PRICING_QUANTITIES[i-1]*100)>amounts[i-1]*Math.round(quantity*100))throw Error(`The ${quantity.toFixed(2)} price per unit must not exceed the preceding quantity's rate.`);
  const regular=i>=6?Math.round(base*PRICING_BASE_QUANTITIES[i]):price;
  if(i>=6&&price>regular)throw Error('Bulk prices must not exceed their regular totals.');
  const savings=regular-price;
  return {quantity,pricingQuantity:PRICING_BASE_QUANTITIES[i],category:i<6?'RETAIL':'BULK',price:price/100,regularPrice:regular/100,savings:savings/100,discount:i>=6?Math.round(savings/regular*10000)/100:0,pricePerUnit:Math.round(price/quantity)/100};
 });
}
export function applyPricingMatrix(variants:Array<Record<string,any>>,rows:PricingRow[],targets:string[],unit:PricingUnit,confirmedNew:boolean,idFactory:()=>string):Array<Record<string,any>>{
 if(!['g','ml'].includes(unit)||rows.length!==10||targets.length!==rows.length)throw Error('Generate a complete pricing preview first.');
 const checked=describePricingMatrix(rows.map(r=>r.price),rows[0].price,rows[5].price);
 const used=new Set<number>();const next=variants.map(v=>({...v}));let applied=0;
 for(let i=0;i<targets.length;i++){
  const target=targets[i];if(!target)continue;const row=checked[i];applied++;
  if(target==='new'){
   if(!confirmedNew)throw Error('Confirm creation of the new variants first.');
   const name=`${row.quantity.toFixed(2)} ${unit}`;
   if(next.some(v=>String(v.name).trim().toLowerCase()===name.toLowerCase()))throw Error(`${name} already exists. Match its existing variant instead.`);
   const id=idFactory();if(!id||next.some(v=>v.id===id))throw Error('Could not create a unique variant ID. Retry.');
   next.push({id,name,price:row.price,stock:0,tag:'NONE',imageUrl:''});
  }else{
   if(!/^variant:\d+$/.test(target))throw Error('Choose an existing variant or create a new one.');
   const index=Number(target.slice(8));if(!variants[index]||used.has(index))throw Error('Each existing variant can be matched only once.');used.add(index);
   // Only the price changes: stock, content/formula, names, IDs and images remain intact.
   next[index]={...variants[index],price:row.price};
  }
 }
 if(!applied)throw Error('Choose at least one variant to update or create.');
 return next;
}

/** Suggest only a unique, explicit quantity/unit match. Ambiguous formulas stay unselected. */
export function suggestPricingTargets(variants:Array<Record<string,any>>,rows:PricingRow[],unit:PricingUnit):string[]{
 return rows.map(row=>{const matches=variants.map((variant,index)=>{const name=String(variant.name||'').trim();const explicit=name.match(/(?:^|[^\d.])(\d*\.\d+|\d+(?:\.\d+)?)\s*(g|ml)\b/i),bare=name.match(/^(\d*\.\d+|\d+(?:\.\d+)?)$/);const quantity=explicit?explicit[2].toLowerCase()===unit?Number(explicit[1]):NaN:bare?Number(bare[1]):NaN;return Math.abs(quantity-row.quantity)<1e-8?index:-1;}).filter(index=>index>=0);return matches.length===1?'variant:'+matches[0]:'';});
}
