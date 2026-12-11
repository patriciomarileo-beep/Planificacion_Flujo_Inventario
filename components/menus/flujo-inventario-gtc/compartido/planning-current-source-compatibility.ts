import { financialGraphEqual } from './planning-scenario-financial-integrity';
import { usesCurrentPlanningSources } from './planning-data-model';
import { planningRuntimeSnapshotContent, planningRuntimeValidity, planningRuntimeValidityCurrent } from './planning-scenario-runtime-identity';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { PlanningModelIdentity } from './planning-data-model';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ScenarioReadonly } from './planning-scenario-model';

/** The actual consumed sources, not the presentation DTO or a replacement financial engine. */
export interface CurrentRuntimeOriginalSources {
  identity: PlanningModelIdentity;
  context: { brand:string; className:string; year:number };
  snapshot: ObservedPlanningSnapshot | ScenarioReadonly<ObservedPlanningSnapshot>;
  catalog: GtcCatalog | ScenarioReadonly<GtcCatalog>;
  commercial: unknown; distribution: unknown; businesses: unknown;
  historyVersion: string; sourceModifiedAt: string; history: unknown; anchor: unknown;
  generalMonths: readonly { month:number; sales:number|null; cost:number|null }[];
  budget: unknown; accounting: unknown; reference: unknown;
}
function consumedOriginals(value:CurrentRuntimeOriginalSources) {
  const {snapshot,catalog}=value;
  return {...value,
    // The same projection as the signature, including the Hybrid's untouched nested originals.
    snapshot:planningRuntimeSnapshotContent(snapshot),
    catalog:{source:catalog.source,table:catalog.table,brand:catalog.brand,sourceModifiedAt:catalog.sourceModifiedAt,
      combinations:catalog.combinations,years:catalog.years},
    businesses:value.businesses??null,
    // preparePlanningRuntime consumes precisely these three fields from this DTO.
    generalMonths:value.generalMonths.map(m=>({month:m.month,sales:m.sales,cost:m.cost})),
  };
}
/** Failure diagnostics only: disclose a field path, never its values, amounts or user context. */
function firstOriginalDifference(left:unknown,right:unknown,path:string):string {
  if(left===null||right===null||typeof left!=='object'||typeof right!=='object')return path;
  if(Object.getPrototypeOf(left)!==Object.getPrototypeOf(right))return path+'.<prototype>';
  const a=left as Record<string,unknown>,b=right as Record<string,unknown>;
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
    if(!Object.prototype.hasOwnProperty.call(a,key)||!Object.prototype.hasOwnProperty.call(b,key))return path+'.'+key+'.<presence>';
    if(!financialGraphEqual(a[key],b[key]))return firstOriginalDifference(a[key],b[key],path+'.'+key);
  }
  return path;
}
/** Recover a retained Current session only with an exact proof of all consumed original inputs. */
export function currentRuntimeOriginalsMatch(entry:PlanningRuntimeEntry,incoming:CurrentRuntimeOriginalSources,now=Date.now(),reportMismatch?:(fields:readonly string[])=>void):boolean {
  const original=entry.session.original,binding=entry.binding,inventory=original.inventory?.source,indicators=original.indicators?.source;
  const general=original.commerce?.originals.generalReference;
  if(entry.direct||original.tbx||!usesCurrentPlanningSources(incoming.identity.model)||binding?.identity.model!==incoming.identity.model
    ||binding.identity.permissionScope!==incoming.identity.permissionScope||!inventory||!indicators||!general
    ||!inventory.forecast.historyVersion||!inventory.forecast.sourceModifiedAt
    ||!planningRuntimeValidityCurrent(planningRuntimeValidity(incoming.snapshot,incoming.catalog),now)
    ||Date.parse(incoming.snapshot.checkedAt)<Date.parse(entry.validity?.snapshotCheckedAt??inventory.snapshot.checkedAt))return false;
  const previous:CurrentRuntimeOriginalSources={identity:binding.identity,
    context:{brand:original.identity.brand,className:original.identity.className,year:original.identity.year},
    snapshot:inventory.snapshot,catalog:indicators.catalog,commercial:original.originals.totals,
    distribution:original.originals.commercial,businesses:original.originals.businesses,
    historyVersion:inventory.forecast.historyVersion,sourceModifiedAt:inventory.forecast.sourceModifiedAt,
    history:inventory.history,anchor:inventory.anchor,generalMonths:general.months,
    budget:indicators.budget,accounting:indicators.accounting,reference:indicators.reference};
  const left=consumedOriginals(previous),right=consumedOriginals(incoming);
  const equal=financialGraphEqual(left,right);
  if(!equal&&reportMismatch){
    const fields=(Object.keys(left) as (keyof typeof left)[]).filter(key=>!financialGraphEqual(left[key],right[key]));
    const details=incoming.identity.model==='hybrid'&&incoming.snapshot.hybridStocks
      ?fields.map(key=>firstOriginalDifference(left[key],right[key],key)).filter(path=>!fields.includes(path as keyof typeof left)):[];
    reportMismatch([...fields,...details]);
  }
  return equal;
}
