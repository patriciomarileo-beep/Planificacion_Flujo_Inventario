'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, GitFork, Layers3, X } from 'lucide-react';
import { filterFinancialTree } from './planning-financial-tree';
import { formatPlanningMoney, formatPlanningPercent } from './planning-number-format';
import { usePlanningDisplay } from './planning-display';
import type { FinancialTree, FinancialTreeNode } from './planning-financial-tree';
import type { ScenarioScope } from './planning-scenario-model';
import styles from './planning-financial-tree.module.css';

interface Props { open:boolean; tree:FinancialTree|null; error:string|null; onClose:()=>void; onSelect:(scope:ScenarioScope)=>void; onExplore?:()=>void }
const stateLabels={available:'Disponible',partial:'Parcial',pending:'Pendiente'};
const monthName=new Intl.DateTimeFormat('es-CL',{month:'long',timeZone:'UTC'});
const branchIds=(node:FinancialTreeNode|null):string[]=>node?[...(node.children.length?[node.id]:[]),...node.children.flatMap(branchIds)]:[];
const nodeCount=(node:FinancialTreeNode|null):number=>node?1+node.children.reduce((sum,child)=>sum+nodeCount(child),0):0;
export function PlanningFinancialTreeDrawer({open,tree,error,onClose,onSelect,onExplore}:Props){
  const dialog=useRef<HTMLDialogElement>(null),title=useId(),description=useId();
  const [expanded,setExpanded]=useState<ReadonlySet<string>>(new Set()),[mode,setMode]=useState<'modified'|'all'>('modified');
  const visibleRoot=useMemo(()=>tree?filterFinancialTree(tree.root,mode==='modified'):null,[tree,mode]);
  const {moneyDecimals}=usePlanningDisplay();
  useEffect(()=>{setMode('modified');setExpanded(new Set(branchIds(tree?filterFinancialTree(tree.root,true):null)));},[tree?.id]);
  useEffect(()=>{const element=dialog.current;if(!element)return;if(open&&!element.open)element.showModal();else if(!open&&element.open)element.close();},[open]);
  const toggle=(id:string)=>setExpanded(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const changeMode=(next:'modified'|'all')=>{setMode(next);setExpanded(new Set(next==='modified'?branchIds(tree?filterFinancialTree(tree.root,true):null):tree?[tree.root.id]:[]));};
  function card(node:FinancialTreeNode){
    const children=node.children.length>0,isExpanded=expanded.has(node.id),region=title+'-'+encodeURIComponent(node.id);
    return <li key={node.id} className={styles.branch} data-level={node.scope.kind}>
      <div className={styles.node} data-level={node.scope.kind}>
        <button type="button" className={styles.openNode} aria-label={'Abrir hoja de '+(node.scope.kind==='type'?node.scope.gender+' / ':'')+node.name}
          onClick={()=>onSelect(node.scope)} data-tree-open={node.id}>
          <span className={styles.nodeIcon}><Layers3 size={19} aria-hidden="true"/></span>
          <span className={styles.nodeIdentity}><span className={styles.nodeLevel}>{node.scope.kind==='general'?'Marca / Clase':node.scope.kind==='gender'?'Género':'Tipo'}</span>
            <strong>{node.name}</strong><span className={styles.nodeHint}>Abrir hoja financiera <ArrowUpRight size={12} aria-hidden="true"/></span></span>
          <span className={styles.nodeAmount}><span>Venta anual guardada</span><strong>{node.sales===null?'Pendiente':formatPlanningMoney(node.sales,moneyDecimals)}{node.sales!==null&&<small> MM$</small>}</strong></span>
        </button>
        {node.edit&&<p className={styles.edit}>{node.edit.label} {monthName.format(new Date(Date.UTC(2000,node.edit.month-1,1)))}: <strong>{node.edit.unit==='money'?formatPlanningMoney(node.edit.previous,moneyDecimals):formatPlanningPercent(node.edit.previous)} <span aria-hidden="true">→</span> {node.edit.unit==='money'?formatPlanningMoney(node.edit.value,moneyDecimals):formatPlanningPercent(node.edit.value)} {node.edit.unit==='money'?'MM$':'%'}</strong></p>}
        <div className={styles.nodeMeta}>
          <span className={styles.availability} data-state={node.state} title="Disponibilidad guardada de ventas, costos y flujo de inventario; no certifica que todos los indicadores estén completos."><i/>{stateLabels[node.state]}</span>
          {node.direct&&<span className={styles.direct} title="Operaciones aplicadas activas dirigidas explícitamente a esta hoja.">Edición directa</span>}
          {node.propagated&&<span className={styles.propagated} title="El diario guardado identifica afectación desde otra hoja.">Propagación financiera</span>}
          {node.unchanged&&<span className={styles.unchanged}>Sin modificaciones</span>}
          {children&&<button type="button" className={styles.expand} aria-expanded={isExpanded} aria-controls={region}
            aria-label={(isExpanded?'Contraer ':'Expandir ')+node.name} onClick={()=>toggle(node.id)}>
            {isExpanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}{node.children.length} {node.scope.kind==='general'?(node.children.length===1?'género':'géneros'):(node.children.length===1?'tipo':'tipos')}</button>}
        </div>
      </div>
      {children&&isExpanded&&<ol id={region} className={styles.branches}>{node.children.map(card)}</ol>}
    </li>;
  }
  return <dialog ref={dialog} className={styles.drawer} aria-labelledby={title} aria-describedby={description} onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget){const box=event.currentTarget.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)onClose();}}}>
    <div className={styles.shell}>
      <header className={styles.header}><div className={styles.eyebrow}><GitFork size={16}/>PLANIFICACIÓN GUARDADA</div>
        <button type="button" className={styles.close} aria-label="Cerrar Árbol Financiero" onClick={onClose} autoFocus><X size={21}/></button>
        <h2 id={title}>Árbol Financiero</h2>
        <p className={styles.context}>{tree?`${tree.brand} / ${tree.className}`:'Planificación recuperada'}{tree&&<span>{tree.year}</span>}</p>
        <p id={description} className={styles.description}>Todas las hojas de una misma planificación. Abre una tarjeta para navegar; utiliza las flechas para explorar sus ramificaciones.</p>
        {onExplore&&<button type="button" className={styles.showAll} onClick={onExplore}>Volver a planificaciones guardadas</button>}
        {tree&&<p className={styles.author}>Guardado por <strong>{tree.author}</strong> · {new Date(tree.savedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'})}</p>}
      </header>
      {tree&&<div className={styles.summary} aria-label="Estructura guardada"><div><strong>{tree.sheets}</strong><span>Hojas guardadas</span></div>
        <div><strong>{tree.directSheets}</strong><span>Modificadas directamente</span></div><div><strong>{tree.propagatedSheets}</strong><span>Afectadas por propagación</span></div>
        <p>{tree.genders} géneros · {tree.types} tipos<br/><span>Una hoja puede tener ambas etiquetas</span></p></div>}
      {tree&&<div className={styles.toolbar}><div className={styles.modeSelector} role="group" aria-label="Visualización del árbol">
        <button type="button" className={styles.modeButton} aria-pressed={mode==='modified'} onClick={()=>changeMode('modified')}><GitFork size={14}/>Con modificaciones</button>
        <button type="button" className={styles.modeButton} aria-pressed={mode==='all'} onClick={()=>changeMode('all')}><Layers3 size={14}/>Todas las hojas</button>
      </div><span className={styles.viewNote}>{nodeCount(visibleRoot)} de {tree.sheets} hojas en esta vista</span></div>}
      <div className={styles.content}>{error&&<p className={styles.error} role="alert">{error}</p>}
        {tree&&visibleRoot?<ol className={styles.tree} aria-label="Hojas financieras guardadas" data-tree-view={mode}>{card(visibleRoot)}</ol>:tree?<div className={styles.empty} role="status"><GitFork size={30}/><h3>Sin modificaciones identificadas</h3><p>No hay hojas con ediciones o propagaciones respaldadas por las evidencias de esta captura.</p><button type="button" className={styles.showAll} onClick={()=>changeMode('all')}>Ver todas las hojas</button></div>:!error&&<p>La planificación recuperada no está disponible.</p>}</div>
      <footer className={styles.footer}><span>MM CLP · Pendiente no equivale a cero · Etiquetas sólo con evidencia suficiente</span>{tree&&<code title="ID_GUARDADO">{tree.id}</code>}</footer>
    </div>
  </dialog>;
}
