import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import { indicatorKey, indicatorScopeId, indicatorPeriods, SCENARIO_INDICATOR_IDS } from './planning-scenario-indicators-model';
import { scenarioCommercialResult } from './planning-scenario-commercial-periods';
import { selectedScenarioInventory } from './planning-scenario-inventory-periods';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ScenarioIndicatorId, ScenarioIndicatorPeriod } from './planning-scenario-indicators-model';

/** Stable read contract; no calculation or secondary state on navigation/format/tooltips. */
export function selectedScenarioIndicator(s:FrozenPlanningScenario,scope:ScenarioScope,id:ScenarioIndicatorId,period:ScenarioIndicatorPeriod,
  expected?:{scenarioKey:string;version:number}){
  scenarioAssert(s.indicators,'indicator-source','Indicadores no preparados.');
  if(expected)scenarioAssert(expected.scenarioKey===s.identity.key&&expected.version===s.version,'indicator-version','Lectura de otra identidad o versión.');
  const key=indicatorKey(scope,id,period),original=s.indicators.originals.find(p=>p.key===key),effective=s.indicators.points.find(p=>p.key===key);
  scenarioAssert(original&&effective,'indicator-period','Indicador, alcance o período fuera del contrato.');
  return freezeScenario({original,effective,difference:original.value===null||effective.value===null?null:effective.value-original.value,
    scenarioKey:s.identity.key,scenarioVersion:s.version,revision:JSON.stringify([s.identity.key,s.version,s.indicators.sourceIdentity]),
    financialComplete:false as const});
}
export function scenarioIndicatorPublicationReadiness(s:FrozenPlanningScenario){
  scenarioAssert(s.indicators,'indicator-source','Faltan indicadores efectivos.');
  const summarize=(classification:string)=>s.indicators!.points.filter(p=>p.classification===classification).map(p=>({scope:p.scope,id:p.id,period:p.period,reason:p.reason}));
  return freezeScenario({scenarioKey:s.identity.key,scenarioVersion:s.version,financialPublicationEnabled:false as const,
    completed:['commercial-sales-cost-margin','commercial-businesses','joint-fixed-m2-inventory','effective-financial-indicator-evaluation'],
    legitimatePending:summarize('preexisting-pending'),backedPartial:summarize('backed-partial'),
    unresolvedPolicy:summarize('pending-policy'),newPending:summarize('new-dependency-pending'),incompatible:summarize('incompatible'),
    warning:'Contrato de diagnóstico de dependencias; no autoriza publicación. Un pendiente preexistente legítimo no exige inventar un valor. Una decisión nueva o un candidato incoherente requiere resolución explícita.'});
}
/** Future adapter input for cards/grid/dashboard/charts/signals. Productive consumers remain disconnected. */
export function scenarioEffectiveViewContract(s:FrozenPlanningScenario,scope:ScenarioScope){
  scenarioAssert(s.indicators&&s.inventory,'indicator-source','Falta la cadena efectiva.');
  const id=indicatorScopeId(scope);
  return freezeScenario({context:{brand:s.identity.brand,className:s.identity.className,year:s.identity.year,scope},
    scenarioKey:s.identity.key,scenarioVersion:s.version,financialComplete:false as const,
    annualCommercial:scenarioCommercialResult(s,scope,{kind:'period',period:'year'}),
    inventory:indicatorPeriods().map(period=>selectedScenarioInventory(s,scope,period)),
    indicators:SCENARIO_INDICATOR_IDS.flatMap(indicator=>indicatorPeriods().map(period=>selectedScenarioIndicator(s,scope,indicator,period))),
    businessRevision:s.businessDistribution?.sourceIdentity??null,
    accounting:{reference:scope.kind==='general'?s.indicators.source.accounting:null,effective:null,approval:'pending' as const},
    memberId:id,
    warning:'Consumir todos los bloques con esta misma identidad/versión; una lectura incompatible se rechaza. La disponibilidad comercial no certifica una trayectoria financiera.'});
}
