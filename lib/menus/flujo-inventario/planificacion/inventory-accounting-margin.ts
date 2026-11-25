export interface AccountingMarginFilters { brand: string; className: string; year: number }
export interface AccountingMarginMonth {
  month: number; value: number | null; records: number;
  scenario?: string | null;
  executionDate?: string | null;
}
export interface AccountingMarginResponse extends AccountingMarginFilters {
  source: 'bigquery'; table: string; scenario: string; executionDate: string | null;
  months: AccountingMarginMonth[];
  cacheVersion?: string | null;
}

export function accountingMarginPercent(amount: number | null | undefined, sales: number | null | undefined): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || typeof sales !== 'number' || !Number.isFinite(sales) || sales === 0) return null;
  const ratio = amount / sales * 100;
  return Number.isFinite(ratio) ? ratio : null;
}

export function accountingMarginMonthOrigin(point: AccountingMarginMonth | undefined, year: number, executionDate: string | null) {
  if (!point || point.records === 0) return `Sin valor utilizable en REAL, FR ni ${year}_E para este mes.`;
  const scenario = point.scenario ?? `${year}E`;
  const selection = scenario === `${year}_E` ? 'Sin valor REAL ni FR del mes; sin filtro ORIGEN_DATO'
    : scenario === `${year}FR` ? 'Sin valor REAL del mes; sin filtro ORIGEN_DATO' : 'ORIGEN_DATO = REAL';
  return `ANO_2 = ${scenario} · ${selection} · Ejecución ${point.executionDate ?? executionDate ?? 'no disponible'}.`;
}
