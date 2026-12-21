import { partialPlanningFinancialDays } from './partial-planning-financial-days';
import { hybridIndicatorSnapshot } from './planning-hybrid-indicator-inputs';
import type { PartialFinancialDaysContext } from './partial-planning-financial-days';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcHistoryFilters } from './gtc-history-model';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { calculatePlanningFinancialDays } from './planning-financial-days';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { SemesterRule } from './semester-totals';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { JointReplenishment, ReplenishmentRow } from './intermediate-replenishment';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';

const sum = (a: ReplenishmentRow[], field: 'opening' | 'receipts' | 'adjustments' | 'closing' | 'cost' | 'target' | 'targetGap') =>
  a.length && a.every(r => r[field] !== null) ? Number(inventoryMoney(a.reduce((n, r) => n + inventoryUnits(r[field]!, 9), 0n), 9)) : null;
export function selectedReplenishment(d: JointReplenishment, scope: GtcHistoryFilters, month: number) {
  if (scope.year !== 2026 || scope.brand !== d.brand || scope.className !== d.className || scope.collection !== GTC_ALL || scope.gender === GTC_ALL) return null;
  const m = d.months.find(m => m.month === month); if (!m) return null;
  const selected = m.rows.filter(r => JSON.stringify(r.gender) === scope.gender && (scope.type === GTC_ALL || JSON.stringify(r.type) === scope.type));
  const cohort = d.independentInventory||selected.length === 1 ? selected : selected.filter(r => r.state === 'provisional');
  const valid = selected.filter(r => r.state === 'provisional');
  const partial = selected.length === 0 || valid.length !== selected.length;
  const infeasible = selected.some(r => r.state === 'infeasible' || r.reason.includes('NO VIABLE'));
  return { month: m, selected, cohort, valid, partial, infeasible,
    opening: sum(cohort, 'opening'), receipts: sum(cohort, 'receipts'), adjustments: sum(cohort, 'adjustments'), closing: sum(cohort, 'closing'), cost: sum(cohort, 'cost'),
    description: (d.independentInventory?'Calendario de inventario independiente; cierres efectivos por Tipo. ':d.scenario === 'base-september' ? 'Planificación base · Proyección desde septiembre 2026. ' : 'SIMULACIÓN ' + d.scenario + ' · ') + (d.scenario === 'base-september' ? d.allocationPolicy === 'future-coverage' ? 'Propuesta provisional: ingreso mínimo y adicional por cobertura futura; referencia técnica de 30 días.' : 'Ingresos proyectados; atribución mínima conjunta.' : d.scenario === 'O2' ? 'Mínimo viable hipotético de octubre.' : 'Octubre sin entradas supuestas.')
      + ' ' + (partial ? 'SUBTOTAL PARCIAL: ' + valid.length + '/' + selected.length + ' Tipos con trayectoria válida; no es el total del Género. ' : 'Todos los Tipos seleccionados tienen trayectoria válida. ')
      + 'Costo del subconjunto financiero calculable: ' + (sum(valid, 'cost') ?? 'no disponible') + ' MM$. La fila comercial conserva su propio alcance, incluidos costos de Tipos cuyo stock no puede simularse. '
      + 'Ancla Marca/Clase: ' + (m.budget ?? 'sin ancla') + '; ingreso asignado conjunto ' + (m.assigned ?? 'no verificable') + '; residual sin atribuir ' + (m.residual ?? 'no verificable') + ' MM$. '
      + (d.allocationPolicy === 'future-coverage' ? 'Ingreso mínimo conjunto: ' + (m.minimumAssigned ?? 'no verificable') + '; adicional por cobertura: ' + (m.additionalAssigned ?? 'no verificable') + ' MM$. Los mínimos se recalculan después de cada cierre, sin duplicar entradas posteriores. ' : '')
      + m.origin + ' ' + m.budgetQuantization + ' ' + selected.filter(r => r.state !== 'provisional').map(r => r.gender + '/' + r.type + ': ' + r.reason).join(' ')
      + 'Objetivo de cobertura: ' + (d.coverageDays ? '30 días de referencia técnica provisional, no política aprobada; solo con horizonte compatible y sin prolongar diciembre a 2027.' : 'Sin colchón adicional, necesidades mínimas.')
      + (d.coverageDays ? ' Meta de stock del subconjunto: ' + (sum(valid, 'target') ?? 'sin horizonte válido') + ' MM$; brecha de cobertura: ' + (sum(valid, 'targetGap') ?? 'no calculable') + ' MM$. Alcanzar stock no negativo no implica cumplir el objetivo adicional. ' : '')
      + (d.independentInventory?' Apertura desde el cierre efectivo anterior; directos TBX condicionados y proyecciones identificados por separado. Los ajustes residuales son calculados, no observados. ':' Stock inicial arrastrado del cierre válido anterior; ajustes cero SUPUESTOS, no observados. Ingresos estadísticos simulados, no recepciones físicas confirmadas. ')
      + 'Las recepciones se suponen disponibles antes del consumo mensual. No existe propagación a otros niveles ni guardado. Revisión ' + d.revision };
}
/** Future presentation only. Keeps historical cells, commercial amounts and their provenance untouched. */
export function connectReplenishmentRows(rows: MonthlyGridRow[], scope: GtcHistoryFilters, d: JointReplenishment | null, partialContext?: PartialFinancialDaysContext): MonthlyGridRow[] {
  if (!d || scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL || scope.brand !== d.brand || scope.className !== d.className || !d.months.length) return rows;
  const partial = d.independentInventory?partialPlanningFinancialDays(scope,d,partialContext??{snapshot:null,commercial:null}):scope.gender === JSON.stringify('MUJER') && scope.type === GTC_ALL && d.scenario === 'base-september'
    && d.months.some(m => selectedReplenishment(d, scope, m.month)?.partial)
    ? partialPlanningFinancialDays(scope, d, partialContext ?? { snapshot: null, commercial: null }) : null;
  const targets = new Set(d.months.map(m => m.month));
  const fields = ['opening', 'receipts', 'adjustments', 'closing', 'financial-days'];
  const baseCost = rows.find(r => r.id === 'cost')!;
  const baseDays = rows.find(r => r.id === 'financial-days')!;
  const baseClosing = rows.find(r => r.id === 'closing')!;
  const partialCache=new Map<number,typeof partial>([[12,partial]]);
  const readValue = (row: MonthlyGridRow, month: number) => { const c = row.cells[month - 1]; return c?.kind === 'value' && typeof c.value === 'number' && Number.isFinite(c.value) ? c.value : null; };
  const cell = (id: string, month: number): MonthlyValueCell => {
    const selected = selectedReplenishment(d, scope, month)!;
    const value = selected[id as 'opening' | 'receipts' | 'adjustments' | 'closing'];
    const invalid = selected.infeasible && (id === 'closing' || selected.selected.every(r => r.opening === null));
    return { kind: 'value', context: 'segment', value, unit: 'money', emptyLabel: invalid ? 'NO VIABLE' : '—', focusable: true,
      availability: value === null ? invalid ? 'invalid' : 'not-connected' : selected.partial ? 'partial' : 'provisional',
      warning: selected.selected.length > 1 && selected.partial ? 'SUBTOTAL PARCIAL' : invalid ? 'Continuidad no viable' : undefined,
      status: value !== null && id === 'receipts' ? selected.selected.every(r=>r.receiptOrigin==='direct-conditioned')?'Directo condicionado':'Simulado' : undefined,
      provenance: selected.description + (id === 'closing' ? ' Solo se muestran cierres válidos no negativos. ' : '')
        + selected.selected.map(r => r.reason).join(' ') };
  };
  const financialDays = (month: number): MonthlyValueCell => {
    const selected = selectedReplenishment(d, scope, month)!;
    const historicReady = d.lastObservedMonth !== null && readValue(baseDays, d.lastObservedMonth) !== null;
    let scopedPartial=partial;
    if(partial&&hybridIndicatorSnapshot(partialContext?.snapshot??null)){
      if(!partialCache.has(month))partialCache.set(month,partialPlanningFinancialDays(scope,d,partialContext!,month));
      scopedPartial=partialCache.get(month)!;
    }
    const isPartial=!!scopedPartial&&scopedPartial.count!==scopedPartial.total;
    const consistent = scopedPartial ? scopedPartial.ready : selected.selected.length > 0 && !selected.partial && selected.closing !== null && historicReady;
    const series = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, cost: readValue(baseCost, i + 1),
      closing: targets.has(i + 1) ? selectedReplenishment(d, scope, i + 1)?.closing ?? null : readValue(baseClosing, i + 1) }));
    const indicator = calculatePlanningFinancialDays(scopedPartial?.ready ? scopedPartial.series : series, 2026, month);
    const available = consistent && indicator.value !== null && indicator.cumulativeCost !== null && indicator.cumulativeCost > 0;
    return { kind: 'value', context: 'segment', value: available ? indicator.value : null, unit: 'days', dayDecimals: 2, focusable: true,
      emptyLabel: selected.infeasible ? 'NO VIABLE' : '—', availability: available ? isPartial ? 'partial' : 'provisional' : 'not-calculable',
      warning: available && isPartial ? 'Parcial ' + scopedPartial!.count + '/' + scopedPartial!.total : undefined,
      status: available && scopedPartial ? 'Provisional' : undefined,
      provenance: (scopedPartial ? scopedPartial.ready ? scopedPartial.provenance : 'DF parcial pendiente: ' + scopedPartial.reason + ' ' : '') + selected.description + (available ? 'DF calculado provisionalmente con costos observados y estimados; no es una cobertura objetivo futura. ' + indicator.description
        : 'DF no disponible: se requiere trayectoria válida completa del mismo alcance y costos compatibles de enero al mes. No se promedian indicadores de Tipos ni se mezcla stock de un subconjunto con costos de otro. ')
        + (partial?.ready && !available ? 'Motivo del DF parcial: ' + indicator.description + ' ' : '')
        + 'Los ceros históricos source-zero-provisional conservan su incertidumbre y no se certifican operacionalmente.' };
  };
  const changed = rows.map(row => !fields.includes(row.id) ? row : { ...row, cells: row.cells.map((c, i) => !targets.has(i + 1) ? c : row.id === 'financial-days' ? financialDays(i + 1) : cell(row.id, i + 1)) });
  return changed.map(row => {
    if (!fields.includes(row.id)) return row;
    const periodCells = { ...row.periodCells };
    for (const period of (d.independentInventory&&d.months.some(m=>m.month<=6)?[1,2,'year']:[2,'year']) as Array<1|2|'year'>) {
      if (row.id === 'financial-days') { periodCells[period] = { ...financialDays(period===1?6:12), provenance: 'Indicador de cierre del período, no promedio. ' + financialDays(period===1?6:12).provenance }; continue; }
      const spec: SemesterRule = { rule: row.id === 'opening' ? 'opening' : row.id === 'closing' ? 'closing' : 'sum',
        values: row.cells.map((c, i) => ({ month: i + 1, value: c.kind === 'value' ? c.value : null })) };
      const value = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
      const relevant = row.cells.slice(period === 2 ? 6 : 0,period===1?6:undefined);
      const partial = relevant.some(c => c.kind === 'value' && (c.value === null || c.availability === 'partial' || c.availability === 'invalid'));
      periodCells[period] = { kind: 'value', context: 'segment', value: value.value, unit: 'money', focusable: true,
        availability: partial ? 'partial' : 'provisional', emptyLabel: value.status === 'partial' ? 'Parcial' : '—', warning: partial && value.value !== null ? 'SUBTOTAL PARCIAL' : undefined,
        provenance: (d.scenario === 'base-september' ? 'Planificación base provisional. ' : 'SIMULACIÓN provisional ' + d.scenario + '. ') + value.description + ' ' + (partial ? 'El período contiene Tipos o meses sin trayectoria completa; no representa un total completo. ' : '')
          + 'Los saldos no se suman; el residual de ingresos permanece separado a nivel Marca/Clase. ' + d.revision };
    }
    return { ...row, periodCells };
  });
}

