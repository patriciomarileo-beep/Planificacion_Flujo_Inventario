import { attributeBusinessProportions } from './intermediate-business-proportions';
import { selectV2CommercialMonths, v2CommercialBusinessValues } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { marginBusinessBreakdown } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { ALIGNED_BASE_COMMERCIAL_POLICY, HYBRID_BASE_COMMERCIAL_POLICY } from './intermediate-base-planning';
import { INTERMEDIATE_COMMERCIAL_METHOD, compatibleEstimatedAggregateActual, compatibleHybridCommercialProjection } from './intermediate-commercial-distribution';
import { commercialBusinessNames } from './commercial-distribution';
import { INTERMEDIATE_BUSINESS_METHOD } from './intermediate-business-distribution-model';
import { reconcileBusinessAmount, pendingBusinessReconciliation, validateBusinessLedger } from './intermediate-business-reconciliation';
import type { V2CommercialMonth } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointCommercialAllocation, JointCommercialMonth } from './intermediate-commercial-distribution';
import type { BusinessReconciliation, BusinessUniverse, IntermediateBusinessDistribution, IntermediateBusinessInput, IntermediateBusinessMonth, IntermediateBusinessRow } from './intermediate-business-distribution-model';

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ordinal = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const nameKey = (v: string | null) => JSON.stringify(v);
const groupKey = (g: Pick<JointCommercialAllocation, 'gender' | 'type'>) => JSON.stringify([g.gender, g.type]);
const sum = (values: number[]) => values.reduce((n, value) => n + value, 0);
const message = (error: unknown) => error instanceof Error ? error.message : 'Contrato comercial inválido.';
const emptyUniverse = (): BusinessUniverse => ({ allGT: [], includedSalesGT: [], includedCostGT: [], pendingSalesGT: [], pendingCostGT: [] });
const note = 'Atribución comercial proporcional provisional basada en la composición mensual general por Negocio. '
  + 'Participaciones independientes de venta y costo; no son movimientos GT/Negocio observados ni margen contable.';

