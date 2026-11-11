'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarDays,
  Calculator,
  CircleDollarSign,
  ClipboardList,
  Database,
  Filter,
  LayoutDashboard,
  LineChart,
  LogOut,
  Percent,
  Package,
  Plus,
  RefreshCw,
  Save,
  Table2,
  TrendingUp,
  Trash2,
  XCircle,
  Warehouse,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';

import { formatCompact, formatDate, formatNumber } from '@/lib/format';
import { InventoryFlow } from '@/components/inventory-flow/inventory-flow';
import { FlujoInventario } from '@/components/flujo-inventario/flujo-inventario';
import { preloadInventoryEntry } from '@/components/flujo-inventario/planning-preload';
import type {
  DashboardFilters,
  ExecutiveSeasonSummary,
  ExecutiveSummaryRow,
  ExecutiveSummaryRowVariant,
  FlujoInventarioResponse,
  ProjectionColumn,
  ProjectionFieldValue,
  ProjectionPlannerResponse,
  ProjectionRecordRow,
  ProjectionSaveRow,
} from '@/types';

type ActiveMenu = 'resumen' | 'tendencia' | 'segmentos' | 'proyecciones' | 'datos' | 'nuevo' | 'flujo-inventario';
type FilterKey = keyof DashboardFilters;

interface DashboardShellProps {
  email: string;
}

type ProjectionDrafts = Record<string, Array<Record<string, string>>>;

const MENU_ITEMS: Array<{ id: ActiveMenu; label: string; icon: LucideIcon }> = [
  { id: 'resumen', label: 'Resumen ejecutivo', icon: LayoutDashboard },
  { id: 'proyecciones', label: 'Proyecciones', icon: ClipboardList },
  { id: 'tendencia', label: 'Tendencia', icon: LineChart },
  { id: 'segmentos', label: 'Segmentos', icon: BarChart3 },
  { id: 'datos', label: 'Datos base', icon: Table2 },
  { id: 'nuevo', label: 'Nuevo módulo', icon: Package },
  { id: 'flujo-inventario', label: 'Flujo Inventario', icon: Warehouse },
];
const SUBTOTAL_ROW_KEYS = new Set(['total_initial_inventory', 'total_exits', 'total_final_stock', 'final_stock_usd']);
const PERCENT_ROW_KEYS = new Set(['final_stock_purchase_ratio', 'stock_initial_purchase_pct', 'collection_surplus_pct']);
const FINANCIAL_CHART_ROWS = [
  { key: 'otb_total', label: 'OTB Total' },
  { key: 'total_exits', label: 'Salidas' },
  { key: 'total_final_stock', label: 'Stock Final' },
];
const DEFAULT_OTB_MODEL_PCT = 5;
const PROJECTION_DRIVER_FIELDS = [
  'COLECCION',
  'STOCK_INICIAL_VNUEVO',
  'VENTA_NETA',
  'PCT_MARGEN',
  'CTO_ACUM_INGRESO',
  'CALCULO_AJUSTE_STOCK',
  'DIAS_FINAN',
  'PCT_OTB',
  'TC',
];
const PROJECTION_CALCULATED_FIELDS = new Set([
  'TOTAL_VENTA_NETA',
  'PCT_VENTA_NETA',
  'COSTO',
  'STOCK_FINAL_VNUEVO',
  'DIAS_COBERT',
]);
const PROJECTION_LOCKED_FIELDS = new Set(['ANIO', 'MES', 'MARCA', 'CLASE']);
const PROJECTION_LABELS: Record<string, string> = {
  COLECCION: 'Coleccion',
  STOCK_INICIAL_VNUEVO: 'Stock inicial',
  STOCK_FINAL_VNUEVO: 'Stock final',
  VENTA_NETA: 'Venta neta',
  TOTAL_VENTA_NETA: 'Total venta neta',
  PCT_VENTA_NETA: '% venta neta',
  PCT_MARGEN: '% margen',
  COSTO: 'Costo',
  CTO_ACUM_INGRESO: 'Ingreso acumulado',
  CALCULO_AJUSTE_STOCK: 'Ajuste stock',
  DIAS_FINAN: 'Dias finan.',
  DIAS_COBERT: 'Dias cobert.',
  PCT_OTB: '% OTB',
  TC: 'TC',
};

function isPercentColumn(columnName: string | undefined): boolean {
  if (!columnName) return false;
  const normalizedName = columnName.toUpperCase();
  return normalizedName.startsWith('PCT_')
    || normalizedName.includes('_PCT')
    || normalizedName.includes('PORC')
    || normalizedName.includes('PERCENT')
    || normalizedName.includes('%');
}

function formatTwoDecimalValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(value);

  return new Intl.NumberFormat('es-CL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(parsed);
}

function renderCell(value: unknown, columnName?: string): string {
  if (value === null || value === undefined) return '-';
  if (isPercentColumn(columnName)) return formatTwoDecimalValue(value);
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'Si' : 'No';
  return String(value);
}

function formatExecutiveValue(value: number | null): string {
  if (value === null) return '-';
  return formatNumber(value);
}

