import { hybridRecoveryWorkingCopy, canShareHybridFinancialData, shareHybridFinancialBranches, copyHybridFinancialData } from './planning-scenario-recovery-working-copy';
import { compactHybridScenarioTexts } from './planning-hybrid-text';
import { applyTbxScenarioMaterial,updateTbxScenarioFinancial } from './planning-tbx-scenario';
import { validateScenarioReceiptPlan } from './planning-scenario-receipts-source';
import { applyScenarioReceiptOperation, validateReceiptDayObjective } from './planning-scenario-receipts';
import { isScenarioReceiptAction } from './planning-scenario-receipts-model';
import type { ScenarioReceiptAction } from './planning-scenario-receipts-model';
import { applyScenarioBusinessOperation } from './planning-scenario-business-operations';
import { changeCommercialProtection, validateCommercialProtections, scenarioBusinessLine } from './planning-scenario-commercial-constraints';
import { setScenarioSalesLeaf } from './planning-scenario-sales';
import type { ScenarioAffected } from './planning-scenario-commercial-operations-model';
import { updateScenarioIndicators, bindRecoveryIndicatorCalculation, canDeferRecoveryIndicatorAction } from './planning-scenario-indicators';
import { updateScenarioInventory } from './planning-scenario-inventory';
import { updateScenarioBusinesses, resetScenarioBusinesses } from './planning-scenario-business';
import { updateScenarioCommercial, resetScenarioCommercial } from './planning-scenario-commercial';
import { distributeScenarioSales } from './planning-scenario-distribution';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { deeplyImmutableFinancialData, financialGraphEqual } from './planning-scenario-financial-integrity';
import { scenarioGroupId, scenarioMoney, scenarioPoint, scenarioUnits } from './planning-scenario-source';
import type { FrozenPlanningScenario, PlanningScenario, ScenarioAction, ScenarioCommand, ScenarioMonth, ScenarioOperation, ScenarioResult, ScenarioSalesPoint } from './planning-scenario-model';

