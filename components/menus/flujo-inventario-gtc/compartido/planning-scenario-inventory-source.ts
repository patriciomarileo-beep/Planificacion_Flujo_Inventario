import { quantizeObservedFinancialControl } from './inventory-source-quantization';
import { hybridInventoryOriginalContent } from './planning-hybrid-original-content';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import { automaticFinancialContext } from './automatic-financial-context';
import { historicalMeanReceiptProjection } from './general-receipt-forecast';
import { authorizedMeanReceiptMonth } from './intermediate-receipt-anchor';
import { simulateInventory } from './projection-model';
import { scenarioYearMonths } from './scenario-year';
import { simulateJointReplenishment } from './intermediate-replenishment';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { v2CommercialValues } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { prepareHybridFinancialAvailability } from './planning-hybrid-financial-preparation';
import { activateHybridGeneralCalendar } from './planning-hybrid-financial-calendar';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { checkInventoryContinuity, checkInventoryIdentity, inventoryScopes, inventoryCostFingerprint, INVENTORY_FIELDS } from './planning-scenario-inventory';
import type { FrozenPlanningScenario, PlanningScenario, PlanningScenarioInput } from './planning-scenario-model';
import type { ScenarioInventorySource, ScenarioInventoryScope, ScenarioInventoryPoint } from './planning-scenario-inventory-model';
import type { SimulationInputs } from './projection-model';
import type { InventoryMonth } from './demo-data';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';

