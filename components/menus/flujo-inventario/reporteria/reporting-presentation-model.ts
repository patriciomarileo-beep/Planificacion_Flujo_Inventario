import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { CollectionPurchasesResponse } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import { planningChartMonths } from '../compartido/planning-chart-model';
import type { PlanningChartMonth } from '../compartido/planning-chart-model';
import { calculatePlanningFinancialDays } from '../compartido/planning-financial-days';
import type { MoneyDecimals } from '../compartido/planning-number-format';
import { buildDashboardCommercialSummary } from './dashboard-commercial-summary-model';
import { buildDashboardFinancialSummary } from './dashboard-financial-summary-model';
import type { FinancialSummaryMonth } from './dashboard-financial-summary-model';
import { buildDashboardCostSummary, dashboardBudgetCosts } from './dashboard-cost-summary-model';
import { buildCollectionPurchaseSummary, collectionPurchaseMonths, isCollectionForYear } from './dashboard-collection-summary-model';

export const PRESENTATION_OWNER = 'Planificación Financiera Forus';
export interface ReportingPresentationInput {
  accountingMargin?: AccountingMarginResponse | null;
  brand: string;
  className: string;
  year: number;
  sheet: MonthlySheetCommercialData;
  current: readonly PlanningChartMonth[];
  previous: readonly PlanningChartMonth[];
  older: readonly PlanningChartMonth[];
  previousFinancial: readonly FinancialSummaryMonth[];
  olderFinancial: readonly FinancialSummaryMonth[];
  budgetSource: ToolboxSalesResponse | null;
  budgetMonths?: ReadonlyArray<{ year: number; month: number; cost: number | null }>;
  purchases?: CollectionPurchasesResponse | null;
  purchaseError?: string | null;
  collection: string;
  fullYear: boolean;
  moneyDecimals: MoneyDecimals;
  generatedAt?: Date;
  warnings?: readonly string[];
}

export function buildReportingPresentation(input: ReportingPresentationInput) {
  const { year, brand, className } = input;
  if (!brand || !className || input.sheet.year !== year) throw new Error('Los filtros de la presentación no coinciden con Reportería.');
  const generatedAt = input.generatedAt ?? new Date();
  const calendar = planningChartMonths(input.current, year);
  const previousCalendar = planningChartMonths(input.previous, year - 1);
  const commercial = buildDashboardCommercialSummary({ ...input.sheet, cutoffMonth: 6,
    winterMonths: [1, 2, 3, 4, 5, 6], summerMonths: [7, 8, 9, 10, 11, 12] });
  const accountingSource = input.accountingMargin?.brand === brand && input.accountingMargin.className === className
    ? input.accountingMargin : null;
  const annualAccountingMargin = accountingMarginPeriod(accountingSource, year,
    input.sheet.current.filter(row => row.year === year).map(row => ({ month: row.month, value: row.sales })));
  const financial = buildDashboardFinancialSummary({ year, current: input.current,
    previous: input.previousFinancial, older: input.olderFinancial });
  const costs = buildDashboardCostSummary({ year, current: input.current, previous: input.previous, older: input.older,
    budget: input.budgetMonths ?? dashboardBudgetCosts(input.budgetSource, year) });
  const purchaseResponse = input.purchases?.year === year && input.purchases.brand === brand && input.purchases.className === className
    ? input.purchases : null;
  const collection = isCollectionForYear(input.collection, year)
    ? purchaseResponse?.collections.find(item => item.collection === input.collection) : undefined;
  const selectedCollection = collection?.collection ?? '';
  const months = collectionPurchaseMonths(selectedCollection, input.fullYear);
  const purchaseSummary = collection ? buildCollectionPurchaseSummary(collection, months) : null;
  const slug = (value: string) => Array.from(value.normalize('NFKD')).map(char => {
    const code = char.charCodeAt(0);
    return code >= 48 && code <= 57 || code >= 65 && code <= 90 || code >= 97 && code <= 122 ? char : '_';
  }).join('').slice(0, 70);
  const classLabel = className === '__TOTAL_BRAND__' || className === '__ALL_CLASSES__' ? 'TODAS LAS CLASES' : className;
  return {
    owner: PRESENTATION_OWNER, brand, className, classLabel, year, moneyDecimals: input.moneyDecimals,
    generatedAt: generatedAt.toISOString(),
    generatedLabel: new Intl.DateTimeFormat('es-CL', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Santiago' }).format(generatedAt),
    fileName: `Forus_Reporteria_${year}_${slug(brand)}_${slug(classLabel)}_${generatedAt.toISOString().slice(0, 10)}.pptx`,
    budgetExecutionDate: input.sheet.budgetExecutionDate,
    warnings: [...(input.warnings ?? [])],
    commercial, annualAccountingMargin, financial, costs,
    purchases: { collection: selectedCollection, months, summary: purchaseSummary,
      message: input.purchaseError ? 'Compras por colección no disponibles al generar la presentación.'
        : !purchaseSummary ? 'Sin compras por colección para los filtros seleccionados.' : null },
    charts: [
      { id: 'stock', title: 'Stock final proyectado', unit: 'MM CLP',
        current: calendar.map(row => row.closing), previous: previousCalendar.map(row => row.closing) },
      { id: 'financial-days', title: 'Días financieros', unit: 'días',
        current: calendar.map(row => calculatePlanningFinancialDays(calendar, year, row.month).value),
        previous: calendar.map(row => calculatePlanningFinancialDays(input.previousFinancial, year - 1, row.month).value) },
    ],
  };
}
export type ReportingPresentation = ReturnType<typeof buildReportingPresentation>;
