const KEY='prime_catalog_revision_v1';
export function announceCatalogUpdate(){const value=Date.now()+':'+Math.random();try{localStorage.setItem(KEY,value);}catch{}window.dispatchEvent(new Event('prime-catalog-updated'));}
export function watchCatalogUpdates(refresh:()=>void){
 let current='';try{current=localStorage.getItem(KEY)||'';}catch{}
 const check=()=>{if(document.visibilityState==='hidden')return;try{const next=localStorage.getItem(KEY)||'';if(next!==current){current=next;refresh();}}catch{}};
 const local=()=>{try{current=localStorage.getItem(KEY)||'';}catch{}refresh();};
 window.addEventListener('prime-catalog-updated',local);window.addEventListener('storage',check);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);const timer=window.setInterval(check,1500);
 return()=>{window.clearInterval(timer);window.removeEventListener('prime-catalog-updated',local);window.removeEventListener('storage',check);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
}
