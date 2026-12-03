'use client';
import {useState} from 'react';
import {secretaryLevelLabel} from '@/lib/secretary-menu-template';
type Menu = {id:string;name:string;active:boolean;responseText?:string;mediaUrl?:string;buttons:{id:string;text:string;action:string;targetFlowId:string}[]};
export default function SecretaryMenuTree({flows,mainMenuId,onEdit,onAdd,onNavigate}:{flows:Menu[];mainMenuId:string;onEdit:(id:string,buttonId?:string)=>void;onAdd:(id:string)=>void;onNavigate?:(id:string)=>void}) {
  const [expanded,setExpanded]=useState<Set<string>>(new Set());
  const [browseId,setBrowseId]=useState("");
  const main=flows.find(flow=>flow.id===(onNavigate ? mainMenuId : browseId || mainMenuId));
  const incoming=new Set(flows.flatMap(flow=>flow.buttons.filter(button=>button.action==='flow').map(button=>button.targetFlowId)));
  const roots=main?[main]:flows.filter(flow=>!incoming.has(flow.id));
  const visibleRoots=roots.length?roots:flows.slice(0,1);
  const toggle=(key:string)=>setExpanded(current=>{const next=new Set(current);next.has(key)?next.delete(key):next.add(key);return next;});
  function renderMenu(flow:Menu,label:string,path:string[],depth:number,key:string):React.ReactNode {
    const ancestors=[...path,flow.id];
    const options=flow.buttons.filter(button=>!(button.action==='flow'&&ancestors.includes(button.targetFlowId)));
    const open=depth===0||expanded.has(key);
    return <div className="secretary-outline-item" key={key} style={{'--menu-depth':Math.min(depth,3)} as React.CSSProperties}>
      <div className="secretary-outline-row">
        <button type="button" aria-expanded={options.length?open:undefined} aria-label={options.length?(open?'Collapse ':'Expand ')+label:'Edit '+label} onClick={()=>options.length?toggle(key):onEdit(flow.id)} disabled={depth===0&&!!options.length}>
          <span aria-hidden="true">{options.length?(open?'⌄':'›'):'·'}</span><span>{label}<small>{!flow.active?secretaryLevelLabel(depth)+' · Off':!flow.responseText&&!flow.mediaUrl?secretaryLevelLabel(depth)+' · Add reply':options.length?`${secretaryLevelLabel(depth)} · ${options.length} options`:secretaryLevelLabel(depth)+' · Reply'}</small></span>
        </button>
        <button type="button" aria-label={'Edit '+label+' content'} onClick={()=>onEdit(flow.id)}>Edit</button>
      </div>
      {open&&options.map(button=>{const child=button.action==='flow'?flows.find(item=>item.id===button.targetFlowId):undefined;return child&&depth<100?renderMenu(child,button.text,ancestors,depth+1,key+'/'+button.id):<div key={button.id} className="secretary-outline-row" style={{'--menu-depth':Math.min(depth+1,3)} as React.CSSProperties}><button type="button" onClick={()=>onEdit(flow.id,button.id)}><span aria-hidden="true">·</span><span>{button.text}<small>{button.action==='url'?'Link':button.action==='flow'?'Check target':secretaryLevelLabel(depth)+' · Reply'}</small></span></button></div>;})}
      {open&&<button type="button" className="secretary-outline-add" onClick={()=>onAdd(flow.id)}>+ Add submenu to {label}</button>}
    </div>;
  }
  return <section className="secretary-menu-tree" aria-label="Secretary Menu Hierarchy">
    <p className="secretary-help">Tap a heading to see its options. Tap Edit to change its reply.</p>
    {visibleRoots.map(flow=>renderMenu(flow,flow.name,[],0,flow.id))}
    {!flows.length&&<p className="secretary-tree-empty">Start with the PRIME menu below, or add your own menu.</p>}
    {flows.length>0&&<details className="secretary-other-menus"><summary>Browse another saved menu</summary><select aria-label="Browse another saved menu" value="" onChange={event=>{if(event.target.value){setBrowseId(event.target.value);onNavigate?.(event.target.value);}}}><option value="">Choose a saved menu</option>{flows.map(flow=><option key={flow.id} value={flow.id}>{flow.name}</option>)}</select></details>}
  </section>;
}
