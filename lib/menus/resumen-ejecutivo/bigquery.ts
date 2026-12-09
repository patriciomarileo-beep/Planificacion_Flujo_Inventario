import { randomUUID } from 'node:crypto';
import { saveAuditParams, saveAuditSql } from '../../compartido/save-audit';
import type { SaveActor } from '../../compartido/save-audit';
import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from '../../compartido/bigquery-auth';

import type {
  DashboardFilterOptions,
  DashboardFilters,
  ExecutiveSeasonSummary,
  FlujoInventarioResponse,
  NumericTotal,
  ProjectionColumn,
  ProjectionFieldValue,
  ProjectionMonthRow,
  ProjectionRecordRow,
  ProjectionPlannerResponse,
  ProjectionSaveRow,
  SchemaColumn,
  SegmentPoint,
  TrendPoint,
} from '@/types/menus/resumen-ejecutivo';

const DEFAULT_TABLE_ID = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const DEFAULT_OTB_BUDGET_TABLE_ID = 'forus-analitica-prod-datalake.silver.ft_cl_planificacion_erp_otb_registros';
const NUMERIC_TYPES = new Set(['INT64', 'INTEGER', 'FLOAT64', 'FLOAT', 'NUMERIC', 'BIGNUMERIC', 'DECIMAL', 'BIGDECIMAL']);
const DATE_TYPES = new Set(['DATE', 'DATETIME', 'TIMESTAMP']);
const DIMENSION_TYPES = new Set(['STRING', 'BOOL', 'BOOLEAN']);

const bigquery = new BigQuery(bigQueryOptions());

interface TableParts {
  project: string;
  dataset: string;
  table: string;
}

interface SummaryRow {
  total_rows?: string | number | null;
  date_min?: { value?: string } | string | null;
  date_max?: { value?: string } | string | null;
  [key: string]: unknown;
}

interface ExecutiveSummaryValues {
  initialNoCollectionAmount: number | null;
  initialNoCollectionUnits: number | null;
  transferAmount: number | null;
  collectionInventoryAmount: number | null;
  collectionInventoryUnits: number | null;
  totalInitialAmount: number | null;
  totalInitialUnits: number | null;
  approvedCollectionAmount: number | null;
  approvedPermanentAmount: number | null;
  approvedTotalAmount: number | null;
  otbCollectionAmount: number | null;
  otbPermanentAmount: number | null;
  otbTotalAmount: number | null;
  otbModelFiveAmount: number | null;
  otbPct: number | null;
  collectionExitAmount: number | null;
  collectionExitNoColeccAmount: number | null;
  totalExitsAmount: number | null;
  finalStockCollectionAmount: number | null;
  finalStockTransferAmount: number | null;
  finalStockNoCollectionAmount: number | null;
  totalFinalStockAmount: number | null;
  finalStockUsdAmount: number | null;
  tc: number | null;
  finalStockPurchaseRatio: number | null;  
  stockInitialPurchasePct: number | null;
  financialDays: number | null;
  coverageDays: number | null;
  collectionSurplusPct: number | null;
  seasonAverageDays: number | null;
  seasonAverageCoverageDays: number | null;
}

interface ExecutiveConfig {
  key: string;
  title: string;
  collection: 'INVIERNO' | 'VERANO';
  periodLabel: string;
  year: number;
  month: number;
  otbCutoffMonth: number;
  exitStartMonth: number;
  exitEndMonth: number;
}

interface FilterColumns {
  marca: SchemaColumn | null;
  clase: SchemaColumn | null;
  anio: SchemaColumn | null;
}

interface QueryFilterContext {
  filters: DashboardFilters;
  conditions: string[];
  params: Record<string, string | number | string[]>;
  allowedBrands: string[] | null;
}

interface UpdateOtbPctInput {
  filters: DashboardFilters;
  collection: ExecutiveConfig['collection'];
  year: number;
  pctOtb: number;
}

interface UpdateTcInput {
  filters: DashboardFilters;
  collection: ExecutiveConfig['collection'];
  year: number;
  tc: number;
}

interface SaveProjectionRowsInput {
  filters: DashboardFilters;
  rows: ProjectionSaveRow[];
}

interface ProjectionPeriodColumns {
  year: SchemaColumn | null;
  month: SchemaColumn | null;
  date: SchemaColumn | null;
}

interface CacheEntry<T> {
  signature: string;
  expiresAt: number;
  value: T;
}

interface TableMetadataField {
  name?: string;
  type?: string;
}

interface TableMetadata {
  etag?: string;
  lastModifiedTime?: string | number;
  schema?: {
    fields?: TableMetadataField[];
  };
}

const DEFAULT_EXECUTIVE_YEAR = 2025;
const CACHE_VERSION = 'executive-summary-v26';
const DEFAULT_OTB_MODEL_PCT = 5;
const DEFAULT_CACHE_TTL_SECONDS = 5 * 60;
const DEFAULT_FILTER_OPTIONS_CACHE_TTL_SECONDS = 60 * 60;

declare global {
  var __planFlujoResponseCache: Map<string, CacheEntry<FlujoInventarioResponse>> | undefined;
  var __planFlujoFilterOptionsCache: Map<string, CacheEntry<DashboardFilterOptions>> | undefined;
}

const responseCache = globalThis.__planFlujoResponseCache ?? new Map<string, CacheEntry<FlujoInventarioResponse>>();
const filterOptionsCache = globalThis.__planFlujoFilterOptionsCache ?? new Map<string, CacheEntry<DashboardFilterOptions>>();

globalThis.__planFlujoResponseCache = responseCache;
globalThis.__planFlujoFilterOptionsCache = filterOptionsCache;

function getTableId(): string {
  return process.env.BIGQUERY_TABLE_PLAN_FLUJO_INVENTARIO || DEFAULT_TABLE_ID;
}

function getOtbBudgetTableId(): string {
  return process.env.BIGQUERY_TABLE_OTB_REGISTROS || DEFAULT_OTB_BUDGET_TABLE_ID;
}

function getCacheTtlMs(): number {
  const seconds = Number(process.env.BIGQUERY_CACHE_TTL_SECONDS ?? DEFAULT_CACHE_TTL_SECONDS);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return seconds * 1000;
}

function getFilterOptionsCacheTtlMs(): number {
  const seconds = Number(process.env.BIGQUERY_FILTER_OPTIONS_CACHE_TTL_SECONDS ?? DEFAULT_FILTER_OPTIONS_CACHE_TTL_SECONDS);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return seconds * 1000;
}

function parseTableId(tableId: string): TableParts {
  const [project, dataset, table] = tableId.split('.');
  if (!project || !dataset || !table) {
    throw new Error('BIGQUERY_TABLE_PLAN_FLUJO_INVENTARIO debe tener formato project.dataset.table');
  }
  return { project, dataset, table };
}

async function getTableMetadata(tableId: string): Promise<TableMetadata> {
  const tableParts = parseTableId(tableId);
  const [metadata] = await bigquery
    .dataset(tableParts.dataset, { projectId: tableParts.project })
    .table(tableParts.table)
    .getMetadata();

  return metadata as TableMetadata;
}

function getTableSignature(tableId: string, metadata: TableMetadata): string {
  return `${tableId}:${metadata.lastModifiedTime ?? metadata.etag ?? 'unknown'}`;
}

function getCacheSignature(tableId: string, tableMetadata: TableMetadata, otbTableId: string, otbMetadata: TableMetadata): string {
  return [
    CACHE_VERSION,
    getTableSignature(tableId, tableMetadata),
    getTableSignature(otbTableId, otbMetadata),
  ].join('|');
}

function getResponseCacheKey(tableId: string, otbTableId: string, filters: DashboardFilters): string {
  return [
    tableId,
    otbTableId,
    filters.marca ?? '',
    filters.clase ?? '',
    filters.anio ?? '',
  ].join('|');
}

function quoteIdentifier(identifier: string): string {
  return `\`${identifier.replace(/`/g, '')}\``;
}

function quoteTable(tableId: string): string {
  return `\`${tableId.replace(/`/g, '')}\``;
}

function safeAlias(prefix: string, columnName: string, index: number): string {
  const cleaned = columnName.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 42);
  return `${prefix}_${index}_${cleaned}`;
}

function normalizeColumnName(column: string): string {
  return column
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase();
}

function findColumn(schema: SchemaColumn[], candidates: string[]): SchemaColumn | null {
  const normalizedCandidates = new Set(candidates.map(normalizeColumnName));
  return schema.find((column) => normalizedCandidates.has(normalizeColumnName(column.name))) ?? null;
}

function normalizeFilters(filters: DashboardFilters = {}): DashboardFilters {
  return {
    marca: filters.marca?.trim() || undefined,
    clase: filters.clase?.trim() || undefined,
    anio: filters.anio?.trim() || undefined,
  };
}

function getExecutiveYear(filters: DashboardFilters): number {
  const parsedYear = Number(filters.anio);
  if (Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2099) {
    return parsedYear;
  }

  return DEFAULT_EXECUTIVE_YEAR;
}

function getExecutiveConfigs(filters: DashboardFilters): ExecutiveConfig[] {
  const year = getExecutiveYear(filters);
  const shortYear = String(year).slice(-2);

  return [
    {
      key: `in${shortYear}`,
      title: `INV${shortYear} MAR - AGO`,
      collection: 'INVIERNO',
      periodLabel: `Febrero ${year}`,
      year,
      month: 2,
      otbCutoffMonth: 8,
      exitStartMonth: 9,
      exitEndMonth: 8,
    },
    {
      key: `ve${shortYear}`,
      title: `VER${shortYear} SEPT - FEB`,
      collection: 'VERANO',
      periodLabel: `Agosto ${year}`,
      year,
      month: 8,
      otbCutoffMonth: 2,
      exitStartMonth: 3,
      exitEndMonth: 2,
    },
  ];
}

function getFilterColumns(schema: SchemaColumn[]): FilterColumns {
  return {
    marca: findColumn(schema, ['MARCA', 'BRAND']),
    clase: findColumn(schema, ['CLASE', 'CLASS']),
    anio: findColumn(schema, ['ANIO', 'ANO', 'AÑO', 'YEAR', 'PERIODO_ANIO', 'PERIODO_ANO']),
  };
}

function getCollectionColumn(schema: SchemaColumn[]): SchemaColumn | null {
  return findColumn(schema, [
    'COLECCION',
    'COLLECTION',
    'TEMPORADA',
    'NOMBRE_COLECCION',
    'DESC_COLECCION',
    'DESCRIPCION_COLECCION',
  ]);
}