/** Display-only reconciliation. Amounts are read verbatim from the existing joint simulation. */
export function replenishmentIncomeSummary(d: JointReplenishment | null, scope: GtcHistoryFilters) {
  if (!d || !d.months.length || scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL
    || d.brand !== scope.brand || d.className !== scope.className || d.year !== scope.year) return null;
  const parse = (value: string | null) => {
    if (value === null) return null;
    try { const n = inventoryUnits(value, 9); return n >= 0n ? n : null; } catch { return null; }
  };
  const universe = [...new Map(d.months.flatMap(m => m.rows.map(r => [r.id, r] as const))).values()];
  const missingCostGroups = universe.filter(g => d.months.some(m => {
    const row = m.rows.find(r => r.id === g.id); return !row || parse(row.cost) === null;
  })).map(g => g.gender + ' / ' + g.type);
  const failures = new Set<string>();
  const months = [...d.months].sort((a, b) => a.month - b.month).map(m => {
    for (const row of m.rows) if (row.state === 'infeasible') failures.add(row.id);
    const selected = selectedReplenishment(d, scope, m.month)!;
    const general = parse(m.budget), assigned = parse(m.assigned), residual = parse(m.residual);
    const minimumAssigned = d.allocationPolicy === 'future-coverage' ? parse(m.minimumAssigned ?? null) : null;
    const additionalAssigned = d.allocationPolicy === 'future-coverage' ? parse(m.additionalAssigned ?? null) : null;
    const splitCompatible = d.allocationPolicy !== 'future-coverage' || minimumAssigned !== null && additionalAssigned !== null && assigned === minimumAssigned + additionalAssigned;
    const reconciled = splitCompatible && general !== null && assigned !== null && residual !== null && general === assigned + residual;
    const denominator = reconciled && general !== null && general > 0n ? general : null;
    const nonviableGroups = m.rows.filter(r => r.state === 'infeasible' || r.state === 'blocked' && failures.has(r.id)).length;
    const viableGroups = m.rows.filter(r => r.state === 'provisional').length;
    return {
      month: m.month, general: reconciled ? m.budget : null, assigned: reconciled ? m.assigned : null,
      residual: reconciled ? m.residual : null, reconciled,
      minimumAssigned: reconciled ? m.minimumAssigned ?? null : null, additionalAssigned: reconciled ? m.additionalAssigned ?? null : null,
      assignedPercent: denominator === null ? null : Number(assigned!) / Number(denominator) * 100,
      residualPercent: denominator === null ? null : Number(residual!) / Number(denominator) * 100,
      localAssigned: selected.receipts, localViable: selected.valid.length, localTotal: selected.selected.length,
      localPartial: selected.partial, localInfeasible: selected.infeasible,
      totalGroups: m.rows.length, viableGroups, nonviableGroups, incompleteGroups: m.rows.length - viableGroups - nonviableGroups,
      shortfall: m.shortfall, origin: m.origin,
      originLabel: d.scenario === 'base-september' && m.month === 10 ? /referencia histórica (2024|2025)/.exec(m.origin)?.[0] ?? 'Sin ancla compatible' : m.month === 10 ? d.scenario === 'O2' ? 'Mínimo hipotético · O2' : 'Cero supuesto · O1'
        : /Patrón BigQuery|Histórico BigQuery/.test(m.origin) ? m.origin.replace(/Patrón BigQuery|Histórico BigQuery/, 'Estimación histórica')
        : /manual/i.test(m.origin) ? 'Supuesto manual del plan general'
        : /Plan guardado/.test(m.origin) ? 'Plan general guardado' : m.budget === null ? 'Sin ancla compatible' : 'Plan general',
      targetAvailableGroups: m.rows.filter(r => r.state === 'provisional' && r.target !== null).length,
      targetGap: m.targetGap,
      coverageLimited: d.coverageDays > 0 && m.rows.some(r => r.state === 'provisional' && r.target === null),
    };
  });
  return { brand: d.brand, className: d.className, scenario: d.scenario, coverageDays: d.coverageDays, allocationPolicy: d.allocationPolicy,
    totalGroups: universe.length, completeCostGroups: universe.length - missingCostGroups.length, missingCostGroups,
    localLabel: [scope.gender, scope.type].filter(v => v !== GTC_ALL).map(v => { try { return String(JSON.parse(v)); } catch { return v; } }).join(' / '), months };
}

