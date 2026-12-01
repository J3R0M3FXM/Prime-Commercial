import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
export type AppearancePreference = 'auto' | 'light' | 'dark';
type Palette = Record<string, string>;
type TelegramAppearance = { initData?:string; platform?:string; colorScheme?:string; themeParams?:Palette; onEvent?:(event:string,cb:()=>void)=>void; offEvent?:(event:string,cb:()=>void)=>void; setHeaderColor?:(color:string)=>void; setBackgroundColor?:(color:string)=>void; setBottomBarColor?:(color:string)=>void };
const native = registerPlugin<{getSystemTheme():Promise<{dark:boolean}>;setChrome(options:{background:string;dark:boolean}):Promise<void>;addListener(event:string,cb:(event:{dark:boolean})=>void):Promise<{remove():Promise<void>}>}>('PrimeAppearance');
export const APPEARANCE_KEY='prime_appearance_v1';
let preference:AppearancePreference='auto', dark=false, systemDark=false, initialized=false, saveFailed=false;
let chromeRevision=0;
let chromeUpdate:Promise<void>=Promise.resolve();
const subscribers=new Set<()=>void>();
export const validColor=(color:unknown):color is string=>typeof color==='string'&&/^#[\da-f]{6}$/i.test(color);
const luminance=(hex:string)=>{const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;};
export const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
export function readable(color:string,background:string,ratio=4.5){return contrast(color,background)>=ratio?color:contrast('#ffffff',background)>contrast('#101820',background)?'#ffffff':'#101820';}
const telegram=():TelegramAppearance|undefined=>(window as any).Telegram?.WebApp;
function isTelegram(tg?:TelegramAppearance){return !Capacitor.isNativePlatform()&&!!tg&&(!!tg.initData || !!tg.platform && tg.platform!=='unknown');}
export function paletteFor(isDark:boolean, params:Palette={}) {
  const base=isDark?{page:'#101820',surface:'#17222e',raised:'#233343',text:'#edf3f9',muted:'#b3c2d1',border:'#45576a',link:'#8fc4ff',button:'#2678c9',buttonText:'#ffffff'}:{page:'#f3f5f7',surface:'#ffffff',raised:'#edf1f5',text:'#17212b',muted:'#526171',border:'#c5cdd7',link:'#1763a6',button:'#1763a6',buttonText:'#ffffff'};
  const color=(name:string,fallback:string)=>validColor(params[name])?params[name]:fallback;
  const surface=color('bg_color',base.surface),raised=color('secondary_bg_color',base.raised);
  const button=color('button_color',base.button);
  // Check text against both main surfaces; an unusual Telegram palette must stay usable.
  const againstBoth=(candidate:string)=>{
    if(contrast(candidate,surface)>=4.5&&contrast(candidate,raised)>=4.5)return candidate;
    return ['#ffffff','#101820'].sort((a,b)=>Math.min(contrast(b,surface),contrast(b,raised))-Math.min(contrast(a,surface),contrast(a,raised)))[0];
  };
  return {...base,page:color('secondary_bg_color',base.page),surface,raised,text:againstBoth(color('text_color',base.text)),muted:againstBoth(color('hint_color',base.muted)),link:againstBoth(color('link_color',base.link)),button,buttonText:readable(color('button_text_color',base.buttonText),button)};
}
function apply(){
  const tg=telegram(),useTelegram=preference==='auto'&&isTelegram(tg);
  dark=preference==='dark'||preference==='auto'&&(useTelegram?tg?.colorScheme==='dark':systemDark);
  const palette=paletteFor(dark,useTelegram?tg?.themeParams:{});
  const root=document.documentElement;
  root.dataset.primeTheme=dark?'dark':'light';root.dataset.primePreference=preference;
  root.dataset.primePersonalized=String(useTelegram&&Object.values(tg?.themeParams||{}).some(validColor));
  root.style.colorScheme=dark?'dark':'light';
  for(const [name,value]of Object.entries(palette))root.style.setProperty('--prime-'+name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),value);
  let meta=document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if(!meta){meta=document.createElement('meta');meta.name='theme-color';document.head.append(meta);}meta.content=palette.surface;
  if(isTelegram(tg))for(const method of ['setHeaderColor','setBackgroundColor','setBottomBarColor'] as const){try{tg?.[method]?.(palette.surface);}catch{/* Older Telegram clients may not support chrome setters. */}}
  if(Capacitor.isNativePlatform()){
    const revision=++chromeRevision;
    // Capacitor's core plugin also owns icon style and resets the decor background.
    // Keep its remembered style in sync, then paint our background last.
    chromeUpdate=chromeUpdate.catch(()=>{}).then(async()=>{
      if(revision!==chromeRevision)return;
      await SystemBars.setStyle({style:dark?SystemBarsStyle.Dark:SystemBarsStyle.Light}).catch(()=>{});
      if(revision!==chromeRevision)return;
      await native.setChrome({background:palette.surface,dark}).catch(()=>{});
    });
  }
  subscribers.forEach(fn=>fn());
}
export function appearanceSnapshot(){return {preference,dark,saveFailed};}
export function subscribeAppearance(listener:()=>void){subscribers.add(listener);return ()=>{subscribers.delete(listener);};}
export function setAppearance(value:AppearancePreference){
  if(!['auto','light','dark'].includes(value))return;
  preference=value;saveFailed=false;
  try{localStorage.setItem(APPEARANCE_KEY,value);}catch{saveFailed=true;}
  apply();
}
export function startAppearance(){
  if(initialized)return ()=>{};initialized=true;
  preference='auto';saveFailed=false;
  try{const saved=localStorage.getItem(APPEARANCE_KEY);if(saved==='light'||saved==='dark')preference=saved;}catch{}
  const media=window.matchMedia?.('(prefers-color-scheme: dark)');systemDark=media?.matches||false;
  let disposed=false,nativeListener:{remove():Promise<void>}|undefined,systemRevision=0;
  const onMedia=(event:MediaQueryListEvent)=>{if(!Capacitor.isNativePlatform()){systemDark=event.matches;apply();}};
  const onStorage=(event:StorageEvent)=>{if(event.key===APPEARANCE_KEY||event.key===null){preference=event.newValue==='dark'||event.newValue==='light'?event.newValue:'auto';saveFailed=false;apply();}};
  const refresh=()=>{apply();if(Capacitor.isNativePlatform()){const revision=++systemRevision;void native.getSystemTheme().then(result=>{if(!disposed&&revision===systemRevision){systemDark=result.dark;apply();}}).catch(()=>{});}};
  const tg=telegram();tg?.onEvent?.('themeChanged',refresh);
  if(media?.addEventListener)media.addEventListener('change',onMedia);else media?.addListener?.(onMedia);
  window.addEventListener('storage',onStorage);window.addEventListener('focus',refresh);
  if(Capacitor.isNativePlatform())void native.addListener('systemThemeChanged',event=>{if(disposed)return;systemRevision++;systemDark=event.dark;apply();}).then(listener=>{if(disposed)void listener.remove();else nativeListener=listener;}).catch(()=>{});
  refresh();
  return ()=>{disposed=true;chromeRevision++;initialized=false;subscribers.clear();tg?.offEvent?.('themeChanged',refresh);if(media?.removeEventListener)media.removeEventListener('change',onMedia);else media?.removeListener?.(onMedia);window.removeEventListener('storage',onStorage);window.removeEventListener('focus',refresh);void nativeListener?.remove();};
}