function getCollectionYearExpression(collectionColumn: SchemaColumn | null): string | null {
  if (!collectionColumn) return null;
  return `SAFE_CAST(RIGHT(TRIM(CAST(${quoteIdentifier(collectionColumn.name)} AS STRING)), 4) AS INT64)`;
}

function getCollectionYearFromValue(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const suffix = value.trim().slice(-4);
  const year = Number(suffix);
  return Number.isInteger(year) ? year : null;
}

function getMonthColumn(schema: SchemaColumn[]): SchemaColumn | null {
  return findColumn(schema, ['MES', 'MONTH', 'NUM_MES', 'MES_NUMERO', 'PERIODO_MES']);
}

function getProjectionPeriodColumns(schema: SchemaColumn[], dateColumn: SchemaColumn | null): ProjectionPeriodColumns {
  const filterColumns = getFilterColumns(schema);

  return {
    year: filterColumns.anio,
    month: getMonthColumn(schema),
    date: dateColumn,
  };
}

function getMonthLabel(year: number, month: number): string {
  const date = new Date(Date.UTC(year, month - 1, 1));
  const monthName = new Intl.DateTimeFormat('es-CL', { month: 'long', timeZone: 'UTC' }).format(date);
  return `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${year}`;
}

function getPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getNumericPeriodKey(year: number, month: number): number {
  return year * 100 + month;
}

function getCurrentProjectionPeriod(): { year: number; month: number } {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  };
}

function isProjectionPeriodInEditableRange(
  year: number,
  month: number,
  currentYear: number,
  currentMonth: number,
  nextYear: number,
): boolean {
  const periodKey = getNumericPeriodKey(year, month);
  return periodKey >= getNumericPeriodKey(currentYear, currentMonth)
    && periodKey <= getNumericPeriodKey(nextYear, 12);
}

function getProjectionDateValue(column: SchemaColumn, year: number, month: number): string {
  const monthValue = String(month).padStart(2, '0');
  if (column.type === 'DATETIME') return `${year}-${monthValue}-01T00:00:00`;
  if (column.type === 'TIMESTAMP') return `${year}-${monthValue}-01T00:00:00Z`;
  return `${year}-${monthValue}-01`;
}

function getProjectionColumnLabel(column: SchemaColumn): string {
  return column.name
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isProjectionColumnEditable(column: SchemaColumn, periodColumns: ProjectionPeriodColumns): boolean {
  if (
    column.name === periodColumns.year?.name ||
    column.name === periodColumns.month?.name ||
    column.name === periodColumns.date?.name
  ) {
    return false;
  }

  return NUMERIC_TYPES.has(column.type) || DATE_TYPES.has(column.type) || DIMENSION_TYPES.has(column.type);
}

function toProjectionValue(value: unknown): ProjectionFieldValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'value' in value) {
    return toProjectionValue((value as { value: unknown }).value);
  }
  return String(value);
}

function serializeProjectionRow(row: Record<string, unknown>, schema: SchemaColumn[]): Record<string, ProjectionFieldValue> {
  return Object.fromEntries(
    schema.map((column) => [column.name, toProjectionValue(row[column.name])]),
  );
}

function getProjectionPeriodFromRow(row: Record<string, unknown>, periodColumns: ProjectionPeriodColumns): { year: number; month: number } | null {
  if (periodColumns.year && periodColumns.month) {
    const year = toNumber(row[periodColumns.year.name]);
    const month = toNumber(row[periodColumns.month.name]);

    if (Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12) {
      return { year, month };
    }
  }

  if (periodColumns.date) {
    const dateString = toDateString(row[periodColumns.date.name]);
    if (!dateString) return null;

    const date = new Date(dateString);
    if (!Number.isNaN(date.getTime())) {
      return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
      };
    }
  }

  return null;
}

function buildProjectionRangeCondition(
  periodColumns: ProjectionPeriodColumns,
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number,
): string | null {
  if (periodColumns.year && periodColumns.month) {
    const yearExpression = `SAFE_CAST(${quoteIdentifier(periodColumns.year.name)} AS INT64)`;
    const monthExpression = `SAFE_CAST(${quoteIdentifier(periodColumns.month.name)} AS INT64)`;
    const periodExpression = `${yearExpression} * 100 + ${monthExpression}`;
    return `${periodExpression} BETWEEN @startPeriod AND @endPeriod`;
  }

  if (periodColumns.date) {
    const dateExpression = `SAFE_CAST(${quoteIdentifier(periodColumns.date.name)} AS DATE)`;
    return `${dateExpression} BETWEEN DATE(@startDate) AND LAST_DAY(DATE(@endDate), MONTH)`;
  }

  return null;
}

function buildProjectionPeriodCondition(periodColumns: ProjectionPeriodColumns): string | null {
  if (periodColumns.year && periodColumns.month) {
    return `SAFE_CAST(${quoteIdentifier(periodColumns.year.name)} AS INT64) = @targetYear AND SAFE_CAST(${quoteIdentifier(periodColumns.month.name)} AS INT64) = @targetMonth`;
  }

  if (periodColumns.date) {
    const dateExpression = `SAFE_CAST(${quoteIdentifier(periodColumns.date.name)} AS DATE)`;
    return `EXTRACT(YEAR FROM ${dateExpression}) = @targetYear AND EXTRACT(MONTH FROM ${dateExpression}) = @targetMonth`;
  }

  return null;
}

function buildProjectionDefaults(
  schema: SchemaColumn[],
  periodColumns: ProjectionPeriodColumns,
  filters: DashboardFilters,
  year: number,
  month: number,
): Record<string, ProjectionFieldValue> {
  const filterColumns = getFilterColumns(schema);
  const values = Object.fromEntries(schema.map((column) => [column.name, null])) as Record<string, ProjectionFieldValue>;

  if (periodColumns.year) values[periodColumns.year.name] = year;
  if (periodColumns.month) values[periodColumns.month.name] = month;
  if (periodColumns.date) values[periodColumns.date.name] = getProjectionDateValue(periodColumns.date, year, month);
  if (filterColumns.marca && filters.marca) values[filterColumns.marca.name] = filters.marca;
  if (filterColumns.clase && filters.clase) values[filterColumns.clase.name] = filters.clase;

  return values;
}

function setProjectionIdentityValues(
  values: Record<string, ProjectionFieldValue>,
  schema: SchemaColumn[],
  periodColumns: ProjectionPeriodColumns,
  filters: DashboardFilters,
  year: number,
  month: number,
): void {
  const filterColumns = getFilterColumns(schema);
  const collectionColumn = getCollectionColumn(schema);

  if (periodColumns.year) values[periodColumns.year.name] = year;
  if (periodColumns.month) values[periodColumns.month.name] = month;
  if (periodColumns.date) values[periodColumns.date.name] = getProjectionDateValue(periodColumns.date, year, month);
  if (filterColumns.marca && filters.marca) values[filterColumns.marca.name] = filters.marca;
  if (filterColumns.clase && filters.clase) values[filterColumns.clase.name] = filters.clase;

  if (collectionColumn && filters.anio) {
    values[collectionColumn.name] = replaceCollectionYear(values[collectionColumn.name], filters.anio);
  }
}

function replaceCollectionYear(value: ProjectionFieldValue, collectionYear: string): ProjectionFieldValue {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (/\d{4}$/.test(trimmed)) return trimmed.replace(/\d{4}$/, collectionYear);
  return `${trimmed} ${collectionYear}`;
}

function getCollectionGroupKey(value: ProjectionFieldValue, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().replace(/\d{4}$/, '').trim().toUpperCase();
  return normalized || fallback;
}

