import { reconcileBusinessAmount } from './intermediate-business-reconciliation';
import { editBusinessDetail, businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { inventoryUnits, inventoryMoney, inventoryApportion, quantizeInventorySource } from './inventory-distribution-money';
import { distributeScenarioSales } from './planning-scenario-distribution';
import { setScenarioSalesLeaf } from './planning-scenario-sales';
import { reconcileScenarioBusinesses } from './planning-scenario-business';
import { scenarioBusinessLine, commercialScopeId, cellHasProtection } from './planning-scenario-commercial-constraints';
import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { PlanningScenario, ScenarioAction, ScenarioScope, ScenarioSalesPoint, ScenarioPolicy } from './planning-scenario-model';
import type { ScenarioBusinessLine, ScenarioBusinessValue } from './planning-scenario-business-model';
import type { ScenarioCommercialPoint } from './planning-scenario-commercial-model';
import type { ScenarioAffected, ScenarioMarginPolicy } from './planning-scenario-commercial-operations-model';

interface Cell {
  group: ScenarioCommercialPoint;
  line: ScenarioBusinessLine;
  original: ScenarioBusinessValue;
  value: ScenarioBusinessValue;
}
const units = (n: number) => inventoryUnits(quantizeInventorySource(n, 9).value, 9);
const number = (n: bigint) => Number(inventoryMoney(n, 9));
const within = (scope: ScenarioScope, group: ScenarioCommercialPoint) => scope.kind === 'general'
  || group.gender === scope.gender && (scope.kind !== 'type' || group.type === scope.type);
function finite(value: number | null): value is number { return value !== null && Number.isFinite(value); }
function amount(value: string, margin = false) {
  scenarioAssert(typeof value === 'string' && value.length <= 80 && /^\d+(?:\.\d+)?$/.test(value)
    && Number.isFinite(Number(value)) && Number(value) <= (margin ? 100 : Number.MAX_SAFE_INTEGER),
    margin ? 'manual-margin-policy' : 'amount', margin ? 'Margen manual entre 0 y 100 requerido.' : 'Importe finito no negativo requerido.');
  return Number(value);
}
function parent(s: PlanningScenario, scope: ScenarioScope, month: number) {
  const m = s.commerce?.months.find(m => m.month === month);
  const p = scope.kind === 'general' ? m?.general : scope.kind === 'gender' ? m?.genders.find(p => p.gender === scope.gender)
    : m?.groups.find(p => p.gender === scope.gender && p.type === scope.type);
  scenarioAssert(p && finite(p.sales) && finite(p.cost), 'commercial-input-pending', 'Original comercial compatible pendiente.');
  return p;
}
function cells(s: PlanningScenario, scope: ScenarioScope, month: number, businessId?: string) {
  const state = s.businessDistribution;
  scenarioAssert(state && s.commerce, 'business-source-required', 'Preparar los originales comerciales y por Negocio.');
  const selected = businessId === undefined ? undefined : scenarioBusinessLine(s, scope, businessId).projectionBusiness;
  return s.commerce.months.find(m => m.month === month)!.groups.filter(g => within(scope, g)).flatMap(group => {
    const scope = state.scopes.find(p => p.id === group.id), original = state.originals.scopes.find(p => p.id === group.id);
    return (scope?.lines ?? []).filter(l => l.mapped && !l.warning
      && (selected === undefined || l.projectionBusiness === selected)).map(line => ({
      group, line, value: line.months.find(p => p.month === month)!.value,
      original: original!.lines.find(l => l.id === line.id)!.months.find(p => p.month === month)!.value,
    }));
  });
}
function compatible(cell: Cell) {
  return finite(cell.value.sales) && finite(cell.value.cost) && cell.value.sales >= 0 && cell.value.cost >= 0
    && finite(cell.group.sales) && finite(cell.group.cost)
    && scenarioCanonical(cell.value.includedSalesGT) === scenarioCanonical(cell.value.includedCostGT)
    && cell.group.salesIds.includes(cell.group.id) && cell.group.costIds.includes(cell.group.id);
}
function refresh(cell: Cell, operationId: string) {
  const v = cell.value;
  v.margin = businessPlanTotals([{ name: cell.line.originalName, sales: v.sales, cost: v.cost, margin: null }]).margin;
  v.marginAmount = finite(v.sales) && finite(v.cost) ? v.sales - v.cost : null;
  v.source = 'effective'; v.operationId = operationId;
  v.provenance = 'Operación comercial sombra ' + operationId + '; identificador original ' + cell.line.id
    + '; no observación Toolbox. ' + cell.original.provenance;
  v.reason = v.margin === null ? 'Margen no calculable con venta cero; base comercial conservada.' : cell.original.reason;
}
function sale(cell: Cell, target: number, id: string) {
  scenarioAssert(compatible(cell) && Number.isFinite(target) && target >= 0, 'business-input-pending',
    'Cruce firmado, ambiguo o sin venta/costo compatibles.');
  const basis = cell.value.marginBasis ?? cell.value.margin;
  scenarioAssert(basis !== null || target === 0 && cell.value.cost === 0, 'margin-basis-pending',
    'Sin margen compatible para cambiar ventas; no se inventa una base al salir de cero.');
  const row = target === 0 && basis === null ? { cost: 0 } : editBusinessDetail([{
    name: cell.line.id, sales: cell.value.sales, cost: cell.value.cost, margin: basis,
  }], cell.line.id, 'sales', String(target))[0];
  scenarioAssert(finite(row.cost) && row.cost >= 0, 'commercial-cost', 'El helper comercial no devuelve costo no negativo.');
  delete cell.value.costOperationId;
  cell.value.sales = target; cell.value.cost = row.cost; cell.value.marginBasis = basis;
  cell.value.salesOperationId = id; refresh(cell, id);
}
function frozen(s: PlanningScenario, cell: Cell, month: number, field: 'sales' | 'cost', protectMargins = false) {
  const legacy = s.months.find(m => m.month === month)!.groups.find(g => g.id === cell.group.id)!;
  return field === 'sales' && legacy.protected || cellHasProtection(s, month, cell.group.gender!, cell.group.type!,
    cell.line.projectionBusiness, field === 'sales' ? ['sales', 'cost'] : ['cost', 'margin'])
    || field === 'cost' && protectMargins && (cell.value.marginOperationId !== undefined || cell.group.manualMargin);
}
function allocatedSales(s: PlanningScenario, selected: Cell[], delta: bigint, policy: ScenarioPolicy, month: number, id: string) {
  const available = selected.filter(compatible);
  scenarioAssert(available.length > 0, 'no-groups', 'No hay cruces compatibles; los pendientes no son ceros.');
  const m = s.months.find(m => m.month === month)!;
  const rows: ScenarioSalesPoint[] = available.map(c => ({
    ...m.groups.find(g => g.id === c.group.id)!,
    id: JSON.stringify([c.group.id, c.line.id]), protected: frozen(s, c, month, 'sales'),
    originalLedger: finite(c.original.sales) ? quantizeInventorySource(c.original.sales, 9).value : null,
    effectiveLedger: quantizeInventorySource(c.value.sales!, 9).value,
  }));
  // Reuse the existing target/residual operator, including its three explicit policies.
  const assigned = distributeScenarioSales(rows, delta, policy);
  for (const a of assigned) {
    const index = rows.findIndex(r => r.id === a.id), c = available[index];
    const change = inventoryUnits(a.value, 9) - inventoryUnits(rows[index].effectiveLedger!, 9);
    if (change !== 0n) sale(c, a.value === '0' ? 0 : c.value.sales! + number(change), id);
  }
}
function costChange(s: PlanningScenario, selected: Cell[], delta: bigint, month: number, id: string, policy: ScenarioMarginPolicy, directCost = false, zeroTarget = false) {
  scenarioAssert(['sales-weighted-cost-change', 'protect-specific-margins'].includes(policy),
    'aggregate-margin-policy', 'Seleccionar explícitamente la política monetaria de margen.');
  const available = selected.filter(compatible);
  const free = available.filter(c => (c.value.sales! > 0 || directCost && zeroTarget) && !frozen(s, c, month, 'cost', policy === 'protect-specific-margins'));
  scenarioAssert(free.length > 0 || delta === 0n, 'no-free-groups', 'No hay ventas compatibles libres para distribuir el costo.');
  if (directCost && zeroTarget) {
    // Zero is the unique nonnegative solution for all free costs, not a uniform or saturated allocation.
    // Fixed cells/unassigned balances are preserved; the existing target check rejects an impossible zero.
    for (const cell of free) {
      cell.value.cost = 0;cell.value.marginBasis = businessPlanTotals([{name:cell.line.id,sales:cell.value.sales,cost:0,margin:null}]).margin;
      cell.value.costOperationId = id;delete cell.value.marginOperationId;refresh(cell,id);
    }
    return;
  }
  if (!delta) {
    if(directCost)for(const cell of free){cell.value.marginBasis=businessPlanTotals([{name:cell.line.id,sales:cell.value.sales,cost:cell.value.cost,margin:null}]).margin;
      cell.value.costOperationId=id;delete cell.value.marginOperationId;refresh(cell,id);}
    return;
  }
  // First preserve the exact GT book movement, then attribute within each GT. One existing apportioner.
  const ids = [...new Set(free.map(c => c.group.id))].sort();
  const weights = ids.map(id => ({ id, cost: free.filter(c => c.group.id === id).reduce((n, c) => n + units(c.value.sales!), 0n) }));
  scenarioAssert(weights.reduce((n, p) => n + p.cost, 0n) > 0n, 'zero-denominator', 'Base comercial libre cero.');
  const changes = inventoryApportion(delta, weights);
  const proposals: Array<{ cell: Cell; cost: number }> = [];
  ids.forEach((groupId, index) => {
    const rows = free.filter(c => c.group.id === groupId);
    const parts = inventoryApportion(changes[index], rows.map(c => ({ id: c.line.id, cost: units(c.value.sales!) })));
    rows.forEach((c, i) => {
      const cost = c.value.cost! + number(parts[i]);
      scenarioAssert(Number.isFinite(cost) && cost >= 0, 'negative-cost', 'El objetivo exigiría costos negativos; no se satura ni compensa.');
      // Backed existing losses are retained, but an aggregate policy cannot invent or deepen a loss.
      scenarioAssert(directCost || cost <= c.value.sales! || c.value.cost! > c.value.sales! && cost <= c.value.cost!,
        'signed-margin-policy', 'El reparto introduciría o agravaría una pérdida sin política aprobada.');
      proposals.push({ cell: c, cost });
    });
  });
  for (const { cell, cost } of proposals) { cell.value.cost = cost; cell.value.marginBasis = businessPlanTotals([{
    name: cell.line.id, sales: cell.value.sales, cost, margin: null,
  }]).margin;
    if(directCost){cell.value.costOperationId=id;delete cell.value.marginOperationId;}else delete cell.value.costOperationId;
    refresh(cell, id); }
}
function sync(s: PlanningScenario, month: number, operationId: string, touched: Cell[], action: ScenarioAction) {
  const costOnly=action.kind==='set-cost'||action.kind==='set-business-cost';
  const m = s.months.find(m => m.month === month)!, c = s.commerce!.months.find(m => m.month === month)!;
  const original = s.commerce!.originals.months.find(m => m.month === month)!;
  const groupIds = [...new Set(touched.map(p => p.group.id))], changed: ScenarioCommercialPoint[] = [];
  for (const id of groupIds) {
    const p = c.groups.find(p => p.id === id)!, b = original.groups.find(p => p.id === id)!;
    const scope = s.businessDistribution!.scopes.find(p => p.id === id)!;
    const base = s.businessDistribution!.originals.scopes.find(p => p.id === id)!;
    const delta = (field: 'sales' | 'cost') => scope.lines.reduce((n, l) => {
      const value = l.months.find(p => p.month === month)!.value[field];
      const before = base.lines.find(q => q.id === l.id)!.months.find(p => p.month === month)!.value[field];
      if (value === before) return n;
      scenarioAssert(finite(value) && finite(before), 'business-delta-pending', 'No se consolida un delta sobre un original pendiente.');
      return n + value - before;
    }, 0);
    scenarioAssert(finite(b.sales) && finite(b.cost), 'commercial-input-pending', 'GT comercial original pendiente.');
    const sales = b.sales + delta('sales'), cost = b.cost + delta('cost');
    const salesBoundary = quantizeInventorySource(sales, 9), costBoundary = quantizeInventorySource(cost, 9);
    scenarioAssert(inventoryUnits(salesBoundary.value, 9) >= 0n && inventoryUnits(costBoundary.value, 9) >= 0n,
      'effective-amount', 'Composición comercial efectiva negativa.');
    if(costOnly)scenarioAssert(salesBoundary.value===p.salesLedger,'cost-sales-invariant','Editar costo no puede cambiar la venta efectiva.');
    else setScenarioSalesLeaf(m, m.groups.find(g => g.id === id)!, salesBoundary.value, operationId,
      action.kind === 'restore-cell' ? 'restored' : action.kind === 'set-sales' && action.scope.kind !== 'type' ? 'distributed' : 'direct');
    if (action.kind === 'restore-cell') Object.assign(p, structuredClone(b));
    else {
      if(!costOnly)p.salesLedger = salesBoundary.value; p.costLedger = costBoundary.value;
      if(!costOnly)p.sales = salesBoundary.value === b.salesLedger ? b.sales : salesBoundary.value === '0' ? 0 : sales;
      p.cost = costBoundary.value === b.costLedger ? b.cost : costBoundary.value === '0' ? 0 : cost;
      p.costBoundary = costBoundary; p.operationId = operationId;
      p.marginPercent = businessPlanTotals([{ name: id, sales: p.sales, cost: p.cost, margin: null }]).margin;
      p.marginAmount = p.sales! - p.cost!; p.marginBasis = p.marginPercent;
      if (action.kind === 'set-margin' && action.scope.kind === 'type') p.manualMargin = true;
      if (action.kind === 'set-cost' || action.kind === 'set-business-cost') p.manualMargin = false;
      p.provenance = 'Consolidación comercial de cruces efectivos · ' + operationId + '. ' + b.provenance;
      p.reason = p.sales === 0 ? 'Margen no calculable con venta cero; no se inventa porcentaje.' : b.reason;
    }
    s.businessDistribution!.gt.find(g => g.id === id && g.month === month)!.salesLedger = p.salesLedger;
    s.businessDistribution!.gt.find(g => g.id === id && g.month === month)!.costLedger = p.costLedger;
    changed.push(p);
  }
  for (const p of [...c.genders, c.general]) {
    const relevant = c.groups.filter(g => p.id === 'general' || g.gender === p.gender);
    if (!changed.some(g => p.id === 'general' || g.gender === p.gender)) continue;
    const b = p.id === 'general' ? original.general : original.genders.find(g => g.id === p.id)!;
    scenarioAssert(b.sales !== null && b.cost !== null && b.salesLedger !== null && b.costLedger !== null
      && changed.filter(g => p.id === 'general' || g.gender === p.gender).every(g => p.salesIds.includes(g.id) && p.costIds.includes(g.id)),
      'parent-commercial-universe', 'El universo superior no respalda los deltas de los cruces.');
    const net = (field: 'sales' | 'cost') => relevant.reduce((n, g) => {
      const old = original.groups.find(o => o.id === g.id)!;
      return g[field] === old[field] ? n : n + g[field]! - old[field]!;
    }, 0);
    const netBook = (key: 'salesLedger' | 'costLedger') => relevant.reduce((n, g) => {
      const old = original.groups.find(o => o.id === g.id)!;
      return g[key] === old[key] ? n : n + inventoryUnits(g[key]!, 9) - inventoryUnits(old[key]!, 9);
    }, 0n);
    const ds = net('sales'), dc = net('cost');
    if(!costOnly)p.sales = ds === 0 ? b.sales : b.sales + ds; p.cost = dc === 0 ? b.cost : b.cost + dc;
    if(!costOnly)p.salesLedger = inventoryMoney(inventoryUnits(b.salesLedger, 9) + netBook('salesLedger'), 9);
    p.costLedger = inventoryMoney(inventoryUnits(b.costLedger, 9) + netBook('costLedger'), 9);
    scenarioAssert(inventoryUnits(p.costLedger, 9) >= 0n, 'parent-cost-negative', 'Costo superior efectivo negativo.');
    p.marginPercent = businessPlanTotals([{ name: p.id, sales: p.sales, cost: p.cost, margin: null }]).margin;
    p.marginBasis = p.marginPercent; p.marginAmount = p.sales === null ? null : p.sales - p.cost; p.operationId = operationId;
    p.provenance = 'Consolidación de deltas GT/Negocio · ' + operationId + '. ' + b.provenance;
  }
  s.commerce!.dirtyMonths = s.commerce!.months.filter((m, i) => m.groups.some((g, j) => {
    const old = s.commerce!.originals.months[i].groups[j];
    return g.salesLedger !== old.salesLedger || g.costLedger !== old.costLedger || g.marginBasis !== old.marginBasis;
  })).map(m => m.month);
  s.businessDistribution!.lastUpdatedGT = groupIds;
  reconcileScenarioBusinesses(s, month, changed, operationId, true);
}
/** First-class operations within the existing transaction. Not an independent scenario or financial engine. */
export function applyScenarioBusinessOperation(s: PlanningScenario, action: ScenarioAction, operationId: string): ScenarioAffected[] {
  scenarioAssert('month' in action && s.months.find(m => m.month === action.month)?.editable,
    'historical', 'Sólo noviembre/diciembre editables; octubre e históricos están protegidos.');
  const month = action.month;
  scenarioAssert(action.kind === 'set-cost' || action.kind === 'set-business-cost' || action.kind === 'set-business-sales' || action.kind === 'set-business-margin'
    || action.kind === 'set-sales' || action.kind === 'set-margin' || action.kind === 'restore-cell',
    'action', 'Operación matricial no reconocida.');
  const scope: ScenarioScope = action.kind === 'restore-cell' ? { kind: 'type', gender: action.gender, type: action.type } : action.scope;
  scenarioAssert(scope && ['type', 'gender', 'general'].includes(scope.kind), 'scope', 'Alcance comercial no reconocido.');
  const p = parent(s, scope, month);
  const businessId = action.kind === 'set-business-cost' || action.kind === 'set-business-sales' || action.kind === 'set-business-margin' ? action.businessId : undefined;
  const businessBefore = businessId === undefined ? null : structuredClone(scenarioBusinessLine(s, scope, businessId).months.find(p => p.month === month)!.value);
  const selected = cells(s, scope, month, businessId);
  scenarioAssert(selected.length > 0, 'no-groups', 'No existen cruces originales compatibles en el alcance.');
  if (action.kind === 'restore-cell') {
    for (const cell of selected) {
      cell.line.months.find(p => p.month === month)!.value = structuredClone(cell.original);
      cell.value = cell.line.months.find(p => p.month === month)!.value;
    }
    s.months.find(m => m.month === month)!.groups.find(g => g.id === commercialScopeId(scope))!.protected = false;
  } else if(action.kind==='set-cost'||action.kind==='set-business-cost') {
    const target=amount(action.value);
    const current=businessId===undefined?{sales:p.sales,cost:p.cost}:scenarioBusinessLine(s,scope,businessId).months.find(p=>p.month===month)!.value;
    scenarioAssert(finite(current.cost),'commercial-input-pending','Costo original compatible pendiente; no se sustituye por cero.');
    if(action.kind==='set-business-cost'&&scope.kind==='type'){
      scenarioAssert(selected.length===1&&compatible(selected[0]),'business-input-pending','Cruce de costo no compatible.');
      const cell=selected[0];
      scenarioAssert(!frozen(s,cell,month,'cost')||target===cell.value.cost,'commercial-protection-conflict','Desproteger costo o margen antes de modificar el cruce.');
      const result=editBusinessDetail([{name:cell.line.id,sales:cell.value.sales,cost:cell.value.cost,margin:cell.value.margin}],cell.line.id,'cost',action.value)[0];
      cell.value.cost=result.cost;cell.value.marginBasis=result.margin;cell.value.costOperationId=operationId;
      delete cell.value.marginOperationId;refresh(cell,operationId);
    }else{
      scenarioAssert(action.costPolicy,'cost-policy','Seleccionar explícitamente la política monetaria de costo agregado.');
      const delta=businessId===undefined?inventoryUnits(action.value,9)-inventoryUnits(p.costLedger!,9):units(target-current.cost);
      costChange(s,selected,delta,month,operationId,action.costPolicy,true,target===0);
    }
  } else if (action.kind === 'set-business-sales') {
    const target = amount(action.value);
    if (scope.kind === 'type') {
      scenarioAssert(selected.length === 1, 'business-identity', 'Cruce original no unívoco.');
      sale(selected[0], target, operationId);
    } else {
      scenarioAssert(action.policy, 'policy', 'Seleccionar explícitamente una política de venta por Negocio.');
      const current = scenarioBusinessLine(s, scope, action.businessId).months.find(p => p.month === month)!.value;
      scenarioAssert(finite(current.sales), 'business-input-pending', 'Venta original por Negocio pendiente.');
      allocatedSales(s, selected, units(target - current.sales), action.policy, month, operationId);
    }
  } else if (action.kind === 'set-business-margin' || action.kind === 'set-margin') {
    const target = amount(action.value, true);
    if (action.kind === 'set-business-margin' && scope.kind === 'type') {
      scenarioAssert(selected.length === 1 && compatible(selected[0]), 'business-input-pending', 'Cruce de margen no compatible.');
      const cell = selected[0], row = editBusinessDetail([{ name: cell.line.id, sales: cell.value.sales, cost: cell.value.cost,
        margin: cell.value.margin }], cell.line.id, 'margin', action.value)[0];
      scenarioAssert(finite(row.cost) && row.cost >= 0, 'commercial-cost', 'Costo comercial no calculable.');
      delete cell.value.costOperationId;
      cell.value.cost = row.cost; cell.value.marginBasis = target; cell.value.marginOperationId = operationId; refresh(cell, operationId);
    } else {
      scenarioAssert(action.marginPolicy, 'aggregate-margin-policy', 'Seleccionar explícitamente la política monetaria de margen.');
      const current = businessId === undefined ? { sales: p.sales, cost: p.cost, margin: p.marginPercent }
        : scenarioBusinessLine(s, scope, businessId).months.find(p => p.month === month)!.value;
      scenarioAssert(finite(current.sales) && current.sales > 0 && finite(current.cost), 'zero-denominator', 'Margen agregado no calculable con venta cero o componentes pendientes.');
      const targetCost = editBusinessDetail([{ name: commercialScopeId(scope), sales: current.sales, cost: current.cost,
        margin: current.margin }], commercialScopeId(scope), 'margin', action.value)[0].cost;
      scenarioAssert(finite(targetCost), 'commercial-cost', 'Costo objetivo no calculable.');
      const delta = businessId === undefined
        ? inventoryUnits(quantizeInventorySource(targetCost, 9).value, 9) - inventoryUnits(p.costLedger!, 9)
        : units(targetCost - current.cost);
      costChange(s, selected, delta, month, operationId, action.marginPolicy);
    }
  } else {
    const target = inventoryUnits(action.value, 9), m = s.months.find(m => m.month === month)!;
    const point = scope.kind === 'general' ? m.general : scope.kind === 'gender' ? m.genders.find(g => g.gender === scope.gender)!
      : m.groups.find(g => g.id === commercialScopeId(scope))!;
    scenarioAssert(target >= 0n && Number(action.value) <= Number.MAX_SAFE_INTEGER && action.policy,
      'policy', 'La venta posterior a una edición matricial requiere una política explícita.');
    const rows = m.groups.filter(g => scope.kind === 'general' || g.gender === scope.gender && (scope.kind !== 'type' || g.type === scope.type));
    const allocations = distributeScenarioSales(rows.map(g => {
      const usable = selected.filter(c => c.group.id === g.id).filter(compatible);
      return { ...g, effectiveLedger: usable.length ? g.effectiveLedger : null,
        protected: g.protected || usable.length > 0 && usable.every(c => frozen(s, c, month, 'sales')) };
    }), target - inventoryUnits(point.effectiveLedger!, 9), action.policy);
    for (const a of allocations) {
      const group = m.groups.find(g => g.id === a.id)!;
      const delta = inventoryUnits(a.value, 9) - inventoryUnits(group.effectiveLedger!, 9);
      allocatedSales(s, selected.filter(c => c.group.id === a.id), delta, action.policy, month, operationId);
    }
  }
  sync(s, month, operationId, selected.filter(c => c.value.operationId === operationId || action.kind === 'restore-cell'), action);
  const state = s.businessDistribution!;
  state.manualMonths = [...new Set([...(state.manualMonths ?? []), month])].sort((a, b) => a - b);
  if (action.kind === 'set-sales') {
    const point = s.months.find(m => m.month === month)!;
    const effective = scope.kind === 'general' ? point.general : scope.kind === 'gender' ? point.genders.find(g => g.gender === scope.gender)!
      : point.groups.find(g => g.id === commercialScopeId(scope))!;
    scenarioAssert(effective.effectiveLedger === inventoryMoney(inventoryUnits(action.value, 9), 9), 'reconciliation',
      'El objetivo de fila no concilia con los saldos y cruces protegidos; no se compensa artificialmente.');
  }
  if(action.kind==='set-cost'){
    scenarioAssert(parent(s,scope,month).costLedger===inventoryMoney(inventoryUnits(action.value,9),9),'reconciliation',
      'El costo objetivo no concilia con los saldos pendientes o protegidos; no se compensa artificialmente.');
  }
  if (action.kind === 'set-margin' && action.marginPolicy) {
    const current = parent(s, scope, month);
    const targetCost = units(current.sales! * (1 - Number(action.value) / 100));
    scenarioAssert(inventoryUnits(current.costLedger!, 9) === targetCost, 'reconciliation', 'El objetivo monetario agregado no concilia en el libro GT.');
  }
  if (businessBefore && (action.kind === 'set-business-cost' || action.kind === 'set-business-sales' || action.kind === 'set-business-margin')) {
    const current = scenarioBusinessLine(s, scope, action.businessId).months.find(p => p.month === month)!.value;
    const field = action.kind === 'set-business-sales' ? 'sales' : 'cost';
    const expected = action.kind === 'set-business-sales' || action.kind === 'set-business-cost' ? Number(action.value)
      : editBusinessDetail([{ name: action.businessId, sales: businessBefore.sales, cost: businessBefore.cost,
        margin: businessBefore.margin }], action.businessId, 'margin', action.value)[0].cost;
    scenarioAssert(expected !== null && current[field] !== null && businessBefore[field] !== null,
      'business-target-pending', 'No se puede verificar el objetivo comercial solicitado.');
    const delta = expected - businessBefore[field]!;
    const envelope = scope.kind === 'type' ? 0 : Math.abs(Number(quantizeInventorySource(delta, 9).value) - delta);
    scenarioAssert(reconcileBusinessAmount(expected, current[field]!, selected.length, envelope).state === 'reconciled',
      'reconciliation', 'El objetivo por Negocio no concilia; se conserva el escenario anterior.');
  }
  return selected.map(c => ({ month, id: c.group.id, businessId: c.line.projectionBusiness }));
}
