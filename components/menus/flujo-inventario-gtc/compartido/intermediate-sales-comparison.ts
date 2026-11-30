import type { GtcHistoryFilters } from './gtc-history-model';
import type { IntermediateIndicator, IntermediateIndicatorPeriod, IntermediateIndicatorUniverse } from './intermediate-planning-adapter';
import type { CommercialReferenceEvaluation, IntermediateVariationPoint, intermediateSalesVariation } from './intermediate-sales-variation';

export interface CommercialComparisonAmount {
  value: number | null;
  unit: 'MMCLP';
  state: CommercialReferenceEvaluation;
  reason: string;
  provenance: string;
}
export interface IntermediateSalesComparison {
  context: GtcHistoryFilters;
  period: IntermediateIndicatorPeriod;
  currentYear: number;
  referenceYear: number | null;
  visibleSales: CommercialComparisonAmount;
  comparableSales: CommercialComparisonAmount;
  referenceSales: CommercialComparisonAmount;
  difference: CommercialComparisonAmount;
  variation: { value: number | null; availability: IntermediateIndicator['availability']; reason: string };
  availability: IntermediateIndicator['availability'];
  comparisonValidated: boolean;
  referenceEvaluation: CommercialReferenceEvaluation;
  referenceEvaluationByMonth: Array<{ year: number; month: number; state: CommercialReferenceEvaluation }>;
  universe: { visible: IntermediateIndicatorUniverse | null; comparable: IntermediateIndicatorUniverse | null; same: boolean | null };
  membersByMonth: IntermediateIndicatorUniverse['membersByMonth'];
  provenance: string[];
  referenceSource: { table: string; revision: string } | null;
  revision: string;
  warnings: string[];
  pendingReasons: { comparison: string | null; visible: string | null; comparable: string | null; reference: string | null; difference: string | null; variation: string | null };
  partial: boolean;
  provisional: boolean;
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const copyUniverse = (u: IntermediateIndicatorUniverse | undefined): IntermediateIndicatorUniverse | null => u ? ({
  ...u, selectedIds: [...u.selectedIds], includedIds: [...u.includedIds], membersByMonth: u.membersByMonth.map(m => ({ ...m, ids: [...m.ids] })),
}) : null;

/** Exposes the already computed comparison. Only the signed monetary difference is new arithmetic. */
export function presentIntermediateSalesComparison(input: {
  scope: GtcHistoryFilters; period: IntermediateIndicatorPeriod;
  visible: IntermediateIndicator | null; percentage: IntermediateIndicator | null;
  comparison: ReturnType<typeof intermediateSalesVariation>;
  referenceSource: IntermediateSalesComparison['referenceSource']; revision: string;
}): IntermediateSalesComparison {
  const { scope, period, visible, percentage, comparison } = input;
  const point: IntermediateVariationPoint | undefined = period.kind === 'month' ? comparison?.months.find(p => p.month === period.month)
    : comparison?.periods.find(p => p.period === period.period);
  const start = period.kind === 'month' ? period.month : period.period === 2 ? 7 : 1;
  const end = period.kind === 'month' ? period.month : period.period === 1 ? 6 : 12;
  const points = comparison?.months.filter(p => p.month! >= start && p.month! <= end) ?? [];
  const provenance = point?.provenance ?? percentage?.provenance ?? 'Comparación comercial no disponible.';
  const reason = point?.reason || 'Falta una comparación comercial validada para este período.';
  const validated = !!point?.comparison.validated && points.length === end - start + 1 && finite(point.currentSales) && finite(point.referenceSales);
  const amount = (value: number | null | undefined, state: CommercialReferenceEvaluation, why: string, source = provenance): CommercialComparisonAmount =>
    ({ value: finite(value) ? value : null, unit: 'MMCLP', state: finite(value) ? 'available' : state === 'available' ? 'not-evaluated' : state, reason: why, provenance: source });
  const visibleSales = amount(visible?.value, visible?.availability === 'invalid' || visible?.availability === 'source-error' ? 'invalid' : 'not-evaluated',
    visible?.pendingReason?.provenance ?? visible?.provenance ?? reason, visible?.provenance);
  // Pending currentSales may be a display fallback. It is never published as a validated numerator.
  const comparableSales = amount(validated ? point!.currentSales : null, 'not-evaluated', reason);
  const referenceSales = amount(validated ? point!.referenceSales : null, point?.comparison.referenceState ?? 'not-evaluated', reason);
  const candidate = validated ? point!.currentSales! - point!.referenceSales! : null;
  const difference = amount(candidate, candidate !== null && !finite(candidate) ? 'invalid' : 'not-evaluated',
    validated ? 'Venta comparable actual menos referencia original del mismo universo; sin redondeo de presentación.' : reason);
  const visibleUniverse = copyUniverse(visible?.universe), comparableUniverse = copyUniverse(percentage?.universe);
  const same = !validated ? null : !!visibleUniverse && !!comparableUniverse && visibleUniverse.membersByMonth.length === comparableUniverse.membersByMonth.length
    && comparableUniverse.membersByMonth.every(m => {
      const other = visibleUniverse.membersByMonth.find(v => v.year === m.year && v.month === m.month);
      return !!other && other.ids.length === m.ids.length && m.ids.every(id => other.ids.includes(id));
    });
  const warnings = [...new Set([...(point?.warnings ?? []), visible?.warning, percentage?.warning,
    ...(validated && !same ? ['La venta visible y la comparación no tienen el mismo universo. Se conservan separados los importes y sus miembros por mes.'] : []),
  ].filter((text): text is string => !!text))];
  const variationValue = point?.value ?? null;
  return { context: { ...scope }, period: { ...period }, currentYear: scope.year, referenceYear: comparison?.referenceYear ?? null,
    visibleSales, comparableSales, referenceSales, difference,
    variation: { value: variationValue, availability: point?.availability ?? percentage?.availability, reason },
    availability: point?.availability ?? percentage?.availability,
    comparisonValidated: validated, referenceEvaluation: point?.comparison.referenceState ?? 'not-evaluated',
    referenceEvaluationByMonth: points.map(p => ({ year: comparison!.referenceYear, month: p.month!, state: p.comparison.referenceState })),
    universe: { visible: visibleUniverse, comparable: comparableUniverse, same },
    membersByMonth: comparableUniverse?.membersByMonth.map(m => ({ ...m, ids: [...m.ids] })) ?? [],
    provenance: [...new Set([visible?.provenance, provenance].filter((p): p is string => !!p))],
    referenceSource: input.referenceSource ? { ...input.referenceSource } : null, revision: input.revision, warnings,
    pendingReasons: { comparison: validated ? null : reason, visible: visibleSales.value === null ? visibleSales.reason : null,
      comparable: comparableSales.value === null ? reason : null, reference: referenceSales.value === null ? reason : null,
      difference: difference.value === null ? difference.reason : null, variation: variationValue === null ? reason : null },
    partial: point?.partial ?? true, provisional: !!visible?.provisional || !!percentage?.provisional,
  };
}