function parseProjectionInputValue(column: SchemaColumn, value: unknown): ProjectionFieldValue {
  if (value === '' || value === null || value === undefined) return null;

  if (NUMERIC_TYPES.has(column.type)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (column.type === 'BOOL' || column.type === 'BOOLEAN') {
    if (typeof value === 'boolean') return value;
    const text = String(value).trim().toLowerCase();
    if (['true', '1', 'si', 'sí', 'yes'].includes(text)) return true;
    if (['false', '0', 'no'].includes(text)) return false;
    return null;
  }

  return String(value);
}

function toProjectionNumber(value: ProjectionFieldValue | string | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundProjectionNumber(value: number): number {
  return Number(value.toFixed(2));
}

function recalculateProjectionRows(rows: Array<Record<string, ProjectionFieldValue>>): Array<Record<string, ProjectionFieldValue>> {
  const totalVentaNeta = rows.reduce((total, row) => total + toProjectionNumber(row.VENTA_NETA), 0);

  return rows.map((row) => {
    const ventaNeta = toProjectionNumber(row.VENTA_NETA);
    const pctMargen = toProjectionNumber(row.PCT_MARGEN);
    const stockInicial = toProjectionNumber(row.STOCK_INICIAL_VNUEVO);
    const ingreso = toProjectionNumber(row.CTO_ACUM_INGRESO);
    const ajuste = toProjectionNumber(row.CALCULO_AJUSTE_STOCK);
    const diasFinan = toProjectionNumber(row.DIAS_FINAN);
    const costo = roundProjectionNumber(ventaNeta * (1 - pctMargen / 100));
    const stockFinal = roundProjectionNumber(stockInicial + ingreso + ajuste - costo);
    const pctVentaNeta = totalVentaNeta === 0 ? 0 : roundProjectionNumber(ventaNeta / totalVentaNeta);
    const diasCobert = costo === 0 ? null : roundProjectionNumber((stockFinal / costo) * diasFinan);

    return {
      ...row,
      TOTAL_VENTA_NETA: roundProjectionNumber(totalVentaNeta),
      PCT_VENTA_NETA: pctVentaNeta,
      COSTO: costo,
      STOCK_FINAL_VNUEVO: stockFinal,
      DIAS_COBERT: diasCobert,
    };
  });
}

function hasProjectionStockFinal(row: Record<string, unknown>): boolean {
  if (!('STOCK_FINAL_VNUEVO' in row)) return false;
  if (row.STOCK_FINAL_VNUEVO === null || row.STOCK_FINAL_VNUEVO === undefined) return false;
  return Number.isFinite(toNumber(row.STOCK_FINAL_VNUEVO));
}

function getProjectionPeriodKeyFromRow(row: Record<string, unknown>, periodColumns: ProjectionPeriodColumns): string | null {
  const period = getProjectionPeriodFromRow(row, periodColumns);
  return period ? getPeriodKey(period.year, period.month) : null;
}

function cloneProjectionRecordsForPeriod(
  sourceRows: Record<string, unknown>[],
  schema: SchemaColumn[],
  periodColumns: ProjectionPeriodColumns,
  filters: DashboardFilters,
  year: number,
  month: number,
): ProjectionRecordRow[] {
  const filterColumns = getFilterColumns(schema);

  return sourceRows.map((sourceRow, index) => {
    const values = serializeProjectionRow(sourceRow, schema);

    if (periodColumns.year) values[periodColumns.year.name] = year;
    if (periodColumns.month) values[periodColumns.month.name] = month;
    if (periodColumns.date) values[periodColumns.date.name] = getProjectionDateValue(periodColumns.date, year, month);
    if (filterColumns.marca && filters.marca) values[filterColumns.marca.name] = filters.marca;
    if (filterColumns.clase && filters.clase) values[filterColumns.clase.name] = filters.clase;

    return {
      id: `${getPeriodKey(year, month)}-projected-${index}`,
      values,
    };
  });
}

function buildFilterContext(
  schema: SchemaColumn[],
  dateColumn: SchemaColumn | null,
  filters: DashboardFilters,
  allowedBrands: string[] | null = null,
): QueryFilterContext {
  const normalizedFilters = normalizeFilters(filters);
  const filterColumns = getFilterColumns(schema);
  const conditions: string[] = [];
  const params: Record<string, string | number | string[]> = {};
  if (allowedBrands !== null) {
    if (!filterColumns.marca) throw new Error("No se puede aplicar el permiso de marcas a esta fuente.");
    conditions.push(allowedBrands.length ? `UPPER(TRIM(CAST(${quoteIdentifier(filterColumns.marca.name)} AS STRING))) IN UNNEST(@allowedBrands)` : "FALSE");
    if (allowedBrands.length) params.allowedBrands = allowedBrands;
  }

  if (normalizedFilters.marca && filterColumns.marca) {
    conditions.push(`CAST(${quoteIdentifier(filterColumns.marca.name)} AS STRING) = @filterMarca`);
    params.filterMarca = normalizedFilters.marca;
  }

  if (normalizedFilters.clase && filterColumns.clase) {
    conditions.push(`CAST(${quoteIdentifier(filterColumns.clase.name)} AS STRING) = @filterClase`);
    params.filterClase = normalizedFilters.clase;
  }

  if (normalizedFilters.anio) {
    const parsedYear = Number(normalizedFilters.anio);

    if (Number.isInteger(parsedYear)) {
      const collectionYearExpression = getCollectionYearExpression(getCollectionColumn(schema));

      if (collectionYearExpression) {
        conditions.push(`${collectionYearExpression} = @filterAnio`);
        params.filterAnio = parsedYear;
      } else if (filterColumns.anio) {
        conditions.push(`SAFE_CAST(${quoteIdentifier(filterColumns.anio.name)} AS INT64) = @filterAnio`);
        params.filterAnio = parsedYear;
      } else if (dateColumn) {
        const dateExpression = `SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)`;
        conditions.push(`EXTRACT(YEAR FROM ${dateExpression}) = @filterAnio`);
        params.filterAnio = parsedYear;
      }
    }
  }

  return {
    filters: normalizedFilters,
    allowedBrands,
    conditions,
    params,
  };
}

function buildDimensionFilterConditions(schema: SchemaColumn[], filters: DashboardFilters): string[] {
  const filterColumns = getFilterColumns(schema);
  const conditions: string[] = [];

  if (filters.marca && filterColumns.marca) {
    conditions.push(`CAST(${quoteIdentifier(filterColumns.marca.name)} AS STRING) = @filterMarca`);
  }

  if (filters.clase && filterColumns.clase) {
    conditions.push(`CAST(${quoteIdentifier(filterColumns.clase.name)} AS STRING) = @filterClase`);
  }

  return conditions;
}

function buildWhereClause(filterContext: QueryFilterContext): string {
  if (filterContext.conditions.length === 0) return '';
  return `WHERE ${filterContext.conditions.join(' AND ')}`;
}

function combineConditions(...conditions: Array<string | null | undefined>): string {
  return conditions.filter(Boolean).join(' AND ');
}

function getCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string, signature: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;

  if (entry.signature !== signature || entry.expiresAt < Date.now()) {
    cache.delete(key);
    return null;
  }

  return entry.value;
}

function setCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string, signature: string, value: T): void {
  const ttlMs = getCacheTtlMs();
  if (ttlMs <= 0) return;

  cache.set(key, {
    signature,
    expiresAt: Date.now() + ttlMs,
    value,
  });
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object' && 'value' in value) {
    return toNumber((value as { value: unknown }).value);
  }
  return 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return toNumber(value);
}

function toDateString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'value' in value) {
    return String((value as { value: unknown }).value);
  }
  return String(value);
}

function humanizeColumn(column: string): string {
  return column
    .replace(/^sum_\d+_/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      if (value && typeof value === 'object' && 'value' in value) {
        return [key, (value as { value: unknown }).value];
      }
      return [key, value];
    }),
  );
}

function getSchemaFromMetadata(metadata: TableMetadata): SchemaColumn[] {
  return (metadata.schema?.fields ?? []).map((field, index) => ({
    name: String(field.name ?? ''),
    type: String(field.type ?? '').toUpperCase(),
    ordinalPosition: index + 1,
  })).filter((field) => field.name);
}

async function getDistinctStringOptions(tableId: string, column: SchemaColumn | null): Promise<string[]> {
  if (!column) return [];

  const classFilter = column.name.toUpperCase() === 'CLASE'
  ? `AND UPPER(TRIM(CAST(${quoteIdentifier(column.name)} AS STRING)))
      IN ('CALZADO', 'VESTUARIO', 'ACCESORIOS')`
  : '';

  const [rows] = await bigquery.query({
    query: `
      SELECT DISTINCT CAST(${quoteIdentifier(column.name)} AS STRING) AS value
      FROM ${quoteTable(tableId)}
      WHERE ${quoteIdentifier(column.name)} IS NOT NULL
      ${classFilter}
      ORDER BY value
      LIMIT 300
    `,
    location: process.env.BIGQUERY_LOCATION || 'US',
  }) as [Array<{ value?: unknown }>, unknown];

  return rows
    .map((row) => String(row.value ?? '').trim())
    .filter(Boolean);
}

async function getYearOptions(
  tableId: string,
  yearColumn: SchemaColumn | null,
  dateColumn: SchemaColumn | null,
): Promise<string[]> {
  const yearExpression = yearColumn
    ? `SAFE_CAST(${quoteIdentifier(yearColumn.name)} AS INT64)`
    : dateColumn
      ? `EXTRACT(YEAR FROM SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE))`
      : null;

  if (!yearExpression) return [];

  const [rows] = await bigquery.query({
    query: `
      SELECT DISTINCT ${yearExpression} AS value
      FROM ${quoteTable(tableId)}
      WHERE ${yearExpression} IS NOT NULL
      ORDER BY value DESC
      LIMIT 20
    `,
    location: process.env.BIGQUERY_LOCATION || 'US',
  }) as [Array<{ value?: unknown }>, unknown];

  return rows
    .map((row) => String(row.value ?? '').trim())
    .filter(Boolean);
}

function getCollectionActivityExpression(schema: SchemaColumn[]): string {
  const activityColumns = [
    findColumn(schema, ['VENTA_NETA']),
    findColumn(schema, ['TOTAL_VENTA_NETA']),
    findColumn(schema, ['COSTO']),
    findColumn(schema, ['STOCK_INICIAL_VNUEVO']),
    findColumn(schema, ['STOCK_FINAL_VNUEVO']),
    findColumn(schema, ['CTO_ACUM_INGRESO']),
    findColumn(schema, ['CALCULO_AJUSTE_STOCK']),
  ].filter((column): column is SchemaColumn => Boolean(column));

  if (activityColumns.length === 0) return '0';

  return activityColumns
    .map((column) => `ABS(COALESCE(SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64), 0))`)
    .join(' + ');
}

async function getCollectionYearOptions(
  tableId: string,
  collectionColumn: SchemaColumn | null,
  schema: SchemaColumn[],
): Promise<string[]> {
  const collectionYearExpression = getCollectionYearExpression(collectionColumn);
  if (!collectionYearExpression) return [];

  const activityExpression = getCollectionActivityExpression(schema);

  const [rows] = await bigquery.query({
    query: `
      WITH collection_years AS (
        SELECT
          ${collectionYearExpression} AS value,
          SUM(${activityExpression}) AS activity_total
        FROM ${quoteTable(tableId)}
        WHERE ${collectionYearExpression} IS NOT NULL
        GROUP BY value
      )
      SELECT value
      FROM collection_years
      WHERE value >= 2020
        AND activity_total > 0
      ORDER BY value DESC
      LIMIT 40
    `,
    location: process.env.BIGQUERY_LOCATION || 'US',
  }) as [Array<{ value?: unknown }>, unknown];

  return rows
    .map((row) => String(row.value ?? '').trim())
    .filter(Boolean);
}

async function getFilterOptions(
  tableId: string,
  schema: SchemaColumn[],
  dateColumn: SchemaColumn | null,
  signature: string,
): Promise<DashboardFilterOptions> {
  const filterColumns = getFilterColumns(schema);
  const collectionColumn = getCollectionColumn(schema);
  const cacheKey = `filter-options:v5:${tableId}:collection-last4-active-2020:${collectionColumn?.name ?? 'none'}`;
  const cached = getCachedValue(filterOptionsCache, cacheKey, signature);
  if (cached) return cached;

  const [marcas, clases, anios] = await Promise.all([
    getDistinctStringOptions(tableId, filterColumns.marca),
    getDistinctStringOptions(tableId, filterColumns.clase),
    getCollectionYearOptions(tableId, collectionColumn, schema),
  ]);

  const options = { marcas, clases, anios };
  const ttlMs = getFilterOptionsCacheTtlMs();
  if (ttlMs > 0) {
    filterOptionsCache.set(cacheKey, {
      signature,
      expiresAt: Date.now() + ttlMs,
      value: options,
    });
  }
  return options;
}

function getPeriodCondition(schema: SchemaColumn[], dateColumn: SchemaColumn | null, year: number, month: number): string | null {
  if (dateColumn) {
    const dateExpression = `SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)`;
    return `EXTRACT(YEAR FROM ${dateExpression}) = ${year} AND EXTRACT(MONTH FROM ${dateExpression}) = ${month}`;
  }

  const yearColumn = findColumn(schema, ['ANIO', 'ANO', 'AÑO', 'YEAR', 'PERIODO_ANIO', 'PERIODO_ANO']);
  const monthColumn = findColumn(schema, ['MES', 'MONTH', 'NUM_MES', 'MES_NUMERO', 'PERIODO_MES']);

  if (!yearColumn || !monthColumn) return null;

  return `SAFE_CAST(${quoteIdentifier(yearColumn.name)} AS INT64) = ${year} AND SAFE_CAST(${quoteIdentifier(monthColumn.name)} AS INT64) = ${month}`;
}