/** Accounting view only: sums the existing ledger, including grants to infeasible groups. */
export function replenishmentIncomeOverview(d: JointReplenishment | null, scope: GtcHistoryFilters, anchor?: ReceiptScenarioAnchor | null) {
  const base = replenishmentIncomeSummary(d, scope);
  if (!base || !d) return null;
  const expected = [10, 11, 12];
  const parse = (value: string | number | null | undefined): bigint | null => {
    if (value === null || value === undefined) return null;
    try { const n = inventoryUnits(value, 9); return n >= 0n ? n : null; } catch { return null; }
  };
  const money = (value: bigint) => inventoryMoney(value, 9);
  const ratio = (value: string | null, general: string | null) => {
    const n = parse(value), denominator = parse(general);
    return n === null || denominator === null || denominator === 0n ? null : Number(n) / Number(denominator) * 100;
  };
  const ledger = (rows: ReplenishmentRow[], field: 'receipts' | 'minimumAssigned' | 'additionalAssigned') => {
    const values = rows.map(r => r[field]), known = values.filter(v => v !== null && v !== undefined);
    return { valid: known.every(v => parse(v) !== null), known: known.length, partial: known.length !== rows.length,
      value: known.reduce<bigint>((n, v) => n + (parse(v) ?? 0n), 0n) };
  };
  let anchorMatches = false;
  try {
    const used = JSON.parse(d.revision)[6] as ReceiptScenarioAnchor | null;
    anchorMatches = !!anchor && anchor.ready && anchor.source === 'effective-v2-general-plan' && anchor.unit === 'MMCLP'
      && anchor.brand === d.brand && anchor.className === d.className && anchor.year === d.year && !!anchor.id && used?.id === anchor.id;
  } catch { /* No structured source classification without a matching anchor. */ }
  const months = expected.map(month => {
    const entries = d.months.filter(m => m.month === month), raw = entries[0], prior = base.months.find(m => m.month === month);
    const grants = ledger(raw?.rows ?? [], 'receipts');
    const split = d.allocationPolicy !== 'future-coverage' || !!raw
      && (['minimumAssigned', 'additionalAssigned'] as const).every(field => {
        const part = ledger(raw.rows, field);
        return part.valid && part.value === parse(raw[field]);
      });
    const uniqueGroups = !!raw && new Set(raw.rows.map(r => r.id)).size === raw.rows.length
      && raw.rows.every(r => r.id === JSON.stringify([r.gender, r.type]));
    const reconciled = entries.length === 1 && uniqueGroups && !!prior?.reconciled && grants.valid && grants.value === parse(raw.assigned) && split;
    const general = reconciled ? prior!.general : null, assigned = reconciled ? prior!.assigned : null;
    const residual = reconciled ? prior!.residual : null;
    const minimumAssigned = reconciled ? prior!.minimumAssigned : null, additionalAssigned = reconciled ? prior!.additionalAssigned : null;
    const candidates = anchorMatches ? anchor!.months.filter(m => m.month === month) : [];
    const source = candidates.length === 1 ? candidates[0] : null;
    let sourceMatches = false;
    try { sourceMatches = !!source && source.value !== null && parse(quantizeInventorySource(source.value, 9).value) === parse(raw?.budget); } catch { /* Unknown source amount. */ }
    const sourceKind = sourceMatches ? source!.kind : 'unverified';
    const referenceYear = sourceKind === 'general-reference' ? source?.reference?.year ?? null : null;
    const sourceLabel = referenceYear !== null ? 'Referencia histórica ' + referenceYear
      : sourceKind === 'estimated-history' ? 'Promedio histórico 2024 y 2025 · estimación provisional' : sourceKind === 'manual' ? 'Edición del plan general' : sourceKind === 'saved-plan' ? 'Plan general guardado'
        : sourceKind === 'pending' ? 'Fuente pendiente' : 'Procedencia sin clasificación verificada';
    const selected = (raw?.rows ?? []).filter(r => JSON.stringify(r.gender) === scope.gender && (scope.type === GTC_ALL || JSON.stringify(r.type) === scope.type));
    const local = ledger(selected, 'receipts');
    return { month, general, assigned, residual, minimumAssigned, additionalAssigned, reconciled,
      assignedPercent: ratio(assigned, general), residualPercent: ratio(residual, general),
      minimumPercent: ratio(minimumAssigned, general), additionalPercent: ratio(additionalAssigned, general),
      state: !reconciled ? 'pending' as const : prior!.nonviableGroups ? 'infeasible' as const : prior!.incompleteGroups ? 'partial' as const : 'provisional' as const,
      reason: entries.length !== 1 ? 'Mes ausente o duplicado; no se completa con cero.'
        : !reconciled ? 'Importes o atribuciones sin conciliación verificable; no se fabrica una proporción.'
          : prior!.nonviableGroups ? 'Incluye ingresos numéricos atribuidos a grupos no viables; se conservan en la conciliación.'
            : prior!.incompleteGroups ? 'Conciliación financiera disponible; simulación parcial por grupos sin información suficiente.' : 'Conciliación provisional disponible.',
      viableGroups: prior?.viableGroups ?? 0, nonviableGroups: prior?.nonviableGroups ?? 0, incompleteGroups: prior?.incompleteGroups ?? base.totalGroups,
      shortfall: raw?.shortfall ?? null, targetGap: raw?.targetGap ?? null, targetAvailableGroups: prior?.targetAvailableGroups ?? 0,
      origin: raw?.origin ?? 'Sin ancla disponible.', sourceKind, referenceYear, sourceLabel,
      localAssigned: selected.length && local.known && local.valid ? money(local.value) : null,
      localPartial: !selected.length || local.partial, localViable: prior?.localViable ?? 0, localTotal: selected.length,
    };
  });
  const included = months.filter(m => m.reconciled);
  const fields = ['general', 'assigned', 'residual', 'minimumAssigned', 'additionalAssigned'] as const;
  const totals = Object.fromEntries(fields.map(field => [field, included.length && included.every(m => parse(m[field]) !== null)
    ? money(included.reduce((n, m) => n + parse(m[field])!, 0n)) : null])) as Record<typeof fields[number], string | null>;
  const state = included.length === expected.length ? 'complete' as const : included.length ? 'partial' as const : 'pending' as const;
  const references = [...new Set(months.map(m => m.referenceYear).filter(y => y !== null))];
  const historical = months.every(m => m.sourceKind === 'general-reference' && m.referenceYear !== null);
  const sourceLabel = historical ? 'Referencia histórica ' + references.join(' / ') + '. Estimación de ingresos, no recepciones confirmadas de ' + d.year + '.'
    : 'Procedencia por mes: ' + [...new Set(months.map(m => m.sourceLabel))].join(' · ') + '. No certifica recepciones físicas.';
  return { ...base, year: d.year, months, approval: 'not-validated' as const, sourceLabel,
    period: { startMonth: 10, endMonth: 12, expectedMonths: expected.length },
    totals: { ...totals, state, includedMonths: included.map(m => m.month), missingMonths: months.filter(m => !m.reconciled).map(m => m.month),
      assignedPercent: ratio(totals.assigned, totals.general), residualPercent: ratio(totals.residual, totals.general),
      minimumPercent: ratio(totals.minimumAssigned, totals.general), additionalPercent: ratio(totals.additionalAssigned, totals.general) } };
}