/** Existing commercial margin, without independent formulas, rounding or edited-margin overrides. */
function commercialMargin(sales: number | null, cost: number | null): number | null {
  const point = (value: number | null) => ({ value, origin: note });
  return marginBusinessBreakdown([{ businessDetail: null, months: { current: point(sales) } }],
    [{ businessDetail: null, months: { current: point(cost) } }], {})[0].months.current.value;
}
function pendingMonth(month: number, reason: string): IntermediateBusinessMonth {
  return { month, state: 'pending', reason, origin: null, scenario: null, executionDate: null, rows: [], universe: emptyUniverse(), provenance: note,
    source: { sales: null, cost: null, unassignedSales: null, unassignedCost: null }, rowsReconciliation: [], columnsReconciliation: [],
    reconciliation: { sales: pendingBusinessReconciliation(reason), cost: pendingBusinessReconciliation(reason) } };
}
function validateContext(input: IntermediateBusinessInput) {
  const { context, totals: t, detail, commercial: c, revisions: e } = input;
  if (context.year !== 2026 || !context.brand?.trim() || !context.className?.trim() || context.className.startsWith('__')
    || !t || !detail || !c || !e || !e.toolbox || !e.commercial || !e.snapshot) throw Error('Faltan fuentes o revisiones activas de Marca/Clase/2026.');
  if ([t, detail, c].some(source => source.brand !== context.brand || source.className !== context.className || source.year !== context.year)) throw Error('Contextos de Marca, Clase o Año incompatibles.');
  if (t.cacheVersion !== e.toolbox || detail.cacheVersion !== e.toolbox || c.revision !== e.commercial) throw Error('Revisiones comerciales incompatibles con el contexto activo.');
  const revision: unknown[] = JSON.parse(c.revision);
  if (t.scenarios.some(source => detail.scenarios.filter(p => p.scenario === source.scenario && p.executionDate === source.executionDate).length !== 1)) throw Error('Ejecuciones o escenarios del detalle incompatibles con Toolbox.');
  const cuts = (value: unknown) => {
    if (!Array.isArray(value) || value.some(p => !Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || !(p[1] === null || typeof p[1] === 'string'))) throw Error('Cortes comerciales incompletos.');
    return JSON.stringify([...value].sort((a, b) => ordinal(a[0], b[0])));
  };
  if (revision.length !== 8 || revision[0] !== INTERMEDIATE_COMMERCIAL_METHOD || revision[1] !== context.brand || revision[2] !== context.className
    || revision[3] !== 2026 || revision[4] !== e.snapshot || revision[5] !== e.toolbox
    || cuts(revision[6]) !== cuts(t.scenarios.map(p => [p.scenario, p.executionDate]))
    || c.projection?.cutoffMonth !== 9 || !(c.projection.policy === ALIGNED_BASE_COMMERCIAL_POLICY
      || c.projection.policy === HYBRID_BASE_COMMERCIAL_POLICY && compatibleHybridCommercialProjection(c))
    || revision[7] !== c.projection.policy) throw Error('La distribución GT no pertenece al escenario, corte o revisión compatibles.');
  if (!Array.isArray(c.months) || c.months.some(m => !Number.isInteger(m.month) || m.month < 1 || m.month > 12)
    || new Set(c.months.map(m => m.month)).size !== c.months.length) throw Error('Períodos GT inválidos, ausentes o duplicados.');
}
interface Component {
  reason: string | null;
  values: Array<Array<number | null>>;
  shares: Array<number | null>;
  rows: BusinessReconciliation[];
  columns: BusinessReconciliation[];
  total: BusinessReconciliation;
}
function distributeComponent(field: 'sales' | 'cost', parent: V2CommercialMonth, month: JointCommercialMonth,
  groups: JointCommercialAllocation[], businessAmounts: number[]): Component {
  const pending = (reason: string): Component => ({ reason, values: groups.map(() => businessAmounts.map(() => null)), shares: businessAmounts.map(() => null),
    rows: groups.map(() => pendingBusinessReconciliation(reason)), columns: businessAmounts.map(() => pendingBusinessReconciliation(reason)), total: pendingBusinessReconciliation(reason) });
  try {
    const original = parent[field], sourceOriginal = field === 'sales' ? month.originalSales : month.originalCost;
    if (!finite(original) || !finite(sourceOriginal) || sourceOriginal !== original) throw Error('Agregado original GT ausente o incompatible con Toolbox.');
    if (businessAmounts.some(value => !finite(value) || value < 0)) throw Error('Neto por Negocio firmado o inválido: falta una política de distribución firmada aprobada.');
    const residual = field === 'sales' ? month.unassignedSales : month.unassignedCost;
    const ledger = validateBusinessLedger(original, month[field], residual, groups.map(g => g[field]));
    if (!groups.some(g => g[field] !== null)) throw Error('No hay importes GT conocidos para este componente; no se publica cero.');
    const zero = original === 0;
    if (zero && businessAmounts.some(v => v !== 0)) throw Error('Denominador cero con movimientos compensados: participaciones no calculables.');
    const shares = businessAmounts.map(value => zero ? null : value / original);
    const values = groups.map(g => attributeBusinessProportions(g[field] === null ? null : Number(g[field]), original, shares));
    if (values.some(row => row.some(value => value !== null && !finite(value)))) throw Error('Atribución no finita; no se publica un importe inválido.');
    const rows = groups.map((g, i) => g[field] === null ? pendingBusinessReconciliation('Importe GT pendiente; no se sustituye por cero.')
      : reconcileBusinessAmount(Number(g[field]), sum(values[i] as number[]), businessAmounts.length));
    const columns = businessAmounts.map((expected, j) => {
      const actual = sum(values.map(row => row[j]).filter((v): v is number => v !== null));
      const share = shares[j] ?? 0;
      // A declared upstream residual remains unassigned. This is not a new allocation to missing GTs.
      const target = ledger.unassigned > 0 ? zero ? 0 : expected * ledger.knownTotal / original : expected;
      const check = reconcileBusinessAmount(target, actual, groups.length, Math.abs(share) * ledger.quantumDelta);
      return ledger.unassigned > 0 && check.state === 'reconciled'
        ? { ...check, expected, difference: actual - expected, state: 'partial' as const, reason: 'Saldo comercial original sin asignar; columna parcial, no conciliación completa con Negocio.' } : check;
    });
    const total = reconcileBusinessAmount(ledger.knownTotal, sum(values.flat().filter((v): v is number => v !== null)), groups.length * businessAmounts.length);
    if (rows.some((row, i) => groups[i][field] !== null && row.state !== 'reconciled') || columns.some(col => col.state === 'pending') || total.state !== 'reconciled') throw Error('La atribución no concilia dentro de la precisión compatible; se conserva pendiente.');
    return { reason: null, values, shares, rows, columns, total: ledger.unassigned > 0
      ? { ...total, state: 'partial', reason: 'Se conserva el saldo comercial declarado sin repartir.' } : total };
  } catch (error) { return pending(message(error)); }
}

