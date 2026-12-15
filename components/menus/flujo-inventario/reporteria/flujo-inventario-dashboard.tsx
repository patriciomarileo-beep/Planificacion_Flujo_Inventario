'use client';

import type { SourcedSalesValues, ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { InventoryMonth } from '../compartido/demo-data';
import { DashboardCostSummary } from './dashboard-cost-summary';
import { DashboardCommercialSummary } from './dashboard-commercial-summary';
import { DashboardCollectionPurchases } from './dashboard-collection-purchases';
import { DashboardFinancialSummary } from './dashboard-financial-summary';
import { ReportingPresentationDownload } from './reporting-presentation-download';
import type { CollectionPurchasesState } from '../compartido/use-collection-purchases';
import { PlanningCharts } from '../compartido/planning-charts';
import { planningHistoryCalendar } from '../compartido/planning-history-calendar';
import type { ScenarioMonth } from '../compartido/projection-model';
import { scenarioYearMonths } from '../compartido/scenario-year';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import styles from '../compartido/flujo-inventario.module.css';
import { monthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';

interface Props {
  accountingMargin?: AccountingMarginResponse | null;
  brand: string;
  className: string;
  loading?: boolean;
  warnings?: string[];
  unavailableYears?: readonly number[];
  commercialData?: MonthlySheetCommercialData;
  collectionPurchases?: CollectionPurchasesState;
  year: number;
  rows: CalendarScenarioMonth[];
  scenarioMonths: ScenarioMonth[];
  history: InventoryMonth[];
  sourcedSales?: SourcedSalesValues;
  sourcedCosts?: SourcedSalesValues;
  sourcedMargins?: SourcedSalesValues;
  budgetSource?: ToolboxSalesResponse | null;
  comparisonCalendars?: { previous: CalendarScenarioMonth[]; older: CalendarScenarioMonth[] };
  budgetMonths?: ReadonlyArray<{ year: number; month: number; cost: number | null }>;
}

export function DashboardFlujoInventario({ brand, className, loading, warnings, unavailableYears = [], accountingMargin, commercialData, collectionPurchases, year, rows, scenarioMonths, history, sourcedSales, sourcedCosts, sourcedMargins, budgetSource = null, comparisonCalendars, budgetMonths }: Props) {
  const sheet = commercialData ?? monthlySheetCommercialData({ year, rows, scenarioMonths, history, sourcedSales, sourcedCosts, sourcedMargins, budgetSource });
  const previousCalendar = comparisonCalendars?.previous ?? (unavailableYears.includes(year - 1) ? scenarioYearMonths([], [], year - 1)
    : scenarioYearMonths(scenarioMonths, history, year - 1, sourcedSales, sourcedCosts, sourcedMargins));
  const olderCalendar = comparisonCalendars?.older ?? (unavailableYears.includes(year - 2) ? scenarioYearMonths([], [], year - 2)
    : scenarioYearMonths(scenarioMonths, history, year - 2, sourcedSales, sourcedCosts, sourcedMargins));
  // 2024/2025 are historical references. From 2026, use the full sheet calendar,
  // including sourced costs and the bridge or saved plan after the historical close.
  const previousFinancialCalendar = !comparisonCalendars && !unavailableYears.includes(year - 1) && (year - 1 === 2024 || year - 1 === 2025)
    ? planningHistoryCalendar(history, year - 1, sourcedCosts) : previousCalendar;
  const olderFinancialCalendar = !comparisonCalendars && !unavailableYears.includes(year - 2) && (year - 2 === 2024 || year - 2 === 2025)
    ? planningHistoryCalendar(history, year - 2, sourcedCosts) : olderCalendar;

  return <div className={`${styles.panelStack} ${styles.dashboardPanel}`} data-reporting-dashboard>
    <ReportingPresentationDownload brand={brand} className={className} year={year} sheet={sheet} current={rows}
      previous={previousCalendar} older={olderCalendar} previousFinancial={previousFinancialCalendar} olderFinancial={olderFinancialCalendar}
      budgetSource={budgetSource} budgetMonths={budgetMonths} purchases={collectionPurchases?.response} purchaseError={collectionPurchases?.error}
      loading={loading || collectionPurchases?.loading} warnings={warnings} accountingMargin={accountingMargin} />
    <DashboardCommercialSummary data={sheet} cutoffMonth={6} accountingMargin={accountingMargin} />
    <div className={styles.dashboardSupportingGrid}>
      <DashboardCollectionPurchases year={year} state={collectionPurchases} />
      <DashboardFinancialSummary year={year} current={rows} previous={previousFinancialCalendar} older={olderFinancialCalendar} />
    </div>
    <PlanningCharts rows={rows} year={year} previousRows={previousCalendar} previousFinancialRows={previousFinancialCalendar} />
    <DashboardCostSummary year={year} rows={rows} previousRows={previousCalendar} olderRows={olderCalendar} budgetSource={budgetSource} budgetMonths={budgetMonths} />
  </div>;
}
