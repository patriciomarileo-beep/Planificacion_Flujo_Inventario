import { createHash } from 'node:crypto';
import { ANNUAL_PLAN_NUMBERS } from '../../flujo-inventario/compartido/inventory-annual-plan-store';
import type { HybridMonthlyRecord } from './hybrid-plan-persistence';
import type { HybridSaveHeads, HybridSaveLevel } from './hybrid-plan-save-transport';

export const HYBRID_STORAGE_LEVELS = ['general', 'gender', 'type'] as const;
export const hybridStorageSha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
export const hybridStorageContentHash = (rowHashes: readonly string[]) => hybridStorageSha([...rowHashes].sort().join('\n'));
export const hybridStorageColumns = (level: HybridSaveLevel) => [...new Set(['ANIO','MES','MARCA','CLASE',...Object.values(ANNUAL_PLAN_NUMBERS),
  'ROYALTY','DETALLE_JSON','ID_GUARDADO','ACTUALIZADO_EN','ACTUALIZADO_POR',
  ...(level !== 'general' ? ['GENERO'] : []),...(level === 'type' ? ['TIPO'] : [])])];
/** Snapshot and compare-and-swap use the SAME SQL representation, including timestamp precision.
 * Hash the returned rowJson bytes directly; never parse/re-serialize BigQuery numbers for a CAS proof. */
export function hybridStorageRowSql(level: HybridSaveLevel, alias = 't'): string {
  if (!/^[a-z_]+$/.test(alias)) throw Error('Invalid storage alias');
  const fields = hybridStorageColumns(level).map(column => column === 'ACTUALIZADO_EN'
    ? `FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', ${alias}.ACTUALIZADO_EN, 'UTC') AS ACTUALIZADO_EN`
    : `${alias}.${column}`);
  return `TO_JSON_STRING(STRUCT(${fields.join(', ')}))`;
}
/** Local simulator representation only. Live hashes always come from hybridStorageRowSql. */
export const hybridLocalStorageRowJson = (row: HybridMonthlyRecord, level: HybridSaveLevel) =>
  JSON.stringify(Object.fromEntries(hybridStorageColumns(level).map(column => [column, row[column as keyof HybridMonthlyRecord]])));
export function hybridLocalStorageHeads(tables: Record<HybridSaveLevel, HybridMonthlyRecord[]>): HybridSaveHeads {
  return Object.fromEntries(HYBRID_STORAGE_LEVELS.map(level => {
    const rows=tables[level], first=rows[0];
    return [level, !first ? null : {id:first.ID_GUARDADO,count:rows.length,updatedAt:first.ACTUALIZADO_EN,
      contentHash:hybridStorageContentHash(rows.map(row=>hybridStorageSha(hybridLocalStorageRowJson(row,level))))}];
  })) as HybridSaveHeads;
}
