/** Nonzero activity and a published zero are different pieces of original-source evidence. */
export interface ReceiptZeroEvidence {
  table: string; version: string | null; year: number; month: number;
  records: number | null; nullRows: number | null; zeroRows: number | null; nonzeroRows: number | null;
  collectionsUnique: boolean;
}
const SOURCE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const count = (v: unknown): number | null => {
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'string' && !v.trim()) return null;
  const n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : null;
};
/** Counts refer to every selected Collection row, before any COALESCE or financial-days exclusions. */
export function receiptZeroEvidence(row: { collections: unknown; distinctCollections?: unknown;
  receiptsNullRows?: unknown; receiptsZeroRows?: unknown; receiptsEvidence: unknown },
  source: { table: string; version: string | null }, year: number, month: number): ReceiptZeroEvidence {
  const records = count(row.collections), distinct = count(row.distinctCollections);
  return { ...source, year, month, records, nullRows: count(row.receiptsNullRows), zeroRows: count(row.receiptsZeroRows),
    nonzeroRows: count(row.receiptsEvidence), collectionsUnique: records !== null && records > 0 && distinct === records };
}
/** Supports the published financial zero, not certification of physical receipts or operational completeness. */
export function hasPublishedReceiptZero(row: { source: string; quality?: string; year: number; month: number; receipts: unknown;
  receiptsEvidence?: number; collections?: number; receiptZeroEvidence?: ReceiptZeroEvidence;
  daysEvidence?: { table: string; version: string | null; records: number; collectionsUnique: boolean; segmentsComplete: boolean;
    closingNullRows: number | null; costNullRows: number | null; costNonzeroRows: number | null } }): boolean {
  const e = row.receiptZeroEvidence, d = row.daysEvidence;
  return row.source === 'bigquery' && row.quality === 'observed' && row.receipts === 0 && row.receiptsEvidence === 0
    && !!e && e.table === SOURCE && e.year === row.year && e.month === row.month
    && e.version !== null && /^\d+$/.test(e.version) && Number(e.version) > 0
    && e.records !== null && Number.isSafeInteger(e.records) && e.records > 0 && row.collections === e.records
    && e.collectionsUnique && e.nullRows === 0 && e.zeroRows === e.records && e.nonzeroRows === 0
    && !!d && d.table === e.table && d.version === e.version && d.records === e.records
    && d.collectionsUnique && d.segmentsComplete && d.closingNullRows === 0 && d.costNullRows === 0
    && d.costNonzeroRows !== null && d.costNonzeroRows > 0;
}
