import { editBusinessDetail, businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { inventoryUnits, inventoryMoney, inventoryApportion, quantizeInventorySource } from './inventory-distribution-money';
import { readScenarioCommercialPoint } from './planning-scenario-commercial-periods';
import { freezeScenario } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';

/** Explicit analytical alternatives only. No scenario, operation log or publication is modified. */
export function simulateScenarioAggregateMargin(s: FrozenPlanningScenario, scope: ScenarioScope, month: number, targetMargin: number,
  policy: 'scale-margins' | 'sales-weighted-cost-change' | 'protect-specific-margins') {
  const pending = (reason: string) => ({ state: 'pending' as const, reason, policy, rows: [], financialComplete: false as const });
  const parent = readScenarioCommercialPoint(s, scope, month), m = s.commerce?.months.find(m => m.month === month);
  if (scope.kind === 'type' || !parent || !m || parent.sales === null || parent.sales <= 0 || parent.costLedger === null
    || !Number.isFinite(targetMargin) || targetMargin < 0 || targetMargin > 100
    || !['scale-margins', 'sales-weighted-cost-change', 'protect-specific-margins'].includes(policy))
    return pending('Objetivo, alcance o importes no compatibles para una simulación agregada.');
  const selected = m.groups.filter(p => scope.kind === 'general' || p.gender === scope.gender);
  const known = selected.filter(p => p.salesLedger !== null && p.costLedger !== null && p.marginBasis !== null);
  const missing = selected.filter(p => !known.includes(p));
  if (!known.length || known.some(p => p.sales! < 0 || p.cost! < 0)) return pending('Sin composición comercial no negativa respaldada.');
  const units = (v: string) => inventoryUnits(v, 9);
  const targetCost = editBusinessDetail([{ name: parent.id, sales: parent.sales, cost: parent.cost, margin: parent.marginPercent }],
    parent.id, 'margin', String(targetMargin))[0].cost;
  if (targetCost === null) return pending('El helper comercial no puede evaluar el margen solicitado.');
  const targetLedger = quantizeInventorySource(targetCost, 9).value;
  const fixedCost = units(parent.costLedger) - known.reduce((n, p) => n + units(p.costLedger!), 0n);
  const fixedSales = units(parent.salesLedger!) - known.reduce((n, p) => n + units(p.salesLedger!), 0n);
  if (fixedCost < 0n || fixedSales < 0n) return pending('Los universos dejan un saldo firmado; no se fuerza una conciliación.');
  let costs: bigint[];
  if (policy === 'scale-margins') {
    const originalProfit = known.reduce((n, p) => n + p.sales! * p.marginBasis! / 100, 0);
    const wantedProfit = parent.sales - Number(targetLedger) - Number(inventoryMoney(fixedSales - fixedCost, 9));
    if (originalProfit === 0) return pending('Base de escalado de margen cero; no se presume un reparto uniforme.');
    const factor = wantedProfit / originalProfit;
    const rows = known.map(p => ({ p, margin: p.marginBasis! * factor }));
    if (rows.some(r => !Number.isFinite(r.margin) || r.margin < 0 || r.margin > 100)) return pending('El escalado excede los límites del helper original.');
    costs = rows.map(({ p, margin }) => {
      const row = editBusinessDetail([{ name: p.id, sales: p.sales, cost: p.cost, margin }], p.id, 'sales', String(p.sales))[0];
      return units(quantizeInventorySource(row.cost!, 9).value);
    });
  } else {
    const delta = units(targetLedger) - units(parent.costLedger);
    const free = known.filter(p => policy !== 'protect-specific-margins' || !p.manualMargin);
    const weights = free.map(p => ({ id: p.id, cost: units(p.salesLedger!) }));
    if (!free.length || weights.reduce((n, p) => n + p.cost, 0n) <= 0n)
      return pending('No hay ventas compatibles libres para distribuir el cambio de costo.');
    const changes = inventoryApportion(delta, weights);
    costs = known.map(p => { const index = free.findIndex(f => f.id === p.id); return units(p.costLedger!) + (index < 0 ? 0n : changes[index]); });
    if (costs.some(c => c < 0n)) return pending('El objetivo exigiría costos negativos; la simulación se rechaza.');
  }
  const totalCost = costs.reduce((n, p) => n + p, fixedCost);
  const rows = known.map((p, i) => ({ id: p.id, sales: p.sales, cost: Number(inventoryMoney(costs[i], 9)),
    margin: businessPlanTotals([{ name: p.id, sales: p.sales, cost: Number(inventoryMoney(costs[i], 9)), margin: null }]).margin,
    protected: p.manualMargin }));
  return freezeScenario({ state: 'simulated' as const, policy, rows, targetMargin, targetCost: targetLedger,
    effectiveCost: inventoryMoney(totalCost, 9), difference: inventoryMoney(totalCost - units(targetLedger), 9),
    effectiveMargin: businessPlanTotals([{ name: parent.id, sales: parent.sales, cost: Number(inventoryMoney(totalCost, 9)), margin: null }]).margin,
    fixedSales: inventoryMoney(fixedSales, 9), fixedCost: inventoryMoney(fixedCost, 9), pendingIds: missing.map(p => p.id),
    partial: parent.partial || missing.length > 0, financialComplete: false as const });
}