function salesMaterialAction(months: ScenarioMonth[], action: ScenarioAction, id: string): Array<{ month: number; id: string }> {
  scenarioAssert('month' in action && Number.isInteger(action.month), 'action', 'Operación comercial no reconocida.');
  const m = months.find(m => m.month === action.month);
  scenarioAssert(m?.editable, 'historical', m?.editabilityReason ?? 'Mes no disponible.');
  if (action.kind === 'set-margin') {
    scenarioAssert(action.scope?.kind === 'type', 'aggregate-margin-policy', 'Margen de Género/Marca bloqueado hasta aprobar una política.');
    const p = scenarioPoint(m, action.scope);
    scenarioAssert(p && p.effective !== null, 'pending-margin-group', 'El Tipo comercial está pendiente.');
    return [{ month: m.month, id: p.id }];
  }
  if (action.kind === 'set-sales') {
    scenarioAssert(typeof action.value === 'string' && !!action.value.trim(), 'amount', 'Importe monetario requerido.');
    scenarioAssert(action.scope && ['general', 'gender', 'type'].includes(action.scope.kind), 'scope', 'Alcance no reconocido.');
    const p = scenarioPoint(m, action.scope);
    scenarioAssert(p?.effectiveLedger !== null && p?.effectiveLedger !== undefined, 'pending-scope', 'El alcance comercial original está pendiente.');
    if (action.scope.kind === 'type') {
      setScenarioSalesLeaf(m, p, action.value, id, 'direct');
      return [{ month: m.month, id: p.id }];
    }
    const target = scenarioUnits(action.value);
    scenarioAssert(target >= 0n && Number(action.value) <= Number.MAX_SAFE_INTEGER, 'amount', 'Objetivo no negativo y representable requerido.');
    const delta = target - scenarioUnits(p.effectiveLedger!);
    const rows = m.groups.filter(g => action.scope.kind === 'general' || g.gender === (action.scope.kind === 'gender' ? action.scope.gender : null));
    scenarioAssert(action.policy, 'policy', 'La política debe ser explícita.');
    const allocations = distributeScenarioSales(rows, delta, action.policy);
    const affected = allocations.filter(a => a.value !== m.groups.find(g => g.id === a.id)!.effectiveLedger);
    for (const a of affected) setScenarioSalesLeaf(m, m.groups.find(g => g.id === a.id)!, a.value, id, 'distributed');
    scenarioAssert(scenarioUnits(p.effectiveLedger!) === target, 'reconciliation', 'La edición superior no concilia; se conserva el escenario anterior.');
    return affected.map(a => ({ month: m.month, id: a.id }));
  }
  scenarioAssert(action.kind === 'protect' || action.kind === 'restore-cell', 'action', 'Operación no reconocida.');
  const point = m.groups.find(g => g.id === scenarioGroupId(action.gender, action.type));
  scenarioAssert(point && point.effectiveLedger !== null, 'pending-group', 'La venta original no está disponible.');
  if (action.kind === 'protect') {
    scenarioAssert(typeof action.value === 'boolean', 'protection', 'La protección debe ser explícita.');
    scenarioAssert(!action.value || point.modification === 'direct', 'protection', 'Sólo se protege una modificación directa identificable.');
    point.protected = action.value;
  } else setScenarioSalesLeaf(m, point, point.originalLedger!, id, 'restored');
  return [{ month: m.month, id: point.id }];
}
function materialAction(next: PlanningScenario, action: ScenarioAction, id: string): ScenarioAffected[] {
  if(next.tbx)return applyTbxScenarioMaterial(next,action,id);
  if (action.kind === 'set-business-cost' || action.kind === 'set-business-sales' || action.kind === 'set-business-margin')
    scenarioAssert(action.scope && typeof action.businessId === 'string', 'action', 'La operación por Negocio requiere alcance e identificador original explícitos.');
  let affected: ScenarioAffected[];
  const month = 'month' in action ? action.month : -1;
  if (isScenarioReceiptAction(action)) affected=applyScenarioReceiptOperation(next,action as ScenarioReceiptAction,id);
  else if (action.kind === 'protect-commercial') {
    scenarioAssert(next.months.find(m => m.month === month)?.editable, 'historical', 'Mes protegido o no disponible.');
    changeCommercialProtection(next, action, id);
    const businessId = action.businessId === undefined ? undefined : scenarioBusinessLine(next, action.scope, action.businessId).projectionBusiness;
    affected = (next.commerce?.months.find(m => m.month === month)?.groups ?? []).filter(g => action.scope.kind === 'general'
      || g.gender === action.scope.gender && (action.scope.kind !== 'type' || g.type === action.scope.type))
      .map(g => ({ month, id: g.id, businessId }));
  } else {
    const aggregateMargin = action.kind === 'set-margin' && (action.scope.kind !== 'type' || !!action.marginPolicy);
    if (aggregateMargin) scenarioAssert(action.marginPolicy, 'aggregate-margin-policy', 'Seleccionar explícitamente una política de margen agregado.');
    const matrix = next.businessDistribution?.manualMonths?.includes(month)
      || next.commercialProtections?.some(p => p.month === month);
    if (action.kind === 'set-cost' || action.kind === 'set-business-cost' || action.kind === 'set-business-sales' || action.kind === 'set-business-margin' || aggregateMargin
      || matrix && (action.kind === 'set-sales' || action.kind === 'set-margin' || action.kind === 'restore-cell'))
      affected = applyScenarioBusinessOperation(next, action, id);
    else {
      affected = salesMaterialAction(next.months, action, id);
      updateScenarioCommercial(next, action, id);
      updateScenarioBusinesses(next, action, id);
    }
  }
  validateCommercialProtections(next);
  return affected;
}
const material = (a: ScenarioAction) => ['set-cost', 'set-business-cost', 'set-margin', 'set-sales', 'protect', 'restore-cell', 'set-business-sales',
  'set-business-margin', 'protect-commercial'].includes(a.kind) || isScenarioReceiptAction(a);
