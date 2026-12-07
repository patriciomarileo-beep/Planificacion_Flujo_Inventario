import { scenarioAssert } from './planning-scenario-model';
import { scenarioMoney, scenarioUnits } from './planning-scenario-source';
import type { ScenarioMonth, ScenarioSalesPoint } from './planning-scenario-model';

function updatePoint(p: ScenarioSalesPoint, delta: bigint, operationId: string, modification: ScenarioSalesPoint['modification']) {
  if (delta === 0n) return;
  scenarioAssert(p.original !== null && p.originalLedger !== null && p.delta !== null, 'pending-parent', 'No se consolida sobre un alcance original pendiente.');
  p.delta = scenarioMoney(scenarioUnits(p.delta) + delta);
  p.effectiveLedger = scenarioMoney(scenarioUnits(p.originalLedger) + scenarioUnits(p.delta));
  // Effective edits belong to the existing GT ledger. Preserve raw originals and their boundary
  // adjustment separately; a sub-quantum source residual must never turn a valid zero negative.
  p.effective = p.delta === '0' ? p.original : Number(p.effectiveLedger);
  scenarioAssert(Number.isFinite(p.effective) && p.effective >= 0, 'effective-amount', 'Importe efectivo no representable o negativo.');
  p.operationId = operationId; p.modification = modification;
  p.provenance = 'Escenario sombra · ' + modification + ' · operación ' + operationId + '. Base: ' + p.originalProvenance;
}
export function setScenarioSalesLeaf(m: ScenarioMonth, point: ScenarioSalesPoint, value: string, id: string, modification: 'direct' | 'distributed' | 'restored') {
  const target = scenarioUnits(value);
  scenarioAssert(target >= 0n && Number.isFinite(Number(value)) && Number(value) <= Number.MAX_SAFE_INTEGER, 'amount', 'La venta manual debe ser finita, no negativa y representable.');
  scenarioAssert(point.effectiveLedger !== null && point.originalLedger !== null && point.delta !== null, 'pending-group', 'La venta GT original no está disponible.');
  scenarioAssert(scenarioUnits(point.originalLedger) >= 0n, 'signed-composition', 'Venta original firmada sin política aprobada.');
  const delta = target - scenarioUnits(point.effectiveLedger);
  scenarioAssert(!point.protected || delta === 0n || modification === 'restored', 'protected-cell', 'Desbloquear la edición protegida antes de cambiarla.');
  const gender = m.genders.find(g => g.gender === point.gender);
  scenarioAssert(gender && point.gender !== null && point.type !== null, 'group', 'GT sin clasificación compatible.');
  updatePoint(gender, delta, id, 'consolidated'); updatePoint(m.general, delta, id, 'consolidated');
  updatePoint(point, delta, id, modification);
  if (modification === 'restored') point.protected = false;
}
