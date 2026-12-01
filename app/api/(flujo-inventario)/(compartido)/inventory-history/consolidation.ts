import { aggregateFinancialDays } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-financial-days';
import type { ConsolidationInfo } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { historyDaysEvidence } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-history-evidence';
import type { HistoryDaysQueryEvidence, HistorySourceVersion } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-history-evidence';

interface BrandMonthRow extends HistoryDaysQueryEvidence {
  month: number;
  brand: string;
  className: string;
  collections: number;
  distinctCollections: number;
  opening: number | null;
  receipts: number | null;
  adjustments: number | null;
  cost: number | null;
  closing: number | null;
  sales: number | null;
  signalRows: number;
  salesEvidence: number;
  receiptsEvidence: number;
}

const amount = (value: number | null) => Number(value ?? 0);

export function classHistoryCalendars(result: BrandMonthRow[], year: number, historySource?: HistorySourceVersion) {
  return [...new Set(result.map(row => row.className))].map(className => ({ className,
    rows: consolidateHistory(result.filter(row => row.className === className), year,
      { allBrands: false, allClasses: false }, historySource).rows,
  }));
}

export function consolidateHistory(result: BrandMonthRow[], year: number, filters: { allBrands: boolean; allClasses: boolean }, historySource?: HistorySourceVersion) {
  const brands = [...new Set(result.map((row) => row.brand))].sort((a, b) => a.localeCompare(b, 'es-CL'));
  const contributingBrands = brands.filter((brand) => result.some((row) => row.brand === brand && Number(row.signalRows) > 0));
  const classes = [...new Set(result.map((row) => row.className))].sort((a, b) => a.localeCompare(b, 'es-CL'));
  const contributingClasses = classes.filter((className) => result.some((row) => row.className === className && Number(row.signalRows) > 0));
  const classesWithoutStock = classes.filter((className) => result
    .filter((row) => row.className === className)
    .every((row) => amount(row.opening) === 0 && amount(row.closing) === 0));
  const segments = new Set(result.map((row) => JSON.stringify([row.brand, row.className])));
  const byMonth = new Map<number, BrandMonthRow[]>();
  for (const row of result) {
    const month = Number(row.month);
    byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
  }

  let partialMonths = 0;
  let missingSegmentMonths = 0;
  let noSignalSegmentMonths = 0;
  let duplicateSegmentMonths = 0;
  const warnings: string[] = [];
  const rows = [...byMonth.entries()].sort(([a], [b]) => a - b).map(([month, brandRows]) => {
    const monthSegments = new Set(brandRows.map((row) => JSON.stringify([row.brand, row.className])));
    const missing = segments.size - monthSegments.size;
    const noSignal = brandRows.filter((row) => Number(row.signalRows) === 0).length;
    const duplicates = brandRows.filter((row) => Number(row.collections) !== Number(row.distinctCollections)).length;
    missingSegmentMonths += missing;
    noSignalSegmentMonths += noSignal;
    duplicateSegmentMonths += duplicates;
    if (missing > 0 || noSignal > 0 || duplicates > 0) partialMonths += 1;

    const sum = (field: 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing' | 'sales') =>
      brandRows.reduce((total, row) => total + amount(row[field]), 0);
    const opening = sum('opening');
    const closing = sum('closing');
    const signalRows = brandRows.reduce((total, row) => total + Number(row.signalRows), 0);
    const zeroCloseAfterStock = opening > 0 && closing === 0;
    if (zeroCloseAfterStock) warnings.push(`Mes ${month}: cierre consolidado cero con apertura positiva; validar inventario de origen.`);
    else if (signalRows === 0) warnings.push(`Mes ${month}: sin importes de stock o movimientos; podria ser esqueleto.`);

    return {
      year,
      month,
      financialDays: aggregateFinancialDays(brandRows, brandRows.map(row => row.brand + '/' + row.className)),
      ...(historySource ? { daysEvidence: historyDaysEvidence(brandRows, historySource, missing === 0 && duplicates === 0) } : {}),
      opening: opening / 1_000_000,
      receipts: sum('receipts') / 1_000_000,
      adjustments: sum('adjustments') / 1_000_000,
      cost: sum('cost') / 1_000_000,
      closing: closing / 1_000_000,
      sales: sum('sales') / 1_000_000,
      salesEvidence: brandRows.reduce((total, row) => total + Number(row.salesEvidence), 0),
      receiptsEvidence: brandRows.reduce((total, row) => total + Number(row.receiptsEvidence), 0),
      collections: brandRows.reduce((total, row) => total + Number(row.collections), 0),
      quality: signalRows > 0 && !zeroCloseAfterStock && duplicates === 0 && missing === 0
        ? 'observed' as const : 'unverified' as const,
    };
  });

  for (let month = 1; month <= 12; month += 1) {
    if (!byMonth.has(month)) warnings.push(`Mes ${month}: sin filas en la tabla.`);
  }
  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1];
    const current = rows[index];
    if (current.month === previous.month + 1 && Math.abs(current.opening - previous.closing) > 0.000001) {
      warnings.push(`Mes ${current.month}: apertura consolidada distinta del cierre anterior.`);
    }
  }
  if (missingSegmentMonths > 0) warnings.push(`${missingSegmentMonths} combinaciones marca/clase/mes sin filas; el consolidado es parcial.`);
  if (noSignalSegmentMonths > 0) warnings.push(`${noSignalSegmentMonths} combinaciones marca/clase/mes sin senales de stock o movimientos; pueden ser filas de esqueleto.`);
  if (duplicateSegmentMonths > 0) warnings.push(`${duplicateSegmentMonths} combinaciones marca/clase/mes con mas filas que colecciones distintas; revisar posible duplicacion antes de usar sus montos.`);
  if (filters.allClasses) {
    warnings.push('Todas las clases incluye las categorias disponibles en la tabla; su comparabilidad financiera requiere validacion de negocio.');
    if (classesWithoutStock.length > 0) warnings.push(`Clases sin saldos de stock observados: ${classesWithoutStock.join(', ')}. Se incluyen, pero no deben interpretarse como inventario comparable sin validacion.`);
  }
  if (filters.allBrands && filters.allClasses) warnings.push('Este consolidado de categorias disponibles no representa necesariamente el inventario financiero oficial de FORUS.');
  warnings.push('Los ajustes son residuales; la tabla analitica no certifica completitud de las marcas ni de las fuentes.');

  return {
    rows,
    warnings,
    consolidation: {
      brands, contributingBrands, classes, contributingClasses, classesWithoutStock,
      allBrands: filters.allBrands, allClasses: filters.allClasses,
      partialMonths, missingSegmentMonths, noSignalSegmentMonths, duplicateSegmentMonths,
    } satisfies ConsolidationInfo,
  };
}
