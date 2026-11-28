import JsBarcode from 'jsbarcode';
import { PRIME_DOCUMENT_LOGO, loadDocumentArtwork, canvasToPngBlob, type DocumentArtworkImage } from './print-document-image';
export type DeliverySlip = { orderNumber: string; dateTime: string; receiver: string; phone: string; address: string; provider: string; collect: number | null };
export const SLIP_NOTICE = 'DO NOT ACCEPT IF THIS LABEL IS TAMPERED WITH.';
export function drawDeliverySlip(canvas: HTMLCanvasElement, slip: DeliverySlip, artwork: {logo:DocumentArtworkImage}): HTMLCanvasElement {
  for (const key of ['orderNumber','dateTime','receiver','phone','address','provider'] as const) {
    if (!slip[key].trim() || slip[key] === '—' || slip[key] === 'Address not provided') throw new Error('Complete the order date, receiver, contact, address and delivery provider before generating a slip.');
  }
  if (slip.address.startsWith('Address not provided')) throw new Error('Complete the delivery address before generating a slip.');
  if (slip.collect !== null && (!Number.isFinite(slip.collect) || slip.collect < 0)) throw new Error('The collection amount is invalid.');
  if (!/^[\x20-\x7e]+$/.test(slip.orderNumber)) throw new Error("The order number cannot be encoded as Code 128.");
  if (!artwork?.logo) throw new Error('The official PRIME delivery slip artwork could not be loaded.');
  // 304 dots at 203 dpi = 38.04 mm. Leave 2 mm of white margin each side.
  const width = 304, margin = 16, content = width - margin * 2;
  const barcode = document.createElement('canvas');
  JsBarcode(barcode, slip.orderNumber, { format: 'CODE128', width: 2, height: 65, margin: 20, displayValue: false, background: '#ffffff', lineColor: '#000000' });
  // Never shrink bars to fractional dots: a narrow printer must retain scannability.
  if (barcode.width > content) {
    JsBarcode(barcode, slip.orderNumber, { format: 'CODE128', width: 1, height: 65, margin: 10, displayValue: false });
  }
  if (barcode.width > content) throw new Error('This order number is too long for a scannable 38 mm barcode.');
  canvas.width = width;
  const measure = canvas.getContext('2d'); if (!measure) throw new Error('Slip rendering is unavailable.');
  const rows: {text:string;size:number;gap:number}[] = [];
  const add = (text:string,size=20,gap=5) => {
    measure.font = `${size}px "Lato Condensed", Lato, sans-serif`;
    let line = '';
    for (const word of text.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (line && measure.measureText(candidate).width > content) {
        rows.push({text:line,size,gap:2}); line = '';
      }
      for (const char of (line ? ' ' : '') + word) {
        if (measure.measureText(line + char).width > content && line) {
          rows.push({text:line,size,gap:2}); line = '';
        }
        line += char;
      }
    }
    if (line) rows.push({text:line.trim(),size,gap});
  };
  add('#' + slip.orderNumber,18); add(slip.dateTime,16,24);
  add(slip.receiver.toLocaleUpperCase('en-PH'),28,8); add(slip.phone,22,8); add(slip.address,20,24);
  add(slip.provider,22,8);
  if (slip.collect !== null) { add('COLLECT UPON DELIVERY',17); add('PHP ' + slip.collect.toFixed(2),26,12); }
  add(SLIP_NOTICE,16,12);
  const logoWidth = 240;
  const logoHeight = Math.max(1, Math.round(logoWidth * (Number(artwork.logo.height)||342) / (Number(artwork.logo.width)||1740)));
  const headerHeight = logoHeight + 12;
  const height = 32 + headerHeight + rows.reduce((sum,row)=>sum+row.size+row.gap,0) + barcode.height + 30;
  if (height > 15000) throw new Error('This address is too long for a single delivery slip.');
  canvas.height = height;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0,0,width,canvas.height);
  ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  // Use the same official artwork as the invoice, preserving its aspect ratio.
  // Source-in keeps the transparent shape while turning the ink solid black.
  const brand = document.createElement('canvas'); brand.width = logoWidth; brand.height = logoHeight;
  const brandCtx = brand.getContext('2d');
  if (!brandCtx) throw new Error('Slip artwork rendering is unavailable.');
  brandCtx.drawImage(artwork.logo, 0, 0, logoWidth, logoHeight);
  brandCtx.globalCompositeOperation = 'source-in'; brandCtx.fillStyle = '#000';
  brandCtx.fillRect(0, 0, logoWidth, logoHeight);
  ctx.drawImage(brand, (width - logoWidth) / 2, 16);
  let y = 16 + headerHeight;
  for (const row of rows) {
    ctx.font = `400 ${row.size}px "Lato Condensed", Lato, sans-serif`;
    ctx.fillText(row.text,width/2,y); y += row.size + row.gap;
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcode,Math.floor((width-barcode.width)/2),y);
  ctx.font = '16px "Lato Condensed", Lato, sans-serif'; ctx.fillText(slip.orderNumber,width/2,y+barcode.height+4);
  return canvas;
}

/** Mirror invoice creation: await fonts/artwork, draw once, export a PNG Blob. */
export async function createDeliverySlipImage(slip: DeliverySlip): Promise<{blob:Blob;width:number;height:number}> {
  const [,logo] = await Promise.all([
    document.fonts?.ready,
    loadDocumentArtwork(PRIME_DOCUMENT_LOGO, 'The official PRIME logo'),
  ]);
  const canvas = drawDeliverySlip(document.createElement('canvas'), slip, {logo});
  const blob = await canvasToPngBlob(canvas, 'Could not generate the delivery slip image.', 'The delivery slip artwork cannot be included in an image.');
  return {blob,width:canvas.width,height:canvas.height};
}
