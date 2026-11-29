import { removeCourierLogoBackground } from './delivery-slip-logo';
import JsBarcode from 'jsbarcode';
import { PRIME_DOCUMENT_LOGO, loadDocumentArtwork, canvasToPngBlob, type DocumentArtworkImage } from './print-document-image';
export type DeliverySlip = { orderNumber: string; dateTime: string; receiver: string; phone: string; address: string; notes?: string; provider: string; courierId?: string; courierLogo?: string; collect: number | null };
export const SLIP_NOTICE = 'DO NOT ACCEPT IF THIS LABEL IS TAMPERED WITH.';
export function drawDeliverySlip(canvas: HTMLCanvasElement, slip: DeliverySlip, artwork: {logo:DocumentArtworkImage;courierLogo:DocumentArtworkImage}): HTMLCanvasElement {
  for (const key of ['orderNumber','dateTime','receiver','phone','address','provider'] as const) {
    if (!slip[key].trim() || slip[key] === '—' || slip[key] === 'Address not provided') throw new Error('Complete the order date, receiver, contact, address and delivery provider before generating a slip.');
  }
  if (slip.address.startsWith('Address not provided')) throw new Error('Complete the delivery address before generating a slip.');
  if (slip.collect !== null && (!Number.isFinite(slip.collect) || slip.collect < 0)) throw new Error('The collection amount is invalid.');
  if (!/^[\x20-\x7e]+$/.test(slip.orderNumber)) throw new Error("The order number cannot be encoded as Code 128.");
  if (!artwork?.logo) throw new Error('The official PRIME delivery slip artwork could not be loaded.');
  if (!artwork?.courierLogo) throw new Error('Upload a logo for this courier in Admin → Couriers before generating a delivery slip.');
  // 304 dots at 203 dpi = 38.04 mm. Leave 2 mm of white margin each side.
  const width = 304, margin = 16, content = width - margin * 2;
  const barcode = document.createElement('canvas');
  JsBarcode(barcode, slip.orderNumber, { format: 'CODE128', width: 2, height: 33, margin: 0, marginTop: 20, marginLeft: 20, marginRight: 20, marginBottom: 0, displayValue: false, background: '#ffffff', lineColor: '#000000' });
  // Never shrink bars to fractional dots: a narrow printer must retain scannability.
  if (barcode.width > content) {
    JsBarcode(barcode, slip.orderNumber, { format: 'CODE128', width: 1, height: 33, margin: 0, marginTop: 10, marginLeft: 10, marginRight: 10, marginBottom: 0, displayValue: false });
  }
  if (barcode.width > content) throw new Error('This order number is too long for a scannable 38 mm barcode.');
  canvas.width = width;
  const measure = canvas.getContext('2d'); if (!measure) throw new Error('Slip rendering is unavailable.');
  const rows: {text:string;size:number;gap:number;font:string;separator?:boolean;collection?:boolean}[] = [];
  const add = (text:string,size=20,gap=5,family='"Lato Condensed", Lato, sans-serif',weight=400) => {
    const font = `${weight} ${size}px ${family}`;
    measure.font = font;
    let line = '';
    for (const word of text.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (line && measure.measureText(candidate).width > content) {
        rows.push({text:line,size,gap:2,font}); line = '';
      }
      for (const char of (line ? ' ' : '') + word) {
        if (measure.measureText(line + char).width > content && line) {
          rows.push({text:line,size,gap:2,font}); line = '';
        }
        line += char;
      }
    }
    if (line) rows.push({text:line.trim(),size,gap,font});
  };
  const separator = () => rows.push({text:'',size:2,gap:8,font:'',separator:true});
  add('#' + slip.orderNumber,18); add(slip.dateTime,16,8); separator();
  add(slip.receiver.toLocaleUpperCase('en-PH'),25,8,'"IBM Plex Mono", monospace',600); add(slip.phone,20,8,'"IBM Plex Mono", monospace',600); add(slip.address,12,2,'"Lato", sans-serif'); add(slip.notes?.trim()||'NONE PROVIDED',12,8,'"Lato", sans-serif'); separator();
  rows.push({text:'₱ ' + (slip.collect ?? 0).toFixed(2),size:72,gap:12,font:'',collection:true});
  // Keep the full notice on one line within the printable width.
  let noticeSize = 16;
  const noticeFont = () => `600 ${noticeSize}px "Roboto Condensed", sans-serif`;
  measure.font = noticeFont();
  while (measure.measureText(SLIP_NOTICE).width > content && noticeSize > 1) {
    noticeSize -= 0.25;
    measure.font = noticeFont();
  }
  const logoWidth = 240;
  const logoHeight = Math.max(1, Math.round(logoWidth * (Number(artwork.logo.height)||342) / (Number(artwork.logo.width)||1740)));
  const headerHeight = logoHeight + 12;
  const height = 16 + headerHeight + rows.reduce((sum,row)=>sum+row.size+row.gap,0) + barcode.height + 16 + 32 + noticeSize + 16;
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
    if (row.collection) {
      const boxWidth = 240, columnWidth = boxWidth/2, boxX = (width-boxWidth)/2;
      ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.strokeRect(boxX,y,boxWidth,row.size);
      ctx.fillRect(width/2-1,y,2,row.size);
      const courier = document.createElement('canvas');
      const sourceWidth = Number(artwork.courierLogo.width), sourceHeight = Number(artwork.courierLogo.height);
      if (!(sourceWidth>0 && sourceHeight>0)) throw new Error('The courier logo has invalid dimensions.');
      const sourceScale = Math.min(1,1024/Math.max(sourceWidth,sourceHeight));
      courier.width = Math.max(1,Math.round(sourceWidth*sourceScale)); courier.height = Math.max(1,Math.round(sourceHeight*sourceScale));
      const courierCtx = courier.getContext('2d');
      if (!courierCtx) throw new Error('Courier logo rendering is unavailable.');
      courierCtx.drawImage(artwork.courierLogo,0,0,courier.width,courier.height);
      let mask;
      try { mask = removeCourierLogoBackground(courierCtx.getImageData(0,0,courier.width,courier.height)); }
      catch { throw new Error('The courier logo background could not be removed. Upload a clearer logo in Admin → Couriers.'); }
      courier.width = mask.width; courier.height = mask.height;
      const pixels = courierCtx.createImageData(mask.width,mask.height); pixels.data.set(mask.data); courierCtx.putImageData(pixels,0,0);
      const scale = Math.min((columnWidth-16)/mask.width,(row.size-16)/mask.height);
      const logoWidth = mask.width*scale, logoHeight = mask.height*scale;
      ctx.drawImage(courier,boxX+(columnWidth-logoWidth)/2,y+(row.size-logoHeight)/2,logoWidth,logoHeight);
      const amountX = boxX+columnWidth*1.5, available = columnWidth-16;
      let labelSize = 15;
      ctx.font = `400 ${labelSize}px "Lato Condensed", Lato, sans-serif`;
      while (ctx.measureText('COLLECT AMOUNT').width>available && labelSize>1) {
        labelSize -= 0.25; ctx.font = `400 ${labelSize}px "Lato Condensed", Lato, sans-serif`;
      }
      ctx.fillText('COLLECT AMOUNT',amountX,y+9);
      let amountSize = 26;
      ctx.font = `400 ${amountSize}px "Lato Condensed", Lato, sans-serif`;
      while (ctx.measureText(row.text).width > available && amountSize > 1) {
        amountSize -= 0.25; ctx.font = `400 ${amountSize}px "Lato Condensed", Lato, sans-serif`;
      }
      ctx.fillText(row.text,amountX,y+34);
    } else if (row.separator) {
      const fade = ctx.createLinearGradient(margin,0,width-margin,0);
      fade.addColorStop(0,'rgba(0,0,0,0)'); fade.addColorStop(0.2,'rgba(0,0,0,0.7)');
      fade.addColorStop(0.5,'rgba(0,0,0,1)'); fade.addColorStop(0.8,'rgba(0,0,0,0.7)'); fade.addColorStop(1,'rgba(0,0,0,0)');
      ctx.fillStyle = fade; ctx.fillRect(margin,y,content,2); ctx.fillStyle = '#000';
    } else {
      ctx.font = row.font;
      ctx.fillText(row.text,width/2,y);
    }
    y += row.size + row.gap;
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcode,Math.floor((width-barcode.width)/2),y);
  ctx.font = '16px "Lato Condensed", Lato, sans-serif'; ctx.fillText(slip.orderNumber,width/2,y+barcode.height);
  ctx.font = noticeFont(); ctx.fillText(SLIP_NOTICE,width/2,y+barcode.height+16+32);
  return canvas;
}

