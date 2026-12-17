'use client';
import { useEffect, useMemo } from 'react';
import { currentRuntimeOriginalsMatch } from './planning-current-source-compatibility';
import { usesCurrentPlanningSources } from './planning-data-model';
import { hybridInventoryContextSupported } from './planning-hybrid-inventory-sources';
import { deriveHybridStockSnapshot, hybridStockSource } from './planning-hybrid-stocks';
import { deriveHybridReceiptSnapshot, hybridReceiptSource } from './planning-hybrid-receipts';
import { usePlanningHybridInventory } from './use-planning-hybrid-inventory';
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
  royalty?:import('../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin').AccountingMarginResponse|null;royaltyError?:string|null;
  budget:ScenarioIndicatorSource['budget'];accounting:ScenarioIndicatorSource['accounting'];reference:ScenarioIndicatorSource['reference'];
}
export function usePlanningScenarioRuntimeSources(p:PlanningRuntimeSourceProps) {
  const runtime=usePlanningScenarioRuntime(),enabled=!!runtime?.enabled&&usesCurrentPlanningSources(runtime.selectedModel)&&p.context.year===2026&&!!p.context.brand&&!!p.context.className
    &&!p.context.brand.startsWith('__')&&!p.context.className.startsWith('__');
  const contextKey=planningRuntimeContextKey(p.context,runtime?.identity);
  useEffect(()=>{
    if(enabled&&runtime?.selectedModel==='hybrid')runtime.registry.bindRoyalty(contextKey,p.royalty??null,p.royaltyError??null);
  },[enabled,contextKey,runtime?.registry,runtime?.active.key,p.royalty,p.royaltyError]);
  const scope=useMemo(()=>({...p.context,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL}),[contextKey]);
  const disabledScope=useMemo(()=>({...scope,year:0}),[scope]);
  const originalFinance=useObservedInventoryPlanning(enabled?scope:disabledScope,p.cache,p.sourceRevision,enabled);
  const wantsHybrid=enabled&&runtime?.selectedModel==='hybrid'&&hybridInventoryContextSupported(p.context);
  const supplement=usePlanningHybridInventory(wantsHybrid,p.context,runtime?.hybridInventorySources??null);
  const hybridFinance=useMemo(()=>{
    if(!wantsHybrid||!p.ready||!originalFinance.snapshot||!supplement.value||supplement.error)return {snapshot:null,error:null};
    try{return {snapshot:deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(originalFinance.snapshot,hybridReceiptSource(supplement.value,runtime!.identity.permissionScope),Date.now(),p.history),hybridStockSource(supplement.value,runtime!.identity.permissionScope),Date.now()),error:null};}
    catch(error){return {snapshot:null,error:error instanceof Error?error.message:'Ingresos híbridos incompatibles.'};}
  },[wantsHybrid,originalFinance.snapshot,supplement.value,supplement.error,runtime?.identity.permissionScope,p.ready,p.history]);
  const finance=wantsHybrid?{...originalFinance,snapshot:hybridFinance.snapshot,error:originalFinance.error??supplement.error??hybridFinance.error,
    loading:originalFinance.loading||supplement.loading}:originalFinance;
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
      const s=finance.snapshot!,c=commercial.distribution!,now=Date.now();
      const validity=planningRuntimeValidity(s,p.catalog!);
      const anchor=baseReceiptAnchor(s,p.anchor);
      if(!anchor)throw Error('Ancla financiera original no disponible.');
      const held=runtime.registry.retained(contextKey);
      // Older sessions used the whole presentation DTO as their key. Do not migrate or
      // replace them: prove equality against their immutable originals before renewing.
      const compatible=held&&held.key!==key&&currentRuntimeOriginalsMatch(held,{
        identity:runtime.identity,context:p.context,snapshot:s,catalog:p.catalog!,commercial:commercial.source!,distribution:c,businesses:detail.response!,
        historyVersion:p.historyVersion!,sourceModifiedAt:p.sourceModifiedAt!,history:p.history,anchor,generalMonths:p.generalMonths,
        budget:p.budget,accounting:p.accounting,reference:p.reference},now,
        fields=>console.warn('[V2 Modelo actual] Conflicto conservado; originales diferentes en:',fields.join(', ')));
      if(compatible&&held!.sourceConflict)console.info('[V2 Modelo actual] Sesión recuperada: originales financieros idénticos; cambió únicamente la firma auxiliar.');
      const retained=runtime.registry.observe(contextKey,compatible?held!.key:key,validity);
      if(retained){runtime.setActive({context:contextKey,key:retained.entry.key,...retained});return;}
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
