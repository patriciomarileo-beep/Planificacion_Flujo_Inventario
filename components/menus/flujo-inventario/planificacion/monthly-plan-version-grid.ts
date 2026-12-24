import type { AnnualPlanVersion } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { calculateAnnual, calculateSemester } from '../compartido/semester-totals';
import type { PlanningPeriod, SemesterRule } from '../compartido/semester-totals';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import { planningActualOrigin } from '../compartido/planning-actuals';
import { showRoyalty } from '@/lib/menus/flujo-inventario/planificacion/royalty-visibility';
import { receiptCollectionName } from '../compartido/receipt-collection-name';

const finite = (raw: number | null | undefined): raw is number => typeof raw === 'number' && Number.isFinite(raw);
export function versionAccountingSource(version: AnnualPlanVersion) {
  return { source: 'bigquery' as const, brand: version.brand, className: version.className, year: version.year,
    table: 'Versión ' + version.id, scenario: `${version.year}E`, executionDate: version.createdAt,
    months: version.months.map(point => ({ month: point.month, value: point.accountingMarginAmount, records: point.accountingMarginAmount === null ? 0 : 1 })),
  };
}

export function monthlyPlanVersionGrid(version: AnnualPlanVersion): MonthlyGridRow[] {
  const months = version.months;
  const provenance = `Versión ${version.id}. Guardada por ${version.createdBy} el ${version.createdAt}. Valores guardados de solo lectura.`;
  const cell = (value: number | null, unit: MonthlyValueCell['unit'], detail = ''): MonthlyValueCell => ({
    kind: 'value', value, unit, provenance: provenance + ' ' + detail, focusable: true,
    negative: value !== null && value < 0, ...(unit === 'days' ? { dayDecimals: 0 as const } : {}),
  });
  const series = (field: 'sales' | 'cost' | 'opening' | 'closing' | 'receipts' | 'adjustments' | 'previousYearSales') =>
    months.map(point => ({ month: point.month, value: point[field] }));
  const periods = (read: (period: PlanningPeriod) => MonthlyValueCell) => ({ 1: read(1), 2: read(2), year: read('year') });
  const business = (field: 'sales' | 'cost' | 'margin') => {
    const names = [...new Set(months.flatMap(point => point.businessDetails?.map(entry => entry.name) ?? []))];
    return names.map(name => ({ id: JSON.stringify([field, name]), label: name ?? 'Sin negocio informado', hierarchy: true,
      description: 'Detalle por negocio de la versión guardada; solo lectura.', months: months.map(point => point.month),
      cells: months.map(point => cell(point.businessDetails?.find(entry => entry.name === name)?.[field] ?? null, field === 'margin' ? 'margin' : 'money')),
      semester: field === 'margin' ? { rule: 'margin' as const,
        sales: months.map(point => ({ month: point.month, value: point.businessDetails?.find(entry => entry.name === name)?.sales ?? null })),
        cost: months.map(point => ({ month: point.month, value: point.businessDetails?.find(entry => entry.name === name)?.cost ?? null })),
      } : { rule: 'sum' as const, values: months.map(point => ({ month: point.month, value: point.businessDetails?.find(entry => entry.name === name)?.[field] ?? null })) },
    }));
  };
  const receiptCollections = () => {
    const names = [...new Set(months.flatMap(point => point.receiptCollectionDetails?.map(entry => receiptCollectionName(entry.collection)) ?? []))];
    const collectionValue = (point: typeof months[number], name: string | null) => {
      const entries = (point.receiptCollectionDetails ?? []).filter(entry => receiptCollectionName(entry.collection) === name);
      return entries.length ? entries.reduce((sum, entry) => sum + entry.value, 0) : null;
    };
    return names.map(name => ({ id: JSON.stringify(['receipt-collection', name]), label: name ?? 'Sin colección', hierarchy: true,
      description: 'Ingresos por colección de la versión guardada; solo lectura.', months: months.map(point => point.month),
      cells: months.map(point => ({ ...cell(collectionValue(point, name), 'money'),
        showEmptyLabel: true, emptyLabel: '—' })),
      semester: { rule: 'sum' as const, values: months.map(point => ({ month: point.month,
        value: collectionValue(point, name) })) },
    }));
  };
  const row = (field: 'sales' | 'variation' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing', label: string,
    unit: MonthlyValueCell['unit'], semester: SemesterRule): MonthlyGridRow => ({
    id: field, label, unit: unit === 'money' ? 'MM CLP' : '%', kind: 'reference', semester,
    cells: months.map(point => {
      const origin = field === 'sales' ? point.salesOrigin : field === 'cost' ? point.costOrigin : field === 'margin' ? point.marginOrigin : field === 'receipts' ? point.receiptsOrigin : point.sourceLabel;
      return { ...cell(point[field], unit, origin ?? ''),
        originData: ['sales', 'cost', 'margin'].includes(field) ? planningActualOrigin(point[field], origin ?? '') : undefined };
    }),
    ...(field === 'sales' || field === 'margin' || field === 'cost' ? { breakdown: business(field) } : {}),
  });
  const rows: MonthlyGridRow[] = [
    { ...row('sales', 'Venta neta proyectada', 'money', { rule: 'sum', values: series('sales') }), groupStart: 'commercial', emphasis: 'sales' },
    row('variation', 'Variación vs. referencia', 'percent', { rule: 'variation', sales: series('sales'), reference: series('previousYearSales') }),
    row('margin', 'Margen estimado (%)', 'margin', { rule: 'margin', sales: series('sales'), cost: series('cost') }),
  ];
  const royaltyValue = (point: typeof months[number]) => {
    if (finite(point.royalty)) return point.royalty;
    if (!finite(point.accountingMarginPct) || !finite(point.margin)) return null;
    const result = point.accountingMarginPct - point.margin;
    return finite(result) ? result : null;
  };
  const royaltySource = { ...versionAccountingSource(version), months: months.map(point => {
    const royalty = royaltyValue(point);
    return { month: point.month, value: finite(royalty) && finite(point.sales) ? royalty * point.sales / 100 : null,
      records: finite(royalty) && finite(point.sales) ? 1 : 0 };
  }) };
  if (showRoyalty(version.brand, version.className)) rows.push({ id: 'royalty', label: 'Royalty %', unit: '%', hideUnit: true, kind: 'reference',
    cells: months.map(point => ({ ...cell(royaltyValue(point), 'margin', finite(point.royalty) ? 'Royalty guardado en la versión.'
      : 'Sin royalty guardado: se calcula como margen contable menos margen estimado de la versión.'), showEmptyLabel: true, emptyLabel: '—' })),
    periodCells: periods(period => {
      const result = accountingMarginPeriod(royaltySource, version.year, series('sales'), period);
      return { ...cell(result.value, 'margin', `Royalty ponderado por venta. ${result.count}/${result.expected} meses comparables.`),
        showEmptyLabel: true, emptyLabel: '—' };
    }),
  });
  if (months.some(point => point.accountingMarginAmount !== null || point.accountingMarginPct !== null)) {
    rows.push({ id: 'accounting-margin', label: 'Margen Contable (%)', unit: '%', hideUnit: true, kind: 'reference',
      cells: months.map(point => cell(point.accountingMarginPct, 'margin')),
      periodCells: periods(period => {
        const result = accountingMarginPeriod(versionAccountingSource(version), version.year, series('sales'), period);
        return cell(result.value, 'margin', `Margen contable agregado de la versión. ${result.count}/${result.expected} meses comparables.`);
      }),
    });
  }
  rows.push(
    { ...row('opening', 'Stock inicial', 'money', { rule: 'opening', values: series('opening') }), groupStart: 'inventory' },
    { ...row('receipts', 'Ingresos', 'money', { rule: 'sum', values: series('receipts') }), breakdown: receiptCollections() },
    row('adjustments', 'Ajustes previstos', 'money', { rule: 'sum', values: series('adjustments') }),
    row('cost', 'Salidas a costo', 'money', { rule: 'sum', values: series('cost') }),
    { ...row('closing', 'Stock final proyectado', 'money', { rule: 'closing', values: series('closing') }), emphasis: 'closing' },
  );
  const indicator = (field: 'inventoryDays' | 'coverageDays' | 'gmroi', id: string, label: string): MonthlyGridRow => ({
    id, label, unit: field === 'gmroi' ? 'Veces' : 'Días', kind: 'reference',
    cells: months.map(point => cell(point[field], field === 'gmroi' ? 'ratio' : 'days')),
    periodCells: periods(period => {
      const selected = months.filter(point => period === 'year' || (point.month <= 6 ? 1 : 2) === period);
      const values = selected.map(point => point[field]);
      const expected = period === 'year' ? 12 : 6;
      const candidate = field === 'inventoryDays'
        ? values.length === expected && values.every(finite) ? values.reduce((sum, value) => sum + value, 0) / expected : null
        : months.find(point => point.month === (period === 1 ? 6 : 12))?.[field] ?? null;
      return cell(finite(candidate) ? candidate : null, field === 'gmroi' ? 'ratio' : 'days',
        field === 'inventoryDays' ? 'Promedio de los valores mensuales guardados del período, sin redondeo previo.' : 'Indicador de cierre guardado de junio o diciembre.');
    }),
  });
  rows.push({ ...indicator('inventoryDays', 'financial-days', 'Días Financieros'), groupStart: 'ratios' },
    indicator('coverageDays', 'coverage-days', 'Días Cobertura'), indicator('gmroi', 'gmroi', 'GMROI'));
  // Resolve these totals exclusively from the amounts stored in this version.
  for (const entry of rows) if (entry.semester) {
    entry.periodCells = periods(period => {
      const result = period === 'year' ? calculateAnnual(entry.semester) : calculateSemester(entry.semester, period);
      const unit = entry.id === 'margin' ? 'margin' : entry.id === 'variation' ? 'percent' : 'money';
      return cell(result.value, unit, result.description);
    });
  }
  return rows;
}
