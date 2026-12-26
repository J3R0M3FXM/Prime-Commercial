import { validateVolume } from './volume-pricing.js';
import { db, EndpointError } from 'sdk';

export async function updateVariantPrices(input) {
  const id=String(input.id||'').trim(),updates=input.variantPrices,added=input.newVariants||[];
  if(!id||!Array.isArray(updates)||!Array.isArray(added)||!updates.length&&!added.length||updates.length+added.length>100)throw new EndpointError('Choose option prices to apply.',{code:'INVALID_INPUT'});
  const current=await db.get('SELECT id,bundle_config FROM products WHERE id=:id',{':id':id});
  if(!current)throw new EndpointError('Product not found.',{code:'NOT_FOUND'});
  const before=typeof current.bundle_config==='string'?current.bundle_config:JSON.stringify(current.bundle_config||{}),bundle=JSON.parse(before);
  const variants=Array.isArray(bundle.variants)?bundle.variants.map(v=>({...v})):[];
  const seen=new Set();
  const price=(value,allowZero=false)=>{const n=Number(value);if(!Number.isFinite(n)||(allowZero?n<0:n<=0)||n>1_000_000_000||Math.abs(n*100-Math.round(n*100))>1e-5)throw new EndpointError('Prices must be positive amounts with at most two decimal places.',{code:'INVALID_INPUT'});return Math.round(n*100)/100;};
  for(const update of updates){const key=String(update?.id||''),variant=variants.find(v=>String(v.id)===key);
    if(!variant||seen.has(key))throw new EndpointError('A selected option changed. Refresh the product.',{code:'PRODUCT_CHANGED'});seen.add(key);
    if(price(variant.price,true)!==price(update.expectedPrice,true))throw new EndpointError('A selected price changed. Refresh the product and review the matrix again.',{code:'PRODUCT_CHANGED'});
    variant.price=price(update.price);
  }
  for(const entry of added){const key=String(entry?.id||''),name=String(entry?.name||'').trim();
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(key)||!name||name.length>120||seen.has(key)||variants.some(v=>String(v.id)===key||String(v.name).trim().toLowerCase()===name.toLowerCase()))throw new EndpointError('A new option already exists or is invalid. Refresh the product.',{code:'PRODUCT_CHANGED'});
    seen.add(key);variants.push({id:key,name,price:price(entry.price),stock:0,tag:'NONE',imageUrl:''});
  }
  const next={...bundle,variants},minimum=Math.min(...variants.map(v=>Number(v.price)||0));
  try{validateVolume(next,variants.map(v=>v.price));}catch(error){throw new EndpointError(error.message,{code:"INVALID_INPUT"});}
  const result=await db.run("UPDATE products SET bundle_config=:bundle,price=:price,updated_at=unixepoch() WHERE id=:id AND coalesce(bundle_config,'{}')=:before",{':id':id,':bundle':JSON.stringify(next),':price':minimum,':before':before});
  if(!Number(result?.rowsAffected))throw new EndpointError('The product changed while saving. Refresh and retry; no prices were overwritten.',{code:'PRODUCT_CHANGED'});
  return {success:true,id,variantPrices:variants.map(v=>({id:String(v.id),price:Number(v.price)}))};
}
