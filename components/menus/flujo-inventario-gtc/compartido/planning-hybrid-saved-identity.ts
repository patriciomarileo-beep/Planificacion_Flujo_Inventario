import { REPLENISHMENT_METHOD } from './intermediate-replenishment';
import { expandHybridScenarioMetadata } from './planning-hybrid-text';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import { planningRuntimeSnapshotContent } from './planning-scenario-runtime-identity';
import { hybridInventoryOriginalContent, hybridIndicatorOriginalContent } from './planning-hybrid-original-content';
import type { FrozenPlanningScenario } from './planning-scenario-model';
/** Descriptive presentation is archived losslessly, but never authenticates financial equivalence.
 * Unknown fields and non-text values remain in the proof. In particular origin/scenario,
 * availability, classifications, units, coverage, revisions and all audit amounts stay exact. */
const PRESENTATION_TEXT = new Set(['provenance','originalProvenance','reason','description','warning','warnings','tooltipExplanation']);
export function hybridFinancialContent(value:unknown):unknown {
  const seen=new WeakMap<object,unknown>();
  const visit=(item:unknown):unknown=>{
    if(item===null||typeof item!=='object')return item;
    const held=seen.get(item);if(held)return held;
    const result=Array.isArray(item)?new Array(item.length):Object.create(Object.getPrototypeOf(item));seen.set(item,result);
    for(const [key,child] of Object.entries(item)){
      const text=child==null||typeof child==='string'||key==='warnings'&&Array.isArray(child)&&child.every(v=>typeof v==='string');
      // A reason paired with provenance is a display explanation. Standalone
      // engine reasons remain exact: some existing admission rules consume them.
      if(PRESENTATION_TEXT.has(key)&&text&&(key!=='reason'||typeof (item as Record<string,unknown>).provenance==='string'))continue;
      Object.defineProperty(result,key,{value:visit(child),enumerable:true,writable:true,configurable:true});
    }
    return result;
  };
  return visit(value);
}
export function hybridOriginalFinancialContent(s: FrozenPlanningScenario) {
    const catalog = s.indicators?.source.catalog, snapshot=s.inventory?.source.snapshot;
    // The allocator's revision is a serialized input tuple, not a source revision.
    // Decode that existing contract so its acquisition evidence is not confused
    // with financial content. Every source revision, policy and input stays bound.
    const distribution=(value:NonNullable<FrozenPlanningScenario['inventory']>['distribution'])=>{
      if(!snapshot?.hybridReceipts)return value;
      try{
        const parts:unknown=JSON.parse(value.revision);
        if(Array.isArray(parts)&&parts[0]===REPLENISHMENT_METHOD&&parts[1]===snapshot.brand&&parts[2]===snapshot.className
          &&parts[3]===snapshot.revision&&typeof parts[4]==='string'&&Number.isFinite(Date.parse(parts[4]))
          &&Date.parse(parts[4])<=Date.parse(snapshot.checkedAt)&&parts[5]===s.originals.commercial?.revision)
          return {...value,revision:parts.map((part,i)=>i===4?undefined:part)};
      }catch{/* An unrecognized binding remains exact and cannot earn equivalence. */}
      return value;
    };
    return { ...s,
      ...(s.inventory ? { inventory: { ...s.inventory, originals:{...s.inventory.originals,distribution:distribution(s.inventory.originals.distribution)},distribution:distribution(s.inventory.distribution),source: { ...hybridInventoryOriginalContent(s.inventory.source),
        snapshot: planningRuntimeSnapshotContent(s.inventory.source.snapshot,true) } } } : {}),
      ...(s.indicators && catalog ? { indicators: { ...s.indicators, source: { ...hybridIndicatorOriginalContent(s.indicators.source,!!s.inventory?.source.snapshot.hybridReceipts),
        catalog: { source: catalog.source, table: catalog.table, brand: catalog.brand, sourceModifiedAt: catalog.sourceModifiedAt,
          combinations: catalog.combinations, years: catalog.years } } } } : {}),
    };
}
/** Opaque server registration. It never grants permissions or contains a browser-supplied original. */
export interface HybridOriginalRegistration { canReplace?:boolean; token:string; fingerprint:string; capturedAt:string; registeredAt:string; revisions:FrozenPlanningScenario['identity']['revisions']; royalty?:import('./planning-scenario-session-model').PlanningScenarioSession['hybridRoyalty'] }
/** Comparison labels only; originals and operation bindings are never rewritten. */
export function hybridBoundOriginal(s:FrozenPlanningScenario):FrozenPlanningScenario {
  return {...s,identity:{...s.identity,datasetId:'verified-instance-label',key:'verified-instance-binding'},sourceIdentity:'verified-content-binding',
    commerce:{...s.commerce!,sourceIdentity:'verified-commercial-binding',originals:{...s.commerce!.originals,
      generalReference:{...s.commerce!.originals.generalReference!,sourceIdentity:'verified-content-binding'}}},
    businessDistribution:{...s.businessDistribution!,sourceIdentity:'verified-business-binding'},
    inventory:{...s.inventory!,sourceIdentity:'verified-inventory-binding'},indicators:{...s.indicators!,sourceIdentity:'verified-indicator-binding'}};
}
export function hybridComparableOriginalContent(original:FrozenPlanningScenario) {
  const {hybridTexts:_texts,...expanded}=expandHybridScenarioMetadata(original,hybridOriginalFinancialContent(original));
  return original.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid'?hybridFinancialContent(expanded):expanded;
}
export function hybridRecoveryOriginalsMatch(left: FrozenPlanningScenario, right: FrozenPlanningScenario, reportMismatch?:(left:unknown,right:unknown)=>void): boolean {
  const a=hybridComparableOriginalContent(left),b=hybridComparableOriginalContent(right),equal=financialGraphEqual(a,b);
  if(!equal)reportMismatch?.(a,b);
  return equal;
}
