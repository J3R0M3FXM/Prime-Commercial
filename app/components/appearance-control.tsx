import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SunMoon, X } from 'lucide-react';
import { appearanceSnapshot, setAppearance, subscribeAppearance, type AppearancePreference } from '@/lib/appearance';
export default function AppearanceControl(){
  const [snapshot,setSnapshot]=useState(appearanceSnapshot),[open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>subscribeAppearance(()=>setSnapshot(appearanceSnapshot())),[]);
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);}
      if(event.key==='Tab'){
        const buttons=Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button')||[]),first=buttons[0],last=buttons[buttons.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',onKey,true);
    return ()=>{document.removeEventListener('keydown',onKey,true);(trigger.current || previous)?.focus();};
  },[open]);
  return <><button ref={trigger} className="prime-appearance-trigger" type="button" aria-label="Appearance" title="Appearance" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><SunMoon size={19} strokeWidth={2.5}/></button>{open&&createPortal(<div className="prime-appearance-backdrop" onClick={event=>{if(event.target===event.currentTarget)setOpen(false);}}><div ref={dialog} className="prime-appearance-dialog" role="dialog" aria-modal="true" aria-labelledby="prime-appearance-title"><header><h2 id="prime-appearance-title">Appearance</h2><button type="button" aria-label="Close appearance" onClick={()=>setOpen(false)}><X size={20}/></button></header><p>Automatic follows Telegram in the Mini App and your device in the Admin app.</p><div role="group" aria-label="Color theme">{(['auto','light','dark'] as AppearancePreference[]).map(mode=><button type="button" key={mode} aria-pressed={snapshot.preference===mode} onClick={()=>setAppearance(mode)}>{mode==='auto'?'Automatic':mode==='light'?'Light':'Dark'}</button>)}</div>{snapshot.saveFailed&&<p role="status">Applied for this session. Your device could not save this preference.</p>}</div></div>,document.body)}</>;
}
