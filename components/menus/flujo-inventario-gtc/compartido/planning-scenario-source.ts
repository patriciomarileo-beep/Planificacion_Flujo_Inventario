import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { selectV2CommercialMonths, v2CommercialBusinessValues } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { INTERMEDIATE_COMMERCIAL_METHOD, compatibleEstimatedAggregateActual } from './intermediate-commercial-distribution';
import { validateBusinessLedger } from './intermediate-business-reconciliation';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { PlanningScenarioInput, PlanningScenario, ScenarioSalesPoint, ScenarioMonth, ScenarioScope, FrozenPlanningScenario } from './planning-scenario-model';
import type { IntermediateIndicator } from './intermediate-planning-adapter';

export const SCENARIO_MONEY_DECIMALS = 9;
export const scenarioGroupId = (gender: string | null, type: string | null) => JSON.stringify([gender, type]);
export const scenarioUnits = (value: string) => inventoryUnits(value, SCENARIO_MONEY_DECIMALS);
export const scenarioMoney = (value: bigint) => inventoryMoney(value, SCENARIO_MONEY_DECIMALS);
export function scenarioPoint(month: ScenarioMonth, scope: ScenarioScope): ScenarioSalesPoint | undefined {
  return scope.kind === 'general' ? month.general : scope.kind === 'gender'
    ? month.genders.find(p => p.gender === scope.gender)
    : month.groups.find(p => p.id === scenarioGroupId(scope.gender, scope.type));
}

