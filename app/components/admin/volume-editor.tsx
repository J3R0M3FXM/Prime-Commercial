import { volumeOffer, volumePrice } from "@/tgcloud/lib/volume-pricing.js";
import { formatPHP } from "@/lib/currency";

type Tier = { min: number; value: number };
type Offer = { scope: string; kind: string; tiers: Tier[] };

export default function VolumeEditor({bundle, prices, update}:{
  bundle: Record<string,any>; prices: number[]; update:(next:Record<string,any>)=>void;
}) {
  const offer:Offer|null=volumeOffer(bundle);
  function save(next:Offer|null) {
    const config={...bundle,enabled:false,volumePricing:next};
    update(config);
  }
  function change(index:number,patch:Partial<Tier>) {
    if(offer) save({...offer,tiers:offer.tiers.map((row,i)=>i===index?{...row,...patch}:row)});
  }
  return <section className="border-t text-xs">
    <label className="serverless-switch"><span>Buy More, Save More</span>
      <input type="checkbox" checked={!!offer} onChange={e=>save(e.target.checked?
        {scope:"option",kind:"percent",tiers:[{min:2,value:0}]}:null)}/>
    </label>
    {!offer&&<p className="py-2 text-slate-600">Enable quantity pricing to create bundles. For example, offer 10% off when a customer buys three or more units.</p>}
    {offer&&<div className="space-y-2 pb-2">
      <label className="serverless-field">Count Quantities
        <select value={offer.scope} onChange={e=>save({...offer,scope:e.target.value})}>
          <option value="option">Per Option</option><option value="product">Combine Options of This Product</option>
        </select>
      </label>
      <label className="serverless-field">Pricing Method
        <select value={offer.kind} onChange={e=>save({...offer,kind:e.target.value,tiers:offer.tiers.map(t=>({...t,value:0}))})}>
          <option value="percent">Percentage Off</option><option value="amount">Amount Off Each Unit</option><option value="unit">Fixed Unit Price</option>
        </select>
      </label>
      <p>The highest qualifying level applies to every eligible unit. Discounts start from the current selling price.</p>
      {offer.tiers.map((row,i)=>{
        const preview=prices.map(p=>volumePrice(p,bundle,row.min));
        return <div key={i} className="border-t pt-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="serverless-field">Minimum Quantity<input type="number" min={2} max={1000} required value={row.min||""} onChange={e=>change(i,{min:Number(e.target.value)})}/></label>
            <label className="serverless-field">{offer.kind==="percent"?"Discount (%)":offer.kind==="amount"?"Discount (PHP)":"Unit Price (PHP)"}<input type="number" required min="0.01" step="0.01" value={row.value||""} onChange={e=>change(i,{value:Number(e.target.value)})}/></label>
          </div>
          <div className="flex items-center justify-between"><span>{row.value>0&&row.min>1&&prices.length>0?((prices.length>1?"From ":"")+formatPHP(Math.min(...preview))+" each · "+formatPHP(Math.min(...preview)*row.min)+" for "+row.min):""}</span>
          {offer.tiers.length>1&&<button type="button" className="min-h-10 text-red-800" onClick={()=>save({...offer,tiers:offer.tiers.filter((_,j)=>i!==j)})}>Remove</button>}</div>
        </div>
      })}
      {offer.tiers.length<12&&<button type="button" className="serverless-action" onClick={()=>save({...offer,tiers:[...offer.tiers,{min:offer.tiers[offer.tiers.length-1].min+1,value:0}]})}>Add Bundle Level</button>}
    </div>}
  </section>
}
