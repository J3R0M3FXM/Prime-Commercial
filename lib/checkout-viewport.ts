/** Visible checkout rectangle in layout-viewport coordinates (CSS pixels). */
export function checkoutViewportBounds({ layoutHeight, visibleTop = 0, visibleHeight = layoutHeight, headerBottom = 0, navigationTop = layoutHeight }: {
  layoutHeight:number; visibleTop?:number; visibleHeight?:number; headerBottom?:number; navigationTop?:number;
}) {
  const height=Math.max(0,layoutHeight);
  const viewportTop=Math.max(0,Math.min(height,visibleTop));
  const viewportBottom=Math.min(height,viewportTop+Math.max(0,visibleHeight));
  const top=Math.min(viewportBottom,Math.max(viewportTop,headerBottom));
  const bottom=Math.max(top,Math.min(viewportBottom,navigationTop)-8);
  return { top, height:bottom-top };
}

/** Keep document scrolling and keyboard panning out of checkout's own scroll area. */
export function bindCheckoutViewport(root:HTMLElement) {
  const page=document.documentElement,body=document.body;
  const scrollX=window.scrollX,scrollY=window.scrollY;
  const savedBody=['position','top','left','width','overflow'].map(name=>[name,body.style.getPropertyValue(name),body.style.getPropertyPriority(name)]);
  const savedOverflow=[page.style.getPropertyValue('overflow'),page.style.getPropertyPriority('overflow')];
  const savedBounds=['--prime-checkout-top','--prime-checkout-height'].map(name=>[name,root.style.getPropertyValue(name)]);
  window.scrollTo(0,0);
  body.style.setProperty('position','fixed');body.style.setProperty('top','0');body.style.setProperty('left','0');body.style.setProperty('width','100%');
  body.style.setProperty('overflow','hidden');page.style.setProperty('overflow','hidden');
  const header=document.querySelector('.prime-shopfront-global-header');
  const navigation=document.querySelector('.prime-shopfront-shell nav.fixed');
  const viewport=window.visualViewport;
  const webApp=(window as any).Telegram?.WebApp;
  let disposed=false;
  let timers:ReturnType<typeof setTimeout>[]=[];
  const update=()=>{
    if(disposed)return;
    const layoutHeight=page.clientHeight || window.innerHeight;
    const bounds=checkoutViewportBounds({layoutHeight,visibleTop:viewport?.offsetTop || 0,visibleHeight:viewport?.height || window.innerHeight,
      headerBottom:header?.getBoundingClientRect().bottom || 0,navigationTop:navigation?.getBoundingClientRect().top ?? layoutHeight});
    root.style.setProperty('--prime-checkout-top',`${bounds.top}px`);
    root.style.setProperty('--prime-checkout-height',`${bounds.height}px`);
  };
  // Android reports keyboard and viewport changes in several frames, including after blur.
  const settle=()=>{timers.forEach(clearTimeout);update();timers=[setTimeout(update,100),setTimeout(update,350),setTimeout(update,700)];};
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(settle);
  if(header)observer?.observe(header);if(navigation)observer?.observe(navigation);
  window.addEventListener('resize',settle);window.addEventListener('orientationchange',settle);
  viewport?.addEventListener('resize',settle);viewport?.addEventListener('scroll',settle);
  document.addEventListener('focusin',settle);document.addEventListener('focusout',settle);
  webApp?.onEvent?.('viewportChanged',settle);
  void document.fonts?.ready.then(update);
  settle();
  return ()=>{
    disposed=true;timers.forEach(clearTimeout);observer?.disconnect();
    window.removeEventListener('resize',settle);window.removeEventListener('orientationchange',settle);
    viewport?.removeEventListener('resize',settle);viewport?.removeEventListener('scroll',settle);
    document.removeEventListener('focusin',settle);document.removeEventListener('focusout',settle);
    webApp?.offEvent?.('viewportChanged',settle);
    for(const [name,value,priority] of savedBody)value?body.style.setProperty(name,value,priority):body.style.removeProperty(name);
    savedOverflow[0]?page.style.setProperty('overflow',savedOverflow[0],savedOverflow[1]):page.style.removeProperty('overflow');
    for(const [name,value] of savedBounds)value?root.style.setProperty(name,value):root.style.removeProperty(name);
    window.scrollTo(scrollX,scrollY);
  };
}