/** One full-parent matrix. No readers, HTTP, receipt distributions, UI or changes to existing GT amounts. */
export function distributeIntermediateBusinesses(input: IntermediateBusinessInput): IntermediateBusinessDistribution {
  const result: IntermediateBusinessDistribution = { method: INTERMEDIATE_BUSINESS_METHOD, context: { ...input.context }, revisions: { ...input.revisions },
    revision: JSON.stringify([INTERMEDIATE_BUSINESS_METHOD, input.context.brand, input.context.className, input.context.year,
      input.revisions?.toolbox, input.revisions?.commercial, input.revisions?.snapshot]), state: 'pending', reason: null, provisional: true,
    units: { sales: 'MMCLP', cost: 'MMCLP', margin: 'percent' }, months: [] };
  if (input.state === 'loading' || input.state === 'error') return { ...result, state: input.state, reason: input.error ?? (input.state === 'loading' ? 'Cargando fuentes comerciales.' : 'Error de las fuentes comerciales.') };
  try { validateContext(input); }
  catch (error) { return { ...result, state: 'incompatible', reason: message(error) }; }
  try {
    const t = input.totals!, d = input.detail!, c = input.commercial!;
    const parents = selectV2CommercialMonths(t, input.context), official = v2CommercialBusinessValues(t, d);
    const names = official.sales.map(row => row.businessDetail).sort((a, b) => ordinal(nameKey(a), nameKey(b)));
    for (const name of names) if (names.some(other => other !== name && commercialBusinessNames(name).some(alias => commercialBusinessNames(other).includes(alias)))) throw Error('Equivalencias de Negocio ambiguas o duplicadas.');
    if (!names.length) throw Error('Detalle por Negocio sin filas verificables.');
    result.months = [10, 11, 12].map(month => {
      const parent = parents[month - 1], key = `2026-${month}`, matches = c.months.filter(m => m.month === month), m = matches[0];
      const why = !m || matches.length !== 1 ? 'Mes GT ausente o duplicado.' : parent.status !== 'available' ? parent.reason
        : !official.states[key]?.available ? official.states[key]?.reason ?? 'Detalle por Negocio pendiente.'
        : m.mode !== 'estimated' || !['available', 'partial'].includes(m.status) || m.origin !== parent.origin || m.scenario !== parent.scenario
          ? 'Origen, disponibilidad o escenario GT incompatible con su total comercial.'
          : parent.origin === 'REAL' && !compatibleEstimatedAggregateActual(c, m) ? 'REAL agregado sin contrato compatible de desglose GT estimado.' : null;
      if (why) return pendingMonth(month, why);
      if (!Array.isArray(m.allocations) || new Set(m.allocations.map(g => g.id)).size !== m.allocations.length
        || m.allocations.some(g => g.id !== groupKey(g) || (g.gender !== null && typeof g.gender !== 'string') || (g.type !== null && typeof g.type !== 'string')
          || (g.sales !== null || g.cost !== null) && (!g.gender?.trim() || !g.type?.trim()))) return pendingMonth(month, 'Clasificación o claves GT inválidas/duplicadas.');
      const expectedIds = [...new Set(c.months.flatMap(frame => frame.allocations.map(g => g.id)))].sort(ordinal);
      if (JSON.stringify(m.allocations.map(g => g.id).sort(ordinal)) !== JSON.stringify(expectedIds)) return pendingMonth(month, 'Universo GT mensual incompatible con el conjunto original; no se omiten grupos pendientes.');
      const groups = [...m.allocations].sort((a, b) => ordinal(a.id, b.id));
      const amounts = (field: 'sales' | 'cost') => names.map(name => (field === 'sales' ? official.sales : official.costs).find(row => row.businessDetail === name)!.months[key].value!);
      const sales = distributeComponent('sales', parent, m, groups, amounts('sales')), cost = distributeComponent('cost', parent, m, groups, amounts('cost'));
      const included = (component: Component) => groups.filter((_, i) => component.values[i].some(value => value !== null)).map(g => g.id);
      const universe: BusinessUniverse = { allGT: groups.map(g => g.id), includedSalesGT: included(sales), includedCostGT: included(cost),
        pendingSalesGT: groups.filter(g => !included(sales).includes(g.id)).map(g => g.id), pendingCostGT: groups.filter(g => !included(cost).includes(g.id)).map(g => g.id) };
      const partial = universe.pendingSalesGT.length > 0 || universe.pendingCostGT.length > 0 || sales.total.state !== 'reconciled' || cost.total.state !== 'reconciled';
      const provenance = note + ' ' + m.provenance + ' Saldo comercial sin asignar conservado; no es reparto de ingresos de mercadería.';
      const rows: IntermediateBusinessRow[] = groups.flatMap((g, i) => names.map((business, j) => {
        const sale = sales.values[i][j], expense = cost.values[i][j], ratio = commercialMargin(sale, expense);
        const salesReason = sale === null ? sales.reason ?? g.evidence?.description ?? 'Venta GT pendiente.' : null;
        const costReason = expense === null ? cost.reason ?? g.evidence?.description ?? 'Costo GT pendiente.' : null;
        return { id: g.id, gender: g.gender, type: g.type, business, month, sales: sale, cost: expense, margin: ratio, salesShare: sales.shares[j], costShare: cost.shares[j],
          availability: { sales: sale === null ? 'pending' : 'available', cost: expense === null ? 'pending' : 'available', margin: ratio !== null ? 'available' : sale === null || expense === null ? 'pending' : 'not-calculable' },
          reasons: { sales: salesReason, cost: costReason, margin: ratio !== null ? null : salesReason ?? costReason ?? 'Venta cero o porcentaje no calculable según la regla comercial existente.' },
          partial: sale === null || expense === null || sales.total.state !== 'reconciled' || cost.total.state !== 'reconciled',
          provisional: true, provenance: provenance + (g.evidence ? ' Evidencia GT: ' + g.evidence.description : ''), revision: result.revision, universe };
      }));
      return { month, state: rows.every(r => r.sales === null && r.cost === null) ? 'pending' : partial ? 'partial' : 'available', reason: [sales.reason, cost.reason].filter(Boolean).join(' ') || null,
        origin: parent.origin, scenario: parent.scenario, executionDate: parent.executionDate, rows, universe, provenance,
        source: { sales: parent.sales, cost: parent.cost, unassignedSales: m.unassignedSales, unassignedCost: m.unassignedCost },
        rowsReconciliation: groups.map((g, i) => ({ id: g.id, sales: sales.rows[i], cost: cost.rows[i] })),
        columnsReconciliation: names.map((business, i) => ({ business, sales: sales.columns[i], cost: cost.columns[i] })), reconciliation: { sales: sales.total, cost: cost.total } } as IntermediateBusinessMonth;
    });
    result.state = result.months.every(m => m.state === 'pending') ? 'pending' : result.months.every(m => m.state === 'available') ? 'ready' : 'partial';
    return result;
  } catch (error) { return { ...result, months: [], state: 'incompatible', reason: message(error) }; }
}

