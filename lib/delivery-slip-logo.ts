export type CourierLogoPixels = {width:number;height:number;data:Uint8ClampedArray};

/** Build a cropped black-ink mask without changing the stored courier artwork. */
export function removeCourierLogoBackground(image:CourierLogoPixels):CourierLogoPixels {
  const {width,height,data}=image, count=width*height;
  if (!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||data.length!==count*4) throw new Error('Invalid courier logo pixels.');
  const ink=new Uint8Array(count);
  const tone=(pixel:number)=>{
    const i=pixel*4,r=data[i],g=data[i+1],b=data[i+2];
    return {r,g,b,a:data[i+3],light:(r*299+g*587+b*114)/1000,chroma:Math.max(r,g,b)-Math.min(r,g,b)};
  };
  let colored=0,dark=0,transparent=0;
  for(const [x,y] of [[.1,.1],[.5,.1],[.9,.1],[.1,.5],[.9,.5],[.1,.9],[.5,.9],[.9,.9]]) {
    const pixel=tone(Math.min(height-1,Math.floor(y*height))*width+Math.min(width-1,Math.floor(x*width)));
    if(pixel.a<32)transparent++;
    else {if(pixel.chroma>45)colored++;if(pixel.light<100)dark++;}
  }
  const card=colored>=5||dark>=6;
  let bright=0,opaque=0;
  if(transparent>=6)for(let i=0;i<count;i++){const p=tone(i);if(p.a>96){opaque++;if(p.light>180&&p.chroma<65)bright++;}}
  const reverse=card||(opaque>0&&bright/opaque>.8);
  for(let i=0;i<count;i++) {
    const p=tone(i),alpha=p.a/255;
    ink[i]=p.a>64 && (reverse ? Math.min(p.r,p.g,p.b)>170&&p.chroma<75 : (p.light*alpha+255*(1-alpha)<190||p.chroma>45)) ? 1 : 0;
  }
  // White frames belong to the card, not to the courier's lettering.
  if(card) {
    const edge=Math.max(1,Math.floor(Math.min(width,height)*.025)),queue:number[]=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if((x<edge||y<edge||x>=width-edge||y>=height-edge)&&ink[y*width+x]){ink[y*width+x]=0;queue.push(y*width+x);}
    for(let cursor=0;cursor<queue.length;cursor++) {
      const i=queue[cursor],x=i%width,y=Math.floor(i/width);
      for(const next of [x>0?i-1:-1,x<width-1?i+1:-1,y>0?i-width:-1,y<height-1?i+width:-1])if(next>=0&&ink[next]){ink[next]=0;queue.push(next);}
    }
    // Keep dark text in contrasting yellow service badges (for example PRIORITY),
    // while dropping the badge fill and its shadow.
    const yellow=new Uint8Array(count);
    for(let i=0;i<count;i++){const p=tone(i);if(p.a>128&&p.r>180&&p.g>160&&p.b<145&&p.r-p.b>65&&p.g-p.b>50)yellow[i]=1;}
    for(let start=0;start<count;start++)if(yellow[start]) {
      const queue=[start];yellow[start]=0;let left=start%width,right=left,top=Math.floor(start/width),bottom=top;
      for(let cursor=0;cursor<queue.length;cursor++) {
        const i=queue[cursor],x=i%width,y=Math.floor(i/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const next of [x>0?i-1:-1,x<width-1?i+1:-1,y>0?i-width:-1,y<height-1?i+width:-1])if(next>=0&&yellow[next]){yellow[next]=0;queue.push(next);}
      }
      const area=(right-left+1)*(bottom-top+1);
      if(area<count*.001||area>count*.6||queue.length/area<.3)continue;
      for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){const p=tone(y*width+x);if(p.a>128&&p.light<120)ink[y*width+x]=1;}
    }
    if(!ink.some(Boolean))for(let i=0;i<count;i++){const p=tone(i);if(p.a>128&&p.light<120&&p.chroma<50)ink[i]=1;}
  }
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(ink[y*width+x]){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  if(right<left)throw new Error('The courier logo has no printable artwork. Upload a clearer logo in Admin → Couriers.');
  const croppedWidth=right-left+1,croppedHeight=bottom-top+1,output=new Uint8ClampedArray(croppedWidth*croppedHeight*4);
  for(let y=0;y<croppedHeight;y++)for(let x=0;x<croppedWidth;x++)output[(y*croppedWidth+x)*4+3]=ink[(y+top)*width+x+left]*255;
  return {width:croppedWidth,height:croppedHeight,data:output};
}