function getPeriodUntilCondition(schema: SchemaColumn[], dateColumn: SchemaColumn | null, year: number, month: number): string | null {
  if (dateColumn) {
    const dateExpression = `SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)`;
    return `${dateExpression} <= LAST_DAY(DATE(${year}, ${month}, 1), MONTH)`;
  }

  const yearColumn = findColumn(schema, ['ANIO', 'ANO', 'AÑO', 'YEAR', 'PERIODO_ANIO', 'PERIODO_ANO']);
  const monthColumn = findColumn(schema, ['MES', 'MONTH', 'NUM_MES', 'MES_NUMERO', 'PERIODO_MES']);

  if (!yearColumn || !monthColumn) return null;

  const yearExpression = `SAFE_CAST(${quoteIdentifier(yearColumn.name)} AS INT64)`;
  const monthExpression = `SAFE_CAST(${quoteIdentifier(monthColumn.name)} AS INT64)`;
  return `(${yearExpression} < ${year} OR (${yearExpression} = ${year} AND ${monthExpression} <= ${month}))`;
}

function getPeriodRangeCondition(
  schema: SchemaColumn[],
  dateColumn: SchemaColumn | null,
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number,
): string | null {
  if (dateColumn) {
    const dateExpression = `SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)`;
    return `${dateExpression} BETWEEN DATE(${startYear}, ${startMonth}, 1) AND LAST_DAY(DATE(${endYear}, ${endMonth}, 1), MONTH)`;
  }

  const yearColumn = findColumn(schema, ['ANIO', 'ANO', 'AÑO', 'YEAR', 'PERIODO_ANIO', 'PERIODO_ANO']);
  const monthColumn = findColumn(schema, ['MES', 'MONTH', 'NUM_MES', 'MES_NUMERO', 'PERIODO_MES']);

  if (!yearColumn || !monthColumn) return null;

  const periodExpression = `SAFE_CAST(${quoteIdentifier(yearColumn.name)} AS INT64) * 100 + SAFE_CAST(${quoteIdentifier(monthColumn.name)} AS INT64)`;
  return `${periodExpression} BETWEEN ${startYear * 100 + startMonth} AND ${endYear * 100 + endMonth}`;
}

function sumAmountExpression(condition: string, column: SchemaColumn | null): string {
  if (!column) return 'NULL';
  return `SUM(CASE WHEN ${condition} THEN SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64) ELSE 0 END) / 1000000`;
}

function sumUnitsExpression(condition: string, column: SchemaColumn | null): string {
  if (!column) return 'NULL';
  return `SUM(CASE WHEN ${condition} THEN SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64) ELSE 0 END)`;
}

function maxNumberExpression(condition: string, column: SchemaColumn | null): string {
  if (!column) return 'NULL';
  return `MAX(CASE WHEN ${condition} THEN SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64) ELSE NULL END)`;
}

function avgNumberExpression(condition: string, column: SchemaColumn | null): string {
  if (!column) return 'NULL';
  return `AVG(CASE WHEN ${condition} THEN SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64) ELSE NULL END)`;
}

function addNullable(...values: Array<number | null>): number | null {
  const available = values.filter((value): value is number => value !== null);
  if (available.length === 0) return null;
  return available.reduce((total, value) => total + value, 0);
}

function subtractNullable(total: number | null, ...values: Array<number | null>): number | null {
  if (total === null) return null;
  let remaining = total;
  for (const value of values) {
    remaining -= value ?? 0;
  }
  return remaining;
}

function calculateOtbModelFive(
  totalExitsAmount: number | null,
  initialNoCollectionAmount: number | null,
  transferAmount: number | null,
  pctOtb: number | null,
): number | null {
  if (totalExitsAmount === null) return null;

  const pct = pctOtb ?? DEFAULT_OTB_MODEL_PCT;
  if (pct >= 100) return null;

  return totalExitsAmount / (1 - pct / 100) - ((initialNoCollectionAmount ?? 0) + (transferAmount ?? 0));
}

function calculateFinalStockUsd(totalFinalStockAmount: number | null, tc: number | null): number | null {
  if (totalFinalStockAmount === null || tc === null || tc <= 0) return null;
  return (totalFinalStockAmount * 1000) / tc;
}

function divideNullable(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || denominator === 0) return null;
  return numerator / denominator;
}

function calculatePercentRatio(numerator: number | null, denominator: number | null): number | null {
  const ratio = divideNullable(numerator, denominator);
  return ratio === null ? null : ratio * 100;
}

function buildExecutiveSummary(config: ExecutiveConfig, values: ExecutiveSummaryValues): ExecutiveSeasonSummary {
  return {
    key: config.key,
    title: config.title,
    collection: config.collection,
    periodLabel: config.periodLabel,
    year: config.year,
    rows: [
      {
        key: 'initial_no_collection',
        label: 'Inventario Inicial No Colección',
        amountMmClp: values.initialNoCollectionAmount,
        units: values.initialNoCollectionUnits,
      },
      {
        key: 'transfer_collection',
        label: 'Traspaso (Colección)',
        amountMmClp: values.transferAmount,
        units: null,
        variant: 'highlight',
      },
      {
        key: 'collection_inventory',
        label: 'Inventario Colección',
        amountMmClp: values.collectionInventoryAmount,
        units: values.collectionInventoryUnits,
      },
      {
        key: 'total_initial_inventory',
        label: 'Total Inventario Inicial',
        amountMmClp: values.totalInitialAmount,
        units: values.totalInitialUnits,
        variant: 'subtotal',
      },
      {
        key: 'approved_collection',
        label: 'OTB Aprobado Colección',
        amountMmClp: values.approvedCollectionAmount,
        units: null,
        variant: 'blue',
      },
      {
        key: 'approved_permanent',
        label: 'OTB Aprobado Permanente',
        amountMmClp: values.approvedPermanentAmount,
        units: null,
        variant: 'blue',
      },
      {
        key: 'approved_total',
        label: 'OTB Aprobado Total',
        amountMmClp: values.approvedTotalAmount,
        units: null,
        variant: 'blue',
      },
      {
        key: 'otb_collection',
        label: 'OTB Colección',
        amountMmClp: values.otbCollectionAmount,
        units: null,
        variant: 'gray',
      },
      {
        key: 'otb_permanent',
        label: 'OTB Permanente',
        amountMmClp: values.otbPermanentAmount,
        units: null,
        variant: 'gray',
      },
      {
        key: 'otb_total',
        label: 'OTB Total',
        amountMmClp: values.otbTotalAmount,
        units: null,
        variant: 'gray',
      },
      {
        key: 'otb_model_five',
        label: 'OTB MODELO %',
        amountMmClp: values.otbModelFiveAmount,
        units: null,
        pctOtb: values.otbPct,
        variant: 'danger',
      },
      {
        key: 'collection_exit',
        label: 'Salida Colección',
        amountMmClp: values.collectionExitAmount,
        units: null,
      },
      {
        key: 'collection_exit_no_coleccion',
        label: 'Salida No Colección',
        amountMmClp: values.collectionExitNoColeccAmount,
        units: null,
      },
      {
        key: 'total_exits',
        label: 'Total Salidas',
        amountMmClp: values.totalExitsAmount,
        units: null,
      },
      {
        key: 'final_stock_collection',
        label: 'Stock Final Colección',
        amountMmClp: values.finalStockCollectionAmount,
        units: null,
        variant: 'subtotal',
      },
      {
        key: 'final_stock_transfer',
        label: 'Traspaso',
        amountMmClp: values.finalStockTransferAmount,
        units: null,
      },
      {
        key: 'final_stock_no_collection',
        label: 'Stock Final No Colección',
        amountMmClp: values.finalStockNoCollectionAmount,
        units: null,
      },
      {
        key: 'total_final_stock',
        label: 'Total Stock Final',
        amountMmClp: values.totalFinalStockAmount,
        units: null,
        variant: 'subtotal',
      },
      {
        key: 'final_stock_usd',
        label: 'Stock Final en US$',
        amountMmClp: values.finalStockUsdAmount,
        units: null,
      },
      {
        key: 'tc',
        label: 'TC',
        amountMmClp: values.tc,
        units: null,
        tc: values.tc,
      },
      {
        key: 'final_stock_purchase_ratio',
        label: 'Stock Final / Compra',
        amountMmClp: values.finalStockPurchaseRatio,
        units: null,
      },
      {
        key: 'stock_initial_purchase_pct',
        label: 'Stk C+NC/(Inv. i + Compra)',
        amountMmClp: values.stockInitialPurchasePct,
        units: null,
      },
      {
        key: 'financial_days',
        label: 'Días Financieros',
        amountMmClp: values.financialDays,
        units: null,
      },
      {
        key: 'coverage_days',
        label: 'Días Cobertura',
        amountMmClp: values.coverageDays,
        units: null,
      },
      {
        key: 'collection_surplus_pct',
        label: '% Sobrante Colección',
        amountMmClp: values.collectionSurplusPct,
        units: null,
      },
      {
        key: 'season_average_days',
        label: 'Días Prom de temporada',
        amountMmClp: values.seasonAverageDays,
        units: null,
      },
      {
        key: 'season_average_coverage_days',
        label: 'Dias Cobertura de temporada',
        amountMmClp: values.seasonAverageCoverageDays,
        units: null,
      },
    ],
  };
}

function emptyExecutiveSummary(config: ExecutiveConfig): ExecutiveSeasonSummary {
  return buildExecutiveSummary(config, {
    initialNoCollectionAmount: null,
    initialNoCollectionUnits: null,
    transferAmount: null,
    collectionInventoryAmount: null,
    collectionInventoryUnits: null,
    totalInitialAmount: null,
    totalInitialUnits: null,
    approvedCollectionAmount: null,
    approvedPermanentAmount: null,
    approvedTotalAmount: null,
    otbCollectionAmount: null,
    otbPermanentAmount: null,
    otbTotalAmount: null,
    otbModelFiveAmount: null,
    otbPct: null,
    collectionExitAmount: null,
    collectionExitNoColeccAmount: null,
    totalExitsAmount: null,
    finalStockCollectionAmount: null,
    finalStockTransferAmount: null,
    finalStockNoCollectionAmount: null,
    totalFinalStockAmount: null,
    finalStockUsdAmount: null,
    finalStockPurchaseRatio: null,
    stockInitialPurchasePct: null,
    financialDays: null,
    coverageDays: null,
    collectionSurplusPct: null,
    seasonAverageDays: null,
    seasonAverageCoverageDays: null,
    tc: null,
  });
}

