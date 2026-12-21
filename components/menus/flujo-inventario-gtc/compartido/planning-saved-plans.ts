import { normalizeBrandSearch } from './brand-search';
import type { SavedPlanDirectoryItem } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory';

export function savedPlanGroups(items:SavedPlanDirectoryItem[],search:string,year:string) {
  const term=normalizeBrandSearch(search),groups=new Map<string,SavedPlanDirectoryItem[]>();
  for(const item of items){
    if(year&&String(item.year)!==year||term&&!normalizeBrandSearch(item.brand+' '+item.className).includes(term))continue;
    const group=groups.get(item.brand)??[];group.push(item);groups.set(item.brand,group);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'es-CL')).map(([brand,plans])=>({brand,plans}));
}

/** The directory never discards an editor. The existing Apply/Discard controls resolve drafts. */
export function confirmSavedPlanNavigation(hasDraft:boolean,hasUnsaved:boolean,confirm:(message:string)=>boolean):boolean {
  if(hasDraft)throw Error('Aplica o descarta el borrador con los controles existentes antes de abrir otra planificación. No se ha descartado ningún cambio.');
  return !hasUnsaved||confirm('Tienes cambios aplicados sin guardar. ¿Abrir otra planificación? Los cambios actuales se conservarán en memoria; si recuperas este mismo contexto, su versión guardada los sustituirá.');
}