function overlap(a: ScenarioOperation, b: ScenarioOperation): boolean {
  const x = a.command.action, y = b.command.action;
  if (!('month' in x) || !('month' in y)) return false;
  // Shared monthly budgets, continuity and future coverage make both projected months dependent.
  if (isScenarioReceiptAction(x)||isScenarioReceiptAction(y))return true;
  if (x.month !== y.month) return false;
  // Parent writes depend on the current composition even if a leaf happened to receive no movement.
  if (y.kind === 'set-sales' && y.scope.kind !== 'type')
    return a.affected.some(p => y.scope.kind === 'general' || JSON.parse(p.id)[0] === (y.scope.kind === 'gender' ? y.scope.gender : null));
  return a.affected.some(p => b.affected.some(q => p.month === q.month && p.id === q.id
    && (p.businessId === undefined || q.businessId === undefined || p.businessId === q.businessId)));
}
function restoreOperations(next: PlanningScenario, action: ScenarioAction) {
  let restoringCost=action.kind==='restore-cost';
  const heldCommercial=structuredClone(next.commercialProtections);
  const heldReceipts=structuredClone(next.tbx?.receipts.protections??next.inventory?.receiptPlan?.protections);
  const active = next.operations.filter(o => o.active && material(o.command.action));
  if (action.kind === 'restore-all') { active.forEach(o => o.active = false); }
  else if(action.kind==='restore-cost'){
    scenarioAssert(next.months.some(m=>m.month===action.month&&m.editable),'historical','Mes de costo protegido o no disponible.');
    const targets=active.filter(o=>{
      const a=o.command.action;
      return (action.businessId===undefined?a.kind==='set-cost':a.kind==='set-business-cost'&&a.businessId===action.businessId)
        &&'scope'in a&&a.month===action.month&&scenarioCanonical(a.scope)===scenarioCanonical(action.scope);
    });
    scenarioAssert(targets.length,'operation','No hay supuestos directos de costo activos en esa celda.');
    const dependents=active.filter(o=>!targets.includes(o)&&targets.some(t=>active.indexOf(o)>active.indexOf(t)&&overlap(t,o)));
    scenarioAssert(!dependents.length||action.replayDependents===true,'restore-dependency','Restaurar el supuesto de costo requiere reproducir explícitamente sus operaciones posteriores.');
    targets.forEach(o=>o.active=false);
  }
  else if (action.kind === 'restore-month') {
    scenarioAssert(next.months.some(m => m.month === action.month && m.editable), 'month', 'Mes no editable.');
    active.filter(o => 'month' in o.command.action && o.command.action.month === action.month).forEach(o => o.active = false);
  } else {
    const target = action.kind === 'undo-last' ? active.at(-1)
      : action.kind === 'restore-operation' ? active.find(o => o.command.id === action.operationId) : undefined;
    scenarioAssert(target, 'operation', 'No existe una operación activa que restaurar.');
    const dependents = active.slice(active.indexOf(target) + 1).filter(o => overlap(target, o));
    scenarioAssert(!dependents.length || (action.kind === 'restore-operation' && action.replayDependents === true),
      'restore-dependency', 'Hay operaciones posteriores dependientes. Seleccionar explícitamente su reproducción o restaurar una celda a su original.');
    if(target.command.action.kind==='set-cost'||target.command.action.kind==='set-business-cost')restoringCost=true;
    target.active = false;
  }
  delete next.commercialProtections;
  next.months = structuredClone(next.originals.months);
  resetScenarioCommercial(next);
  resetScenarioBusinesses(next);
  if(next.tbx)next.tbx.receipts={budgets:[],targets:[],protections:[],released:[],derivations:[]};
  if(next.inventory)delete next.inventory.receiptPlan;
  updateScenarioInventory(next);updateScenarioIndicators(next);
  for (const operation of active.filter(o => o.active))
    operation.affected = materialAction(next, operation.command.action, operation.command.id);
  if(restoringCost){
    if(heldCommercial!==undefined)next.commercialProtections=heldCommercial;
    validateCommercialProtections(next);
    if(heldReceipts!==undefined){
      if(next.tbx){next.tbx.receipts.protections=heldReceipts;validateScenarioReceiptPlan(next);}
      else {scenarioAssert(next.inventory?.receiptPlan,'receipt-protection','No se eliminan asignaciones protegidas al restaurar costos.');
      next.inventory.receiptPlan.protections=heldReceipts;validateScenarioReceiptPlan(next);}
    }
  }
}
// At most one computed result per immutable checkpoint. Preview/confirm/replay reuse the
// exact same calculation; different commands, objects and revisions never share an entry.
const immutableCheckpoints=new WeakSet<object>();
const computedCommands=new WeakMap<object,{key:string;result:ScenarioResult}>();
// One preview/confirm pair per immutable Hybrid source. It cannot form a strong
// checkpoint-to-checkpoint chain, even when many operations run in one Worker task.
const hybridComputedCommands=new WeakMap<object,{parent:FrozenPlanningScenario;command:ScenarioCommand;scenario:FrozenPlanningScenario}>();
/** Atomic reducer: every rejection returns the exact previous object, with no partial writes. */
export function applyPlanningScenario(scenario: FrozenPlanningScenario, command: ScenarioCommand,recovery=false,recoveryCalculation?:object): ScenarioResult {
  // Archive verification is explicit; an already verified source edits through the normal bounded caches.
  try {
    command=structuredClone(command);
    const hybrid=canShareHybridFinancialData(scenario);
    const cacheable=hybrid||immutableCheckpoints.has(scenario)||deeplyImmutableFinancialData(scenario,recovery);
    if(cacheable)immutableCheckpoints.add(scenario);
    scenarioAssert(!recovery||cacheable&&scenario.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid',
      'recovery-model','El replay compacto requiere originales Híbridos profundamente inmutables.');
    const key=cacheable&&!recovery&&!hybrid?scenarioCanonical(command):null;
    const cached=computedCommands.get(scenario);
    if(key!==null&&cached?.key===key)return cached.result;
    const hybridCached=hybrid&&!recovery?hybridComputedCommands.get(scenario.inventory!.source):undefined;
    if(hybridCached?.parent===scenario&&financialGraphEqual(hybridCached.command,command))
      return Object.freeze({ok:true,scenario:hybridCached.scenario});
    scenarioAssert(command.scenarioKey === scenario.identity.key, 'context', 'La operación pertenece a otro conjunto de originales, contexto o revisión.');
    scenarioAssert(typeof command.id === 'string' && !!command.id.trim(), 'operation-id', 'Identificador de operación requerido.');
    const existing = scenario.operations.find(o => o.command.id === command.id);
    if (existing) {
      scenarioAssert(scenarioCanonical(existing.command) === scenarioCanonical(command), 'duplicate-operation', 'Identificador de operación reutilizado con otro contenido.');
      return { ok: true, scenario }; // Idempotence precedes version checking for an identical retry.
    }
    scenarioAssert(Number.isSafeInteger(command.expectedVersion) && command.expectedVersion === scenario.version, 'version', 'Versión efectiva incompatible; no se publica una edición obsoleta.');
    scenarioAssert(Number.isSafeInteger(scenario.version + 1), 'version', 'Versión fuera de rango.');
    // A registered direct-source packet is deeply immutable. Commands clone only their
    // working state; originals remain shared and cannot be edited by a reducer.
    const held=scenario.tbx&&cacheable?{originals:scenario.originals,commerce:scenario.commerce!.originals,packet:scenario.tbx.packet,baseline:scenario.tbx.baseline,funding:scenario.tbx.funding}:null;
    const next = (recovery||hybrid?hybridRecoveryWorkingCopy(scenario,command.action):held?structuredClone({...scenario,originals:null,commerce:{...scenario.commerce,originals:null},
      tbx:{...scenario.tbx,packet:null,baseline:null,funding:null,views:[]}}):structuredClone(scenario)) as PlanningScenario;
    if(held){next.originals=held.originals as PlanningScenario['originals'];next.commerce!.originals=held.commerce as NonNullable<PlanningScenario['commerce']>['originals'];
      next.tbx!.packet=held.packet as NonNullable<PlanningScenario['tbx']>['packet'];
      next.tbx!.baseline=held.baseline as NonNullable<PlanningScenario['tbx']>['baseline'];next.tbx!.funding=held.funding as NonNullable<PlanningScenario['tbx']>['funding'];}

    if(recoveryCalculation){
      scenarioAssert(recovery&&hybrid&&canDeferRecoveryIndicatorAction(command.action),
        'recovery-indicators','La operación requiere indicadores intermedios y no admite cálculo diferido.');
      bindRecoveryIndicatorCalculation(next,recoveryCalculation);
    }
    const active = material(command.action);
    let affected: ScenarioAffected[] = [];
    if (active) affected = materialAction(next, command.action, command.id);
    else {
      scenarioAssert(['restore-cost', 'restore-operation', 'undo-last', 'restore-month', 'restore-all'].includes(command.action.kind), 'action', 'Operación no reconocida.');
      restoreOperations(next, command.action);
    }
    next.operations.push({ command: hybrid?{...copyHybridFinancialData(command),scenarioKey:scenario.identity.key}:structuredClone(command), active, affected });
    next.version++;
    const salesDirty = next.months.filter(m => m.groups.some(g => g.delta !== null && scenarioUnits(g.delta) !== 0n)).map(m => m.month);
    const businessDirty = next.businessDistribution?.scopes.flatMap(scope => scope.lines.flatMap(line => line.months.filter(point => {
      const old = next.businessDistribution!.originals.scopes.find(p => p.id === scope.id)!.lines.find(p => p.id === line.id)!.months.find(p => p.month === point.month)!.value;
      return point.value.sales !== old.sales || point.value.cost !== old.cost;
    }).map(point => point.month))) ?? [];
    const dirtyMonths = [...new Set([...salesDirty, ...(next.commerce?.dirtyMonths ?? []), ...businessDirty, ...(next.inventory?.receiptPlan?.budgets.map(p=>p.month)??[]),
      ...(next.inventory?.receiptPlan?.targets.map(p=>p.month)??[]),...(next.tbx?.receipts.budgets.map(p=>p.month)??[]),...(next.tbx?.receipts.targets.map(p=>p.month)??[])])].sort((a, b) => a - b);
    next.derived = { state: dirtyMonths.length ? 'pending-recalculation' : 'original-only', dirtyMonths,
      costs: null, margins: null, inventory: null, businesses: null,
      reason: dirtyMonths.length ? 'Ventas efectivas sólo en modo sombra. Costos, márgenes, Negocios y trayectoria financiera pendientes de recálculo compatible; no combinar con resultados originales como un escenario completo.'
        : 'Sin diferencias comerciales efectivas. Los resultados financieros originales permanecen en sus contratos existentes.' };
    if(next.tbx){updateTbxScenarioFinancial(next);
      if(isScenarioReceiptAction(command.action))scenarioAssert(next.tbx.funding.publishable,'receipt-budget-conflict',next.tbx.funding.reason);
    }
    updateScenarioInventory(next);
    updateScenarioIndicators(next);
    if(!next.tbx&&isScenarioReceiptAction(command.action))validateReceiptDayObjective(next,command.action as ScenarioReceiptAction);
    const compact=recoveryCalculation?next:compactHybridScenarioTexts(next);
    const result:ScenarioResult=Object.freeze({ok:true,scenario:freezeScenario(hybrid?shareHybridFinancialBranches(scenario,compact):compact)});
    if(hybrid&&!recovery)hybridComputedCommands.set(scenario.inventory!.source,{parent:scenario,command:result.scenario.operations.at(-1)!.command,scenario:result.scenario});
    else if(key!==null)computedCommands.set(scenario,{key,result});
    return result;
  } catch (error) {
    return { ok: false, scenario, code: error instanceof Error && 'code' in error ? String(error.code) : 'invalid-operation', reason: error instanceof Error ? error.message : 'Operación inválida.' };
  }
}