async function getApprovedCollectionBudget(config: ExecutiveConfig, filters: DashboardFilters, allowedBrands: string[] | null): Promise<number | null> {
  const collectionPattern = `${config.collection.charAt(0)}${config.collection.slice(1).toLowerCase()} ${config.year}`;
  const conditions = [
    'UPPER(CAST(coleccion AS STRING)) LIKE UPPER(@otbCollectionPattern)',
    `partition_date = (
      SELECT MAX(partition_date)
      FROM ${quoteTable(getOtbBudgetTableId())}
      WHERE UPPER(CAST(coleccion AS STRING)) LIKE UPPER(@otbCollectionPattern)
        AND presupuesto > 0
    )`,
  ];
  const params: Record<string, string | string[]> = {
    otbCollectionPattern: `%${collectionPattern}%`,
  };

  if (allowedBrands !== null) {
    conditions.push(allowedBrands.length ? 'UPPER(TRIM(CAST(marca AS STRING))) IN UNNEST(@allowedBrands)' : 'FALSE');
    if (allowedBrands.length) params.allowedBrands = allowedBrands;
  }
  if (filters.marca) {
    conditions.push('UPPER(CAST(marca AS STRING)) = UPPER(@otbMarca)');
    params.otbMarca = filters.marca;
  }

  if (filters.clase) {
    conditions.push('UPPER(CAST(clase AS STRING)) = UPPER(@otbClase)');
    params.otbClase = filters.clase;
  }

  const [rows] = await bigquery.query({
    query: `
      SELECT SUM(presupuesto) / 1000000 AS approved_budget_amount
      FROM ${quoteTable(getOtbBudgetTableId())}
      WHERE ${conditions.join(' AND ')}
    `,
    params,
    location: process.env.BIGQUERY_LOCATION || 'US',
  }) as [Array<{ approved_budget_amount?: unknown }>, unknown];

  return toNumber(rows[0]?.approved_budget_amount);
}

