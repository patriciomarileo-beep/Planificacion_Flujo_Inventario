import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { createPlanningScenario } from './planning-scenario-source';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { quantizeInventorySource } from './inventory-distribution-money';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { FrozenPlanningScenario, PlanningScenario, PlanningScenarioInput, ScenarioSalesPoint, ScenarioReadonly } from './planning-scenario-model';
import type { IntermediateIndicator } from './intermediate-planning-adapter';
import type { ScenarioAccountingReference, ScenarioGeneralCommercialReference, ScenarioCommercialMonth, ScenarioCommercialPoint, ScenarioCommercialPeriod } from './planning-scenario-commercial-model';

const ledger = (n: number | null) => n === null ? null : quantizeInventorySource(n, 9).value;
const sameIds = (a: readonly string[], b: readonly string[]) => scenarioCanonical([...a].sort()) === scenarioCanonical([...b].sort());
/** Opt-in assembly over validated, already captured sources. No readers, allocators or financial engines run here. */
export async function attachPlanningScenarioCommercial(original: FrozenPlanningScenario, input: PlanningScenarioInput,
  accountingReference: ScenarioAccountingReference | null = null, generalReference: ScenarioGeneralCommercialReference | null = null): Promise<FrozenPlanningScenario> {
  scenarioAssert(!original.commerce && original.version === 0 && !original.operations.length, 'commercial-original', 'Preparar comerciales sólo sobre originales sin operaciones.');
  const check = await createPlanningScenario(input);
  scenarioAssert(check.ok && scenarioCanonical(check.scenario) === scenarioCanonical(original), 'commercial-source', 'Las fuentes comerciales no corresponden al original validado.');
  if (accountingReference) scenarioAssert(scenarioCanonical(accountingReference.context) === scenarioCanonical(input.context)
    && accountingReference.toolboxRevision === input.revisions.toolbox && !!accountingReference.provenance,
    'accounting-reference', 'La referencia contable pertenece a otro contexto o revisión.');
  if (generalReference) {
    scenarioAssert(scenarioCanonical(generalReference.context) === scenarioCanonical(input.context)
      && generalReference.sourceIdentity === original.sourceIdentity && generalReference.toolboxRevision === input.revisions.toolbox
      && generalReference.snapshotRevision === input.revisions.snapshot && !!generalReference.revision,
      'general-commercial-reference', 'Las celdas generales originales pertenecen a otro contexto o revisión.');
    scenarioAssert(new Set(generalReference.months.map(m => m.month)).size === generalReference.months.length
      && generalReference.months.every(m => Number.isInteger(m.month) && m.month >= 1 && m.month <= 12
        && (m.cost === null || Number.isFinite(m.cost)) && (m.sales === null || Number.isFinite(m.sales))
        && !!m.provenance && typeof m.partial === 'boolean'), 'general-commercial-reference', 'Celdas generales duplicadas o incompletas.');
  }
  const scopeFor = (gender: string, type: string | null) => ({ ...input.context, collection: GTC_ALL,
    gender: JSON.stringify(gender), type: type === null ? GTC_ALL : JSON.stringify(type) });
  const read = (gender: string, type: string | null, id: string, month: number) => {
    const scope = scopeFor(gender, type), p = input.readScope(scope);
    scenarioAssert(scenarioCanonical(p.scope) === scenarioCanonical(scope), 'commercial-scope', 'La celda comercial pertenece a otro contexto.');
    const cell = p.indicator(id, { kind: 'month', year: 2026, month });
    scenarioAssert(!cell || cell.id === id && cell.period.kind === 'month' && cell.period.year === 2026 && cell.period.month === month,
      'commercial-period', 'Indicador comercial de otro período.');
    scenarioAssert(!cell || cell.value === null || Number.isFinite(cell.value), 'commercial-amount', 'Importe comercial no finito.');
    return cell;
  };
  const generalDecisions = selectV2CommercialMonths(input.totals, input.context);
  const months: ScenarioCommercialMonth[] = original.months.map(m => {
    const commercial = original.originals.commercial!.months.find(c => c.month === m.month)!;
    const build = (p: ScenarioReadonly<ScenarioSalesPoint>, cost: number | null, margin: IntermediateIndicator | null,
      costIds: string[]): ScenarioCommercialPoint => {
      const salesIds = p.presentation?.universe.membersByMonth.find(x => x.month === m.month && x.year === 2026)?.ids ?? (p.original === null ? [] : [p.id]);
      const basis = p.original !== null && p.original > 0 && cost !== null && sameIds(salesIds, costIds)
        ? businessPlanTotals([{ name: p.id, sales: p.original, cost, margin: null }]).margin : null;
      return { id: p.id, gender: p.gender, type: p.type, sales: p.original, salesLedger: p.originalLedger,
        cost, costLedger: ledger(cost), marginPercent: margin ? margin.value : basis, marginBasis: basis,
        marginAmount: p.original === null || cost === null || !sameIds(salesIds, costIds) ? null : p.original - cost,
        salesIds: [...salesIds], costIds, partial: p.partial || !sameIds(salesIds, costIds), provisional: p.provisional,
        provenance: p.originalProvenance + ' ' + (margin?.provenance ?? commercial.provenance), reason: p.reason ?? (cost === null ? margin?.pendingReason?.provenance ?? 'Costo comercial original no disponible en las fuentes suministradas.' : p.original === 0 && margin?.value == null ? 'Margen no calculable: venta original cero.' : null),
        manualMargin: false, operationId: null, costBoundary: null };
    };
    const groups = m.groups.map(p => {
      if (p.gender === null || p.type === null) {
        const raw = commercial.allocations.find(g => g.id === p.id), cost = raw?.cost == null ? null : Number(raw.cost);
        return build(p, cost, null, cost === null ? [] : [p.id]);
      }
      const cost = read(p.gender, p.type, 'cost', m.month), margin = read(p.gender, p.type, 'margin', m.month);
      const raw = commercial.allocations.find(g => g.id === p.id);
      const value = commercial.mode === 'estimated' ? raw?.cost == null ? null : Number(raw.cost) : cost?.value ?? null;
      if (commercial.mode === 'estimated' && cost?.value !== null && cost?.value !== undefined)
        scenarioAssert(ledger(cost.value) === ledger(value), 'commercial-cost-source', 'El costo presentado difiere del costo comercial original.');
      const costIds = commercial.mode === 'estimated' ? value === null ? [] : [p.id]
        : cost?.universe.membersByMonth.find(x => x.month === m.month && x.year === 2026)?.ids ?? [];
      return build(p, value, margin, [...costIds]);
    });
    const genders = m.genders.map(p => {
      const cost = p.gender === null ? null : read(p.gender, null, 'cost', m.month);
      const margin = p.gender === null ? null : read(p.gender, null, 'margin', m.month);
      return build(p, cost?.value ?? null, margin, [...(cost?.universe.membersByMonth.find(x => x.month === m.month && x.year === 2026)?.ids ?? [])]);
    });
    const decision = generalDecisions.find(p => p.month === m.month);
    // GT availability does not invalidate an independently validated monthly parent pair.
    // Future costs must come from that same Toolbox cut and sale, never from historical proxies or a GT sum.
    const originalGeneralCost = commercial.originalCost !== null ? commercial.originalCost
      : (commercial.mode === 'observed' || m.month > 9) && decision?.status === 'available' && ledger(decision.sales) === m.general.originalLedger ? decision.cost : null;
    const supplied = generalReference?.months.find(p => p.month === m.month);
    if (supplied) {
      scenarioAssert(ledger(supplied.sales) === m.general.originalLedger, 'general-sales-reference', 'La celda general no conserva la venta original.');
      if (originalGeneralCost !== null) scenarioAssert(ledger(supplied.cost) === ledger(originalGeneralCost),
        'general-cost-reference', 'La referencia general difiere del costo comercial original disponible.');
      if (originalGeneralCost === null && supplied.cost !== null)
        scenarioAssert(m.month <= 9, 'general-horizon-reference', 'No completar costos futuros ausentes mediante una referencia histórica.');
    }
    const general = build(m.general, supplied ? supplied.cost : originalGeneralCost, null, groups.filter(p => p.cost !== null).map(p => p.id));
    if (supplied) { general.provenance = supplied.provenance; general.partial = supplied.partial; }
    general.salesIds = groups.filter(p => p.sales !== null).map(p => p.id);
    general.partial = (supplied?.partial ?? m.general.partial) || !sameIds(general.salesIds, general.costIds);
    general.marginPercent = general.marginBasis = businessPlanTotals([{ name: 'general', sales: general.sales, cost: general.cost, margin: null }]).margin;
    general.marginAmount = general.sales === null || general.cost === null ? null : general.sales - general.cost;
    return { month: m.month, groups, genders, general, unassignedSales: commercial.unassignedSales, unassignedCost: commercial.unassignedCost };
  });
  const periods: ScenarioCommercialPeriod[] = [];
  for (const p of [...months[0].groups, ...months[0].genders, months[0].general]) {
    for (const period of [1, 2, 'year'] as const) {
      const selected = months.filter(m => period === 'year' || (period === 1 ? m.month <= 6 : m.month > 6));
      if (p.id === 'general') {
        const calculate = (id: 'sales' | 'cost') => {
          const spec = { rule: 'sum' as const, values: selected.map(m => ({ month: m.month, value: m.general[id] })) };
          return period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
        };
        const sales = calculate('sales'), cost = calculate('cost');
        periods.push({ id: p.id, period, sales: sales.value, cost: cost.value,
          marginPercent: businessPlanTotals([{ name: p.id, sales: sales.value, cost: cost.value, margin: null }]).margin,
          marginAmount: sales.value === null || cost.value === null ? null : sales.value - cost.value,
          partial: sales.status === 'partial' || cost.status === 'partial', provisional: selected.some(m => m.general.provisional),
          provenance: sales.description + ' ' + cost.description, reason: sales.value === null || cost.value === null ? 'Acumulado original incompleto.' : null,
          universe: null, compatible: true });
      } else if (p.gender !== null) {
        const presentation = input.readScope(scopeFor(p.gender, p.type)), request = { kind: 'period' as const, year: 2026, period };
        const sales = presentation.indicator('sales', request), cost = presentation.indicator('cost', request), margin = presentation.indicator('margin', request);
        const compatible = !!sales && !!cost && scenarioCanonical(sales.universe.membersByMonth) === scenarioCanonical(cost.universe.membersByMonth);
        periods.push({ id: p.id, period, sales: sales?.value ?? null, cost: cost?.value ?? null, marginPercent: margin?.value ?? null,
          marginAmount: !compatible || sales?.value == null || cost?.value == null ? null : sales.value - cost.value,
          partial: !!sales?.partial || !!cost?.partial, provisional: !!sales?.provisional || !!cost?.provisional,
          provenance: [sales?.provenance, cost?.provenance, margin?.provenance].filter(Boolean).join(' '),
          reason: sales?.pendingReason?.provenance ?? cost?.pendingReason?.provenance ?? null,
          universe: sales ? structuredClone(sales.universe) : null, compatible });
      }
    }
  }
  const originals = structuredClone({ months, periods, accountingReference, generalReference });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scenarioCanonical(originals)));
  const sourceIdentity = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const next = structuredClone(original) as PlanningScenario;
  next.identity.key = scenarioCanonical([original.identity.key, 'effective-commercial-v1', sourceIdentity]);
  next.commerce = { sourceIdentity, originals, months: structuredClone(originals.months), dirtyMonths: [] };
  return freezeScenario(next);
}