/** Mirror invoice creation: await fonts/artwork, draw once, export a PNG Blob. */
export async function createDeliverySlipImage(slip: DeliverySlip): Promise<{blob:Blob;width:number;height:number}> {
  const [,logo,courierLogo] = await Promise.all([
    Promise.all([document.fonts?.ready, document.fonts?.load?.('600 25px "IBM Plex Mono"', slip.receiver.toLocaleUpperCase('en-PH')), document.fonts?.load?.('600 20px "IBM Plex Mono"', slip.phone), document.fonts?.load?.('400 12px "Lato"', slip.address+' '+(slip.notes?.trim()||'NONE PROVIDED')+' ₱'), document.fonts?.load?.('600 16px "Roboto Condensed"', SLIP_NOTICE)]),
    loadDocumentArtwork(PRIME_DOCUMENT_LOGO, 'The official PRIME logo'),
    slip.courierLogo?.trim() ? loadDocumentArtwork(slip.courierLogo, 'The courier logo') : Promise.reject(new Error('Upload a logo for this courier in Admin → Couriers before generating a delivery slip.')),
  ]);
  const canvas = drawDeliverySlip(document.createElement('canvas'), slip, {logo,courierLogo});
  const blob = await canvasToPngBlob(canvas, 'Could not generate the delivery slip image.', 'The delivery slip artwork cannot be included in an image.');
  return {blob,width:canvas.width,height:canvas.height};
}
