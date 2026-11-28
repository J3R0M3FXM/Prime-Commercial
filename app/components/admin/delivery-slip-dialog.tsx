"use client";
import { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createDeliverySlipImage, type DeliverySlip } from '@/lib/delivery-slip';
import { documentImageDataUrl } from '@/lib/print-document-image';

type PairedPrinter = {address:string;name:string};
const ThermalPrint = registerPlugin<{
  print(options:{image:string;heightMm:number;title:string}):Promise<void>;
  listBluetoothPrinters():Promise<{printers:PairedPrinter[]}>;
  printBluetooth(options:{image:string;address:string}):Promise<void>;
}>('ThermalPrint');

export default function DeliverySlipDialog({slip,onClose}:{slip:DeliverySlip;onClose:()=>void}) {
  const [image,setImage]=useState(''),[height,setHeight]=useState(0);
  const [imageBlob,setImageBlob]=useState<Blob|null>(null);
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const [printers,setPrinters]=useState<PairedPrinter[]>([]),[printer,setPrinter]=useState('');
  const native=Capacitor.isNativePlatform();
  useEffect(()=>{
    let active=true,url='';setImage('');setImageBlob(null);setHeight(0);setError('');setStatus('');
    createDeliverySlipImage(slip).then(result=>{
      if(active){url=URL.createObjectURL(result.blob);setImage(url);setImageBlob(result.blob);setHeight(result.height/result.width*38);}
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:'Unable to generate this delivery slip.');});
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[slip]);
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
      if(!result.printers.length)setStatus('No paired devices. Pair your thermal printer in Android Bluetooth Settings, then refresh.');
    } catch(e){setError(e instanceof Error?e.message:'Unable to load Bluetooth printers.');}
    finally{setBusy(false);}
  }
  async function print(bluetooth=false) {
    setBusy(true);setError('');setStatus('');
    try {
      if(!imageBlob)throw Error('Generate the delivery slip before printing.');
      if(bluetooth) {
        await ThermalPrint.printBluetooth({image:await documentImageDataUrl(imageBlob),address:printer});
        setStatus('Slip sent to the selected printer.');
      } else if(native) await ThermalPrint.print({image:await documentImageDataUrl(imageBlob),heightMm:height,title:'Delivery '+slip.orderNumber});
      else {
        const popup=window.open('','_blank','width=430,height=700');
        if(!popup)throw Error('Allow pop-ups to open the print dialog.');
        popup.document.write(`<!doctype html><html><head><title>Delivery Slip</title><style>@page{size:38mm ${height}mm;margin:0}html,body{margin:0;width:38mm}img{display:block;width:38mm;height:auto}</style></head><body><img alt="Delivery slip"></body></html>`);
        popup.document.close();
        const img=popup.document.querySelector('img')!;
        img.onload=()=>{popup.focus();popup.print();};img.src=image;
      }
    }catch(e){setError(e instanceof Error?e.message:'Printing unavailable.');}
    finally{setBusy(false);}
  }
  return <div className="delivery-slip-overlay" role="dialog" aria-modal="true" aria-label="38 mm Delivery Slip">
    <header><strong>Delivery Slip · 38 mm</strong><button type="button" onClick={onClose} aria-label="Close delivery slip">Close</button></header>
    <div className="delivery-slip-content">
      {error&&<p role="alert">{error}</p>}
      {status&&<p role="status">{status}</p>}
      {native&&<section className="delivery-slip-bluetooth" aria-label="Bluetooth thermal printing">
        <strong>Bluetooth printer</strong>
        <p>Pair a Classic Bluetooth ESC/POS thermal printer in Android Settings.</p>
        <button type="button" disabled={busy} onClick={()=>void loadPrinters()}>Load paired printers</button>
        {printers.length>0&&<label>Printer<select aria-label="Bluetooth printer" value={printer} disabled={busy} onChange={event=>setPrinter(event.target.value)}>
          <option value="">Select your thermal printer</option>
          {printers.map(item=><option key={item.address} value={item.address}>{item.name} · {item.address}</option>)}
        </select></label>}
        <button type="button" disabled={!image||!printer||busy} onClick={()=>void print(true)}>{busy?'Working…':'Print via Bluetooth'}</button>
      </section>}
      {image?<img src={image} alt="38 mm delivery slip preview"/>:!error&&<p role="status">Generating slip…</p>}
    </div>
    <footer><button type="button" disabled={!image||busy} onClick={()=>void print()}>Print / Save PDF</button>{image&&<a href={image} download={`delivery-${slip.orderNumber.replace(/[^a-z0-9-]/gi,'_')}.png`}>Save PNG</a>}</footer>
  </div>;
}
