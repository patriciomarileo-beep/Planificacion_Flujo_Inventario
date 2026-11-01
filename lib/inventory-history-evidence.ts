import type { BigQuery } from '@google-cloud/bigquery';
import type { FinancialDaysQueryEvidence } from './inventory-financial-days';

export interface HistorySourceVersion { table: string; version: string | null }
export interface HistoryDaysQueryEvidence extends FinancialDaysQueryEvidence {
  collections: number;
  distinctCollections?: number;
  closingNullRows?: number;
  costNullRows?: number;
  closingNonzeroRows?: number;
  costNonzeroRows?: number;
}
export interface HistoryDaysEvidence extends HistorySourceVersion {
  records: number;
  collectionsUnique: boolean;
  segmentsComplete: boolean;
  closingNullRows: number | null;
  costNullRows: number | null;
  closingNonzeroRows: number | null;
  costNonzeroRows: number | null;
}
// Metadata failures only disable the new comparison; legacy consumers still receive their data.
export async function readHistoryVersion(client: Pick<BigQuery, 'dataset'>, table: string): Promise<string | null> {
  try {
    const [projectId, dataset, name] = table.split('.');
    const [metadata] = await client.dataset(dataset, { projectId }).table(name).getMetadata();
    return metadata.lastModifiedTime == null ? null : String(metadata.lastModifiedTime);
  } catch { return null; }
}
export function stableHistorySource(table: string, before: string | null, after: string | null): HistorySourceVersion {
  return { table, version: before !== null && before === after ? before : null };
}
export function historyDaysEvidence(rows: HistoryDaysQueryEvidence[], source: HistorySourceVersion, segmentsComplete = true): HistoryDaysEvidence {
  const count = (key: keyof HistoryDaysQueryEvidence): number | null => {
    const values = rows.map(row => row[key]);
    return rows.length > 0 && values.every(value => value !== null && value !== undefined && Number.isFinite(Number(value)) && Number(value) >= 0)
      ? values.reduce<number>((sum, value) => sum + Number(value), 0) : null;
  };
  return { ...source, records: count('collections') ?? 0, segmentsComplete,
    collectionsUnique: rows.length > 0 && rows.every(row => row.distinctCollections !== undefined && Number(row.collections) === Number(row.distinctCollections)),
    closingNullRows: count('closingNullRows'), costNullRows: count('costNullRows'),
    closingNonzeroRows: count('closingNonzeroRows'), costNonzeroRows: count('costNonzeroRows') };
}
