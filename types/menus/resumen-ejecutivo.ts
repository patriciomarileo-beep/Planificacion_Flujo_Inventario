export interface SchemaColumn {
  name: string;
  type: string;
  ordinalPosition: number;
}

export interface NumericTotal {
  column: string;
  label: string;
  value: number;
}

export interface TrendPoint {
  period: string;
  value: number;
}

export interface SegmentPoint {
  label: string;
  value: number;
}

export interface DashboardFilters {
  marca?: string;
  clase?: string;
  anio?: string;
}

export interface DashboardFilterOptions {
  marcas: string[];
  clases: string[];
  anios: string[];
}

export type ProjectionFieldValue = string | number | boolean | null;

export interface ProjectionColumn {
  name: string;
  type: string;
  label: string;
  editable: boolean;
}

export interface ProjectionRecordRow {
  id: string;
  values: Record<string, ProjectionFieldValue>;
}

export interface ProjectionMonthRow {
  key: string;
  year: number;
  month: number;
  label: string;
  loaded: boolean;
  loadedRows: number;
  stockFinalRows: number;
  editable: boolean;
  lockReason: string | null;
  values: Record<string, ProjectionFieldValue>;
  records: ProjectionRecordRow[];
}

export interface ProjectionPlannerResponse {
  userEmail: string;
  tableId: string;
  updatedAt: string;
  currentYear: number;
  nextYear: number;
  currentMonth: number;
  columns: ProjectionColumn[];
  rows: ProjectionMonthRow[];
  filters: DashboardFilters;
}

export interface ProjectionSaveRow {
  year: number;
  month: number;
  values: Record<string, ProjectionFieldValue | string>;
}

export type ExecutiveSummaryRowVariant = 'default' | 'highlight' | 'subtotal' | 'blue' | 'gray' | 'danger';

export interface ExecutiveSummaryRow {
  key: string;
  label: string;
  amountMmClp: number | null;
  units: number | null;
  pctOtb?: number | null;
  tc?: number | null;
  variant?: ExecutiveSummaryRowVariant;
}

export interface ExecutiveSeasonSummary {
  key: string;
  title: string;
  collection: 'INVIERNO' | 'VERANO';
  periodLabel: string;
  year: number;
  rows: ExecutiveSummaryRow[];
}

export interface FlujoInventarioResponse {
  userEmail: string;
  tableId: string;
  updatedAt: string;
  totalRows: number;
  dateColumn: string | null;
  dateMin: string | null;
  dateMax: string | null;
  numericTotals: NumericTotal[];
  trendMetric: string | null;
  trend: TrendPoint[];
  segmentDimension: string | null;
  segments: SegmentPoint[];
  executiveSummary: ExecutiveSeasonSummary[];
  filters: DashboardFilters;
  filterOptions: DashboardFilterOptions;
  schema: SchemaColumn[];
  rows: Record<string, unknown>[];
}
