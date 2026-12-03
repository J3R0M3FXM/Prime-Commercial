import parser from 'postcss-value-parser';
import postcss from 'postcss';

// Transform authored colors at build time. Images, print documents and map styles
// keep their original pixels; light mode retains every original value as fallback.
const neutral = /^(?:slate|gray|zinc|neutral|stone)-(\d+)$/;
export function themedColor(value, role) {
  let rgb, alpha = 1;
  const hex = value.match(/^#([\da-f]{3,8})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map(c=>c+c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    rgb = [0,2,4].map(i=>parseInt(h.slice(i,i+2),16));
    if(h.length===8) alpha=parseInt(h.slice(6),16)/255;
  } else if (/^(white|black)$/i.test(value)) rgb = value.toLowerCase()==='white'?[255,255,255]:[0,0,0];
  else {
    const match=value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if(match){rgb=match.slice(1,4).map(Number);alpha=match[4]===undefined?1:parseFloat(match[4])/(match[4].endsWith('%')?100:1);}
  }
  if(!rgb || role==='shadow') return null;
  const [r,g,b]=rgb, max=Math.max(...rgb),min=Math.min(...rgb), light=(max+min)/2;
  const gray=max-min<55;
  let result;
  if(role==='fg') {
    if(gray) result=light>235?'#ffffff':light<120?'var(--prime-text)': 'var(--prime-muted)';
    else if(g>r*1.18 && g>b*1.08) result='#70dda4';
    else if(r>g*1.35 && r>b*1.2) result='#ff929b';
    else if(r>150 && g>75 && b<100) result='#ffce75';
    else result='var(--prime-link)';
  } else if(role==='border') result='var(--prime-border)';
  else if(gray || (light>210 && max-min<90)) {
    result=light>245?'var(--prime-surface)':light>200?'var(--prime-raised)':light>120?'var(--prime-border)':value;
  } else if(light>190) result=`rgb(${rgb.map(c=>Math.round(c*.13+13)).join(' ')})`;
  else return null; // Strong status/button fills keep their intended foreground pairing.
  if(result===value)return null;
  return alpha<1?`color-mix(in srgb, ${result} ${Math.round(alpha*100)}%, transparent)`:result;
}
function token(name,role) {
  const n=name.replace('--color-',''),m=n.match(neutral);
  if(n==='white')return role==='fg'?'#ffffff':'var(--prime-surface)';
  if(n==='black')return role==='fg'?'var(--prime-text)':null;
  if(m) {
    const grade=Number(m[1]);
    return role==='fg'?(grade>=500?'var(--prime-text)':'var(--prime-muted)'):role==='border'?'var(--prime-border)':grade<=100?'var(--prime-surface)':grade<=300?'var(--prime-raised)':null;
  }
  // Tailwind palettes: preserve saturated fills and make pastel fills dark tints.
  const p=n.match(/^(red|rose|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink)-(\d+)$/);
  if(!p)return null;
  if(role==='fg')return /red|rose|pink/.test(p[1])?'#ff929b':/green|emerald|teal/.test(p[1])?'#70dda4':/orange|amber|yellow/.test(p[1])?'#ffce75':'var(--prime-link)';
  if(role==='border')return 'var(--prime-border)';
  return Number(p[2])<=200?(/red|rose|pink/.test(p[1])?'#382027':/green|emerald|teal/.test(p[1])?'#15352d':/orange|amber|yellow/.test(p[1])?'#352b19':'#1b2d45'):null;
}
export default function appearanceColors() {
  return {postcssPlugin:'prime-appearance',OnceExit(root){
    const slots=new Map();
    root.walkDecls(decl=>{
      const customRole=/^--tw-gradient-(from|via|to)$/.test(decl.prop)?'bg':/^--(?:admin|pos)-/.test(decl.prop)?(/(?:ink|text|muted|faint)$/.test(decl.prop)?'fg':/(?:line|focus)/.test(decl.prop)?'border':'bg'):/^--prime-(ink|blue|line)$/.test(decl.prop)?(decl.prop.endsWith('line')?'border':'fg'):null;
      if(decl.prop.startsWith('--') && !customRole || /appearance\.css$/.test(decl.source?.input.file||''))return;
      let parent=decl.parent,skip=false;
      while(parent && parent!==root){if(parent.type==='atrule' && (parent.name==='font-face'||parent.name==='media'&&/print/.test(parent.params)))skip=true;if(parent.type==='rule' && /(?:^|[\s,])\.(?:mapboxgl|maplibregl|leaflet)[-\s.#:]/.test(parent.selector))skip=true;parent=parent.parent;}
      if(skip)return;
      const role=customRole || (/shadow/.test(decl.prop)?'shadow':/^(color|fill|stroke|caret-color|text-decoration-color|accent-color)$/.test(decl.prop)?'fg':/border|outline|divide/.test(decl.prop)?'border':/background/.test(decl.prop)?'bg':null);
      if(!role)return;
      const slot=(original,dark)=>{
        if(!dark)return original;
        const key='--prime-p-'+role+'-'+Buffer.from(original).toString('hex');
        slots.set(key,dark);return `var(${key}, ${original})`;
      };
      const ast=parser(decl.value);
      ast.walk(node=>{
        if(node.type==='function' && node.value==='url')return false;
        if(node.type==='function' && node.value==='var'){
          const name=node.nodes[0]?.value;
          if(name?.startsWith('--color-')){const original=parser.stringify(node);node.type='word';node.value=slot(original,token(name,role));delete node.nodes;}
          return false;
        }
        if(node.type==='function' && /^rgba?$/.test(node.value)){
          const original=parser.stringify(node);node.type='word';node.value=slot(original,themedColor(original,role));delete node.nodes;return false;
        }
        if(node.type==='word' && /^(#|white$|black$)/i.test(node.value))node.value=slot(node.value,themedColor(node.value,role));
      });
      decl.value=ast.toString();
    });
    if(slots.size){const rule=postcss.rule({selector:'html[data-prime-theme="dark"]'});for(const [prop,value]of slots)rule.append({prop,value});root.append(rule);const personalized=postcss.rule({selector:'html[data-prime-theme="light"][data-prime-personalized="true"]'});for(const [prop,value]of slots)if(/^var\(--prime-(?:surface|raised|text|muted|link|border)\)$/.test(value))personalized.append({prop,value});if(personalized.nodes.length)root.append(personalized);const print=postcss.atRule({name:'media',params:'print'});const paper=postcss.rule({selector:':root'});for(const prop of slots.keys())paper.append({prop,value:'initial',important:true});print.append(paper);root.append(print);}
  }};
}
appearanceColors.postcss=true;
