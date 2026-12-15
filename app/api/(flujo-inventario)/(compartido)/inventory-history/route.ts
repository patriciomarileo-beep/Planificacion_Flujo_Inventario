import { canAccessBrand } from '@/lib/compartido/company-policy';
import { inventoryBigQuery as bigquery } from '@/lib/compartido/inventory-bigquery';
import { aggregateFinancialDays, FINANCIAL_DAYS_SELECT } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-financial-days';
import { NextRequest, NextResponse } from 'next/server';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';

import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { ALL_BRANDS_VALUE, ALL_CLASSES_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { consolidateHistory, classHistoryCalendars } from './consolidation';
import { historyDaysEvidence, readHistoryVersion, stableHistorySource } from '@/lib/menus/flujo-inventario/compartido/inventory-history-evidence';
import type { HistoryDaysQueryEvidence } from '@/lib/menus/flujo-inventario/compartido/inventory-history-evidence';

export const runtime = 'nodejs';

const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const MAX_BYTES = 100_000_000;
const cached = createInventoryResponseCache(readInventoryVersions, ['history'], 150, createInventoryDiskStore('history-class-calendars-v4'));

interface QueryRow extends HistoryDaysQueryEvidence {
  month: number;
  collections: number;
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

interface ConsolidatedQueryRow extends QueryRow {
  brand: string;
  className: string;
  distinctCollections: number;
}

const QUERY = `
  SELECT MES AS month, COUNT(*) AS collections, COUNT(DISTINCT COLECCION) AS distinctCollections,
    ${FINANCIAL_DAYS_SELECT},
    SUM(STOCK_INICIAL_VNUEVO) AS opening,
    SUM(CTO_ACUM_INGRESO) AS receipts,
    SUM(CALCULO_AJUSTE_STOCK) AS adjustments,
    SUM(COSTO) AS cost,
    SUM(STOCK_FINAL_VNUEVO) AS closing,
    SUM(VENTA_NETA) AS sales,
    COUNTIF(COSTO IS NULL) AS costNullRows, COUNTIF(STOCK_FINAL_VNUEVO IS NULL) AS closingNullRows,
    COUNTIF(COSTO IS NOT NULL AND COSTO != 0) AS costNonzeroRows,
    COUNTIF(STOCK_FINAL_VNUEVO IS NOT NULL AND STOCK_FINAL_VNUEVO != 0) AS closingNonzeroRows,
    COUNTIF(VENTA_NETA IS NOT NULL AND VENTA_NETA != 0) AS salesEvidence,
    COUNTIF(CTO_ACUM_INGRESO IS NOT NULL AND CTO_ACUM_INGRESO != 0) AS receiptsEvidence,
    COUNTIF(STOCK_INICIAL_VNUEVO != 0 OR STOCK_FINAL_VNUEVO != 0
      OR CTO_ACUM_INGRESO != 0 OR CALCULO_AJUSTE_STOCK != 0 OR COSTO != 0) AS signalRows
  FROM \`${TABLE}\`
  WHERE ANIO = @year AND UPPER(TRIM(MARCA)) = @brand AND UPPER(TRIM(CLASE)) = @className AND MES BETWEEN 1 AND 12
  GROUP BY MES ORDER BY MES
`;

const CONSOLIDATED_SELECT = `
  SELECT MES AS month, UPPER(TRIM(MARCA)) AS brand, UPPER(TRIM(CLASE)) AS className,
    COUNT(*) AS collections, COUNT(DISTINCT COLECCION) AS distinctCollections,
    ${FINANCIAL_DAYS_SELECT},
    SUM(STOCK_INICIAL_VNUEVO) AS opening,
    SUM(CTO_ACUM_INGRESO) AS receipts,
    SUM(CALCULO_AJUSTE_STOCK) AS adjustments,
    SUM(COSTO) AS cost,
    SUM(STOCK_FINAL_VNUEVO) AS closing,
    SUM(VENTA_NETA) AS sales,
    COUNTIF(COSTO IS NULL) AS costNullRows, COUNTIF(STOCK_FINAL_VNUEVO IS NULL) AS closingNullRows,
    COUNTIF(COSTO IS NOT NULL AND COSTO != 0) AS costNonzeroRows,
    COUNTIF(STOCK_FINAL_VNUEVO IS NOT NULL AND STOCK_FINAL_VNUEVO != 0) AS closingNonzeroRows,
    COUNTIF(VENTA_NETA IS NOT NULL AND VENTA_NETA != 0) AS salesEvidence,
    COUNTIF(CTO_ACUM_INGRESO IS NOT NULL AND CTO_ACUM_INGRESO != 0) AS receiptsEvidence,
    COUNTIF(STOCK_INICIAL_VNUEVO != 0 OR STOCK_FINAL_VNUEVO != 0
      OR CTO_ACUM_INGRESO != 0 OR CALCULO_AJUSTE_STOCK != 0 OR COSTO != 0) AS signalRows
  FROM \`${TABLE}\`
`;

export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  const brand = request.nextUrl.searchParams.get('marca')?.trim().toUpperCase() ?? '';
  const className = request.nextUrl.searchParams.get('clase')?.trim().toUpperCase() ?? '';
  const year = Number(request.nextUrl.searchParams.get('anio'));
  const allBrands = brand === ALL_BRANDS_VALUE;
  const scope = access.user.allowedBrands;
  if ((!allBrands && !canAccessBrand(access.user, brand)) || (allBrands && scope !== null && !scope.length)) {
    return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const allClasses = className === ALL_CLASSES_VALUE;
  const isConsolidated = allBrands || allClasses;
  if (!brand || brand.length > 120 || !className || className.length > 80
    || /[\u0000-\u001F]/.test(brand) || /[\u0000-\u001F]/.test(className)
    || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: 'Filtros invalidos.' }, { status: 400 });
  }

  const predicates = [
    'ANIO = @year', 'MES BETWEEN 1 AND 12',
    'MARCA IS NOT NULL', 'CLASE IS NOT NULL',
    'TRIM(MARCA) != @blank', 'TRIM(CLASE) != @blank',
  ];
  const consolidatedParams: Record<string, string | number | string[]> = { year, blank: '' };
  if (allBrands && scope !== null) { predicates.push('UPPER(TRIM(MARCA)) IN UNNEST(@allowedBrands)'); consolidatedParams.allowedBrands = scope; }
  if (!allBrands) { predicates.push('UPPER(TRIM(MARCA)) = @brand'); consolidatedParams.brand = brand; }
  if (!allClasses) { predicates.push('UPPER(TRIM(CLASE)) = @className'); consolidatedParams.className = className; }
  if (allClasses) predicates.push("UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES')");
  const options = {
    query: isConsolidated
      ? `${CONSOLIDATED_SELECT} WHERE ${predicates.join(' AND ')} GROUP BY month, brand, className ORDER BY month, brand, className`
      : QUERY,
    params: isConsolidated ? consolidatedParams : { year, brand, className },
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
    maximumBytesBilled: String(MAX_BYTES),
  };

  return cached(JSON.stringify([brand, className, year, scope]), async () => {
  try {
    const [dryRun] = await bigquery.createQueryJob({ ...options, dryRun: true });
    const bytes = Number(dryRun.metadata.statistics?.totalBytesProcessed);
    if (!Number.isFinite(bytes) || bytes > MAX_BYTES) {
      return NextResponse.json({ error: 'La consulta excede el limite de lectura.' }, { status: 413 });
    }

    const before = await readHistoryVersion(bigquery, TABLE);
    if (isConsolidated) {
      const [result] = await bigquery.query(options) as [ConsolidatedQueryRow[], unknown];
      const sourceVersion = stableHistorySource(TABLE, before, await readHistoryVersion(bigquery, TABLE));
      const consolidated = consolidateHistory(result, year, { allBrands, allClasses }, sourceVersion);
      if (year >= new Date().getUTCFullYear()) consolidated.warnings.push('El ano seleccionado puede estar incompleto.');
      return NextResponse.json({ source: 'bigquery', ...consolidated,
        ...(!allBrands && allClasses ? { classes: classHistoryCalendars(result, year, sourceVersion) } : {}),
        complete: false, estimatedBytes: bytes });
    }

    const [result] = await bigquery.query(options) as [QueryRow[], unknown];
    const sourceVersion = stableHistorySource(TABLE, before, await readHistoryVersion(bigquery, TABLE));
    const byMonth = new Map(result.map((row) => [Number(row.month), row]));
    const warnings: string[] = [];
    for (let month = 1; month <= 12; month += 1) {
      if (!byMonth.has(month)) warnings.push(`Mes ${month}: sin filas en la tabla.`);
    }
    const rows = result.map((row) => {
      const month = Number(row.month);
      const zeroCloseAfterStock = Number(row.opening ?? 0) > 0 && Number(row.closing ?? 0) === 0;
      const quality = Number(row.signalRows) > 0 && !zeroCloseAfterStock ? 'observed' as const : 'unverified' as const;
      if (zeroCloseAfterStock) warnings.push(`Mes ${month}: cierre cero con apertura positiva; validar inventario de origen.`);
      else if (quality === 'unverified') warnings.push(`Mes ${month}: solo filas sin importes; podria ser esqueleto.`);
      return {
        financialDays: aggregateFinancialDays([row], [brand + '/' + className]),
        year, month, opening: Number(row.opening ?? 0) / 1_000_000,
        receipts: Number(row.receipts ?? 0) / 1_000_000,
        adjustments: Number(row.adjustments ?? 0) / 1_000_000,
        cost: Number(row.cost ?? 0) / 1_000_000,
        closing: Number(row.closing ?? 0) / 1_000_000,
        sales: Number(row.sales ?? 0) / 1_000_000,
        salesEvidence: Number(row.salesEvidence),
        receiptsEvidence: Number(row.receiptsEvidence),
        collections: Number(row.collections), quality, daysEvidence: historyDaysEvidence([row], sourceVersion),
      };
    });
    for (let index = 1; index < rows.length; index += 1) {
      const previous = rows[index - 1];
      const current = rows[index];
      if (current.month !== previous.month + 1) continue;
      if (Math.abs(current.opening - previous.closing) > 0.000001) {
        warnings.push(`Mes ${current.month}: apertura distinta del cierre anterior.`);
      }
    }
    const now = new Date();
    if (year >= now.getUTCFullYear()) warnings.push('El ano seleccionado puede estar incompleto.');
    warnings.push('Los ajustes son residuales; la tabla analitica no certifica completitud de las fuentes.');
    return NextResponse.json({ source: 'bigquery', rows, warnings, complete: false, estimatedBytes: bytes });
  } catch (error) {
    console.error('Inventory history read error:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'No se pudo consultar BigQuery. Revisa credenciales y permisos.' }, { status: 502 });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
