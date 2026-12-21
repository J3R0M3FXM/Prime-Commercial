"use client";
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createDeliverySlipImage, type DeliverySlip } from '@/lib/delivery-slip';
import { callServerless, resolveTelegramMedia } from '@/lib/telegram-serverless-client';
import { documentImageDataUrl } from '@/lib/print-document-image';

type PairedPrinter = {address:string;name:string};
const ThermalPrint = registerPlugin<{
  print(options:{image:string;heightMm:number;title:string}):Promise<void>;
  listBluetoothPrinters():Promise<{printers:PairedPrinter[]}>;
  printBluetooth(options:{image:string;address:string}):Promise<void>;
}>('ThermalPrint');

export default function DeliverySlipDialog({slip,onClose}:{slip:DeliverySlip;onClose:()=>void}) {
  const [image,setImage]=useState(''),[height,setHeight]=useState(0),[retry,setRetry]=useState(0);
  const [imageBlob,setImageBlob]=useState<Blob|null>(null);
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const [printers,setPrinters]=useState<PairedPrinter[]>([]),[printer,setPrinter]=useState('');
  const oneGram=Boolean((window as any).__ONEGRAM_EMBEDDED_UI__);
  const native=!oneGram && Capacitor.isNativePlatform();
  useEffect(()=>{
    let active=true,url='';setImage('');setImageBlob(null);setHeight(0);setError('');setStatus('');
    async function generate() {
      try {
      let reference = String(slip.courierLogo || '').trim();
      if (!reference) {
        const couriers = await callServerless<any[]>('manageCouriers',{action:'list'},20_000);
        const matches = (Array.isArray(couriers)?couriers:[]).filter(courier=>slip.courierId
          ? String(courier.id)===slip.courierId
          : String(courier.name || '').trim().toLowerCase()===slip.provider.trim().toLowerCase());
        if (matches.length!==1) throw new Error('This order’s courier could not be identified. Check its courier in Admin → Couriers.');
        reference = String(matches[0].logo || '').trim();
      }
      if (!reference) throw new Error('Upload a logo for this courier in Admin → Couriers before generating a delivery slip.');
      const courierLogo = await resolveTelegramMedia(reference);
      if (!active) return null;
      return await createDeliverySlipImage({...slip,courierLogo});
      } catch {
        if (!active) return null;
        setStatus('Courier artwork unavailable. The slip will use the courier name.');
        return createDeliverySlipImage({...slip,courierLogo:''});
      }
    }
    generate().then(result=>{
      if(active && result){url=URL.createObjectURL(result.blob);setImage(url);setImageBlob(result.blob);setHeight(result.height*25.4/208);}
    }).catch(e=>{if(active)setError(e?.message || e?.description || 'Unable to generate this delivery slip.');});
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[slip,retry]);
  useEffect(()=>{
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};
    window.addEventListener('keydown',close);
    return()=>window.removeEventListener('keydown',close);
  },[onClose]);

  async function loadPrinters() {
    setBusy(true);setError('');setStatus('');
    try {
      const result=await ThermalPrint.listBluetoothPrinters();
      setPrinters(result.printers);
      setPrinter(current=>result.printers.some(item=>item.address===current)?current:'');
      if(result.printers.length) setStatus('Select your paired printer below, then tap Print via Bluetooth.');
      if(!result.printers.length)setStatus('No paired devices. Pair your thermal printer in Android Bluetooth Settings, then refresh.');
    } catch(e){setError(e instanceof Error?e.message:'Unable to load Bluetooth printers.');}
    finally{setBusy(false);}
  }
  async function print(bluetooth=false) {
    setBusy(true);setError('');setStatus('');
    try {
      if(!imageBlob)throw Error('Generate the delivery slip before printing.');
      if(oneGram) {
        const bridge=(window as any).Telegram?.WebView;
        if(!bridge?.postEvent) throw Error('Reopen PRIME Admin in the updated OneGram app.');
        bridge.postEvent('onegram_print_slip',false,{image:await documentImageDataUrl(imageBlob)});
        setStatus('Choose your paired printer in the Android dialog.');
      } else if(bluetooth) {
        await ThermalPrint.printBluetooth({image:await documentImageDataUrl(imageBlob),address:printer});
        setStatus('Slip sent to the selected printer.');
      } else if(native) await ThermalPrint.print({image:await documentImageDataUrl(imageBlob),heightMm:height,title:'Delivery '+slip.orderNumber});
      else {
        const popup=window.open('','_blank','width=430,height=700');
        if(!popup)throw Error('Allow pop-ups to open the print dialog.');
        popup.document.write(`<!doctype html><html><head><title>Delivery Slip</title><style>@page{size:58mm ${height}mm;margin:0}html,body{margin:0;width:58mm}img{display:block;width:47.87mm;margin:auto;height:auto}</style></head><body><img alt="Delivery slip"></body></html>`);
        popup.document.close();
        const img=popup.document.querySelector('img')!;
        img.onload=()=>{popup.focus();popup.print();};img.src=image;
      }
    }catch(e){setError(e instanceof Error?e.message:'Printing unavailable.');}
    finally{setBusy(false);}
  }
  return createPortal(<div className="delivery-slip-overlay" role="dialog" aria-modal="true" aria-label="58 mm Delivery Slip">
    <header><strong>Delivery Slip · 58 mm</strong><button type="button" onClick={onClose} aria-label="Close delivery slip">Close</button></header>
    <div className="delivery-slip-content">
      {error&&<p role="alert">{error}</p>}
      {error&&!image&&<button type="button" onClick={()=>setRetry(value=>value+1)}>Retry slip</button>}
      {status&&<p role="status">{status}</p>}
      <section className="delivery-slip-bluetooth">
        <strong>58 mm roll · 48 mm print area · 208 dpi</strong>
        {oneGram && <button type="button" disabled={!image||busy} onClick={()=>void print(true)}>Print via Bluetooth</button>}
        {!native&&!oneGram&&<button type="button" disabled={!image||busy} onClick={()=>void print()}>Print / Save PDF</button>}
      </section>
      {native&&<section className="delivery-slip-bluetooth" aria-label="Bluetooth thermal printing">
        <strong>Bluetooth printer</strong>
        <p>Pair a Classic Bluetooth ESC/POS thermal printer in Android Settings.</p>
        <button type="button" disabled={busy} onClick={()=>void loadPrinters()}>Choose Bluetooth printer</button>
        {printers.length>0&&<label>Printer<select aria-label="Bluetooth printer" value={printer} disabled={busy} onChange={event=>setPrinter(event.target.value)}>
          <option value="">Select your thermal printer</option>
          {printers.map(item=><option key={item.address} value={item.address}>{item.name} · {item.address}</option>)}
        </select></label>}
        <button type="button" disabled={!image||!printer||busy} onClick={()=>void print(true)}>{busy?'Working…':'Print via Bluetooth'}</button>
      </section>}
      {image?<img src={image} alt="48 mm delivery slip preview"/>:!error&&<p role="status">Generating slip…</p>}
    </div>
    <footer>{native&&<button type="button" disabled={!image||busy} onClick={()=>void print()}>Print / Save PDF</button>}{!oneGram&&image&&<a href={image} download={`delivery-${slip.orderNumber.replace(/[^a-z0-9-]/gi,'_')}.png`}>Save PNG</a>}</footer>
  </div>,document.body);
}
