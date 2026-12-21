'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, FolderClosed, FolderOpen, GitFork, Layers3, LoaderCircle, Search, X } from 'lucide-react';
import { savedPlanGroups } from './planning-saved-plans';
import type { SavedPlanDirectory, SavedPlanDirectoryItem } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory';
import styles from './planning-saved-plans.module.css';

interface Props {open:boolean;onClose:()=>void;onSelect:(item:SavedPlanDirectoryItem)=>Promise<void>;permissionScope:string}
const labels={'general-only':'Sólo Marca/Clase',candidate:'Candidata coordinada',incompatible:'Parcial o incompatible'};
export function PlanningSavedPlansDrawer({open,onClose,onSelect,permissionScope}:Props){
  const dialog=useRef<HTMLDialogElement>(null),title=useId(),description=useId(),generation=useRef(0),loadingRef=useRef(false),stale=useRef(false);
  const [directory,setDirectory]=useState<SavedPlanDirectory|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState<string|null>(null);
  const [search,setSearch]=useState(''),[year,setYear]=useState(''),[expanded,setExpanded]=useState<ReadonlySet<string>>(new Set());
  const [recovering,setRecovering]=useState<string|null>(null);
  const groups=useMemo(()=>savedPlanGroups(directory?.items??[],search,year),[directory,search,year]);
  const plans=groups.flatMap(group=>group.plans),years=useMemo(()=>[...new Set(directory?.items.map(item=>item.year)??[])].sort((a,b)=>b-a),[directory]);
  const load=async()=>{
    if(loadingRef.current)return;loadingRef.current=true;const epoch=++generation.current;setLoading(true);setError(null);
    try{
      const response=await fetch('/api/flujo-inventario-gtc/hybrid-plans'+(stale.current?'?refresh=1':''),{cache:'no-store'}),body=await response.json();
      if(!response.ok)throw Object.assign(Error(body.error??'No se pudo obtener el listado.'),{status:response.status});
      if(body.source!=='bigquery'||!Array.isArray(body.items))throw Error('Respuesta de listado inválida.');
      if(epoch===generation.current){stale.current=false;setDirectory(body);setExpanded(new Set(body.items.map((item:SavedPlanDirectoryItem)=>item.brand)));}
    }catch(e){if(epoch===generation.current){setDirectory(null);setError(e instanceof Error?e.message:'No se pudo obtener el listado.');}}
    finally{if(epoch===generation.current){setLoading(false);loadingRef.current=false;}}
  };
  useEffect(()=>{generation.current++;loadingRef.current=false;setDirectory(null);setError(null);setSearch('');setYear('');setExpanded(new Set());setLoading(false);},[permissionScope]);
  useEffect(()=>{const saved=()=>{stale.current=true;generation.current++;loadingRef.current=false;setDirectory(null);if(open)void load();};
    window.addEventListener('inventory-annual-plan-saved',saved);return()=>window.removeEventListener('inventory-annual-plan-saved',saved);},[open,permissionScope]);
  // Refresh metadata on opening, never on typing, filtering or expanding folders.
  useEffect(()=>{const element=dialog.current;if(!element)return;if(open){if(!element.open)element.showModal();void load();}else if(element.open)element.close();},[open,permissionScope]);
  const toggle=(brand:string)=>setExpanded(previous=>{const next=new Set(previous);if(next.has(brand))next.delete(brand);else next.add(brand);return next;});
  const choose=async(item:SavedPlanDirectoryItem)=>{if(recovering)return;setRecovering(item.id);setError(null);try{await onSelect(item);}catch(e){setError(e instanceof Error?e.message:'No se pudo abrir la planificación.');}finally{setRecovering(null);}};
  return <dialog ref={dialog} className={styles.drawer} aria-labelledby={title} aria-describedby={description}
    onCancel={event=>{event.preventDefault();if(!recovering)onClose();}}>
    <div className={styles.shell}>
      <header className={styles.header}><span className={styles.eyebrow}><FolderOpen size={16}/>EXPLORADOR FINANCIERO</span>
        <button type="button" className={styles.close} onClick={onClose} disabled={!!recovering} aria-label="Cerrar planificaciones guardadas" autoFocus><X size={21}/></button>
        <h2 id={title}>Planificaciones guardadas</h2>
        <p id={description}>Explora las planificaciones vigentes de tus marcas autorizadas. Selecciona una candidata para validar su contenido y abrir su Árbol Financiero.</p>
      </header>
      <div className={styles.filters}><label><span>Buscar marca o clase</span><div className={styles.search}><Search size={17} aria-hidden="true"/><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Marca o clase…"/></div></label>
        <label><span>Año planificado</span><select value={year} onChange={event=>setYear(event.target.value)}><option value="">Todos los años</option>{years.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
      </div>
      <div className={styles.summary} aria-label="Resumen del listado filtrado"><div><strong>{groups.length}</strong><span>Marcas</span></div><div><strong>{plans.length}</strong><span>Planificaciones</span></div><div><strong>{plans.reduce((sum,p)=>sum+p.sheets,0)}</strong><span>Hojas identificadas</span></div><button type="button" onClick={()=>void load()} disabled={loading||!!recovering}>Actualizar listado</button></div>
      <div className={styles.content} aria-busy={loading||!!recovering}>
        {error&&<p role="alert" className={styles.error}>{error}</p>}
        {loading?<p className={styles.empty} role="status"><LoaderCircle size={22}/>Consultando metadatos de planificaciones…</p>:groups.length?groups.map(group=>{
          const isExpanded=expanded.has(group.brand),region=title+'-'+encodeURIComponent(group.brand);
          return <section className={styles.folder} key={group.brand}><button className={styles.folderButton} type="button" aria-expanded={isExpanded} aria-controls={region} onClick={()=>toggle(group.brand)}>
            {isExpanded?<FolderOpen size={22}/>:<FolderClosed size={22}/>}<strong>{group.brand}</strong><span>{group.plans.length} {group.plans.length===1?'planificación':'planificaciones'}</span>{isExpanded?<ChevronDown size={17}/>:<ChevronRight size={17}/>}</button>
            {isExpanded&&<div id={region} className={styles.plans}>{group.plans.map(item=><article key={JSON.stringify([item.className,item.year])} className={styles.plan}>
              <div className={styles.planHeading}><div><span className={styles.classLabel}>CLASE</span><h3>{item.className}</h3></div><span className={styles.year}>{item.year}</span></div>
              <div className={styles.meta}><span><Layers3 size={14}/>{item.sheets} hojas · {item.genders} géneros · {item.types} tipos</span><span className={styles.state} data-state={item.state}>{labels[item.state]}</span></div>
              <p className={styles.author}>{item.author??'Autor no uniforme'}<br/>{item.savedAt?new Date(item.savedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'}):'Fecha no uniforme'}</p>
              <div className={styles.planFooter}><p>{item.state==='candidate'?(item.year===2026?'Estructura consistente; la integridad se valida al recuperar.':'El recuperador financiero actual admite 2026. Este a?o requiere compatibilidad adicional.'):item.state==='general-only'?'No contiene los tres niveles del Híbrido.':item.reasons.join(' · ')}</p>
                {item.state==='candidate'&&item.year===2026&&<button type="button" className={styles.open} disabled={!!recovering||loading} onClick={()=>void choose(item)}>{recovering===item.id?<LoaderCircle size={15}/>:<GitFork size={15}/>} {recovering===item.id?'Recuperando…':'Ver árbol'}<ArrowUpRight size={14}/></button>}</div>
            </article>)}</div>}</section>;
        }):!error&&<div className={styles.empty}><FolderClosed size={32}/><strong>{directory?.items.length?'Sin coincidencias':'Sin planificaciones guardadas'}</strong><span>{directory?.items.length?'Prueba otra búsqueda o año.':'No se encontraron registros para tus marcas autorizadas.'}</span></div>}
      </div>
      <footer className={styles.footer}>Listado de metadatos · Sin importes ni detalle financiero{directory&&<span>Verificado: {new Date(directory.checkedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'})}</span>}</footer>
    </div>
  </dialog>;
}
