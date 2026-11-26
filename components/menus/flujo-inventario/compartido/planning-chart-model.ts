export interface PlanningChartMonth {
  year: number;
  month: number;
  closing: number | null;
  receipts: number | null;
  cost: number | null;
}
export type PlanningChartMetric = 'closing' | 'receipts' | 'cost';

const finite = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

// Charts use the same calendar as the sheet, even when only one indicator is available.
export function planningChartMonths(rows: readonly PlanningChartMonth[], year: number): PlanningChartMonth[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const matches = rows.filter(row => row.year === year && row.month === month);
    const row = matches.length === 1 ? matches[0] : undefined;
    return { year, month, closing: finite(row?.closing) ? row.closing : null,
      receipts: finite(row?.receipts) ? row.receipts : null, cost: finite(row?.cost) ? row.cost : null };
  });
}

export function planningChartSegments(rows: readonly PlanningChartMonth[]): PlanningChartMonth[][] {
  const segments: PlanningChartMonth[][] = [];
  let current: PlanningChartMonth[] = [];
  for (const row of rows) {
    if (row.closing === null) { current = []; continue; }
    if (current.length === 0 || row.month !== current[current.length - 1].month + 1) {
      current = []; segments.push(current);
    }
    current.push(row);
  }
  return segments;
}

export function planningChartScale(values: ReadonlyArray<number | null>) {
  const available = values.filter(finite);
  const low = Math.min(0, ...available), high = Math.max(0, ...available);
  const rawStep = (high - low || 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].find(candidate => candidate * magnitude >= rawStep)! * magnitude;
  const minimum = Math.floor(low / step) * step;
  const maximum = high === low ? minimum + step * 4 : Math.ceil(high / step) * step;
  const count = Math.round((maximum - minimum) / step);
  const ticks = Array.from({ length: count + 1 }, (_, index) => Number((minimum + step * index).toPrecision(12)));
  return { minimum, maximum, ticks };
}

// Shared coordinates keep the website and the presentation's closing dashboard identical.
export function comparisonChartLayout(current: readonly (number | null)[], previous: readonly (number | null)[]) {
  const hasData = [...current, ...previous].some(value => value !== null);
  const scale = planningChartScale([...current, ...previous]);
  const left = 16, right = 624, top = 34, bottom = hasData ? 270 : 80;
  const columnWidth = (right - left) / 12, barWidth = columnWidth * 0.78;
  const x = (month: number) => left + (month - 0.5) * columnWidth;
  const y = (value: number) => bottom - (value - scale.minimum) / (scale.maximum - scale.minimum) * (bottom - top);
  const points = current.map((value, index) => {
    const prior = previous[index] ?? null, zero = y(0);
    const priorHeight = prior === null ? 0 : Math.abs(y(prior) - zero);
    const priorLabelY = prior !== null && prior < 0 ? zero + Math.min(Math.max(priorHeight / 2, 15), 20)
      : zero - Math.min(Math.max(priorHeight / 2, 12), 18);
    const currentLabelY = value !== null && value < 0 ? Math.max(y(value), y(Math.min(prior ?? 0, 0))) + 20
      : Math.min(y(Math.max(value ?? 0, prior ?? 0)) - 13, priorLabelY - 24);
    const priorLabel = prior === null ? '—' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(prior);
    return { zero, priorHeight, priorInset: value !== null && prior !== null ? 2 : 0,
      priorLabelY, currentLabelY, priorLabel, badgeWidth: Math.min(columnWidth - 4, Math.max(28, priorLabel.length * 7 + 12)) };
  });
  return { hasData, left, right, bottom, columnWidth, barWidth, x, y, points };
}