async function getExecutiveSummaries(
  tableId: string,
  schema: SchemaColumn[],
  dateColumn: SchemaColumn | null,
  filterContext: QueryFilterContext,
): Promise<ExecutiveSeasonSummary[]> {
  const executiveConfigs = getExecutiveConfigs(filterContext.filters);
  const collectionColumn = findColumn(schema, [
    'COLECCION',
    'COLLECTION',
    'TEMPORADA',
    'NOMBRE_COLECCION',
    'DESC_COLECCION',
    'DESCRIPCION_COLECCION',
  ]);
  const stockValueColumn = findColumn(schema, ['STOCK_FINAL_VNUEVO']);
  const stockUnitsColumn = findColumn(schema, [
    'STOCK_FINAL_UNIDADES',
    'STOCK_FINAL_UNID',
    'STOCK_FINAL_QTY',
    'UNIDADES_STOCK_FINAL',
    'UNID_STOCK_FINAL',
    'UNIDADES',
    'UNID',
  ]);
  const stockAdjustmentColumn = findColumn(schema, ['CALCULO_AJUSTE_STOCK']);
  const approvedCollectionColumn = findColumn(schema, ['OTB_APROBADO_COLECCION', 'OTB_APROBADO_COL', 'OTB_APROBADO']);
  const approvedPermanentColumn = findColumn(schema, ['OTB_APROBADO_PERMANENTE', 'OTB_APROBADO_PERM']);
  const otbCollectionColumn = findColumn(schema, ['CTO_ACUM_INGRESO']);
  const otbPermanentColumn = findColumn(schema, ['OTB_PERMANENTE', 'OTB_PERM']);
  const otbPctColumn = findColumn(schema, ['PCT_OTB']);
  const tcColumn = findColumn(schema, ['TC']);
  const financialDaysColumn = findColumn(schema, ['DIAS_FINAN']);
  const coverageDaysColumn = findColumn(schema, ['DIAS_COBERT']);
  const collectionExitColumn = findColumn(schema, ['COSTO']);

  if (!collectionColumn) {
    return executiveConfigs.map(emptyExecutiveSummary);
  }

  const collectionText = `UPPER(CAST(${quoteIdentifier(collectionColumn.name)} AS STRING))`;
  const collectionYear = getCollectionYearExpression(collectionColumn);
  const permanentCondition = `${collectionText} LIKE '%PERMANENTE%'`;
  const dimensionFilterCondition = buildDimensionFilterConditions(schema, filterContext.filters).join(' AND ');

  const summaryPromises = executiveConfigs.map(async (config) => {
    const periodCondition = getPeriodCondition(schema, dateColumn, config.year, config.month);
    const finalPeriodCondition = getPeriodCondition(schema, dateColumn, config.year, config.otbCutoffMonth);
    const finalStockCollectionPeriodCondition = config.collection === 'VERANO'
      ? getPeriodCondition(schema, dateColumn, config.year + 1, 2)
      : finalPeriodCondition;
    const financialDaysPeriodCondition = config.collection === 'INVIERNO'
      ? getPeriodRangeCondition(schema, dateColumn, config.year, 3, config.year, 8)
      : getPeriodRangeCondition(schema, dateColumn, config.year, 9, config.year + 1, 2);
    const seasonAveragePeriodCondition = config.collection === 'INVIERNO'
      ? getPeriodRangeCondition(schema, dateColumn, config.year, 3, config.year, 8)
      : getPeriodRangeCondition(schema, dateColumn, config.year - 1, 9, config.year, 2);
    const seasonAverageCoveragePeriodCondition = config.collection === 'INVIERNO'
      ? getPeriodRangeCondition(schema, dateColumn, config.year, 3, config.year, 8)
      : getPeriodRangeCondition(schema, dateColumn, config.year, 9, config.year + 1, 2);
    const otbPeriodUntilCondition = getPeriodUntilCondition(schema, dateColumn, config.year, config.otbCutoffMonth);
    const collectionExitStartYear = config.collection === 'VERANO' ? config.year : config.year - 1;
    const collectionExitEndYear = config.collection === 'VERANO' ? config.year + 1 : config.year;
    const collectionExitPeriodCondition = getPeriodRangeCondition(
      schema,
      dateColumn,
      collectionExitStartYear,
      config.exitStartMonth,
      collectionExitEndYear,
      config.exitEndMonth,
    );

    if (!periodCondition || !finalPeriodCondition || !finalStockCollectionPeriodCondition || !financialDaysPeriodCondition || !seasonAveragePeriodCondition || !seasonAverageCoveragePeriodCondition || !otbPeriodUntilCondition || !collectionExitPeriodCondition) {
      return emptyExecutiveSummary(config);
    }

    const seasonCondition = `${collectionText} LIKE '%${config.collection}%'`;
    const baseFilterCondition = filterContext.conditions.join(' AND ');
    const noCollectionCondition = combineConditions(
      periodCondition,
      baseFilterCondition,
      seasonCondition,
      `COALESCE(${collectionYear}, 0) < ${config.year}`,
    );
    const currentCollectionCondition = combineConditions(
      periodCondition,
      baseFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const fullSeasonCondition = combineConditions(periodCondition, baseFilterCondition, seasonCondition);
    const currentPermanentCondition = combineConditions(periodCondition, baseFilterCondition, permanentCondition);
    const otbCollectionCondition = combineConditions(
      otbPeriodUntilCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const otbPctCondition = combineConditions(
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const collectionExitCondition = combineConditions(
      collectionExitPeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} >= ${config.year}`,
    );
    const collectionExitNoCollectionCondition = combineConditions(
      collectionExitPeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} <= ${config.year - 1}`,
    );
    const finalStockCollectionCondition = combineConditions(
      finalStockCollectionPeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const finalSeasonCollectionCondition = combineConditions(
      finalPeriodCondition,
      baseFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const finalStockNoCollectionCondition = combineConditions(
      finalPeriodCondition,
      baseFilterCondition,
      seasonCondition,
      `COALESCE(${collectionYear}, 0) < ${config.year}`,
    );
    const seasonAverageDaysCondition = combineConditions(
      seasonAveragePeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const financialDaysCondition = combineConditions(
      financialDaysPeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );
    const seasonAverageCoverageDaysCondition = combineConditions(
      seasonAverageCoveragePeriodCondition,
      dimensionFilterCondition,
      seasonCondition,
      `${collectionYear} = ${config.year}`,
    );

    const rowsPromise = bigquery.query({
      query: `
        SELECT
          ${sumAmountExpression(noCollectionCondition, stockValueColumn)} AS initial_no_collection_amount,
          ${sumUnitsExpression(noCollectionCondition, stockUnitsColumn)} AS initial_no_collection_units,
          ${sumAmountExpression(currentCollectionCondition, stockAdjustmentColumn)} AS transfer_amount,
          ${sumAmountExpression(fullSeasonCondition, stockValueColumn)} AS season_stock_amount,
          ${sumUnitsExpression(fullSeasonCondition, stockUnitsColumn)} AS season_stock_units,
          ${sumAmountExpression(currentCollectionCondition, approvedCollectionColumn)} AS approved_collection_amount,
          ${sumAmountExpression(currentPermanentCondition, approvedPermanentColumn)} AS approved_permanent_amount,
          ${sumAmountExpression(otbCollectionCondition, otbCollectionColumn)} AS otb_collection_amount,
          ${sumAmountExpression(currentPermanentCondition, otbPermanentColumn)} AS otb_permanent_amount,
          ${maxNumberExpression(otbPctCondition, otbPctColumn)} AS pct_otb,
          ${maxNumberExpression(otbPctCondition, tcColumn)} AS tc,
          ${sumAmountExpression(collectionExitCondition, collectionExitColumn)} AS collection_exit_amount,
          ${sumAmountExpression(collectionExitNoCollectionCondition, collectionExitColumn)} AS collection_exit_no_collection_amount,
          ${sumAmountExpression(finalStockCollectionCondition, stockValueColumn)} AS final_stock_collection_amount,
          ${sumAmountExpression(finalStockNoCollectionCondition, stockValueColumn)} AS final_stock_no_collection_amount,
          ${avgNumberExpression(financialDaysCondition, financialDaysColumn)} AS financial_days,
          ${maxNumberExpression(finalSeasonCollectionCondition, coverageDaysColumn)} AS coverage_days,
          ${avgNumberExpression(seasonAverageDaysCondition, financialDaysColumn)} AS season_average_days,
          ${avgNumberExpression(seasonAverageCoverageDaysCondition, coverageDaysColumn)} AS season_average_coverage_days
        FROM ${quoteTable(tableId)}
        ${filterContext.allowedBrands === null ? '' : filterContext.allowedBrands.length ? `WHERE UPPER(TRIM(CAST(${quoteIdentifier(getFilterColumns(schema).marca!.name)} AS STRING))) IN UNNEST(@allowedBrands)` : 'WHERE FALSE'}
      `,
      params: filterContext.params,
      location: process.env.BIGQUERY_LOCATION || 'US',
    }) as Promise<[Record<string, unknown>[], unknown]>;
    const [approvedCollectionBudget, [rows]] = await Promise.all([
      getApprovedCollectionBudget(config, filterContext.filters, filterContext.allowedBrands),
      rowsPromise,
    ]);

    const row = rows[0] ?? {};
    const initialNoCollectionAmount = toNullableNumber(row.initial_no_collection_amount);
    const initialNoCollectionUnits = toNullableNumber(row.initial_no_collection_units);
    const transferAmount = toNullableNumber(row.transfer_amount);
    const seasonStockAmount = toNullableNumber(row.season_stock_amount);
    const seasonStockUnits = toNullableNumber(row.season_stock_units);
    const approvedCollectionAmount = toNullableNumber(row.approved_collection_amount);
    const approvedPermanentAmount = toNullableNumber(row.approved_permanent_amount);
    const otbCollectionAmount = toNullableNumber(row.otb_collection_amount);
    const otbPermanentAmount = toNullableNumber(row.otb_permanent_amount);
    const finalApprovedCollectionAmount = approvedCollectionBudget;
    const finalApprovedTotalAmount = approvedCollectionBudget;

    const collectionInventoryAmount = subtractNullable(seasonStockAmount, initialNoCollectionAmount, transferAmount);
    const collectionInventoryUnits = subtractNullable(seasonStockUnits, initialNoCollectionUnits);
    const collectionExitAmount = toNullableNumber(row.collection_exit_amount);
    const collectionExitNoColeccAmount = toNullableNumber(row.collection_exit_no_collection_amount);
    const totalExitsAmount = addNullable(collectionExitAmount, collectionExitNoColeccAmount);
    const otbPct = toNullableNumber(row.pct_otb) ?? DEFAULT_OTB_MODEL_PCT;
    const otbModelFiveAmount = calculateOtbModelFive(totalExitsAmount, initialNoCollectionAmount, transferAmount, otbPct);
    const tc = toNullableNumber(row.tc);
    const finalStockCollectionAmount = toNullableNumber(row.final_stock_collection_amount);
    const finalStockNoCollectionAmount = toNullableNumber(row.final_stock_no_collection_amount);
    const financialDays = toNullableNumber(row.financial_days);
    const coverageDays = toNullableNumber(row.coverage_days);
    const seasonAverageDays = toNullableNumber(row.season_average_days);
    const seasonAverageCoverageDays = toNullableNumber(row.season_average_coverage_days);
    const totalFinalStockAmount = addNullable(
      finalStockCollectionAmount,
      //finalStockTransferAmount,
      finalStockNoCollectionAmount
    );
    const finalStockUsdAmount = calculateFinalStockUsd(totalFinalStockAmount, tc);
    const otbTotalAmount = addNullable(otbCollectionAmount, otbPermanentAmount);
    const initialPurchaseAmount = addNullable(otbTotalAmount, initialNoCollectionAmount, transferAmount);
    const ratio = divideNullable(totalFinalStockAmount, otbTotalAmount);
    const finalStockPurchaseRatio =
    ratio === null ? null : Number((ratio * 100).toFixed(2));
    const stockInitialPurchasePct = calculatePercentRatio(totalFinalStockAmount, initialPurchaseAmount);
    const collectionSurplusPct = calculatePercentRatio(
      finalStockCollectionAmount,
      addNullable(otbCollectionAmount, transferAmount),
    );
    //const finalStockPurchaseRatio = Number(((divideNullable(totalFinalStockAmount, otbTotalAmount)??0) * 100).toFixed(2));

    return buildExecutiveSummary(config, {
      initialNoCollectionAmount,
      initialNoCollectionUnits,
      transferAmount,
      collectionInventoryAmount,
      collectionInventoryUnits,
      totalInitialAmount: addNullable(initialNoCollectionAmount, transferAmount, collectionInventoryAmount),
      totalInitialUnits: addNullable(initialNoCollectionUnits, collectionInventoryUnits),
      approvedCollectionAmount: finalApprovedCollectionAmount,
      approvedPermanentAmount,
      approvedTotalAmount: finalApprovedTotalAmount,
      otbCollectionAmount,
      otbPermanentAmount,
      otbTotalAmount,
      otbModelFiveAmount,
      otbPct,
      collectionExitAmount,
      collectionExitNoColeccAmount,
      totalExitsAmount,
      finalStockCollectionAmount,
      finalStockTransferAmount: 0,
      finalStockNoCollectionAmount,
      totalFinalStockAmount,
      finalStockUsdAmount,
      finalStockPurchaseRatio,
      stockInitialPurchasePct,
      financialDays,
      coverageDays,
      collectionSurplusPct,
      seasonAverageDays,
      seasonAverageCoverageDays,
      tc,
    });
  });

  return Promise.all(summaryPromises);
}

export async function updateExecutiveOtbPct(input: UpdateOtbPctInput, actor: SaveActor): Promise<void> {
  const normalizedFilters = normalizeFilters(input.filters);
  const year = Number(input.year);
  const pctOtb = Number(input.pctOtb);

  if (!normalizedFilters.marca || !normalizedFilters.clase || !Number.isInteger(year)) {
    throw new Error('Selecciona Marca, Clase y Año antes de calcular.');
  }

  if (!Number.isInteger(pctOtb) || pctOtb < 0 || pctOtb >= 100) {
    throw new Error('El porcentaje OTB debe ser un número entero entre 0 y 99.');
  }

  if (input.collection !== 'INVIERNO' && input.collection !== 'VERANO') {
    throw new Error('Colección no válida para actualizar PCT_OTB.');
  }

  const tableId = getTableId();
  const metadata = await getTableMetadata(tableId);
  const schema = getSchemaFromMetadata(metadata);
  const collectionColumn = findColumn(schema, [
    'COLECCION',
    'COLLECTION',
    'TEMPORADA',
    'NOMBRE_COLECCION',
    'DESC_COLECCION',
    'DESCRIPCION_COLECCION',
  ]);
  const pctOtbColumn = findColumn(schema, ['PCT_OTB']);
  const filterColumns = getFilterColumns(schema);

  if (!collectionColumn || !pctOtbColumn || !filterColumns.marca || !filterColumns.clase) {
    throw new Error('La tabla no tiene las columnas necesarias para actualizar PCT_OTB.');
  }

  const collectionText = `UPPER(CAST(${quoteIdentifier(collectionColumn.name)} AS STRING))`;
  const collectionYear = getCollectionYearExpression(collectionColumn);

  const condition = `UPPER(CAST(${quoteIdentifier(filterColumns.marca.name)} AS STRING)) = UPPER(@filterMarca)
    AND UPPER(CAST(${quoteIdentifier(filterColumns.clase.name)} AS STRING)) = UPPER(@filterClase)
    AND ${collectionText} LIKE @collectionPattern AND ${collectionYear} = @collectionYear`;
  const audit = saveAuditParams(actor, randomUUID(), `${normalizedFilters.marca}|${normalizedFilters.clase}|${input.collection}|${year}`);
  await bigquery.query({
    query: `BEGIN TRANSACTION;
      ${saveAuditSql('GUARDAR_PORCENTAJE_OTB', 'RESUMEN_EJECUTIVO', '/api/flujo', 'FLUJO_INVENTARIO',
        `(SELECT TO_JSON(STRUCT(COUNT(*) AS filas, ARRAY_AGG(DISTINCT ${quoteIdentifier(pctOtbColumn.name)} IGNORE NULLS) AS valores)) FROM ${quoteTable(tableId)} WHERE ${condition})`,
        `TO_JSON(STRUCT(@filterMarca AS marca, @filterClase AS clase, @collectionPattern AS coleccion, @collectionYear AS anio, @pctOtb AS valor))`)}
      UPDATE ${quoteTable(tableId)} SET ${quoteIdentifier(pctOtbColumn.name)} = @pctOtb WHERE ${condition};
      COMMIT TRANSACTION;`,
    params: { ...audit, pctOtb, filterMarca: normalizedFilters.marca, filterClase: normalizedFilters.clase,
      collectionPattern: `%${input.collection}%`, collectionYear: year },
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
  });

  responseCache.clear();
}

export async function updateExecutiveTc(input: UpdateTcInput, actor: SaveActor): Promise<void> {
  const normalizedFilters = normalizeFilters(input.filters);
  const year = Number(input.year);
  const tc = Number(input.tc);

  if (!normalizedFilters.marca || !normalizedFilters.clase || !Number.isInteger(year)) {
    throw new Error('Selecciona Marca, Clase y Año antes de calcular.');
  }

  if (!Number.isInteger(tc) || tc <= 0) {
    throw new Error('El TC debe ser un número entero mayor a 0.');
  }

  if (input.collection !== 'INVIERNO' && input.collection !== 'VERANO') {
    throw new Error('Colección no válida para actualizar TC.');
  }

  const tableId = getTableId();
  const metadata = await getTableMetadata(tableId);
  const schema = getSchemaFromMetadata(metadata);
  const collectionColumn = findColumn(schema, [
    'COLECCION',
    'COLLECTION',
    'TEMPORADA',
    'NOMBRE_COLECCION',
    'DESC_COLECCION',
    'DESCRIPCION_COLECCION',
  ]);
  const tcColumn = findColumn(schema, ['TC']);
  const filterColumns = getFilterColumns(schema);

  if (!collectionColumn || !tcColumn || !filterColumns.marca || !filterColumns.clase) {
    throw new Error('La tabla no tiene las columnas necesarias para actualizar TC.');
  }

  const collectionText = `UPPER(CAST(${quoteIdentifier(collectionColumn.name)} AS STRING))`;
  const collectionYear = getCollectionYearExpression(collectionColumn);

  const condition = `UPPER(CAST(${quoteIdentifier(filterColumns.marca.name)} AS STRING)) = UPPER(@filterMarca)
    AND UPPER(CAST(${quoteIdentifier(filterColumns.clase.name)} AS STRING)) = UPPER(@filterClase)
    AND ${collectionText} LIKE @collectionPattern AND ${collectionYear} = @collectionYear`;
  const audit = saveAuditParams(actor, randomUUID(), `${normalizedFilters.marca}|${normalizedFilters.clase}|${input.collection}|${year}`);
  await bigquery.query({
    query: `BEGIN TRANSACTION;
      ${saveAuditSql('GUARDAR_TIPO_CAMBIO', 'RESUMEN_EJECUTIVO', '/api/flujo', 'FLUJO_INVENTARIO',
        `(SELECT TO_JSON(STRUCT(COUNT(*) AS filas, ARRAY_AGG(DISTINCT ${quoteIdentifier(tcColumn.name)} IGNORE NULLS) AS valores)) FROM ${quoteTable(tableId)} WHERE ${condition})`,
        `TO_JSON(STRUCT(@filterMarca AS marca, @filterClase AS clase, @collectionPattern AS coleccion, @collectionYear AS anio, @tc AS valor))`)}
      UPDATE ${quoteTable(tableId)} SET ${quoteIdentifier(tcColumn.name)} = @tc WHERE ${condition};
      COMMIT TRANSACTION;`,
    params: { ...audit, tc, filterMarca: normalizedFilters.marca, filterClase: normalizedFilters.clase,
      collectionPattern: `%${input.collection}%`, collectionYear: year },
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
  });

  responseCache.clear();
}

export async function getProjectionPlanner(email: string, filters: DashboardFilters = {}): Promise<ProjectionPlannerResponse> {
  const tableId = getTableId();
  const normalizedFilters = normalizeFilters(filters);
  const projectionFilters: DashboardFilters = {
    marca: normalizedFilters.marca,
    clase: normalizedFilters.clase,
    anio: normalizedFilters.anio,
  };

  if (!projectionFilters.marca || !projectionFilters.clase || !projectionFilters.anio) {
    throw new Error('Selecciona Marca, Clase y Año para cargar proyecciones.');
  }

  const metadata = await getTableMetadata(tableId);
  const schema = getSchemaFromMetadata(metadata);
  const dateColumn = schema.find((column) => DATE_TYPES.has(column.type)) ?? null;
  const periodColumns = getProjectionPeriodColumns(schema, dateColumn);
  const rangeStart = getCurrentProjectionPeriod();
  const currentYear = rangeStart.year;
  const currentMonth = rangeStart.month;
  const nextYear = currentYear + 1;
  const includeHistoricalRows = true;
  const historyStartYear = 2000;
  const rangeCondition = buildProjectionRangeCondition(periodColumns, historyStartYear, 1, nextYear, 12);

  if (schema.length === 0) {
    throw new Error(`No se encontro esquema para ${tableId}`);
  }

  if (!rangeCondition) {
    throw new Error('La tabla no tiene columnas de año/mes o fecha para proyectar.');
  }

  const dimensionConditions = buildDimensionFilterConditions(schema, projectionFilters);
  const collectionColumn = getCollectionColumn(schema);
  const collectionYear = getCollectionYearExpression(collectionColumn);
  const parsedCollectionYear = Number(projectionFilters.anio);

  if (Number.isInteger(parsedCollectionYear) && collectionYear) {
    dimensionConditions.push(`${collectionYear} = @filterCollectionYear`);
  }

  const whereClause = `WHERE ${combineConditions(rangeCondition, ...dimensionConditions)}`;
  const orderParts = [
    periodColumns.year ? `SAFE_CAST(${quoteIdentifier(periodColumns.year.name)} AS INT64)` : null,
    periodColumns.month ? `SAFE_CAST(${quoteIdentifier(periodColumns.month.name)} AS INT64)` : null,
    !periodColumns.year && periodColumns.date ? `SAFE_CAST(${quoteIdentifier(periodColumns.date.name)} AS DATE)` : null,
  ].filter(Boolean).join(', ');

  const [rows] = await bigquery.query({
    query: `
      SELECT *
      FROM ${quoteTable(tableId)}
      ${whereClause}
      ${orderParts ? `ORDER BY ${orderParts}` : ''}
      LIMIT 5000
    `,
    params: {
      ...buildFilterContext(schema, dateColumn, {
        marca: projectionFilters.marca,
        clase: projectionFilters.clase,
      }).params,
      ...(Number.isInteger(parsedCollectionYear) ? { filterCollectionYear: parsedCollectionYear } : {}),
      startPeriod: getNumericPeriodKey(historyStartYear, 1),
      endPeriod: getNumericPeriodKey(nextYear, 12),
      startDate: `${historyStartYear}-01-01`,
      endDate: `${nextYear}-12-01`,
    },
    location: process.env.BIGQUERY_LOCATION || 'US',
  }) as [Record<string, unknown>[], unknown];

  const rowsByPeriod = new Map<string, Record<string, unknown>[]>();
  const stockFinalRowsByPeriod = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const period = getProjectionPeriodFromRow(row, periodColumns);
    if (!period) continue;

    const key = getPeriodKey(period.year, period.month);
    const periodRows = rowsByPeriod.get(key) ?? [];
    periodRows.push(row);
    rowsByPeriod.set(key, periodRows);

    if (hasProjectionStockFinal(row)) {
      const periodStockRows = stockFinalRowsByPeriod.get(key) ?? [];
      periodStockRows.push(row);
      stockFinalRowsByPeriod.set(key, periodStockRows);
    }
  }

  const projectionRows: ProjectionMonthRow[] = [];
  let previousProjectionRows: Record<string, unknown>[] = [];
  if (includeHistoricalRows) {
    const historicalKeys = Array.from(rowsByPeriod.keys())
      .filter((key) => {
        const [yearText, monthText] = key.split('-');
        return getNumericPeriodKey(Number(yearText), Number(monthText)) < getNumericPeriodKey(currentYear, 1);
      })
      .sort();

    for (const key of historicalKeys) {
      const [yearText, monthText] = key.split('-');
      const year = Number(yearText);
      const month = Number(monthText);
      const periodRows = rowsByPeriod.get(key) ?? [];
      const periodStockRows = stockFinalRowsByPeriod.get(key) ?? [];
      const visibleRows = periodStockRows.length > 0 ? periodStockRows : periodRows;
      const values = serializeProjectionRow(visibleRows[0], schema);

      if (periodStockRows.length > 0) {
        previousProjectionRows = periodStockRows;
      }

      projectionRows.push({
        key,
        year,
        month,
        label: getMonthLabel(year, month),
        loaded: periodStockRows.length > 0,
        loadedRows: periodRows.length,
        stockFinalRows: periodStockRows.length,
        editable: false,
        lockReason: periodStockRows.length > 0 ? 'Mes con Stock Final' : 'Periodo anterior',
        values,
        records: visibleRows.map((periodRow, index) => ({
          id: `${key}-historical-${index}`,
          values: serializeProjectionRow(periodRow, schema),
        })),
      });
    }
  }

  for (const year of [currentYear, nextYear]) {
    for (let month = 1; month <= 12; month += 1) {
      const key = getPeriodKey(year, month);
      const periodRows = rowsByPeriod.get(key) ?? [];
      const periodStockRows = stockFinalRowsByPeriod.get(key) ?? [];
      const loaded = periodStockRows.length > 0;
      const isInEditableRange = isProjectionPeriodInEditableRange(year, month, currentYear, currentMonth, nextYear);
      const editable = isInEditableRange;
      const values = loaded
        ? serializeProjectionRow(periodStockRows[0], schema)
        : periodRows.length > 0
          ? serializeProjectionRow(periodRows[0], schema)
          : buildProjectionDefaults(schema, periodColumns, projectionFilters, year, month);
      const records: ProjectionRecordRow[] = loaded
        ? periodStockRows.map((periodRow, index) => ({
            id: `${key}-loaded-${index}`,
            values: serializeProjectionRow(periodRow, schema),
          }))
        : periodRows.length > 0
          ? periodRows.map((periodRow, index) => ({
              id: `${key}-open-${index}`,
              values: serializeProjectionRow(periodRow, schema),
            }))
        : previousProjectionRows.length > 0
          ? cloneProjectionRecordsForPeriod(previousProjectionRows, schema, periodColumns, projectionFilters, year, month)
          : [{
              id: `${key}-draft-0`,
              values,
            }];

      projectionRows.push({
        key,
        year,
        month,
        label: getMonthLabel(year, month),
        loaded,
        loadedRows: periodRows.length,
        stockFinalRows: periodStockRows.length,
        editable,
        lockReason: editable ? null : 'Periodo anterior',
        values,
        records,
      });

      if (loaded) {
        previousProjectionRows = periodStockRows;
      } else if (editable) {
        previousProjectionRows = records.map((record) => record.values);
      }
    }
  }

  const columns: ProjectionColumn[] = schema.map((column) => ({
    name: column.name,
    type: column.type,
    label: getProjectionColumnLabel(column),
    editable: isProjectionColumnEditable(column, periodColumns),
  }));

  return {
    userEmail: email,
    tableId,
    updatedAt: new Date().toISOString(),
    currentYear,
    nextYear,
    currentMonth,
    columns,
    rows: projectionRows,
    filters: projectionFilters,
  };
}

export async function saveProjectionRows(input: SaveProjectionRowsInput): Promise<void> {
  const normalizedFilters = normalizeFilters(input.filters);
  const projectionFilters: DashboardFilters = {
    marca: normalizedFilters.marca,
    clase: normalizedFilters.clase,
    anio: normalizedFilters.anio,
  };

  if (!projectionFilters.marca || !projectionFilters.clase || !projectionFilters.anio) {
    throw new Error('Selecciona Marca, Clase y Año antes de guardar proyecciones.');
  }

  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new Error('No hay filas de proyeccion para guardar.');
  }

  const tableId = getTableId();
  const metadata = await getTableMetadata(tableId);
  const schema = getSchemaFromMetadata(metadata);
  const dateColumn = schema.find((column) => DATE_TYPES.has(column.type)) ?? null;
  const periodColumns = getProjectionPeriodColumns(schema, dateColumn);
  const periodCondition = buildProjectionPeriodCondition(periodColumns);
  const tableParts = parseTableId(tableId);
  const rangeStart = getCurrentProjectionPeriod();
  const currentYear = rangeStart.year;
  const currentMonth = rangeStart.month;
  const nextYear = currentYear + 1;

  if (!periodCondition) {
    throw new Error('La tabla no tiene columnas de año/mes o fecha para guardar proyecciones.');
  }

  const dimensionConditions = buildDimensionFilterConditions(schema, projectionFilters);
  const collectionColumn = getCollectionColumn(schema);
  const collectionYear = getCollectionYearExpression(collectionColumn);
  const parsedCollectionYear = Number(projectionFilters.anio);

  if (Number.isInteger(parsedCollectionYear) && collectionYear) {
    dimensionConditions.push(`${collectionYear} = @filterCollectionYear`);
  }

  const filterParams = {
    ...buildFilterContext(schema, dateColumn, {
      marca: projectionFilters.marca,
      clase: projectionFilters.clase,
    }).params,
    ...(Number.isInteger(parsedCollectionYear) ? { filterCollectionYear: parsedCollectionYear } : {}),
  };
  const filterColumns = getFilterColumns(schema);
  const rowsByPeriod = new Map<string, Array<Record<string, ProjectionFieldValue>>>();

  for (const row of input.rows) {
    const year = Number(row.year);
    const month = Number(row.month);

    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error('Hay meses de proyeccion no validos.');
    }

    if (!isProjectionPeriodInEditableRange(year, month, currentYear, currentMonth, nextYear)) {
      throw new Error(`Solo se pueden editar periodos desde ${getMonthLabel(currentYear, currentMonth)} hasta ${getMonthLabel(nextYear, 12)}.`);
    }

    const defaults = buildProjectionDefaults(schema, periodColumns, projectionFilters, year, month);
    const insertRow = Object.fromEntries(
      schema.map((column) => {
        const rawValue = row.values[column.name] ?? defaults[column.name];
        return [column.name, parseProjectionInputValue(column, rawValue)];
      }),
    ) as Record<string, ProjectionFieldValue>;

    if (periodColumns.year) insertRow[periodColumns.year.name] = year;
    if (periodColumns.month) insertRow[periodColumns.month.name] = month;
    if (periodColumns.date) insertRow[periodColumns.date.name] = getProjectionDateValue(periodColumns.date, year, month);
    if (filterColumns.marca) insertRow[filterColumns.marca.name] = projectionFilters.marca;
    if (filterColumns.clase) insertRow[filterColumns.clase.name] = projectionFilters.clase;

    if (Number.isInteger(parsedCollectionYear)) {
      const collectionValue = collectionColumn ? insertRow[collectionColumn.name] : insertRow.COLECCION;
      if (typeof collectionValue !== 'string' || !collectionValue.trim()) {
        throw new Error('Ingresa una coleccion para guardar proyecciones.');
      }
      const rowCollectionYear = getCollectionYearFromValue(collectionValue);
      if (rowCollectionYear !== parsedCollectionYear) {
        throw new Error(`La coleccion ${collectionValue} no corresponde al año seleccionado.`);
      }
    }

    const periodKey = getPeriodKey(year, month);
    const periodRows = rowsByPeriod.get(periodKey) ?? [];
    periodRows.push(insertRow);
    rowsByPeriod.set(periodKey, periodRows);
  }

  const insertRows = Array.from(rowsByPeriod.values()).flatMap(recalculateProjectionRows);

  for (const periodKey of rowsByPeriod.keys()) {
    const [yearText, monthText] = periodKey.split('-');

    await bigquery.query({
      query: `
        DELETE FROM ${quoteTable(tableId)}
        WHERE ${combineConditions(periodCondition, ...dimensionConditions)}
      `,
      params: {
        ...filterParams,
        targetYear: Number(yearText),
        targetMonth: Number(monthText),
      },
      location: process.env.BIGQUERY_LOCATION || 'US',
    });
  }

  await bigquery
    .dataset(tableParts.dataset, { projectId: tableParts.project })
    .table(tableParts.table)
    .insert(insertRows);

  responseCache.clear();
}

export async function getFlujoInventario(email: string, filters: DashboardFilters = {}, allowedBrands: string[] | null = null): Promise<FlujoInventarioResponse> {
  const tableId = getTableId();
  const otbTableId = getOtbBudgetTableId();
  const normalizedFilters = normalizeFilters(filters);
  const [tableMetadata, otbMetadata] = await Promise.all([
    getTableMetadata(tableId),
    getTableMetadata(otbTableId),
  ]);
  const signature = getCacheSignature(tableId, tableMetadata, otbTableId, otbMetadata);
  const responseCacheKey = getResponseCacheKey(tableId, otbTableId, normalizedFilters) + JSON.stringify(allowedBrands);
  const cachedResponse = getCachedValue(responseCache, responseCacheKey, signature);

  if (cachedResponse) {
    return {
      ...cachedResponse,
      userEmail: email,
      updatedAt: new Date().toISOString(),
    };
  }

  const schema = getSchemaFromMetadata(tableMetadata);

  if (schema.length === 0) {
    throw new Error(`No se encontro esquema para ${tableId}`);
  }

  const numericColumns = schema.filter((column) => NUMERIC_TYPES.has(column.type));
  const dateColumn = schema.find((column) => DATE_TYPES.has(column.type)) ?? null;
  const dimensionColumn = schema.find((column) => DIMENSION_TYPES.has(column.type)) ?? null;
  const primaryMetric = numericColumns[0] ?? null;
  const filterContext = buildFilterContext(schema, dateColumn, normalizedFilters, allowedBrands);
  const whereClause = buildWhereClause(filterContext);

  const numericAliases = numericColumns.slice(0, 8).map((column, index) => ({
    column,
    alias: safeAlias('sum', column.name, index),
  }));

  const summaryExpressions = [
    'COUNT(1) AS total_rows',
    ...numericAliases.map(({ column, alias }) => `SUM(SAFE_CAST(${quoteIdentifier(column.name)} AS FLOAT64)) AS ${quoteIdentifier(alias)}`),
    ...(dateColumn
      ? [
          `MIN(SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)) AS date_min`,
          `MAX(SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE)) AS date_max`,
        ]
      : []),
  ];

  const sampleColumns = schema.slice(0, 14).map((column) => quoteIdentifier(column.name)).join(', ');
  const sampleOrder = dateColumn ? `ORDER BY ${quoteIdentifier(dateColumn.name)} DESC` : '';
  const filteredTable = `${quoteTable(tableId)} ${whereClause}`;

  const segmentQuery = dimensionColumn && primaryMetric
    ? `
      SELECT
        CAST(${quoteIdentifier(dimensionColumn.name)} AS STRING) AS label,
        SUM(SAFE_CAST(${quoteIdentifier(primaryMetric.name)} AS FLOAT64)) AS value
      FROM ${quoteTable(tableId)}
      WHERE ${combineConditions(`${quoteIdentifier(dimensionColumn.name)} IS NOT NULL`, ...filterContext.conditions)}
      GROUP BY label
      ORDER BY value DESC
      LIMIT 8
    `
    : null;

  const trendQuery = dateColumn && primaryMetric
    ? `
      SELECT
        DATE_TRUNC(SAFE_CAST(${quoteIdentifier(dateColumn.name)} AS DATE), MONTH) AS period,
        SUM(SAFE_CAST(${quoteIdentifier(primaryMetric.name)} AS FLOAT64)) AS value
      FROM ${quoteTable(tableId)}
      WHERE ${combineConditions(`${quoteIdentifier(dateColumn.name)} IS NOT NULL`, ...filterContext.conditions)}
      GROUP BY period
      ORDER BY period DESC
      LIMIT 12
    `
    : null;

  const queryPromises: [
    Promise<[SummaryRow[], unknown]>,
    Promise<[Record<string, unknown>[], unknown]>,
    Promise<[Record<string, unknown>[], unknown]> | Promise<[never[], null]>,
    Promise<[Record<string, unknown>[], unknown]> | Promise<[never[], null]>,
  ] = [
    bigquery.query({
      query: `SELECT ${summaryExpressions.join(', ')} FROM ${filteredTable}`,
      params: filterContext.params,
      location: process.env.BIGQUERY_LOCATION || 'US',
    }) as Promise<[SummaryRow[], unknown]>,
    bigquery.query({
      query: `SELECT ${sampleColumns} FROM ${filteredTable} ${sampleOrder} LIMIT 75`,
      params: filterContext.params,
      location: process.env.BIGQUERY_LOCATION || 'US',
    }) as Promise<[Record<string, unknown>[], unknown]>,
    segmentQuery
      ? bigquery.query({ query: segmentQuery, params: filterContext.params, location: process.env.BIGQUERY_LOCATION || 'US' }) as Promise<[Record<string, unknown>[], unknown]>
      : Promise.resolve([[], null]),
    trendQuery
      ? bigquery.query({ query: trendQuery, params: filterContext.params, location: process.env.BIGQUERY_LOCATION || 'US' }) as Promise<[Record<string, unknown>[], unknown]>
      : Promise.resolve([[], null]),
  ];

  const [
    filterOptions,
    executiveSummary,
    [[summaryRows], [sampleRows], [segmentRows], [trendRows]],
  ] = await Promise.all([
    getFilterOptions(tableId, schema, dateColumn, getTableSignature(tableId, tableMetadata)),
    getExecutiveSummaries(tableId, schema, dateColumn, filterContext),
    Promise.all(queryPromises),
  ]);
  const summary = summaryRows[0] ?? {};

  const numericTotals: NumericTotal[] = numericAliases.map(({ column, alias }) => ({
    column: column.name,
    label: humanizeColumn(column.name),
    value: toNumber(summary[alias]),
  }));

  const segments: SegmentPoint[] = segmentRows.map((row) => ({
    label: String(row.label ?? 'Sin clasificar'),
    value: toNumber(row.value),
  }));

  const trend: TrendPoint[] = trendRows
    .map((row) => ({
      period: toDateString(row.period) ?? '',
      value: toNumber(row.value),
    }))
    .filter((point) => point.period)
    .reverse();

  const response: FlujoInventarioResponse = {
    userEmail: email,
    tableId,
    updatedAt: new Date().toISOString(),
    totalRows: toNumber(summary.total_rows),
    dateColumn: dateColumn?.name ?? null,
    dateMin: toDateString(summary.date_min),
    dateMax: toDateString(summary.date_max),
    numericTotals,
    trendMetric: primaryMetric?.name ?? null,
    trend,
    segmentDimension: dimensionColumn?.name ?? null,
    segments,
    executiveSummary,
    filters: filterContext.filters,
    filterOptions: { ...filterOptions, marcas: filterOptions.marcas.filter(brand => allowedBrands === null || allowedBrands.includes(brand.trim().toUpperCase())) },
    schema,
    rows: sampleRows.map(serializeRow),
  };

  setCachedValue(responseCache, responseCacheKey, signature, response);
  return response;
}
