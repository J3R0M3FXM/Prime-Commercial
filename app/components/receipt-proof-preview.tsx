"use client";
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export default function ReceiptProofPreview({image,onClose}:{image:string;onClose:()=>void}) {
  const closeRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    closeRef.current?.focus();
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();onClose();}
      if(event.key==='Tab'){event.preventDefault();closeRef.current?.focus();}
    };
    window.addEventListener('keydown',key);
    return()=>{window.removeEventListener('keydown',key);previous?.focus();};
  },[onClose]);
  return createPortal(<div className="prime-receipt-proof-preview" role="dialog" aria-modal="true" aria-label="Payment receipt preview" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <header><span>Payment receipt</span><button ref={closeRef} type="button" aria-label="Close receipt preview" onClick={onClose}><X aria-hidden="true"/>Close</button></header>
    <div className="prime-receipt-proof-preview__image" onClick={event=>{if(event.target===event.currentTarget)onClose();}}><img src={image} alt="Payment receipt"/></div>
  </div>,document.body);
}
