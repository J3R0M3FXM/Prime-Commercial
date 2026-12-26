// Shared by the product sheet, cart, POS and authoritative checkout.
// A threshold changes every unit on the line, never the inventory quantity.
export function volumeOffer(bundle) {
  if (bundle?.volumePricing) return bundle.volumePricing;
  if (bundle?.enabled && Number(bundle.discount)>0 && Number(bundle.discount)<100)
    return {scope:'option',kind:'percent',tiers:[{min:2,value:Number(bundle.discount)}]};
  return null;
}
export function volumePrice(base, bundle, quantity, combined=quantity) {
  const offer=volumeOffer(bundle);
  if (!Array.isArray(offer?.tiers)) return Number(base);
  const count=offer.scope==='product'?combined:quantity;
  const tier=offer.tiers.filter(t=>t.min<=count).sort((a,b)=>b.min-a.min)[0];
  if (!tier) return Number(base);
  const cents=Math.round(Number(base)*100), value=Math.round(Number(tier.value)*100);
  const result=offer.kind==='percent'?Math.round(cents*(10000-value)/10000):
    offer.kind==='amount'?cents-value:offer.kind==='unit'?value:cents;
  return result>0 && result<cents ? result/100 : Number(base);
}
export function validateVolume(bundle, prices) {
  const offer=bundle?.volumePricing;
  if (offer==null) return;
  if (!['option','product'].includes(offer.scope)||!['percent','amount','unit'].includes(offer.kind)||
      !Array.isArray(offer.tiers)||!offer.tiers.length||offer.tiers.length>12)
    throw Error('Choose a pricing method and add 1 to 12 quantity levels.');
  let last=1;
  const previous=prices.map(p=>Number(p));
  for(const tier of offer.tiers){
    if(!Number.isInteger(tier?.min)||tier.min<=last||tier.min>1000)
      throw Error('Enter increasing whole quantities from 2 to 1,000.');
    const value=tier.value;
    if(!Number.isFinite(value)||value<=0||Math.abs(Math.round(value*100)-value*100)>0.000001||
       (offer.kind==='percent'&&value>=100))throw Error('Use a positive discount or price with up to two decimals. Discounts must be below 100%.');
    for(let i=0;i<prices.length;i++){
      const price=volumePrice(prices[i],bundle,tier.min);
      if(!(price>0&&price<previous[i]))throw Error('Each level must lower every unit price and leave it above zero.');
      previous[i]=price;
    }
    last=tier.min;
  }
}
