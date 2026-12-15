export interface AccountingMarginFilters { brand: string; className: string; year: number }
export interface AccountingMarginMonth {
  month: number; value: number | null; records: number;
  scenario?: string | null;
  executionDate?: string | null;
  manual?: boolean;
  derived?: boolean;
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

export function accountingMarginPeriod(response: AccountingMarginResponse | null | undefined, year: number,
  sales: readonly { month: number; value: number | null | undefined }[], period: 1 | 2 | 'year' = 'year') {
  const source = response?.year === year && response.scenario === `${year}E` ? response : null;
  const months = Array.from({ length: period === 'year' ? 12 : 6 }, (_, index) => index + (period === 2 ? 7 : 1));
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const included = months.flatMap(month => {
    const amounts = source?.months.filter(point => point.month === month) ?? [];
    const revenues = sales.filter(point => point.month === month);
    return amounts.length === 1 && revenues.length === 1 && finite(amounts[0].value) && finite(revenues[0].value)
      ? [{ month, amount: amounts[0].value, sale: revenues[0].value }] : [];
  });
  const amount = included.length ? included.reduce((sum, point) => sum + point.amount, 0) : null;
  const revenue = included.length ? included.reduce((sum, point) => sum + point.sale, 0) : null;
  return { value: accountingMarginPercent(amount, revenue), amount, sales: revenue,
    count: included.length, expected: months.length, months: included.map(point => point.month) };
}

export function accountingMarginMonthOrigin(point: AccountingMarginMonth | undefined, year: number, executionDate: string | null) {
  if (point?.manual) return 'Calculado con margen estimado y royalty manual de la hoja.';
  if (point?.derived) return 'Royalty del plan guardado; si no existe un valor guardado, se calcula como margen contable menos margen estimado.';
  if (!point || point.records === 0) return `Sin valor utilizable en REAL, FR ni ${year}_E para este mes.`;
  const scenario = point.scenario ?? `${year}E`;
  if (scenario === String(year)) return `ANO_2 = ${scenario} · Sin filtro ORIGEN_DATO · Ejecución ${point.executionDate ?? executionDate ?? 'no disponible'}.`;
  const selection = scenario === `${year}_E` ? 'Sin valor REAL ni FR del mes; sin filtro ORIGEN_DATO'
    : scenario === `${year}FR` ? 'Sin valor REAL del mes; sin filtro ORIGEN_DATO' : 'ORIGEN_DATO = REAL';
  return `ANO_2 = ${scenario} · ${selection} · Ejecución ${point.executionDate ?? executionDate ?? 'no disponible'}.`;
}
