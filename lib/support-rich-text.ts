const allowed=new Set(['P','DIV','BR','STRONG','B','EM','I','U','S','BLOCKQUOTE','H2','H3','H4','UL','OL','LI','TABLE','THEAD','TBODY','TR','TH','TD','A','CODE','PRE']);
/** Rebuild trusted formatting nodes; never copy event handlers, styles or arbitrary URLs. */
export function safeSupportHtml(value:string){
 const document=window.document,template=document.createElement('template');template.innerHTML=value;
 const clean=(node:Node):Node=>{
  if(node.nodeType===3)return document.createTextNode(node.textContent||'');
  if(node.nodeType!==1)return document.createTextNode('');
  const source=node as Element;
  if(['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(source.tagName))return document.createTextNode('');
  const target=allowed.has(source.tagName)?document.createElement(source.tagName.toLowerCase()):document.createDocumentFragment();
  if(source.tagName==='A'&&target.nodeType===1){const href=source.getAttribute('href')||'';if(/^(https?:\/\/|mailto:)[^\s<>"']+$/i.test(href)){(target as Element).setAttribute('href',href);(target as Element).setAttribute('target','_blank');(target as Element).setAttribute('rel','noopener noreferrer');}}
  for(const child of Array.from(node.childNodes))target.appendChild(clean(child));return target;
 };
 const output=document.createElement('div');for(const child of Array.from(template.content.childNodes))output.appendChild(clean(child));return output.innerHTML;
}
export function supportText(html:string){
 const source=html.replace(/<(?:br\s*\/?|\/(?:p|div|li|h[234]|blockquote|pre))>/gi,'\n');
 const template=window.document.createElement('template');template.innerHTML=source;return template.content.textContent?.trim()||'';
}
