import { inventoryApportion } from './inventory-distribution-money';
import { scenarioAssert } from './planning-scenario-model';
import { scenarioMoney, scenarioUnits } from './planning-scenario-source';
import type { ScenarioPolicy, ScenarioSalesPoint } from './planning-scenario-model';

/** One commercial operator for both parent levels; it never modifies its input or financial costs. */
export function distributeScenarioSales(rows: readonly ScenarioSalesPoint[], delta: bigint, policy: ScenarioPolicy): Array<{ id: string; value: string }> {
  scenarioAssert(['original-shares', 'effective-shares', 'protect-specific'].includes(policy), 'policy', 'Seleccionar explícitamente una política de distribución.');
  const available = rows.filter(p => p.effectiveLedger !== null);
  scenarioAssert(available.length > 0, 'no-groups', 'No hay grupos comerciales compatibles; los pendientes no son ceros.');
  scenarioAssert(available.every(p => scenarioUnits(p.effectiveLedger!) >= 0n && p.originalLedger !== null && scenarioUnits(p.originalLedger) >= 0n),
    'signed-composition', 'No existe una política aprobada para composiciones firmadas.');
  scenarioAssert(policy === 'protect-specific' || !available.some(p => p.protected), 'protected-policy', 'Hay ediciones protegidas: seleccionar la política de protección o desbloquear explícitamente.');
  const selected = available.filter(p => !(policy === 'protect-specific' && p.protected) && p.gender !== null && p.type !== null);
  const total = selected.reduce((n, p) => n + scenarioUnits(p.effectiveLedger!), 0n) + delta;
  scenarioAssert(total >= 0n, 'protected-target', 'Objetivo incompatible con importes protegidos o saldos fijos; no se generan ventas negativas.');
  if (!selected.length) {
    scenarioAssert(delta === 0n, 'no-free-groups', 'No hay grupos compatibles sin protección.');
    return [];
  }
  const weights = selected.map(p => ({ id: p.id, cost: scenarioUnits((policy === 'original-shares' ? p.originalLedger : p.effectiveLedger)!) }));
  const denominator = weights.reduce((n, p) => n + p.cost, 0n);
  scenarioAssert(denominator > 0n || total === 0n, 'zero-denominator', 'Base de reparto cero; no se presume una distribución uniforme.');
  const values = denominator === 0n ? selected.map(() => 0n) : inventoryApportion(total, weights);
  scenarioAssert(values.reduce((n, v) => n + v, 0n) === total, 'reconciliation', 'El reparto no conserva el importe requerido.');
  return selected.map((p, i) => ({ id: p.id, value: scenarioMoney(values[i]) }));
}