function formatExecutiveRatio(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '-';
  return new Intl.NumberFormat('es-CL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatExecutivePercent(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '-';
  return `${formatExecutiveRatio(value)}%`;
}

function formatProjectionInputValue(value: ProjectionFieldValue | undefined, columnName?: string): string {
  if (value === null || value === undefined) return '';
  if (isPercentColumn(columnName)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed.toFixed(2) : String(value);
  }
  return String(value);
}

function getProjectionInputType(column: ProjectionColumn): string {
  if (['INT64', 'INTEGER', 'FLOAT64', 'FLOAT', 'NUMERIC', 'BIGNUMERIC', 'DECIMAL', 'BIGDECIMAL'].includes(column.type)) {
    return 'number';
  }

  if (column.type === 'DATE') return 'date';

  return 'text';
}

function getProjectionLabel(columnName: string): string {
  return PROJECTION_LABELS[columnName] ?? columnName.replace(/_/g, ' ');
}

function parseProjectionNumber(value: string | ProjectionFieldValue | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundProjectionValue(value: number): number {
  return Number(value.toFixed(2));
}

function isProjectionDriverColumn(column: ProjectionColumn): boolean {
  return column.editable && PROJECTION_DRIVER_FIELDS.includes(column.name) && !PROJECTION_LOCKED_FIELDS.has(column.name);
}

function getProjectionRecordTotal(records: Array<Record<string, string>>): number {
  return records.reduce((total, record) => total + parseProjectionNumber(record.VENTA_NETA), 0);
}

function calculateProjectionRecord(record: Record<string, string>, totalVentaNeta: number): Record<string, string> {
  const ventaNeta = parseProjectionNumber(record.VENTA_NETA);
  const pctMargen = parseProjectionNumber(record.PCT_MARGEN);
  const stockInicial = parseProjectionNumber(record.STOCK_INICIAL_VNUEVO);
  const ingreso = parseProjectionNumber(record.CTO_ACUM_INGRESO);
  const ajuste = parseProjectionNumber(record.CALCULO_AJUSTE_STOCK);
  const diasFinan = parseProjectionNumber(record.DIAS_FINAN);
  const costo = roundProjectionValue(ventaNeta * (1 - pctMargen / 100));
  const stockFinal = roundProjectionValue(stockInicial + ingreso + ajuste - costo);
  const pctVentaNeta = totalVentaNeta === 0 ? 0 : roundProjectionValue(ventaNeta / totalVentaNeta);
  const diasCobert = costo === 0 ? '' : String(roundProjectionValue((stockFinal / costo) * diasFinan));

  return {
    ...record,
    TOTAL_VENTA_NETA: String(roundProjectionValue(totalVentaNeta)),
    PCT_VENTA_NETA: String(pctVentaNeta),
    COSTO: String(costo),
    STOCK_FINAL_VNUEVO: String(stockFinal),
    DIAS_COBERT: diasCobert,
  };
}

function hasProjectionDraftContent(record: Record<string, string>): boolean {
  return PROJECTION_DRIVER_FIELDS.some((field) => {
    const value = record[field]?.trim();
    if (!value) return false;
    if (field === 'COLECCION') return true;
    return parseProjectionNumber(value) !== 0;
  });
}

function getProjectionDraftRows(row: ProjectionPlannerResponse['rows'][number], drafts: ProjectionDrafts): Array<Record<string, string>> {
  return drafts[row.key] ?? row.records.map((record) => (
    Object.fromEntries(
      Object.entries(record.values).map(([columnName, value]) => [columnName, formatProjectionInputValue(value, columnName)]),
    )
  ));
}

function createProjectionDraftRecord(columns: ProjectionColumn[], source?: ProjectionRecordRow): Record<string, string> {
  return Object.fromEntries(
    columns.map((column) => [column.name, formatProjectionInputValue(source?.values[column.name] ?? null, column.name)]),
  );
}

function getReadonlyProjectionColumns(columns: ProjectionColumn[]): ProjectionColumn[] {
  return columns.filter((column) => column.name !== 'TOTAL_VENTA_NETA');
}

function getExecutiveAmount(season: ExecutiveSeasonSummary, rowKey: string): number | null {
  return getSeasonRow(season, rowKey)?.amountMmClp ?? null;
}

function sumExecutiveAmount(seasons: ExecutiveSeasonSummary[], rowKey: string): number | null {
  const values = seasons
    .map((season) => getExecutiveAmount(season, rowKey))
    .filter((value): value is number => value !== null && !Number.isNaN(value));

  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0);
}

function averageExecutiveAmount(seasons: ExecutiveSeasonSummary[], rowKey: string): number | null {
  const values = seasons
    .map((season) => getExecutiveAmount(season, rowKey))
    .filter((value): value is number => value !== null && !Number.isNaN(value));

  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function getBarWidth(value: number | null, maxValue: number): string {
  if (value === null || value <= 0 || maxValue <= 0) return '0%';
  return `${Math.max(3, Math.min(100, (value / maxValue) * 100))}%`;
}

function getSeasonRow(season: ExecutiveSeasonSummary, rowKey: string): ExecutiveSummaryRow | null {
  return season.rows.find((row) => row.key === rowKey) ?? null;
}

function getExecutiveRowVariant(row: ExecutiveSummaryRow | null | undefined): ExecutiveSummaryRowVariant | undefined {
  if (!row) return undefined;
  if (SUBTOTAL_ROW_KEYS.has(row.key)) return 'subtotal';
  return row.variant;
}

function getDashboardCacheKey(filters: DashboardFilters): string {
  return [
    filters.marca ?? '',
    filters.clase ?? '',
    filters.anio ?? '',
  ].join('|');
}

export function DashboardShell({ email }: DashboardShellProps) {
  const router = useRouter();
  const dataCacheRef = useRef(new Map<string, FlujoInventarioResponse>());
  const loadRequestIdRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>('resumen');
  const isInventoryModule = activeMenu === 'nuevo' || activeMenu === 'flujo-inventario';
  const [data, setData] = useState<FlujoInventarioResponse | null>(null);
  const [projectionData, setProjectionData] = useState<ProjectionPlannerResponse | null>(null);
  const [projectionDrafts, setProjectionDrafts] = useState<ProjectionDrafts>({});
  const [selectedProjectionKey, setSelectedProjectionKey] = useState<string | null>(null);
  const [projectionVisibleYear, setProjectionVisibleYear] = useState<string>('');
  const [filters, setFilters] = useState<DashboardFilters>({});
  const [error, setError] = useState<string | null>(null);
  const [projectionError, setProjectionError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProjectionLoading, setIsProjectionLoading] = useState(false);
  const [isSavingProjection, setIsSavingProjection] = useState(false);
  const [otbPctInputs, setOtbPctInputs] = useState<Record<string, string>>({});
  const [savingOtbPctKey, setSavingOtbPctKey] = useState<string | null>(null);
  const [tcInputs, setTcInputs] = useState<Record<string, string>>({});
  const [savingTcKey, setSavingTcKey] = useState<string | null>(null);

  const maxTrend = useMemo(() => Math.max(...(data?.trend.map((point) => point.value) ?? [0]), 1), [data]);
  const maxSegment = useMemo(() => Math.max(...(data?.segments.map((point) => point.value) ?? [0]), 1), [data]);
  const hasActiveFilters = Boolean(filters.marca || filters.clase || filters.anio);
  const canSaveSeasonInput = Boolean(filters.marca && filters.clase && filters.anio);
  const canSaveProjection = Boolean(filters.marca && filters.clase && filters.anio);
  const financialKpis = useMemo(() => {
    const seasons = data?.executiveSummary ?? [];

    return [
      {
        label: 'OTB Total',
        value: formatExecutiveValue(sumExecutiveAmount(seasons, 'otb_total')),
        meta: 'Compra planificada MMCLP$',
        icon: CircleDollarSign,
      },
      {
        label: 'Total Stock Final',
        value: formatExecutiveValue(sumExecutiveAmount(seasons, 'total_final_stock')),
        meta: 'Inventario final MMCLP$',
        icon: TrendingUp,
      },
      {
        label: 'Stock Final / Compra',
        value: formatExecutivePercent(averageExecutiveAmount(seasons, 'final_stock_purchase_ratio')),
        meta: 'Ratio promedio por temporada',
        icon: Percent,
      },
      {
        label: 'Dias cobertura',
        value: formatExecutiveValue(averageExecutiveAmount(seasons, 'season_average_coverage_days')),
        meta: 'Promedio temporada',
        icon: CalendarDays,
      },
    ];
  }, [data]);
  const maxExecutiveChartValue = useMemo(() => {
    const values = (data?.executiveSummary ?? []).flatMap((season) => (
      FINANCIAL_CHART_ROWS.map((metric) => getExecutiveAmount(season, metric.key) ?? 0)
    ));

    return Math.max(...values, 1);
  }, [data]);
  const projectionYearOptions = useMemo(() => {
    if (!projectionData) return [];
    return Array.from(new Set(projectionData.rows.map((row) => row.year))).sort((a, b) => a - b);
  }, [projectionData]);
  const visibleProjectionRows = useMemo(() => {
    if (!projectionData) return [];
    const selectedYear = Number(projectionVisibleYear);

    if (!Number.isInteger(selectedYear)) return projectionData.rows;
    return projectionData.rows.filter((row) => row.year === selectedYear);
  }, [projectionData, projectionVisibleYear]);
  const selectedProjectionRow = useMemo(() => {
    if (!projectionData) return null;
    return visibleProjectionRows.find((row) => row.key === selectedProjectionKey) ?? visibleProjectionRows[0] ?? null;
  }, [projectionData, selectedProjectionKey, visibleProjectionRows]);
  const projectionEditableCount = visibleProjectionRows.filter((row) => row.editable).length;
  const projectionLoadedRecordCount = visibleProjectionRows.reduce((total, row) => total + row.stockFinalRows, 0);

  async function loadData(nextFilters: DashboardFilters = filters, options: { force?: boolean } = {}) {
    const cacheKey = getDashboardCacheKey(nextFilters);
    const cachedData = options.force ? null : dataCacheRef.current.get(cacheKey);
    const requestId = loadRequestIdRef.current + 1;

    loadRequestIdRef.current = requestId;
    setIsLoading(true);
    setError(null);

    if (cachedData) {
      setData(cachedData);
      setIsLoading(false);
    }

    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    const params = new URLSearchParams();
    if (nextFilters.marca) params.set('marca', nextFilters.marca);
    if (nextFilters.clase) params.set('clase', nextFilters.clase);
    if (nextFilters.anio) params.set('anio', nextFilters.anio);

    const queryString = params.toString();
    let response: Response;
    let body: FlujoInventarioResponse & { error?: string };

    try {
      response = await fetch(`/api/flujo${queryString ? `?${queryString}` : ''}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      body = (await response.json().catch(() => ({}))) as FlujoInventarioResponse & { error?: string };
    } catch (fetchError) {
      if (fetchError instanceof Error && fetchError.name === 'AbortError') return;
      if (requestId === loadRequestIdRef.current) {
        setIsLoading(false);
        if (!cachedData) {
          setError('No se pudieron cargar los datos.');
        }
      }
      return;
    }

    if (requestId !== loadRequestIdRef.current) return;
    if (loadAbortRef.current === controller) {
      loadAbortRef.current = null;
    }

    setIsLoading(false);

    if (!response.ok) {
      if (!cachedData) {
        setError(body.error ?? 'No se pudieron cargar los datos.');
      }
      return;
    }

    const defaultYear = body.filterOptions.anios[0];

    if (!filters.anio && defaultYear) {
      setFilters({ ...filters, anio: defaultYear });
      setProjectionVisibleYear(defaultYear);
    }

    dataCacheRef.current.set(cacheKey, body);
    setData(body);
  }

  async function loadProjections(nextFilters: DashboardFilters = filters) {
    setIsProjectionLoading(true);
    setProjectionError(null);

    if (!nextFilters.marca || !nextFilters.clase || !nextFilters.anio) {
      setProjectionData(null);
      setProjectionDrafts({});
      setSelectedProjectionKey(null);
      setProjectionVisibleYear('');
      setIsProjectionLoading(false);
      setProjectionError('Selecciona Marca, Clase y Año para cargar proyecciones.');
      return;
    }

    const params = new URLSearchParams();
    if (nextFilters.marca) params.set('marca', nextFilters.marca);
    if (nextFilters.clase) params.set('clase', nextFilters.clase);
    if (nextFilters.anio) params.set('anio', nextFilters.anio);

    const queryString = params.toString();
    const response = await fetch(`/api/proyecciones${queryString ? `?${queryString}` : ''}`, {
      cache: 'no-store',
    }).catch(() => null);

    setIsProjectionLoading(false);

    if (!response) {
      setProjectionError('No se pudieron cargar las proyecciones.');
      return;
    }

    const body = (await response.json().catch(() => ({}))) as ProjectionPlannerResponse & { error?: string };

    if (!response.ok) {
      setProjectionError(body.error ?? 'No se pudieron cargar las proyecciones.');
      return;
    }

    setProjectionData(body);
    setProjectionDrafts(Object.fromEntries(
      body.rows
        .filter((row) => row.editable)
        .map((row) => [
          row.key,
          row.records.map((record) => createProjectionDraftRecord(body.columns, record)),
        ]),
    ));
    setSelectedProjectionKey((currentKey) => (
      currentKey && body.rows.some((row) => row.key === currentKey)
        ? currentKey
        : body.rows.find((row) => row.editable)?.key ?? body.rows[0]?.key ?? null
    ));
  }

  function handleFilterChange(key: FilterKey, value: string) {
    const nextFilters = {
      ...filters,
      [key]: value || undefined,
    };

    setFilters(nextFilters);
    if (key === 'anio') {
      setProjectionVisibleYear(value);
    }
    void loadData(nextFilters);
    if (activeMenu === 'proyecciones') {
      void loadProjections(nextFilters);
    }
  }

  function clearFilters() {
    const nextFilters: DashboardFilters = {};
    setFilters(nextFilters);
    setProjectionVisibleYear('');
    void loadData(nextFilters);
    if (activeMenu === 'proyecciones') {
      void loadProjections(nextFilters);
    }
  }

  function handleProjectionInputChange(periodKey: string, rowIndex: number, columnName: string, value: string) {
    setProjectionDrafts((current) => ({
      ...current,
      [periodKey]: (current[periodKey] ?? []).map((record, index) => (
        index === rowIndex ? { ...record, [columnName]: value } : record
      )),
    }));
  }

  function handleAddProjectionRecord(periodKey: string) {
    if (!projectionData) return;

    setProjectionDrafts((current) => ({
      ...current,
      [periodKey]: [
        ...(current[periodKey] ?? []),
        createProjectionDraftRecord(projectionData.columns),
      ],
    }));
  }

  function handleRemoveProjectionRecord(periodKey: string, rowIndex: number) {
    setProjectionDrafts((current) => {
      const nextRows = (current[periodKey] ?? []).filter((_, index) => index !== rowIndex);

      return {
        ...current,
        [periodKey]: nextRows.length > 0 ? nextRows : (projectionData ? [createProjectionDraftRecord(projectionData.columns)] : []),
      };
    });
  }

  async function handleSaveProjections() {
    if (!projectionData) return;

    if (!filters.marca || !filters.clase || !filters.anio) {
      setProjectionError('Selecciona Marca, Clase y Año antes de guardar proyecciones.');
      return;
    }

    const rows: ProjectionSaveRow[] = visibleProjectionRows
      .filter((row) => row.editable)
      .flatMap((row) => {
        const draftRows = getProjectionDraftRows(row, projectionDrafts).filter(hasProjectionDraftContent);
        const totalVentaNeta = getProjectionRecordTotal(draftRows);

        return draftRows.map((record) => ({
          year: row.year,
          month: row.month,
          values: calculateProjectionRecord(record, totalVentaNeta),
        }));
      });

    if (rows.length === 0) {
      setProjectionError('No hay meses editables del periodo permitido para guardar.');
      return;
    }

    setIsSavingProjection(true);
    setProjectionError(null);

    const response = await fetch('/api/proyecciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filters,
        rows,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };

    setIsSavingProjection(false);

    if (!response.ok) {
      setProjectionError(body.error ?? 'No se pudieron guardar las proyecciones.');
      return;
    }

    dataCacheRef.current.delete(getDashboardCacheKey(filters));
    await Promise.all([
      loadProjections(filters),
      loadData(filters, { force: true }),
    ]);
  }

  function handleOtbPctInputChange(seasonKey: string, value: string) {
    setOtbPctInputs((current) => ({
      ...current,
      [seasonKey]: value,
    }));
  }

  function handleTcInputChange(seasonKey: string, value: string) {
    setTcInputs((current) => ({
      ...current,
      [seasonKey]: value,
    }));
  }

  async function handleCalculateOtbPct(season: ExecutiveSeasonSummary) {
    if (!filters.marca || !filters.clase || !filters.anio) {
      setError('Selecciona Marca, Clase y Año antes de calcular OTB MODELO.');
      return;
    }

    const pctOtb = Number(otbPctInputs[season.key]);

    if (!Number.isInteger(pctOtb) || pctOtb < 0 || pctOtb >= 100) {
      setError('El porcentaje OTB debe ser un número entero entre 0 y 99.');
      return;
    }

    setSavingOtbPctKey(season.key);
    setError(null);

    const response = await fetch('/api/flujo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filters,
        collection: season.collection,
        year: season.year,
        pctOtb,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };

    setSavingOtbPctKey(null);

    if (!response.ok) {
      setError(body.error ?? 'No se pudo guardar el porcentaje OTB.');
      return;
    }

    dataCacheRef.current.delete(getDashboardCacheKey(filters));
    await loadData(filters, { force: true });
  }

  async function handleCalculateTc(season: ExecutiveSeasonSummary) {
    if (!filters.marca || !filters.clase || !filters.anio) {
      setError('Selecciona Marca, Clase y Año antes de calcular TC.');
      return;
    }

    const tc = Number(tcInputs[season.key]);

    if (!Number.isInteger(tc) || tc <= 0) {
      setError('El TC debe ser un número entero mayor a 0.');
      return;
    }

    setSavingTcKey(season.key);
    setError(null);

    const response = await fetch('/api/flujo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filters,
        collection: season.collection,
        year: season.year,
        tc,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };

    setSavingTcKey(null);

    if (!response.ok) {
      setError(body.error ?? 'No se pudo guardar el TC.');
      return;
    }

    dataCacheRef.current.delete(getDashboardCacheKey(filters));
    await loadData(filters, { force: true });
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/login');
  }

  useEffect(() => {
    const requestedModule = new URLSearchParams(window.location.search).get('modulo');
    if (requestedModule === 'nuevo' || requestedModule === 'flujo-inventario') {
      setActiveMenu(requestedModule);
      setIsLoading(false);
      return;
    }
    void loadData();
  }, []);

  useEffect(() => {
    if (activeMenu !== 'proyecciones') return;
    void loadProjections(filters);
  }, [activeMenu]);

  useEffect(() => {
    if (!projectionData) {
      setProjectionVisibleYear('');
      return;
    }

    if (projectionYearOptions.length === 0) {
      setProjectionVisibleYear('');
      return;
    }

    setProjectionVisibleYear((currentYear) => {
      const currentYearNumber = Number(currentYear);
      if (Number.isInteger(currentYearNumber) && projectionYearOptions.includes(currentYearNumber)) {
        return currentYear;
      }

      const filteredYearNumber = Number(filters.anio);
      if (Number.isInteger(filteredYearNumber) && projectionYearOptions.includes(filteredYearNumber)) {
        return filters.anio ?? '';
      }

      return String(projectionYearOptions[0]);
    });
  }, [filters.anio, projectionData, projectionYearOptions]);

  useEffect(() => {
    if (!projectionData) return;

    setSelectedProjectionKey((currentKey) => (
      currentKey && visibleProjectionRows.some((row) => row.key === currentKey)
        ? currentKey
        : visibleProjectionRows.find((row) => row.editable)?.key ?? visibleProjectionRows[0]?.key ?? null
    ));
  }, [projectionData, visibleProjectionRows]);

  useEffect(() => {
    if (!data) return;

    setOtbPctInputs(Object.fromEntries(
      data.executiveSummary.map((season) => {
        const row = getSeasonRow(season, 'otb_model_five');
        return [season.key, String(row?.pctOtb ?? DEFAULT_OTB_MODEL_PCT)];
      }),
    ));
    setTcInputs(Object.fromEntries(
      data.executiveSummary.map((season) => {
        const row = getSeasonRow(season, 'tc');
        return [season.key, row?.tc === null || row?.tc === undefined ? '' : String(row.tc)];
      }),
    ));
  }, [data]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <strong>Plan Flujo Financiero</strong>
          <span>BigQuery Inventory Flow</span>
        </div>

        <nav className="menu" aria-label="Menu principal">
          {MENU_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-button ${activeMenu === item.id ? 'active' : ''}`}
                onMouseEnter={() => { if (item.id === 'flujo-inventario') void preloadInventoryEntry(); }}
                onFocus={() => { if (item.id === 'flujo-inventario') void preloadInventoryEntry(); }}
                onClick={() => {
                  setActiveMenu(item.id);
                  if (item.id !== 'nuevo' && item.id !== 'flujo-inventario' && !data && !isLoading) void loadData(filters);
                }}
              >
                <Icon size={16} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{activeMenu === 'flujo-inventario' ? 'Flujo de Inventario' : 'Flujo financiero de inventario'}</h1>
            <p>{activeMenu === 'flujo-inventario' ? `${email} · Histórico, planificación y proyecciones` : activeMenu === 'nuevo' ? 'Prototipo con datos demostrativos' : `${email} · ${data ? `Actualizado ${formatDate(data.updatedAt)}` : 'Cargando datos'}`}</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
              {!isInventoryModule && (
                <button className="secondary-button" type="button" onClick={() => loadData(filters, { force: true })} disabled={isLoading}>
                  <RefreshCw size={16} aria-hidden="true" />
                  Actualizar
                </button>
              )}
            <button className="secondary-button" type="button" onClick={handleLogout}>
              <LogOut size={16} aria-hidden="true" />
              Salir
            </button>
          </div>
        </header>

        <div className="content">
          {activeMenu === 'flujo-inventario' ? (
            <FlujoInventario />
          ) : activeMenu === 'nuevo' ? (
            <InventoryFlow />
          ) : isLoading && !data ? (
            <div className="state">
              <div>
                <strong>Cargando resumen</strong>
                Consultando BigQuery y preparando las metricas ejecutivas.
              </div>
            </div>
          ) : error && !data ? (
            <div className="state">
              <div>
                <strong>No se pudieron cargar los datos</strong>
                {error}
              </div>
            </div>
          ) : data ? (
            <>
              <section className="filters-panel" aria-label="Filtros del dashboard">
                <div className="filters-title">
                  <Filter size={16} aria-hidden="true" />
                  <span>Filtros</span>
                </div>
                <div className="filters-controls">
                  <label>
                    Marca
                    <select value={filters.marca ?? ''} onChange={(event) => handleFilterChange('marca', event.target.value)}>
                      <option value="">Todas</option>
                      {data.filterOptions.marcas.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Clase
                    <select value={filters.clase ?? ''} onChange={(event) => handleFilterChange('clase', event.target.value)}>
                      <option value="">Todas</option>
                      {data.filterOptions.clases.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Año Colección
                    <select value={filters.anio ?? ''} onChange={(event) => handleFilterChange('anio', event.target.value)}>
                      <option value="">Todos</option>
                      {data.filterOptions.anios.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <button className="secondary-button" type="button" onClick={clearFilters} disabled={!hasActiveFilters || isLoading}>
                    <XCircle size={16} aria-hidden="true" />
                    Limpiar
                  </button>
                </div>
              </section>

              <section className={`section ${activeMenu === 'resumen' ? 'active' : ''}`}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Resumen ejecutivo</p>
                    <h2>Estado general del plan</h2>
                    <p>Lectura sintetica de registros, periodo cubierto y principales montos detectados.</p>
                  </div>
                  <button className="secondary-button" type="button" onClick={() => loadData(filters, { force: true })}>
                    <RefreshCw size={16} aria-hidden="true" />
                    Refrescar
                  </button>
                </div>

                <div className="finance-kpi-grid">
                  {financialKpis.map((metric) => {
                    const Icon = metric.icon;

                    return (
                      <article className="finance-kpi" key={metric.label}>
                        <div className="finance-kpi-icon">
                          <Icon size={18} aria-hidden="true" />
                        </div>
                        <div>
                          <span>{metric.label}</span>
                          <strong>{metric.value}</strong>
                          <small>{metric.meta}</small>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="season-snapshot-grid">
                  {data.executiveSummary.map((season) => {
                    const otbTotal = getExecutiveAmount(season, 'otb_total');
                    const finalStock = getExecutiveAmount(season, 'total_final_stock');
                    const totalExits = getExecutiveAmount(season, 'total_exits');
                    const purchaseRatio = getExecutiveAmount(season, 'final_stock_purchase_ratio');
                    const coverageDays = getExecutiveAmount(season, 'season_average_coverage_days');
                    const surplus = getExecutiveAmount(season, 'collection_surplus_pct');

                    return (
                      <article className="season-snapshot" key={season.key}>
                        <header>
                          <div>
                            <span>{season.collection}</span>
                            <strong>{season.title}</strong>
                          </div>
                          <Activity size={18} aria-hidden="true" />
                        </header>
                        <div className="season-snapshot-metrics">
                          <div>
                            <span>OTB</span>
                            <strong>{formatExecutiveValue(otbTotal)}</strong>
                          </div>
                          <div>
                            <span>Stock final</span>
                            <strong>{formatExecutiveValue(finalStock)}</strong>
                          </div>
                          <div>
                            <span>Salidas</span>
                            <strong>{formatExecutiveValue(totalExits)}</strong>
                          </div>
                        </div>
                        <div className="season-ratio-row">
                          <span>Stock / Compra</span>
                          <strong>{formatExecutivePercent(purchaseRatio)}</strong>
                        </div>
                        <div className="season-ratio-row">
                          <span>Sobrante coleccion</span>
                          <strong>{formatExecutivePercent(surplus)}</strong>
                        </div>
                        <div className="season-ratio-row">
                          <span>Dias cobertura</span>
                          <strong>{formatExecutiveValue(coverageDays)}</strong>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <article className="financial-chart-panel" aria-label="Comparativo financiero por temporada">
                  <div className="panel-header">
                    <h3>Comparativo financiero</h3>
                    <span>MMCLP$ por temporada</span>
                  </div>
                  <div className="financial-chart">
                    {FINANCIAL_CHART_ROWS.map((metric) => (
                      <div className="financial-chart-row" key={metric.key}>
                        <span className="financial-chart-label">{metric.label}</span>
                        <div className="financial-chart-bars">
                          {data.executiveSummary.map((season) => {
                            const value = getExecutiveAmount(season, metric.key);

                            return (
                              <div className="financial-chart-bar" key={`${season.key}-${metric.key}`}>
                                <span style={{ width: getBarWidth(value, maxExecutiveChartValue) }} />
                                <strong>{season.title}</strong>
                                <em>{formatExecutiveValue(value)}</em>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="executive-grid" aria-label="Resumen ejecutivo por temporada">
                  <div className="executive-grid-table">
                    <div className="executive-cell executive-title">RESUMEN EJECUTIVO</div>
                    {data.executiveSummary.map((season) => (
                      <div className="executive-season" key={season.key}>
                        <div className="executive-season-title">{season.title}</div>
                        <div className="executive-season-head">
                          <span>MMCLP$</span>
                          <span>UNID</span>
                        </div>
                      </div>
                    ))}

                    {(data.executiveSummary[0]?.rows ?? []).map((baseRow) => (
                      <div className="executive-row" key={baseRow.key}>
                        <div className={`executive-cell executive-label ${getExecutiveRowVariant(baseRow) ? `is-${getExecutiveRowVariant(baseRow)}` : ''}`}>
                          {baseRow.label}
                        </div>
                        {data.executiveSummary.map((season) => {
                          const row = getSeasonRow(season, baseRow.key);
                          const variant = getExecutiveRowVariant(row) ?? getExecutiveRowVariant(baseRow) ?? 'default';
                          const isOtbModelRow = baseRow.key === 'otb_model_five';
                          const isTcRow = baseRow.key === 'tc';
                          const isPercentRow = PERCENT_ROW_KEYS.has(baseRow.key);

                          return (
                            <div className={`executive-values is-${variant}`} key={`${season.key}-${baseRow.key}`}>
                              <span>
                                {isOtbModelRow ? (
                                  <div className="executive-otb-editor">
                                    <div className="executive-otb-controls">
                                      <input
                                        aria-label={`Porcentaje OTB ${season.title}`}
                                        className="executive-otb-input"
                                        type="number"
                                        min="0"
                                        max="99"
                                        step="1"
                                        value={otbPctInputs[season.key] ?? String(row?.pctOtb ?? DEFAULT_OTB_MODEL_PCT)}
                                        onChange={(event) => handleOtbPctInputChange(season.key, event.target.value)}
                                      />
                                      <em className="executive-otb-percent">%</em>
                                      <button
                                        aria-label={`Calcular OTB ${season.title}`}
                                        className="executive-otb-button"
                                        type="button"
                                        disabled={!canSaveSeasonInput || savingOtbPctKey === season.key}
                                        title={canSaveSeasonInput ? 'Guardar porcentaje y recalcular' : 'Selecciona Marca, Clase y Año'}
                                        onClick={() => handleCalculateOtbPct(season)}
                                      >
                                        <Calculator size={13} aria-hidden="true" />
                                        {savingOtbPctKey === season.key ? '...' : 'Calcular'}
                                      </button>
                                    </div>
                                    <strong>{formatExecutiveValue(row?.amountMmClp ?? null)}</strong>
                                  </div>
                                ) : isTcRow ? (
                                  <input
                                    aria-label={`TC ${season.title}`}
                                    className="executive-otb-input is-tc"
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={tcInputs[season.key] ?? (row?.tc === null || row?.tc === undefined ? '' : String(row.tc))}
                                    onChange={(event) => handleTcInputChange(season.key, event.target.value)}
                                  />
                                ) : isPercentRow ? formatExecutivePercent(row?.amountMmClp ?? null) : formatExecutiveValue(row?.amountMmClp ?? null)}
                              </span>
                              <span>
                                {isTcRow ? (
                                  <button
                                    aria-label={`Calcular TC ${season.title}`}
                                    className="executive-otb-button"
                                    type="button"
                                    disabled={!canSaveSeasonInput || savingTcKey === season.key}
                                    title={canSaveSeasonInput ? 'Guardar TC y recalcular' : 'Selecciona Marca, Clase y Año'}
                                    onClick={() => handleCalculateTc(season)}
                                  >
                                    <Calculator size={13} aria-hidden="true" />
                                    {savingTcKey === season.key ? '...' : 'Calcular'}
                                  </button>
                                ) : formatExecutiveValue(row?.units ?? null)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </article>

              </section>

              <section className={`section ${activeMenu === 'tendencia' ? 'active' : ''}`}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Tendencia</p>
                    <h2>Evolucion mensual</h2>
                    <p>{data.trendMetric ? `Agregado mensual de ${data.trendMetric}.` : 'No hay columna fecha y metrica para graficar.'}</p>
                  </div>
                </div>
                <article className="panel">
                  <div className="panel-body">
                    <div className="bar-list">
                      {data.trend.map((point) => (
                        <div className="bar-row" key={point.period}>
                          <span>{formatDate(point.period)}</span>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${Math.max(4, (point.value / maxTrend) * 100)}%` }} />
                          </div>
                          <span className="bar-value">{formatCompact(point.value)}</span>
                        </div>
                      ))}
                      {data.trend.length === 0 ? <div className="state"><strong>Sin tendencia</strong>No hay datos suficientes para esta vista.</div> : null}
                    </div>
                  </div>
                </article>
              </section>

              <section className={`section ${activeMenu === 'segmentos' ? 'active' : ''}`}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Segmentos</p>
                    <h2>Principales aperturas</h2>
                    <p>{data.segmentDimension ? `Ranking por ${data.segmentDimension}.` : 'No se detecto una dimension para agrupar.'}</p>
                  </div>
                </div>
                <article className="panel">
                  <div className="panel-body">
                    <div className="bar-list">
                      {data.segments.map((point) => (
                        <div className="bar-row" key={point.label}>
                          <span>{point.label}</span>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${Math.max(4, (point.value / maxSegment) * 100)}%` }} />
                          </div>
                          <span className="bar-value">{formatCompact(point.value)}</span>
                        </div>
                      ))}
                      {data.segments.length === 0 ? <div className="state"><strong>Sin segmentos</strong>No hay datos suficientes para esta vista.</div> : null}
                    </div>
                  </div>
                </article>
              </section>

              <section className={`section ${activeMenu === 'proyecciones' ? 'active' : ''}`}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Proyecciones</p>
                    <h2>Meses faltantes</h2>
                    <p>
                      {projectionData
                        ? `Formulario sobre ${projectionData.tableId}. Periodos ${projectionData.currentYear}-${projectionData.nextYear}.`
                        : 'Edita solo desde el mes actual hasta diciembre del anio siguiente.'}
                    </p>
                  </div>
                  <div className="projection-actions">
                    <button className="secondary-button" type="button" onClick={() => loadProjections(filters)} disabled={isProjectionLoading}>
                      <RefreshCw size={16} aria-hidden="true" />
                      Refrescar
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={handleSaveProjections}
                      disabled={!canSaveProjection || isSavingProjection || isProjectionLoading || !projectionData}
                      title={canSaveProjection ? 'Guardar periodos sin Stock Final' : 'Selecciona Marca, Clase y Año'}
                    >
                      <Save size={16} aria-hidden="true" />
                      {isSavingProjection ? 'Guardando' : 'Guardar'}
                    </button>
                  </div>
                </div>

                {projectionError ? <div className="error-message">{projectionError}</div> : null}

                {!canSaveProjection ? (
                  <div className="projection-note">
                    Selecciona Marca, Clase y Anio para habilitar guardado. Solo se editan meses desde el mes actual hasta diciembre del anio siguiente.
                  </div>
                ) : null}

                {isProjectionLoading && !projectionData ? (
                  <div className="state">
                    <div>
                      <strong>Cargando proyecciones</strong>
                      Consultando la tabla de planificacion y preparando meses editables.
                    </div>
                  </div>
                ) : projectionData ? (
                  <article className="projection-panel">
                    <div className="projection-summary">
                      <div>
                        <span>Meses editables</span>
                        <strong>{projectionEditableCount}</strong>
                      </div>
                      <div>
                        <span>Stock final cargado</span>
                        <strong>{projectionLoadedRecordCount}</strong>
                      </div>
                      <div>
                        <span>Columnas</span>
                        <strong>{projectionData.columns.length}</strong>
                      </div>
                    </div>

                    <div className="projection-toolbar">
                      <label>
                        <span>Año visible</span>
                        <select
                          value={projectionVisibleYear}
                          onChange={(event) => setProjectionVisibleYear(event.target.value)}
                          disabled={projectionYearOptions.length === 0}
                        >
                          {projectionYearOptions.map((year) => (
                            <option key={year} value={year}>
                              {year}
                            </option>
                          ))}
                        </select>
                      </label>
                      <strong>{visibleProjectionRows.length} meses</strong>
                    </div>

                    <div className="projection-workbench">
                      <div className="projection-months" aria-label="Meses de proyeccion">
                        {visibleProjectionRows.map((row) => (
                          <button
                            key={row.key}
                            type="button"
                            className={`projection-month-button ${selectedProjectionRow?.key === row.key ? 'active' : ''}`}
                            onClick={() => setSelectedProjectionKey(row.key)}
                          >
                            <span>{row.label}</span>
                            <em className={`status-pill ${row.editable ? 'is-open' : row.loaded ? 'is-loaded' : 'is-locked'}`}>
                              {row.editable ? 'Editar' : row.loaded ? `${row.stockFinalRows} stock` : 'Vista'}
                            </em>
                          </button>
                        ))}
                        {visibleProjectionRows.length === 0 ? (
                          <div className="projection-empty-months">Sin meses para el año seleccionado.</div>
                        ) : null}
                      </div>

                      {selectedProjectionRow ? (
                        <div className="projection-editor">
                          <div className="projection-editor-header">
                            <div>
                              <span className={`status-pill ${selectedProjectionRow.editable ? 'is-open' : selectedProjectionRow.loaded ? 'is-loaded' : 'is-locked'}`}>
                                {selectedProjectionRow.editable ? 'Mes editable' : selectedProjectionRow.loaded ? 'Mes cargado' : 'Solo visualizacion'}
                              </span>
                              <h3>{selectedProjectionRow.label}</h3>
                              <p>{selectedProjectionRow.lockReason ?? 'Puedes ingresar una o mas colecciones para este periodo.'}</p>
                            </div>
                            {selectedProjectionRow.editable ? (
                              <button className="secondary-button" type="button" onClick={() => handleAddProjectionRecord(selectedProjectionRow.key)}>
                                <Plus size={16} aria-hidden="true" />
                                Agregar fila
                              </button>
                            ) : null}
                          </div>

                          {selectedProjectionRow.editable ? (
                            <div className="projection-record-list">
                              {getProjectionDraftRows(selectedProjectionRow, projectionDrafts).map((record, rowIndex, draftRows) => {
                                const calculatedRecord = calculateProjectionRecord(record, getProjectionRecordTotal(draftRows));

                                return (
                                  <div className="projection-record-card" key={`${selectedProjectionRow.key}-${rowIndex}`}>
                                    <div className="projection-record-title">
                                      <strong>Fila {rowIndex + 1}</strong>
                                      <button
                                        className="icon-button"
                                        type="button"
                                        aria-label={`Eliminar fila ${rowIndex + 1}`}
                                        onClick={() => handleRemoveProjectionRecord(selectedProjectionRow.key, rowIndex)}
                                      >
                                        <Trash2 size={15} aria-hidden="true" />
                                      </button>
                                    </div>

                                    <div className="projection-form-grid">
                                      {projectionData.columns.filter(isProjectionDriverColumn).map((column) => (
                                        <label key={`${selectedProjectionRow.key}-${rowIndex}-${column.name}`}>
                                          {getProjectionLabel(column.name)}
                                          <input
                                            className="projection-input"
                                            type={getProjectionInputType(column)}
                                            value={record[column.name] ?? ''}
                                            onChange={(event) => handleProjectionInputChange(selectedProjectionRow.key, rowIndex, column.name, event.target.value)}
                                          />
                                        </label>
                                      ))}
                                    </div>

                                    <div className="projection-calculated-grid">
                                      {Array.from(PROJECTION_CALCULATED_FIELDS).map((field) => (
                                        <div key={`${selectedProjectionRow.key}-${rowIndex}-${field}`}>
                                          <span>{getProjectionLabel(field)}</span>
                                          <strong>{renderCell(calculatedRecord[field], field)}</strong>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="projection-readonly-list">
                              {selectedProjectionRow.records.map((record) => (
                                <div className="projection-readonly-card" key={record.id}>
                                  <strong>{renderCell(record.values.COLECCION)}</strong>
                                  <div className="projection-readonly-grid">
                                    {getReadonlyProjectionColumns(projectionData.columns).map((column) => (
                                      <div key={`${record.id}-${column.name}`}>
                                        <span>{getProjectionLabel(column.name)}</span>
                                        <em>{renderCell(record.values[column.name], column.name)}</em>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))}
                              {selectedProjectionRow.records.length === 0 ? (
                                <div className="state">
                                  <div>
                                    <strong>Sin registros</strong>
                                    Periodo no cargado y bloqueado por ser historico o mes actual.
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="projection-editor">
                          <div className="state">
                            <div>
                              <strong>Sin meses</strong>
                              Selecciona otro año visible para revisar proyecciones.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                ) : (
                  <div className="state">
                    <div>
                      <strong>Sin proyecciones cargadas</strong>
                      Usa Refrescar para consultar la tabla de planificacion.
                    </div>
                  </div>
                )}
              </section>

              <section className={`section ${activeMenu === 'datos' ? 'active' : ''}`}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Datos base</p>
                    <h2>Muestra de la tabla</h2>
                    <p>Primeras 75 filas con las columnas principales detectadas en BigQuery.</p>
                  </div>
                  <div className="secondary-button" aria-label="Tabla fuente">
                    <Database size={16} aria-hidden="true" />
                    {data.schema.length} columnas
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {Object.keys(data.rows[0] ?? {}).map((column) => (
                          <th key={column}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {Object.entries(row).map(([column, value]) => (
                            <td key={column} className={typeof value === 'number' ? 'numeric' : ''}>
                              {renderCell(value, column)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}
