import { removeCourierLogoBackground } from './delivery-slip-logo';
import JsBarcode from 'jsbarcode';
import { PRIME_DOCUMENT_LOGO, loadDocumentArtwork, canvasToPngBlob, type DocumentArtworkImage } from './print-document-image';
export type DeliverySlip = { orderNumber: string; dateTime: string; receiver: string; phone: string; address: string; notes?: string; provider: string; courierId?: string; courierLogo?: string; collect: number | null };
export const SLIP_NOTICE = 'DO NOT ACCEPT IF THIS SECURITY LABEL HAS BEEN TAMPERED WITH.';
export function drawDeliverySlip(canvas: HTMLCanvasElement, slip: DeliverySlip, artwork: {logo:DocumentArtworkImage;courierLogo?:DocumentArtworkImage}): HTMLCanvasElement {
  for (const key of ['orderNumber','dateTime','receiver','phone','address','provider'] as const) {
    if (!slip[key].trim() || slip[key] === '—' || slip[key] === 'Address not provided') throw new Error('Complete the order date, receiver, contact, address and delivery provider before generating a slip.');
  }
  if (slip.address.startsWith('Address not provided')) throw new Error('Complete the delivery address before generating a slip.');
  if (slip.collect !== null && (!Number.isFinite(slip.collect) || slip.collect < 0)) throw new Error('The collection amount is invalid.');
  if (!/^[\x20-\x7e]+$/.test(slip.orderNumber)) throw new Error("The order number cannot be encoded as Code 128.");
  if (!artwork?.logo) throw new Error('The official PRIME delivery slip artwork could not be loaded.');

  // 50 × 80 mm at 208 dpi. Keep all ink within the centered 392-dot print head.
  const width = 409, height = 655, content = 360, margin = (width - content) / 2;
  const barcode = document.createElement('canvas');
  // Use whole printer dots and a ten-module quiet zone on either side.
  for (const dots of [3, 2, 1]) {
    JsBarcode(barcode, slip.orderNumber, {
      format: 'CODE128', width: dots, height: 64, margin: 0, marginTop: 6,
      marginLeft: dots * 10, marginRight: dots * 10, displayValue: false,
    });
    if (barcode.width <= 392) break;
  }
  if (barcode.width > 392) throw new Error('This order number is too long for a scannable 48 mm barcode.');
  canvas.width = width;
  const measure = canvas.getContext('2d'); if (!measure) throw new Error('Slip rendering is unavailable.');
  const rows: {text:string;size:number;gap:number;blankLine?:boolean;expand?:boolean;font:string;separator?:boolean;collection?:boolean}[] = [];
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
  const titleSize = 24;
  const titleY = 16 + logoHeight + 10;
  const orderY = titleY + titleSize + 10;
  const footerHeight = barcode.height + 16 + 32 + noticeSize + 16;
  let barcodeY = Math.floor(height - footerHeight);
  // Reflow long delivery details before reducing type. Never rescale Code 128 bars.
  let spare = -1;
  for (let size = 16; size >= 13; size--) {
    rows.length = 0;
    add(slip.orderNumber, 22, 5);
    add(slip.dateTime, 16, 8);
    rows[rows.length-1].expand = true;
    separator();
    add(slip.receiver.toLocaleUpperCase('en-PH'), size + 9, 8, '"Lato Condensed", Lato, sans-serif', 600);
    add(slip.phone, 20, 8, '"Lato Condensed", Lato, sans-serif', 600);
    rows[rows.length-1].blankLine = true;
    add(slip.address, size, 3, '"Lato", sans-serif');
    rows[rows.length-1].blankLine = true;
    add('ADDITIONAL DETAILS & LANDMARK', size, 4, '"Roboto Condensed", sans-serif');
    add(slip.notes?.trim() || 'NONE PROVIDED', size, 8, '"Lato", sans-serif');
    separator();
    rows[rows.length-1].blankLine = true;
    for (const row of rows) if (row.blankLine) row.gap = size;
    rows.push({text:'₱ ' + (slip.collect ?? 0).toFixed(2),size:72,gap:12,font:'',collection:true});
    const end = orderY + rows.reduce((sum,row)=>sum+row.size+row.gap,0);
    barcodeY = Math.floor(height - footerHeight);
    if (end > barcodeY) {
      barcodeY += 24;
      for (const row of rows) if (!row.collection && !row.blankLine) row.gap = Math.min(row.gap, 2);
    }
    spare = barcodeY - orderY - rows.reduce((sum,row)=>sum+row.size+row.gap,0);
    if (spare >= 0) break;
  }
  if (spare < 0) throw new Error('Delivery details exceed one 50 × 80 mm sticker. Shorten the notes or address before printing.');
  // Leave unused paper below the notice for clearance at the tear bar.
  const inset = Math.min(4, Math.floor(spare / 4));
  for (const row of rows) {
    if ((row.separator && !row.blankLine) || row.expand) row.gap += inset;
  }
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
  ctx.drawImage(brand, (width - logoWidth) / 2, 16 + inset);
  ctx.font = '400 24px "Roboto Condensed", sans-serif';
  ctx.fillText('DELIVERY JOB ORDER', width / 2, titleY + inset, content);
  let y = orderY + inset;
  for (const row of rows) {
    if (row.collection) {
      const boxWidth = 240, columnWidth = boxWidth/2, boxX = (width-boxWidth)/2;
      ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.strokeRect(boxX,y,boxWidth,row.size);
      ctx.fillRect(width/2-1,y,2,row.size);
      if (!artwork.courierLogo) {
        ctx.font = '600 16px Lato, sans-serif';
        ctx.fillText(slip.provider,boxX+columnWidth/2,y+26,columnWidth-12);
      } else {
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
      }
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
  // Follow the collection box. Only tighten the notice gap on crowded labels.
  const noticeGap = Math.min(32, Math.floor(height - 16 - noticeSize - y - barcode.height - 16));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcode,Math.floor((width-barcode.width)/2),y);
  ctx.font = '16px "Lato Condensed", Lato, sans-serif'; ctx.fillText(slip.orderNumber,width/2,y+barcode.height);
  ctx.font = noticeFont(); ctx.fillText(SLIP_NOTICE,width/2,y + barcode.height + 16 + noticeGap,content);
  return canvas;
}

/** Mirror invoice creation: await fonts/artwork, draw once, export a PNG Blob. */
export async function createDeliverySlipImage(slip: DeliverySlip): Promise<{blob:Blob;width:number;height:number}> {
  const [,logo,courierLogo] = await Promise.all([
    Promise.all([document.fonts?.ready, document.fonts?.load?.('400 24px "Roboto Condensed"', 'DELIVERY JOB ORDER'), document.fonts?.load?.('600 25px "Lato"', slip.receiver.toLocaleUpperCase('en-PH')), document.fonts?.load?.('600 20px "Lato"', slip.phone), document.fonts?.load?.('400 16px "Lato"', slip.address+' '+(slip.notes?.trim()||'NONE PROVIDED')+' ₱'), document.fonts?.load?.('600 16px "Roboto Condensed"', SLIP_NOTICE)]),
    loadDocumentArtwork(PRIME_DOCUMENT_LOGO, 'The official PRIME logo'),
    slip.courierLogo?.trim() ? loadDocumentArtwork(slip.courierLogo, 'The courier logo') : Promise.resolve(undefined),
  ]);
  const canvas = drawDeliverySlip(document.createElement('canvas'), slip, {logo,courierLogo});
  const blob = await canvasToPngBlob(canvas, 'Could not generate the delivery slip image.', 'The delivery slip artwork cannot be included in an image.');
  return {blob,width:canvas.width,height:canvas.height};
}
