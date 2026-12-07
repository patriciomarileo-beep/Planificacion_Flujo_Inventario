'use client';
import { useEffect, useMemo } from 'react';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import { planningRuntimeContextKey } from './planning-scenario-runtime';
import { planningRuntimeOriginalSignature, planningRuntimeValidity } from './planning-scenario-runtime-identity';
import { useObservedInventoryPlanning } from './use-observed-inventory-planning';
import { useIntermediateCommercial } from './use-intermediate-commercial';
import { useSalesBusinessDetails } from './use-sales-business-details';
import { distributeIntermediateBusinesses } from './intermediate-business-distribution';
import { createReplenishmentCache } from './intermediate-replenishment';
import { baseReceiptAnchor } from './intermediate-base-planning';
import { jointProjectedReceipts } from './intermediate-receipt-presentation';
import { auxiliaryCoverageCosts } from './coverage-cost-horizon';
import { createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import type { ObservedPlanningCache } from './observed-inventory-client';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import type { InventoryMonth } from './demo-data';
import type { CalendarScenarioMonth } from './scenario-year';
import type { ScenarioIndicatorSource } from './planning-scenario-indicators-model';
const replenishmentCache=createReplenishmentCache();
export interface PlanningRuntimeSourceProps {
  context:{brand:string;className:string;year:number};catalog:GtcCatalog|null;cache:ObservedPlanningCache;
  ready:boolean;error:string|null;history:InventoryMonth[];historyVersion?:string;sourceModifiedAt?:string;
  generalMonths:CalendarScenarioMonth[];anchor:ReceiptScenarioAnchor|null;sourceRevision:string;
  budget:ScenarioIndicatorSource['budget'];accounting:ScenarioIndicatorSource['accounting'];reference:ScenarioIndicatorSource['reference'];
}
export function usePlanningScenarioRuntimeSources(p:PlanningRuntimeSourceProps) {
  const runtime=usePlanningScenarioRuntime(),enabled=!!runtime?.enabled&&p.context.year===2026&&!!p.context.brand&&!!p.context.className
    &&!p.context.brand.startsWith('__')&&!p.context.className.startsWith('__');
  const contextKey=planningRuntimeContextKey(p.context,runtime?.identity);
  const scope=useMemo(()=>({...p.context,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL}),[contextKey]);
  const disabledScope=useMemo(()=>({...scope,year:0}),[scope]);
  const finance=useObservedInventoryPlanning(enabled?scope:disabledScope,p.cache,p.sourceRevision,enabled);
  const commercial=useIntermediateCommercial(enabled?scope:disabledScope,enabled?finance.snapshot:null,true);
  const detail=useSalesBusinessDetails(enabled,enabled?commercial.source:null,commercial.scenario);
  const error=p.error||finance.error||commercial.error||detail.readError;
  const signature=useMemo(()=>!enabled||!p.ready||error||!p.catalog||!finance.snapshot||!commercial.source||!commercial.distribution||!detail.response
    ||!p.historyVersion||!p.sourceModifiedAt?null:planningRuntimeOriginalSignature({
      model:runtime?.identity,context:p.context,catalog:p.catalog,snapshot:finance.snapshot,commercial:commercial.source,distribution:commercial.distribution,businesses:detail.response,
      historyVersion:p.historyVersion,sourceModifiedAt:p.sourceModifiedAt,history:p.history,generalMonths:p.generalMonths,anchor:p.anchor,budget:p.budget,accounting:p.accounting,reference:p.reference}),
    [enabled,p.ready,error,p.catalog,finance.snapshot,commercial.source,commercial.distribution,detail.response,p.historyVersion,
      p.sourceModifiedAt,p.history,p.generalMonths,p.anchor,p.budget,p.accounting,p.reference,contextKey]);
  useEffect(()=>{
    if(!enabled||!runtime)return;
    let live=true;
    if(!signature){
      const reason=error??'Las fuentes compatibles todavía no están disponibles. Se conserva la sesión anterior sin permitir nuevas operaciones.';
      const retained=runtime.registry.suspend(contextKey,reason);
      runtime.setActive({context:contextKey,key:retained?.key??null,entry:retained,error:retained?reason:error});
      return()=>{live=false;};
    }
    const prepare=async()=>{
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
      const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      if(!live)return;
      const validity=planningRuntimeValidity(finance.snapshot!,p.catalog!);
      const retained=runtime.registry.observe(contextKey,key,validity);
      if(retained){runtime.setActive({context:contextKey,key:retained.entry.key,...retained});return;}
      const s=finance.snapshot!,c=commercial.distribution!,now=Date.now();
      const anchor=baseReceiptAnchor(s,p.anchor);
      if(!anchor)throw Error('Ancla financiera original no disponible.');
      const replenishment=replenishmentCache.read(s,c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage'});
      const coverageHorizon=auxiliaryCoverageCosts(s,c,p.budget,now);
      const matrix=distributeIntermediateBusinesses({context:p.context,totals:commercial.source!,detail:detail.response!,commercial:c,
        revisions:{snapshot:s.revision,toolbox:commercial.source!.cacheVersion!,commercial:c.revision}});
      const viewInput={includeBusinessDetails:true,business:{matrix,loading:false,error:null,requested:true},context:p.context,catalog:p.catalog!,finance,commercial,state:'ready' as const,
        projectedReceipts:jointProjectedReceipts(s,anchor),replenishment,coverageHorizon,now:()=>now};
      const adapter=createIntermediatePlanningAdapter(viewInput);
      const revisions={snapshot:s.revision,toolbox:commercial.source!.cacheVersion!,commercial:c.revision};
      const entry=await runtime.registry.prepare(key,{
        input:{context:{...p.context,year:2026},datasetId:key,expectedDatasetId:key,revisions,expectedRevisions:revisions,
          commercial:c,totals:commercial.source!,businesses:detail.response!,readScope:scope=>adapter.read(scope),state:'ready'},
        inventory:{policy:'fixed-original-m2',snapshot:s,anchor,history:p.history,historyVersion:p.historyVersion!,
          sourceModifiedAt:p.sourceModifiedAt!,now},
        indicators:{catalog:p.catalog!,budget:p.budget,accounting:p.accounting,reference:p.reference,now},
        generalMonths:p.generalMonths.map(m=>({month:m.month,sales:m.sales,cost:m.cost})),adapter,
        viewInput,
      });
      if(live){const bound=runtime.registry.observe(contextKey,key,validity)!;runtime.setActive({context:contextKey,key:bound.entry.key,...bound});}
    };
    void prepare().catch(e=>{if(live){const reason=e instanceof Error?e.message:'Escenario original incompatible.';
      const retained=runtime.registry.suspend(contextKey,reason);runtime.setActive({context:contextKey,key:retained?.key??null,entry:retained,error:reason});}});
    return()=>{live=false;};
    // Renew leases without rebuilding the financial session; all financial content still binds the identity.
  },[enabled,signature,error,contextKey,runtime?.registry,finance.snapshot?.checkedAt,finance.snapshot?.expiresAt,p.catalog?.expiresAt]);
}