/** Presentation projection over one existing matrix; never runs an allocation or changes its input. */
export function selectedIntermediateBusinesses(distribution: IntermediateBusinessDistribution, scope: GtcHistoryFilters, month: number) {
  if (scope.brand !== distribution.context.brand || scope.className !== distribution.context.className || scope.year !== distribution.context.year || scope.collection !== GTC_ALL
    || ![10, 11, 12].includes(month) || ['loading', 'error', 'incompatible'].includes(distribution.state)) return null;
  const frame = distribution.months.find(m => m.month === month);
  if (!frame) return null;
  const rows = frame.rows.filter(r => (scope.gender === GTC_ALL || JSON.stringify(r.gender) === scope.gender) && (scope.type === GTC_ALL || JSON.stringify(r.type) === scope.type));
  const names = [...new Set(rows.map(r => r.business))];
  const state = !rows.length || rows.every(r => r.sales === null && r.cost === null) ? 'pending' as const
    : rows.some(r => r.sales === null || r.cost === null) || frame.reconciliation.sales.state !== 'reconciled' || frame.reconciliation.cost.state !== 'reconciled' ? 'partial' as const : 'available' as const;
  return { month, scope: { ...scope }, state, sourceState: frame.state, provenance: frame.provenance, revision: distribution.revision, businesses: names.map(business => {
    const selected = rows.filter(r => r.business === business), salesRows = selected.filter(r => r.sales !== null), costRows = selected.filter(r => r.cost !== null);
    const sales = salesRows.length ? sum(salesRows.map(r => r.sales!)) : null, cost = costRows.length ? sum(costRows.map(r => r.cost!)) : null;
    const comparable = JSON.stringify(salesRows.map(r => r.id)) === JSON.stringify(costRows.map(r => r.id));
    const ratio = comparable ? commercialMargin(sales, cost) : null;
    return { business, sales, cost, margin: ratio, provisional: true as const,
      partial: selected.some(r => r.sales === null || r.cost === null) || frame.reconciliation.sales.state !== 'reconciled' || frame.reconciliation.cost.state !== 'reconciled',
      includedSalesGT: salesRows.map(r => r.id), includedCostGT: costRows.map(r => r.id), selectedGT: selected.map(r => r.id),
      availability: { sales: sales === null ? 'pending' as const : 'available' as const, cost: cost === null ? 'pending' as const : 'available' as const,
        margin: ratio !== null ? 'available' as const : sales === null || cost === null || !comparable ? 'pending' as const : 'not-calculable' as const },
      reasons: { sales: sales === null ? selected.find(r => r.reasons.sales)?.reasons.sales ?? frame.reason ?? 'Venta pendiente.' : null,
        cost: cost === null ? selected.find(r => r.reasons.cost)?.reasons.cost ?? frame.reason ?? 'Costo pendiente.' : null,
        margin: ratio !== null ? null : !comparable ? 'Universos de venta y costo diferentes; no se mezclan para calcular margen.' : 'Margen comercial pendiente o no calculable.' },
      provenance: frame.provenance, revision: distribution.revision };
  }) };
}