export interface ScenarioInventorySourceInput {
  policy: 'fixed-original-m2';
  expectedScenarioKey: string;
  expectedCommercialSourceIdentity: string;
  snapshot: ObservedPlanningSnapshot;
  anchor: ReceiptScenarioAnchor;
  history: InventoryMonth[];
  historyVersion: string;
  sourceModifiedAt: string;
  now: number;
  readScope: PlanningScenarioInput['readScope'];
}
/** Original source assembly only. Does not connect the candidate to productive consumers. */
export async function attachPlanningScenarioInventory(original:FrozenPlanningScenario,input:ScenarioInventorySourceInput):Promise<FrozenPlanningScenario>{
  scenarioAssert(original.commerce&&original.businessDistribution&&!original.inventory&&original.version===0&&!original.operations.length,
    'inventory-original','Preparar inventario únicamente sobre originales comerciales y Negocios sin operaciones.');
  scenarioAssert(input.policy==='fixed-original-m2','inventory-policy','La política fija M2 debe seleccionarse explícitamente.');
  scenarioAssert(input.expectedScenarioKey===original.identity.key&&input.expectedCommercialSourceIdentity===original.commerce.sourceIdentity,
    'inventory-source','Identidad comercial incompatible.');
  const context={brand:original.identity.brand,className:original.identity.className,year:2026};
  const snapshot=structuredClone(validateObservedPlanningSnapshot(input.snapshot,context,input.now));
  scenarioAssert(snapshot.revision===original.identity.revisions.snapshot&&input.sourceModifiedAt===snapshot.sources.financial.version
    &&input.anchor.historyVersion===input.historyVersion&&input.anchor.sourceModifiedAt===input.sourceModifiedAt,
    'inventory-revision','Fuentes financieras o revisiones incompatibles.');
  const history=structuredClone(input.history);
  // General history has no per-row Marca/Clase label. Bind observed balances to the independently validated parent snapshot.
  for(const m of (snapshot.hybridReceipts?.base.study.input??snapshot.study.input).months){
    const matches=history.filter(r=>r.year===2026&&r.month===m.month&&r.source==='bigquery'&&r.quality==='observed');
    scenarioAssert(matches.length<=1,'inventory-history-duplicate','Mes general original duplicado.');
    const row=matches[0];if(!row)continue;
    for(const [field,published] of [['opening',m.publishedOpening],['closing',m.publishedClosing],['receipts',m.receipts]] as const)
      if(published!==null)scenarioAssert(inventoryUnits((snapshot.hybridReceipts?quantizeObservedFinancialControl(snapshot.hybridReceipts.base.study.input,
        snapshot.hybridReceipts.base.study.financialQuantization,m.month,field,row[field]):quantizeInventorySource(row[field],9)).value,9)===inventoryUnits(published,9),
        'inventory-history-context','El histórico general no conserva los saldos originales del mismo contexto financiero.');
  }
  const forecast=historicalMeanReceiptProjection(context,history,{ready:true,historyVersion:input.historyVersion,sourceModifiedAt:input.sourceModifiedAt});
  scenarioAssert(forecast,'inventory-m2','Sin contrato M2 original.');
  for(const month of [10,11,12]){
    const rows=input.anchor.months.filter(m=>m.month===month),estimated=forecast.months.find(m=>m.month===month)!;
    scenarioAssert(rows.length===1&&input.anchor.brand===context.brand&&input.anchor.className===context.className&&input.anchor.year===2026
      &&(rows[0].value===null?estimated.value===null:authorizedMeanReceiptMonth(input.anchor,month)&&rows[0].value===estimated.value),
      'inventory-anchor','El ancla no conserva la estimación M2 original y su misma revisión.');
  }
  const generalContext=automaticFinancialContext(history,2026);
  const sourced=v2CommercialValues(structuredClone(original.originals.totals) as ToolboxSalesResponse,context);
  const generalInputs:SimulationInputs={originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},
    growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},generalReceiptForecast:forecast,
    sourcedSales:sourced.sales,sourcedCosts:sourced.costs,sourcedMargins:sourced.margins};
  let general=scenarioYearMonths(simulateInventory(generalContext,generalInputs).months,history,2026,sourced.sales,sourced.costs,sourced.margins,true);
  const distribution=simulateJointReplenishment(snapshot,structuredClone(original.originals.commercial) as JointCommercialDistribution,structuredClone(input.anchor),
    {scenario:'base-september',allocationPolicy:'future-coverage',now:input.now});
  scenarioAssert(distribution.months.length===(distribution.independentInventory?12-(distribution.lastObservedMonth??12):3),'inventory-original-distribution',distribution.reason);
  const source:ScenarioInventorySource={snapshot,anchor:structuredClone(input.anchor),history,forecast,generalContext,generalInputs,now:input.now};
  const next=structuredClone(original) as PlanningScenario;
  const templates:ScenarioInventoryScope[]=[
    {id:'general',scope:{kind:'general'},months:general.map(r=>{
      const p={month:r.month,opening:r.opening,receipts:r.receipts,adjustments:r.adjustments,cost:r.cost,closing:r.closing,
        commercialCost:r.cost,partial:original.commerce!.months.find(m=>m.month===r.month)!.general.partial,
        availability:INVENTORY_FIELDS.some(k=>r[k]===null)?'pending' as const:'available' as const,
        provenance:[r.sourceLabel,r.costOrigin,r.receiptsOrigin].filter(Boolean).join(' · '),
        selectedIds:['general-original-universe'],financialIds:['general-original-universe'],excluded:[],commercialMinusFinancialCost:0,
        identity:checkInventoryIdentity(r),continuity:{state:'pending' as const,difference:null,previousIds:[]}};
      return p;
    })},
    ...original.businessDistribution.scopes.filter(t=>t.type!==null||t.id!=='general').map(t=>{
      const scope=t.type===null?{kind:'gender' as const,gender:t.gender!}:{kind:'type' as const,gender:t.gender!,type:t.type};
      const view=input.readScope({...context,collection:GTC_ALL,gender:JSON.stringify(t.gender),type:t.type===null?GTC_ALL:JSON.stringify(t.type)});
      scenarioAssert(view.scope.brand===context.brand&&view.scope.className===context.className&&view.scope.year===2026
        &&view.scope.gender===JSON.stringify(t.gender)&&view.scope.type===(t.type===null?GTC_ALL:JSON.stringify(t.type)),
        'inventory-scope-source','La presentación original pertenece a otro contexto.');
      const points:ScenarioInventoryPoint[]=Array.from({length:12},(_,i)=>{
        const month=i+1,originalCells=Object.fromEntries(INVENTORY_FIELDS.map(k=>{
          const c=view.rows.find(r=>r.id===k)?.cells[i];return [k,c?.kind==='value'?structuredClone(c):undefined];
        }));
        const fields=Object.fromEntries(INVENTORY_FIELDS.map(k=>[k,originalCells[k]?.value??null])) as Pick<ScenarioInventoryPoint,typeof INVENTORY_FIELDS[number]>;
        const ids=snapshot.study.reconstruction.rows.filter(r=>r.month===month&&r.gender===t.gender&&(t.type===null||r.type===t.type)).map(r=>r.groupId).sort();
        const selectedIds=snapshot.study.input.composition.groups.filter(g=>g.gender===t.gender&&(t.type===null||g.type===t.type)).map(g=>g.id).sort();
        if(month<=9&&ids.length){
          const records=snapshot.study.reconstruction.rows.filter(r=>r.month===month&&ids.includes(r.groupId));
          fields.cost=Number(inventoryMoney(records.reduce((n,r)=>n+inventoryUnits(r.observedCost,9),0n),9));
        }
        const commercial=original.commerce!.months.find(m=>m.month===month)!;
        const part=t.type===null?commercial.genders.find(g=>g.id===t.id)!:commercial.groups.find(g=>g.id===t.id)!;
        return {month,...fields,commercialCost:part.cost,partial:Object.values(originalCells).some(c=>c?.availability==='partial'),
          availability:INVENTORY_FIELDS.some(k=>fields[k]===null)?'pending':'available',provenance:originalCells.closing?.provenance??'Original financiero.',
          selectedIds,financialIds:ids,excluded:[],commercialMinusFinancialCost:part.cost===null||fields.cost===null?null:part.cost-fields.cost,
          identity:month>9?{state:'pending',difference:null,tolerance:0}:checkInventoryIdentity(fields),continuity:{state:'pending',difference:null,previousIds:[]},originalCells};
      });
      return {id:t.id,scope,months:points};
    })
  ];
  let scopes=inventoryScopes(next,distribution,general,templates);
  scopes.forEach(scope=>checkInventoryContinuity(scope));
  const hybridPreparation=prepareHybridFinancialAvailability(original,source,scopes,general,distribution);
  if(hybridPreparation){
    source.hybridFinancialPreparation=hybridPreparation;
    const activated=activateHybridGeneralCalendar(source,general);
    if(activated){
      general=activated;
      // Only the General changes its stock anchor. GT keeps its own effective close and original allocator.
      scopes=inventoryScopes(next,distribution,general,templates,hybridPreparation);
    }
  }
  const bytes=new TextEncoder().encode(scenarioCanonical([hybridInventoryOriginalContent(source),scopes,distribution,general]));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  const sourceIdentity=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  next.identity.key=scenarioCanonical([next.identity.key,'shadow-inventory-fixed-m2-v1',sourceIdentity]);
  next.inventory={policy:input.policy,sourceIdentity,source,originals:structuredClone({distribution,general,scopes}),
    engineCommercialInput:structuredClone(next.originals.commercial!),distribution:structuredClone(distribution),
    general:structuredClone(general),scopes:structuredClone(scopes),costFingerprint:inventoryCostFingerprint(next),recalculations:0,changedFinancialGT:[]};
  return freezeScenario(next);
}
