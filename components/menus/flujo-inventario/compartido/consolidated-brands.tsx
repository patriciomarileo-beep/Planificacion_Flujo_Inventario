'use client';

import { memo, useCallback, useMemo, useState } from 'react';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { allBrandsCalendars } from './all-brands-calendars';
import { ConsolidatedAccountingHistory } from './consolidated-accounting-history';
import { ProyeccionesFlujoInventario } from './flujo-inventario-proyecciones';
import type { ConsolidationSnapshot } from './flujo-inventario-proyecciones';
import { MonthlyPlanningGrid, MonthlyPlanningReferenceRow, periodValueCell } from '../planificacion/monthly-planning-grid';
import type { MonthlyReadonlyRow } from '../planificacion/monthly-planning-grid';
import type { SemesterRule } from './semester-totals';
import { accountingMarginRow } from '../planificacion/accounting-margin-row';
import { accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { DashboardFlujoInventario } from '../reporteria/flujo-inventario-dashboard';
import { consolidateCollectionPurchases } from '../reporteria/consolidated-collection-purchases';
import { collectionPurchasesFromMonthlyPlan } from '../reporteria/collection-purchases-plan';
import { ConsolidatedPurchasesLoader } from '../reporteria/consolidated-purchases-loader';
import type { ConsolidatedPurchasesState } from '../reporteria/consolidated-purchases-loader';
import { scenarioYearMonths } from './scenario-year';
import { LoadingStatus } from './loading-status';
import { summarizePlan } from './planning-model';
import { formatPlanningMargin, formatPlanningMoney } from './planning-number-format';
import { receiptCollectionRows } from './receipt-collection-rows';
import styles from './flujo-inventario.module.css';

type CatalogItem = { brand: string; className: string; year: number };
const BrandCollector = memo(ProyeccionesFlujoInventario);
type Field = 'sales' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing';
const definitions: Array<{ id: Field; label: string; unit: string; rule: 'sum' | 'opening' | 'closing' | 'margin' }> = [
  { id: 'sales', label: 'Venta neta proyectada', unit: 'MM CLP', rule: 'sum' },
  { id: 'margin', label: 'Margen estimado (%)', unit: '%', rule: 'margin' },
  { id: 'opening', label: 'Stock inicial', unit: 'MM CLP', rule: 'opening' },
  { id: 'receipts', label: 'Ingresos', unit: 'MM CLP', rule: 'sum' },
  { id: 'adjustments', label: 'Ajustes', unit: 'MM CLP', rule: 'sum' },
  { id: 'cost', label: 'Salidas a costo', unit: 'MM CLP', rule: 'sum' },
  { id: 'closing', label: 'Stock final proyectado', unit: 'MM CLP', rule: 'closing' },
];

export function ConsolidatedBrands({ brands, className, year, catalog, view = 'planning' }: {
  brands: string[]; className: string; year: number; catalog: CatalogItem[]; view?: 'planning' | 'dashboard';
}) {
  const [snapshots, setSnapshots] = useState<Record<string, ConsolidationSnapshot>>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [comparisonYears, setComparisonYears] = useState<number[]>([]);
  const [showBudget, setShowBudget] = useState(false);
  const [showBudgetMargin, setShowBudgetMargin] = useState(false);
  const [showReceiptCollections, setShowReceiptCollections] = useState(false);
  const [purchases, setPurchases] = useState<ConsolidatedPurchasesState>({ loading: true, error: null, responses: null });
  const [purchaseAttempt, setPurchaseAttempt] = useState(0);
  const receivePurchases = useCallback((state: ConsolidatedPurchasesState) => setPurchases(state), []);
  const receive = useCallback((snapshot: ConsolidationSnapshot) => setSnapshots(current => {
    if (JSON.stringify(current[snapshot.brand]) === JSON.stringify(snapshot)) return current;
    return { ...current, [snapshot.brand]: snapshot };
  }), []);
  const yearsByBrand = useMemo(() => {
    const years = new Map<string, Set<number>>();
    for (const item of catalog) {
      if ((className !== TOTAL_BRAND_VALUE && item.className !== className) || item.year < 2024 || item.year > 2026) continue;
      if (!years.has(item.brand)) years.set(item.brand, new Set());
      years.get(item.brand)!.add(item.year);
    }
    return new Map([...years].map(([brand, values]) => [brand, [...values].sort((a, b) => a - b)]));
  }, [catalog, className]);
  const noHistoricalYears = useMemo<number[]>(() => [], []);
  const allApplicable = brands.filter(brand => catalog.some(item => item.brand === brand
    && (className === TOTAL_BRAND_VALUE || item.className === className)));
  const failure = allApplicable.map(brand => snapshots[brand]).find(item => item?.error);
  const applicable = allApplicable.filter(brand => snapshots[brand]?.months);
  const ready = allApplicable.length > 0 && applicable.length === allApplicable.length;
  // Each brand issues several requests; bound concurrency while retaining completed subscriptions.
  const pending = new Set(allApplicable.filter(brand => !snapshots[brand]?.months).slice(0, 2));
  const mountedBrands = allApplicable.filter(brand => snapshots[brand]?.months || pending.has(brand));
  const collectors = mountedBrands.map(brand => <BrandCollector key={`${brand}|${attempts[brand] ?? 0}`} active readOnly brand={brand}
    className={className} historicalYears={yearsByBrand.get(brand) ?? noHistoricalYears} selectedYear={year} catalogLoading={false} catalogError={null}
    view="planning" onConsolidation={receive} />);
  const purchasesLoader = view === 'dashboard' && allApplicable.length > 0
    ? <ConsolidatedPurchasesLoader brands={allApplicable} className={className} year={year} attempt={purchaseAttempt} onUpdate={receivePurchases} /> : null;
  if (failure) return <>{collectors}{purchasesLoader}<div className={styles.warning} role="alert">No se pudo consolidar {failure.brand}: {failure.error}{' '}
    <button type="button" onClick={() => {
      setSnapshots(current => { const next = { ...current }; delete next[failure.brand]; return next; });
      setAttempts(current => ({ ...current, [failure.brand]: (current[failure.brand] ?? 0) + 1 }));
    }}>Reintentar</button></div></>;
  const progress = !ready ? <LoadingStatus title="Preparando información" completed={applicable.length} total={allApplicable.length}
    detail={applicable.length ? 'Vista parcial: los valores incluyen solo las marcas procesadas y se actualizarán al terminar.' : 'Consultando planes guardados y fuentes de datos.'}
    compact={applicable.length > 0} /> : null;
  if (!applicable.length) return <>{collectors}{purchasesLoader}{progress}</>;
  const months = allBrandsCalendars(applicable.map(brand => ({ brand, months: snapshots[brand].months! })), [year], { missingAsZero: true });
  const availableYears = [...new Set(applicable.flatMap(brand => Object.keys(snapshots[brand].comparisons ?? {}).map(Number)))]
    .filter(target => target < year && target >= year - 3).sort((a, b) => b - a);
  const historical = Object.fromEntries(availableYears.map(target => [target, allBrandsCalendars(applicable.map(brand => ({
    brand, months: snapshots[brand].comparisons?.[target] ?? [],
  })), [target], { missingAsZero: true })]));
  const budget = months.map(({ month }) => {
    const points = applicable.map(brand => snapshots[brand].budget?.find(item => item.year === year && item.month === month));
    const sum = (field: 'sales' | 'cost') => points.some(point => typeof point?.[field] === 'number' && Number.isFinite(point[field]))
      ? points.reduce<number>((total, point) => total + (typeof point?.[field] === 'number' && Number.isFinite(point[field]) ? point[field]! : 0), 0) : null;
    const sales = sum('sales'), cost = sum('cost');
    return { month, sales, cost, margin: sales !== null && sales !== 0 && cost !== null ? (sales - cost) / sales * 100 : null };
  });
  const periodSeries = (field: Field) => months.map(item => {
    const values = applicable.map(brand => snapshots[brand].months!.find(point => point.month === item.month)?.[field]);
    const total = values.reduce<number>((sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0), 0);
    return { month: item.month, value: Number.isFinite(total) ? total : null };
  });
  const rows: MonthlyReadonlyRow[] = definitions.map(({ id, label, unit, rule }) => {
    const semester: SemesterRule = rule === 'margin' ? { rule, sales: periodSeries('sales'), cost: periodSeries('cost') }
      : { rule, values: periodSeries(id) };
    const period = (selection: 1 | 2 | 'year') => {
      const cell = periodValueCell(semester, selection);
      const fields: Field[] = rule === 'margin' ? ['sales', 'cost'] : [id];
      const missing = applicable.flatMap(brand => {
        const missingMonths = months.filter(item => {
          if (selection !== 'year' && (item.month <= 6 ? 1 : 2) !== selection) return false;
          const source = snapshots[brand].months!.find(point => point.month === item.month);
          return fields.some(field => {
            const value = source?.[field];
            return typeof value !== 'number' || !Number.isFinite(value)
              || source?.missing.some(detail => detail.startsWith('Datos faltantes considerados cero:')
                && detail.split(':').at(-1)?.split(',').map(part => part.trim()).includes(field));
          });
        }).map(item => item.month);
        return missingMonths.length ? [`${brand}: ${missingMonths.join(', ')}`] : [];
      });
      return { ...cell, value: cell.value ?? 0, showEmptyLabel: false,
        provenance: cell.provenance + ' Los importes faltantes se consideran cero para este total.'
          + (missing.length ? ` Marcas y meses con datos faltantes: ${missing.join('; ')}.` : '')
          + (cell.value === null ? ' Sin base calculable: se muestra 0.' : '') };
    };
    const canCompare = ['sales', 'margin', 'receipts', 'cost', 'closing'].includes(id);
    const references = <>
      {((id === 'sales' && showBudget) || (id === 'margin' && showBudgetMargin)) && <MonthlyPlanningReferenceRow row={{
        id: `budget-${id}`, label: id === 'margin' ? `Margen estimado (%) · ${year} PPTO` : `${year} PPTO (provisorio)`,
        months: months.map(item => item.month),
        attributes: id === 'margin' ? { 'data-toolbox-margin-reference': `${year}_E` } : { 'data-toolbox-reference': `${year}_E` },
        semester: id === 'margin' ? { rule: 'margin', sales: budget.map(item => ({ month: item.month, value: item.sales })), cost: budget.map(item => ({ month: item.month, value: item.cost })) }
          : { rule: 'sum', values: budget.map(item => ({ month: item.month, value: item.sales })) },
        cells: budget.map(item => ({ kind: 'value', value: id === 'margin' ? item.margin : item.sales, unit: id === 'margin' ? 'margin' : 'money',
          provenance: 'PPTO de las marcas seleccionadas. Los importes faltantes se consideran cero; el margen se calcula sobre ventas y costos consolidados.' })),
      }} />}
      {canCompare && availableYears.filter(target => comparisonYears.includes(target)).map(target => {
        const points = historical[target];
        const series = (field: Field) => points.map(point => ({ month: point.month, value: point[field] }));
        return <MonthlyPlanningReferenceRow key={`${id}-${target}`} row={{ id: `${target}-${id}`, label: String(target),
          months: points.map(point => point.month), attributes: { 'data-history-indicator': id, 'data-history-year': target },
          semester: id === 'margin' ? { rule: 'margin', sales: series('sales'), cost: series('cost') }
            : { rule: id === 'closing' ? 'closing' : 'sum', values: series(id) },
          cells: points.map(point => ({ kind: 'value', value: point[id], unit: id === 'margin' ? 'margin' : 'money',
            provenance: point.sourceLabel ?? 'Comparación consolidada de marcas.' })),
        }} />;
      })}
    </>;
    const receiptSources = applicable.flatMap(brand => snapshots[brand].reportingInput?.receipts ? [snapshots[brand].reportingInput!.receipts!] : []);
    return { id, label, unit, kind: 'reference', semester, references,
      ...(id === 'receipts' ? {
        disclosure: { expanded: showReceiptCollections, onToggle: () => setShowReceiptCollections(current => !current), label: 'Desplegar ingresos por colección', text: 'Por colección' },
        breakdown: showReceiptCollections ? receiptCollectionRows(receiptSources, year, months.map(point => point.month)) : undefined,
        breakdownNote: !ready ? 'Detalle parcial: faltan marcas por cargar.'
          : 'Detalle por colección de las fuentes de inventario y reporte acumulativo, solo lectura. Puede diferir del total si este usa compras o ajustes manuales.',
      } : {}),
      cells: months.map(item => ({ kind: 'value', value: item[id], unit: id === 'margin' ? 'margin' : 'money',
        showEmptyLabel: true, emptyLabel: '—', provenance: item.sourceLabel ?? 'Consolidado de marcas' })),
      periodCells: { 1: period(1), 2: period(2), year: period('year') } };
  });
  const accountingSources = applicable.map(brand => snapshots[brand].accountingMargin);
  let consolidatedAccounting: AccountingMarginResponse | null = null;
  if (accountingSources.every(source => source?.year === year && source.scenario === `${year}E`)) {
    const base = accountingSources[0]!;
    const accounting = { ...base, brand: 'MARCAS SELECCIONADAS', className,
      months: months.map(item => {
        const points = accountingSources.map(source => source!.months.find(point => point.month === item.month));
        const amounts = points.map(point => point?.value);
        const total = amounts.reduce<number>((sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0), 0);
        return { month: item.month, value: Number.isFinite(total) ? total : null,
          records: points.reduce((sum, point) => sum + (point?.records ?? 0), 0) };
      }) };
    consolidatedAccounting = accounting;
    const accountingSales = months.map(item => {
      const amounts = applicable.map(brand => snapshots[brand].months!.find(point => point.month === item.month)?.sales);
      const total = amounts.reduce<number>((sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0), 0);
      return { month: item.month, value: Number.isFinite(total) ? total : null };
    });
    const row = accountingMarginRow(accounting, year, months.map(item => item.month), accountingSales, true);
    const provenance = 'Suma de los importes de margen contable de las marcas seleccionadas dividida por su venta consolidada. Los importes o ventas sin dato se consideran cero. Si la venta consolidada es cero, se muestra 0%. Sin redondeo previo.';
    if (row) rows.splice(2, 0, { ...row, description: provenance,
      references: <>{availableYears.filter(target => comparisonYears.includes(target)).map(target =>
        <ConsolidatedAccountingHistory key={target} brands={applicable} className={className} year={target} snapshots={snapshots} />)}</>,
      cells: row.cells.map((cell, index) => {
        const month = months[index].month;
        const missing = accountingSources.flatMap((source, i) => {
          const value = source!.months.find(point => point.month === month)?.value;
          return typeof value === 'number' && Number.isFinite(value) ? [] : [applicable[i]];
        });
        const missingSales = applicable.filter(brand => {
          const value = snapshots[brand].months!.find(point => point.month === month)?.sales;
          return typeof value !== 'number' || !Number.isFinite(value);
        });
        return { ...cell, value: cell.value ?? 0,
          provenance: provenance + (missing.length ? ` Margen contable sin dato, considerado cero: ${missing.join(', ')}.` : '')
            + (missingSales.length ? ` Venta sin dato, considerada cero: ${missingSales.join(', ')}.` : ''), showEmptyLabel: true };
      }),
      periodCells: row.periodCells && Object.fromEntries(Object.entries(row.periodCells).map(([key, cell]) => [key, { ...cell, value: cell.value ?? 0, provenance, showEmptyLabel: true }])) });
  }
  if (view === 'dashboard') {
    const previous = historical[year - 1] ?? scenarioYearMonths([], [], year - 1);
    const older = historical[year - 2] ?? scenarioYearMonths([], [], year - 2);
    const budgets = budget.map(item => ({ ...item, year }));
    const dates = [...new Set(applicable.map(brand => snapshots[brand].budgetExecutionDate).filter((date): date is string => Boolean(date)))];
    const commercialData = { year, current: months, previous, older, budget: budgets, budgetExecutionDate: dates.length === 1 ? dates[0] : null };
    const responses = ready ? purchases.responses?.map(source => {
      const snapshot = snapshots[source.brand], input = snapshot?.reportingInput;
      return collectionPurchasesFromMonthlyPlan(source, { brand: source.brand, className, year, months: snapshot?.months ?? [],
        plans: input?.plans ?? [], sourcedReceipts: input?.receipts ?? null, classMonths: input?.classMonths ?? [] });
    }) ?? [] : [];
    const validResponses = responses.filter((item): item is NonNullable<typeof item> => item !== null);
    const collectionPurchases = { loading: !ready || purchases.loading, error: ready ? purchases.error : null,
      response: ready && !purchases.loading && !purchases.error && validResponses.length === applicable.length
        ? consolidateCollectionPurchases(validResponses, className, year) : null,
      retry: () => setPurchaseAttempt(current => current + 1) };
    return <>{collectors}{purchasesLoader}{progress}
      <DashboardFlujoInventario brand="MARCAS SELECCIONADAS" className={className} year={year} rows={months}
        history={[]} scenarioMonths={[...previous, ...older, ...months]} comparisonCalendars={{ previous, older }}
        commercialData={commercialData} budgetMonths={budgets} accountingMargin={consolidatedAccounting}
        collectionPurchases={collectionPurchases} loading={!ready} />
    </>;
  }
  const summary = summarizePlan(months, year);
  const annualAccounting = accountingMarginPeriod(consolidatedAccounting, year, months.map(item => ({ month: item.month, value: item.sales })));
  const kpis = [
    { label: 'Venta proyectada del año', value: summary.sales, unit: 'MM CLP', detail: `Simulación ${year}` },
    { label: 'Margen contable del año', value: annualAccounting.value, unit: '%',
      detail: `Importe contable / venta · ${annualAccounting.count}/12 meses disponibles` },
    { label: 'Ingresos previstos del año', value: summary.receipts, unit: 'MM CLP', detail: `Simulación ${year}` },
    { label: 'Stock final de diciembre', value: summary.closing, unit: 'MM CLP', detail: `Simulación ${year}` },
  ];
  return <>{collectors}{progress}
    <section aria-label={`Resumen de planificacion ${year}`} className={`${styles.kpiGrid} ${styles.planningKpis}`}>
      {kpis.map(kpi => <div key={kpi.label} className={styles.kpi}
        data-accounting-margin-kpi={kpi.unit === '%' ? 'planning' : undefined}
        data-accounting-margin-value={kpi.unit === '%' ? kpi.value ?? undefined : undefined}>
        <span className={styles.kpiLabel}>{kpi.label}</span>
        <strong className={styles.planningKpiValue}>
          <span>{kpi.unit === '%' ? formatPlanningMargin(kpi.value !== null && Number.isFinite(kpi.value) ? kpi.value : 0)
            : formatPlanningMoney(kpi.value !== null && Number.isFinite(kpi.value) ? kpi.value : 0, 0)}</span>
          {kpi.value !== null && <small>{kpi.unit}</small>}
        </strong>
        <span className={styles.kpiDetail}>{!ready ? 'Vista parcial · Marcas en proceso' : kpi.value === null ? 'Sin datos suficientes: se muestra 0' : kpi.detail}</span>
      </div>)}
    </section>
    <MonthlyPlanningGrid mode="brand-total" readOnly year={year} months={months.map(item => ({ month: item.month }))}
      regionLabel="Hoja mensual consolidada de marcas" rows={rows} showComparisons
      comparisons={{ budgetYear: year, availableYears, selectedYears: comparisonYears, onYearsChange: setComparisonYears,
        toolbox: { enabled: budget.some(item => item.sales !== null), visible: showBudget, onChange: setShowBudget },
        toolboxMargin: { enabled: budget.some(item => item.margin !== null), visible: showBudgetMargin, onChange: setShowBudgetMargin } }} />
  </>;
}
