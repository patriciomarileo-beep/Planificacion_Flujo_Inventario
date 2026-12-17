import { auxiliaryCoverageCosts } from './coverage-cost-horizon';
import { hybridIndicatorOriginalContent } from './planning-hybrid-original-content';
import { computeScenarioIndicators, scenarioIndicatorFingerprint } from './planning-scenario-indicators';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { FrozenPlanningScenario, PlanningScenario } from './planning-scenario-model';
import type { ScenarioIndicatorSource } from './planning-scenario-indicators-model';

export interface ScenarioIndicatorSourceInput extends Omit<ScenarioIndicatorSource,'horizon'> {
  expectedScenarioKey:string;
  expectedInventorySourceIdentity:string;
}
/** Binds independently captured original auxiliary sources; never rewrites their contexts/revisions. */
export async function attachPlanningScenarioIndicators(original:FrozenPlanningScenario,input:ScenarioIndicatorSourceInput):Promise<FrozenPlanningScenario>{
  scenarioAssert(original.inventory&&original.commerce&&original.businessDistribution&&!original.indicators
    &&original.version===0&&!original.operations.length,'indicator-original','Preparar indicadores sólo sobre originales completos del hito anterior.');
  scenarioAssert(input.expectedScenarioKey===original.identity.key&&input.expectedInventorySourceIdentity===original.inventory.sourceIdentity,
    'indicator-source','Identidad o revisión original de inventario incompatible.');
  for(const item of [input.budget,input.accounting,input.reference]){
    if(!item)continue;
    scenarioAssert(item.brand===original.identity.brand&&item.className===original.identity.className
      &&item.source==='bigquery'&&item.cacheVersion===original.identity.revisions.toolbox,'indicator-revision','Fuente auxiliar de otro contexto o revisión.');
  }
  scenarioAssert(!input.budget||input.budget.year===2027,'indicator-horizon','El horizonte auxiliar debe pertenecer a 2027.');
  scenarioAssert(!input.accounting||input.accounting.year===2026,'indicator-accounting','Referencia contable fuera de 2026.');
  scenarioAssert(!input.reference||input.reference.year===2025,'indicator-reference','La comparación general requiere 2025; no hay sustitución automática.');
  const next=structuredClone(original) as PlanningScenario;
  const horizon=auxiliaryCoverageCosts(next.inventory!.source.snapshot,next.originals.commercial!,input.budget,input.now);
  const source:ScenarioIndicatorSource={catalog:structuredClone(input.catalog),budget:structuredClone(input.budget),
    accounting:structuredClone(input.accounting),reference:structuredClone(input.reference),horizon,now:input.now};
  const originals=computeScenarioIndicators(next,source,true);
  const hybrid=next.inventory!.source.hybridFinancialPreparation?.identity.model==='hybrid';
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scenarioCanonical([next.identity.key,hybridIndicatorOriginalContent(source,hybrid)])));
  const sourceIdentity=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  next.identity.key=scenarioCanonical([next.identity.key,'shadow-effective-indicators-v1',sourceIdentity]);
  const fingerprint=scenarioIndicatorFingerprint(next);
  next.indicators={sourceIdentity,source,originals,points:originals,originalFingerprint:fingerprint,fingerprint,recalculations:0};
  return freezeScenario(next);
}