/** Snapshot already computed sources. This does not instantiate an adapter or execute any allocator. */
export async function createPlanningScenario(input: PlanningScenarioInput): Promise<
  { ok: true; scenario: FrozenPlanningScenario } | { ok: false; code: string; reason: string }> {
  try {
    scenarioAssert(input.state === 'ready' && !input.error, input.state, input.error ?? 'Originales aún no disponibles.');
    const { context, commercial: c, totals: t, revisions: r } = input;
    scenarioAssert(context.year === 2026 && !!context.brand && !!context.className, 'context', 'Sólo se admite el contexto original de 2026.');
    scenarioAssert(input.datasetId && input.datasetId === input.expectedDatasetId, 'dataset', 'Identidad de originales incompatible.');
    scenarioAssert(Object.values(r).every(v => typeof v === 'string' && !!v)
      && scenarioCanonical(r) === scenarioCanonical(input.expectedRevisions), 'revision', 'Revisiones incompatibles.');
    scenarioAssert(c.brand === context.brand && c.className === context.className && c.year === context.year
      && c.revision === r.commercial && t.cacheVersion === r.toolbox, 'context', 'Contexto comercial incompatible.');
    const signature: unknown = JSON.parse(c.revision);
    scenarioAssert(Array.isArray(signature) && signature[0] === INTERMEDIATE_COMMERCIAL_METHOD
      && signature[1] === context.brand && signature[2] === context.className && signature[3] === context.year
      && signature[4] === r.snapshot && signature[5] === r.toolbox
      && scenarioCanonical(signature[6]) === scenarioCanonical(t.scenarios.map(s => [s.scenario, s.executionDate]))
      && (c.projection ? signature.length === 8 && signature[7] === c.projection.policy : signature.length === 7),
    'revision', 'Los originales no pertenecen al mismo corte comercial.');
    const decisions = selectV2CommercialMonths(t, context);
    scenarioAssert(!c.projection || c.projection.cutoffMonth === 9, 'projection', 'Horizonte comercial no compatible con el contrato vigente.');
    scenarioAssert(decisions.some(d => d.status === 'available'), 'source', 'No hay meses comerciales compatibles.');
    scenarioAssert(c.months.length === 12 && new Set(c.months.map(m => m.month)).size === 12
      && c.months.every(m => Number.isInteger(m.month) && m.month >= 1 && m.month <= 12), 'months', 'Meses originales incompletos o duplicados.');
    if (input.businesses) {
      const b = input.businesses;
      scenarioAssert(b.brand === context.brand && b.className === context.className && b.year === context.year
        && b.cacheVersion === r.toolbox && scenarioCanonical(b.scenarios.map(s => [s.scenario, s.executionDate])) === scenarioCanonical(signature[6]),
      'business-revision', 'Detalle original por Negocio incompatible.');
      // Reuse validation without modifying aliases, original names or business records.
      v2CommercialBusinessValues(t, b);
    }
    const allGroups = [...new Map(c.months.flatMap(m => m.allocations.map(g => [g.id, g] as const))).values()];
    scenarioAssert(allGroups.every(g => g.id === scenarioGroupId(g.gender, g.type)), 'group', 'Identificador GT incompatible.');
    const genders = [...new Set(allGroups.map(g => g.gender))];
    const point = (id: string, gender: string | null, type: string | null, value: number | null, ledger: string | null,
      presentation: IntermediateIndicator | null, provenance: string, partial: boolean, provisional: boolean, reason: string | null): ScenarioSalesPoint => {
      scenarioAssert(value === null || Number.isFinite(value), 'amount', 'Importe original no finito.');
      if (ledger !== null) scenarioUnits(ledger);
      return { id, gender, type, original: value, effective: value, originalLedger: ledger, effectiveLedger: ledger,
        sourceBoundary: value === null ? null : quantizeInventorySource(value, 9),
        delta: value === null ? null : '0', modification: 'original', operationId: null, protected: false,
        availability: value === null ? 'pending' : 'available', partial, provisional, provenance, originalProvenance: provenance, reason, revision: r.commercial, presentation };
    };
    const months: ScenarioMonth[] = [...c.months].sort((a, b) => a.month - b.month).map(m => {
      const decision = decisions.find(d => d.month === m.month)!;
      scenarioAssert(new Set(m.allocations.map(g => g.id)).size === m.allocations.length, 'duplicate', 'GT duplicado.');
      scenarioAssert(m.allocations.every(g => g.id === scenarioGroupId(g.gender, g.type)), 'group', 'Identificador GT incompatible en el mes.');
      const estimated = m.mode === 'estimated';
      if (estimated) {
        scenarioAssert(m.origin !== 'REAL' || compatibleEstimatedAggregateActual(c, m), 'aggregate-real', 'REAL agregado sin evidencia compatible para su desglose GT estimado.');
        scenarioAssert(m.originalSales === decision.sales && m.originalCost === decision.cost
          && m.scenario === decision.scenario && m.origin === decision.origin, 'source', 'El mes estimado difiere del original validado.');
        scenarioAssert(decision.sales !== null, 'source', 'Agregado comercial pendiente.');
        validateBusinessLedger(decision.sales, m.sales, m.unassignedSales, m.allocations.map(g => g.sales));
      }
      const read = (gender: string | null, type: string | null): IntermediateIndicator | null => {
        if (gender === null) return null; // Unclassified groups stay original, but are not editable.
        const scope = { ...context, collection: GTC_ALL, gender: JSON.stringify(gender), type: type === null ? GTC_ALL : JSON.stringify(type) };
        const p = input.readScope(scope);
        scenarioAssert(scenarioCanonical(p.scope) === scenarioCanonical(scope), 'presentation-context', 'Presentación de otro contexto.');
        const cell = p.indicator('sales', { kind: 'month', year: 2026, month: m.month });
        scenarioAssert(!cell || (cell.period.kind === 'month' && cell.period.year === 2026 && cell.period.month === m.month), 'presentation-period', 'Celda de otro período.');
        return cell;
      };
      const groups = allGroups.map(g => {
        const allocation = m.allocations.find(a => a.id === g.id), p = read(g.gender, g.type);
        const ledger = estimated ? allocation?.sales ?? null : p?.value == null ? null : quantizeInventorySource(p.value, 9).value;
        const value = estimated ? ledger === null ? null : Number(ledger) : p?.value ?? null;
        // Keep presentation and commercial-only availability separately (e.g. December SLIP ON).
        if (estimated && p?.value !== null && p?.value !== undefined)
          scenarioAssert(ledger !== null && quantizeInventorySource(p.value, 9).value === scenarioMoney(scenarioUnits(ledger)), 'presentation-value', 'Venta GT de una revisión distinta.');
        return point(g.id, g.gender, g.type, value, ledger, p, p?.provenance ?? m.provenance,
          p?.partial ?? value === null, p?.provisional ?? estimated, value === null ? p?.pendingReason?.provenance ?? m.reason : null);
      });
      const genderPoints = genders.map(gender => {
        const p = read(gender, null), value = p?.value ?? null;
        return point(scenarioGroupId(gender, null), gender, null, value, value === null ? null : quantizeInventorySource(value, 9).value,
          p, p?.provenance ?? m.provenance, p?.partial ?? true, p?.provisional ?? estimated, value === null ? p?.pendingReason?.provenance ?? m.reason : null);
      });
      const editable = estimated && decision.status === 'available' && decision.origin === 'FORECAST'
        && decision.scenario === '2026FR' && !!c.projection && m.month > c.projection.cutoffMonth;
      return { month: m.month, editable,
        editabilityReason: editable ? 'FORECAST compatible del contrato comercial vigente.' : 'Mes observado, REAL agregado, pendiente o no autorizado; no se edita por tener un GT estimado.',
        general: point('general', null, null, decision.sales, decision.sales === null ? null : quantizeInventorySource(decision.sales, 9).value,
          null, decision.provenance, m.status !== 'available', estimated, decision.status === 'pending' ? decision.reason : null),
        groups, genders: genderPoints, unassignedSales: m.unassignedSales, pendingIds: groups.filter(g => g.original === null).map(g => g.id) };
    });
    const originals = structuredClone({ commercial: c, totals: t, businesses: input.businesses ?? null, months });
    // A full deterministic content binding avoids trusting a reused caller-provided dataset label.
    const identityFields = structuredClone({ ...context, datasetId: input.datasetId, revisions: r });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scenarioCanonical(originals)));
    const sourceIdentity = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const identity = { ...identityFields, key: scenarioCanonical([identityFields, sourceIdentity]) };
    const scenario: PlanningScenario = { mode: 'shadow', unit: 'MMCLP', identity, sourceIdentity, originals, version: 0,
      months: structuredClone(originals.months), operations: [], derived: { state: 'original-only', dirtyMonths: [], costs: null, margins: null, inventory: null, businesses: null,
        reason: 'Sólo originales comerciales; los resultados financieros siguen perteneciendo a sus contratos existentes.' } };
    return { ok: true, scenario: freezeScenario(scenario) };
  } catch (error) {
    return { ok: false, code: error instanceof Error && 'code' in error ? String(error.code) : 'invalid-source', reason: error instanceof Error ? error.message : 'Originales incompatibles.' };
  }
}
