import { isValidatedFinancialSnapshot, financialSnapshotMatchesCandidate } from './planning-scenario-financial-validation';
import { scenarioCommercialResult } from './planning-scenario-commercial-periods';
import { selectedScenarioInventory } from './planning-scenario-inventory-periods';
import { selectedScenarioBusinesses } from './planning-scenario-business-periods';
import { selectedScenarioReceipts } from './planning-scenario-receipts-presentation';
import { indicatorKey } from './planning-scenario-indicators-model';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { ScenarioReadonly, ScenarioScope } from './planning-scenario-model';
import type { ScenarioIndicatorPeriod } from './planning-scenario-indicators-model';
import type { ScenarioFinancialSnapshot } from './planning-scenario-financial-model';
import type { PlanningScenarioSession } from './planning-scenario-session-model';

/** The future stable shell owns the session registry. Every consumer reads this same applied snapshot. */
export function appliedPlanningFinancialSnapshot(session:PlanningScenarioSession,expected:{scenarioKey:string;appliedVersion:number}) {
  const snapshot=session.applied.financial;
  scenarioAssert(snapshot&&isValidatedFinancialSnapshot(snapshot)&&financialSnapshotMatchesCandidate(snapshot,session.applied.commercial),'financial-not-applied','No existe un escenario financiero evaluado y aplicado en esta sesión.');
  scenarioAssert(expected.scenarioKey===session.sources.scenarioKey&&expected.appliedVersion===session.applied.version
    &&snapshot.scenarioKey===session.applied.commercial.identity.key&&snapshot.scenarioVersion===session.applied.commercial.version,
    'financial-read-version','Lectura de otra identidad o versión aplicada.');
  return snapshot;
}
/** Read/accumulation adapters only. No recalculation or separate per-sheet planning state. */
export function selectedPlanningFinancialScope(snapshot:ScenarioReadonly<ScenarioFinancialSnapshot>,scope:ScenarioScope,period:ScenarioIndicatorPeriod) {
  scenarioAssert(isValidatedFinancialSnapshot(snapshot),'financial-unverified','El resultado no procede del evaluador financiero.');
  const s=snapshot.scenario,commercial=scenarioCommercialResult(s,scope,period),inventory=selectedScenarioInventory(s,scope,period);
  const businesses=selectedScenarioBusinesses(s,scope,period),receipts=selectedScenarioReceipts(s,scope,period);
  return freezeScenario({scenarioKey:s.identity.key,scenarioVersion:s.version,policies:snapshot.policies,scope,period,
    financialEvaluated:true as const,
    commercial:{original:commercial.original,effective:commercial.effective},
    inventory:period.kind==='month'&&'effective'in inventory?inventory.effective:'fields'in inventory?inventory.fields:null,
    businesses:businesses.businesses.map(line=>({id:line.id,label:line.label,originalName:line.originalName,warning:line.warning,
      original:line.original,effective:line.effective,originalShares:line.originalShares})),
    receipts:period.kind==='month'&&'budget'in receipts?{budget:receipts.budget,assignment:receipts.assignment,global:receipts.global}
      :'months'in receipts?receipts.months:null,
    indicators:s.indicators!.points.filter(p=>p.scope.kind===scope.kind&&p.key===indicatorKey(scope,p.id,period)),
    accounting:scope.kind==='general'?snapshot.accounting.find(p=>JSON.stringify(p.period)===JSON.stringify(period))??null:null,
    pending:snapshot.pending,
    warning:'Una versión global de planificación en memoria. Parcialidades y supuestos explícitos; no representa un guardado BigQuery.'});
}
