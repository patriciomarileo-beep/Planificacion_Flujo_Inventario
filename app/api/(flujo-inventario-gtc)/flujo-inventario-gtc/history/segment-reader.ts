import type { BigQuery } from '@google-cloud/bigquery';
import { GtcHistoryReadError } from './reader';
import { classifyReceiptCandidate, collectionIdentity, is2026SegmentReconstruction } from '../../../../../components/menus/flujo-inventario-gtc/compartido/segment-reconstruction-2026';
import type { SegmentReconstructionData, SegmentSource, SegmentReceipt } from '../../../../../components/menus/flujo-inventario-gtc/compartido/segment-reconstruction-2026';
import type { GtcHistoryFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';

const PREFIX = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_';
const quoted = (table: string) => '\x60' + PREFIX + table + '\x60';
export const SEGMENT_READS = [
  { key: 'financial', table: 'TB_PLAN_FLUJO_INVENTARIO', limit: 100_000_000, required: ['ANIO', 'MES', 'MARCA', 'CLASE', 'COLECCION', 'STOCK_INICIAL_VNUEVO', 'STOCK_FINAL_VNUEVO', 'CTO_ACUM_INGRESO', 'COSTO', 'VENTA_NETA', 'CALCULO_AJUSTE_STOCK'],
    query: 'SELECT ANIO year,MES month,COLECCION collection,STOCK_INICIAL_VNUEVO/1000000 opening,STOCK_FINAL_VNUEVO/1000000 closing,CTO_ACUM_INGRESO/1000000 receipts,COSTO/1000000 cost,VENTA_NETA/1000000 sales,CALCULO_AJUSTE_STOCK/1000000 adjustments FROM ' + quoted('TB_PLAN_FLUJO_INVENTARIO') + ' WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className AND (ANIO=@year OR (ANIO=@previousYear AND MES=12)) ORDER BY ANIO,MES,COLECCION' },
  { key: 'original', table: 'TB_INVENTARIO_HISTORICO', limit: 100_000_000, required: ['ANO', 'MES', 'MARCA2', 'CLASE', 'TEMPORADA1ANO1FINAL', 'VNUEVO', 'FECHA'],
    query: 'SELECT ANO year,MES month,TEMPORADA1ANO1FINAL collection,SUM(VNUEVO)/1000000 closing,COUNT(*) records,COUNTIF(VNUEVO IS NULL) invalid,COUNTIF(FECHA IS NULL OR NOT REGEXP_CONTAINS(FECHA,CAST(ANO AS STRING))) invalidDates,ARRAY_AGG(DISTINCT FECHA IGNORE NULLS) dates FROM ' + quoted('TB_INVENTARIO_HISTORICO') + ' WHERE UPPER(TRIM(MARCA2))=@brand AND UPPER(TRIM(CLASE))=@className AND (ANO=@year OR (ANO=@previousYear AND MES=12)) GROUP BY ANO,MES,TEMPORADA1ANO1FINAL ORDER BY ANO,MES,collection' },
  { key: 'commercial', table: 'TB_TBX_VENTA_TRX_INV_ERP_CL', limit: 250_000_000, required: ['ANO', 'MES', 'MARCA', 'CLASE', 'COLECCION_ACTUAL', 'GENERO', 'TIPO', 'NEGOCIO', 'VENTA_NETA', 'COSTO', 'UNIDADES'],
    query: 'SELECT ANO year,MES month,NULLIF(TRIM(COLECCION_ACTUAL),"") collection,NULLIF(TRIM(GENERO),"") gender,NULLIF(TRIM(TIPO),"") type,SUM(VENTA_NETA)/1000000 sales,SUM(COSTO)/1000000 cost,SUM(UNIDADES) units,COUNT(*) records,COUNTIF(VENTA_NETA IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA)) invalidSales,COUNTIF(COSTO IS NULL OR IS_NAN(COSTO) OR IS_INF(COSTO)) invalidCost,COUNTIF(UNIDADES IS NULL OR IS_NAN(UNIDADES) OR IS_INF(UNIDADES)) invalidUnits FROM ' + quoted('TB_TBX_VENTA_TRX_INV_ERP_CL') + ' WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className AND ANO BETWEEN @firstYear AND @year AND MES BETWEEN 1 AND 12 GROUP BY 1,2,3,4,5 ORDER BY ANO,MES,collection,gender,type' },
  { key: 'commercialBusiness', table: 'TB_TBX_VENTA_TRX_INV_ERP_CL', limit: 250_000_000, required: ['ANO','MES','MARCA','CLASE','COLECCION_ACTUAL','GENERO','TIPO','NEGOCIO','VENTA_NETA','COSTO'],
    query: 'SELECT ANO year,MES month,NULLIF(TRIM(COLECCION_ACTUAL),"") collection,NULLIF(TRIM(GENERO),"") gender,NULLIF(TRIM(TIPO),"") type,NULLIF(TRIM(NEGOCIO),"") business,SUM(VENTA_NETA)/1000000 sales,SUM(COSTO)/1000000 cost,CAST(NULL AS FLOAT64) units,COUNT(*) records,COUNTIF(VENTA_NETA IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA)) invalidSales,COUNTIF(COSTO IS NULL OR IS_NAN(COSTO) OR IS_INF(COSTO)) invalidCost,0 invalidUnits FROM ' + quoted('TB_TBX_VENTA_TRX_INV_ERP_CL') + ' WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className AND ANO BETWEEN @firstYear AND @year AND MES BETWEEN 1 AND 12 GROUP BY 1,2,3,4,5,6 ORDER BY ANO,MES,collection,gender,type' },
  { key: 'receipts', table: 'TB_REPORTE_ACUMULATIVO', limit: 100_000_000, required: ['Anio', 'Mes', 'Marca', 'Clase', 'Coleccion', 'Cto_en_Bodega_Pesos', 'Cto_en_Bodega', 'TC', 'Cto_Bodega_HOMBRE', 'Cto_Bodega_MUJER', 'Cto_Bodega_NINO', 'Cto_Bodega_NINA', 'Cto_Bodega_OTROS', 'Cto_Bodega_UNISEX'],
    query: 'SELECT Anio year,Mes month,Coleccion collection,Cto_en_Bodega_Pesos pesos,Cto_en_Bodega other,TC tc,Cto_Bodega_HOMBRE hombre,Cto_Bodega_MUJER mujer,Cto_Bodega_NINO nino,Cto_Bodega_NINA nina,Cto_Bodega_OTROS otros,Cto_Bodega_UNISEX unisex FROM ' + quoted('TB_REPORTE_ACUMULATIVO') + ' WHERE UPPER(TRIM(Marca))=@brand AND UPPER(TRIM(Clase))=@className AND Anio BETWEEN @firstYear AND @year' },
  { key: 'toolbox', table: 'TB_CONSOLIDADA_TOOLBOX_CL', limit: 300_000_000, required: ['ANO', 'ANO_2', 'MES', 'MARCA', 'CLASE', 'ORIGEN_DATO', 'FECHA_EJECUCION', 'NEGOCIO_DETALLE', 'VENTA_NETA', 'VENTA_COSTO'],
    fallbackQuery: 'WITH dated AS (SELECT MARCA,CLASE,ANO_2,MES,ORIGEN_DATO,VENTA_NETA,VENTA_COSTO,FECHA_EJECUCION,MAX(FECHA_EJECUCION) OVER(PARTITION BY ANO_2) latestExecution FROM ' + quoted('TB_CONSOLIDADA_TOOLBOX_CL') + " WHERE SAFE_CAST(ANO AS INT64)=@year AND ANO_2 IN ('2026E','2026FR')) SELECT ANO_2 scenario,MES month,ORIGEN_DATO origin,FECHA_EJECUCION execution,latestExecution,COUNT(*) records,SUM(VENTA_NETA)/1000000 sales,-SUM(VENTA_COSTO)/1000000 cost,COUNTIF(VENTA_NETA IS NULL OR VENTA_COSTO IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA) OR IS_NAN(VENTA_COSTO) OR IS_INF(VENTA_COSTO)) invalid FROM dated WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className AND MES BETWEEN 1 AND 12 AND FECHA_EJECUCION=latestExecution GROUP BY scenario,month,origin,execution,latestExecution ORDER BY scenario,month",
    query: 'WITH dated AS (SELECT MARCA,CLASE,NEGOCIO_DETALLE,ANO_2,MES,ORIGEN_DATO,VENTA_NETA,VENTA_COSTO,FECHA_EJECUCION,MAX(FECHA_EJECUCION) OVER(PARTITION BY ANO_2) latestExecution FROM ' + quoted('TB_CONSOLIDADA_TOOLBOX_CL') + " WHERE SAFE_CAST(ANO AS INT64)=@year AND ANO_2 IN ('2026E','2026FR')) SELECT ANO_2 scenario,MES month,ORIGEN_DATO origin,FECHA_EJECUCION execution,latestExecution,NULLIF(TRIM(NEGOCIO_DETALLE),'') business,COUNT(*) records,SUM(VENTA_NETA)/1000000 sales,-SUM(VENTA_COSTO)/1000000 cost,COUNTIF(VENTA_NETA IS NULL OR VENTA_COSTO IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA) OR IS_NAN(VENTA_COSTO) OR IS_INF(VENTA_COSTO)) invalid FROM dated WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className AND MES BETWEEN 1 AND 12 AND FECHA_EJECUCION=latestExecution GROUP BY scenario,month,origin,execution,latestExecution,business ORDER BY scenario,month" },
  { key: 'plan', table: 'TB_FLUJO_INVENTARIO_ANUAL', limit: 100_000_000, required: ['ANIO', 'MES', 'MARCA', 'CLASE', 'STOCK_INICIAL', 'STOCK_FINAL', 'VENTA_NETA', 'SALIDAS_COSTO', 'INGRESOS_PREVISTOS', 'AJUSTES_PREVISTOS', 'ID_GUARDADO', 'ACTUALIZADO_EN'],
    query: 'SELECT MES month,STOCK_INICIAL opening,STOCK_FINAL closing,VENTA_NETA sales,SALIDAS_COSTO cost,INGRESOS_PREVISTOS receipts,AJUSTES_PREVISTOS adjustments,ID_GUARDADO id,ACTUALIZADO_EN version FROM ' + quoted('TB_FLUJO_INVENTARIO_ANUAL') + ' WHERE ANIO=@year AND UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className ORDER BY MES' },
] as const;
type QueryRow = Record<string, unknown>;
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const stamp = (v: unknown) => typeof v === 'string' ? v : v && typeof v === 'object' && 'value' in v ? String(v.value) : '';
export function buildSegmentReceipts(rows: QueryRow[]): SegmentReceipt[] {
  const groups = new Map<string, SegmentReceipt>();
  for (const row of rows) {
    const collection = row.collection === null ? null : String(row.collection), month = Number(row.month);
    const year = Number(row.year ?? 2026);
    const key = JSON.stringify([year, month, collectionIdentity(collection)]);
    const current = groups.get(key) ?? { year, month, collection, total: 0, candidate: {}, pending: 0, records: 0, eligibleRecords: 0, conversionRows: 0 };
    const pesos = num(row.pesos);
    const result = classifyReceiptCandidate(pesos, num(row.other), num(row.tc), {
      HOMBRE: num(row.hombre), MUJER: num(row.mujer), NINO: num(row.nino), NINA: num(row.nina), OTROS: num(row.otros), UNISEX: num(row.unisex),
    });
    current.records++;
    current.total = current.total === null || pesos === null ? null : current.total + pesos / 1_000_000;
    current.pending = current.pending === null || result.pending === null ? null : current.pending + result.pending;
    if (result.eligible) {
      current.eligibleRecords++; if (result.converted) current.conversionRows++;
      for (const [gender, value] of Object.entries(result.values)) current.candidate[JSON.stringify(gender)] = (current.candidate[JSON.stringify(gender)] ?? 0) + value;
    }
    groups.set(key, current);
  }
  return [...groups.values()];
}
function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  return /invalid_grant|invalid_rapt/i.test(message)
    ? 'Autenticación ADC vencida. Renueve manualmente con gcloud auth application-default login; no se reutilizaron datos antiguos.'
    : error instanceof GtcHistoryReadError ? error.message : 'Lectura no disponible; no se completaron importes con cero.';
}
export function createSegmentReconstructionReader(client: Pick<BigQuery, 'dataset' | 'createQueryJob'>, location: string, now = Date.now) {
  const cache = new Map<string, { body: SegmentReconstructionData; checked: number }>();
  const pending = new Map<string, Promise<SegmentReconstructionData>>();
  async function versions(specs: readonly (typeof SEGMENT_READS)[number][]): Promise<Record<string, SegmentSource>> {
    const entries = await Promise.all(specs.map(async spec => {
      try {
      const [metadata] = await client.dataset('silver', { projectId: 'forus-analitica-test-datalake' }).table('ft_cl_planificacion_' + spec.table).getMetadata();
      const fields = new Map((metadata.schema?.fields ?? []).map((f: { name?: string; type?: string }) => [f.name, f.type]));
      if (spec.required.some(name => !fields.has(name))) throw new GtcHistoryReadError('El esquema de ' + spec.table + ' cambió; reconstrucción pendiente.', 502);
      const timestamp = Number(metadata.lastModifiedTime);
      if (!Number.isFinite(timestamp) || timestamp <= 0) throw new GtcHistoryReadError('Versión de fuente no verificable.', 502);
      return [spec.key, { table: PREFIX + spec.table, version: new Date(timestamp).toISOString() }] as const;
      } catch(error) {
        if(spec.key==='plan')return [spec.key,{table:PREFIX+spec.table,version:'unavailable'}] as const;
        throw error;
      }
    }));
    return Object.fromEntries(entries);
  }
  const read = async (filters: GtcHistoryFilters, refresh = false, includeSavedPlan = false): Promise<SegmentReconstructionData> => {
    if (!is2026SegmentReconstruction(filters)) throw new GtcHistoryReadError('La reconstrucción requiere 2026 y Colección, Género y Tipo específicos.', 400);
    const specs = SEGMENT_READS.filter(spec => includeSavedPlan || spec.key !== 'plan');
    const key = JSON.stringify([filters.brand, filters.className, 2026, includeSavedPlan]);
    if (pending.has(key)) return structuredClone(await pending.get(key)!);
    const task = (async () => {
      const held = cache.get(key);
      if (!refresh && held && now() - held.checked < 60_000) return structuredClone(held.body);
      let before: Record<string, SegmentSource>;
      try { before = await versions(specs); } catch (error) { cache.delete(key); throw new GtcHistoryReadError(safeError(error), 502); }
      if (!refresh && held && Date.parse(held.body.expiresAt) > now()
        && Object.keys(before).every(k => before[k].version === held.body.sources[k]?.version)) {
        held.checked = now(); return structuredClone(held.body);
      }
      const result: Record<string, QueryRow[]> = {}, errors: Record<string, string> = {}, notices: Record<string, string> = {};
      await Promise.all(specs.map(async spec => {
        if(spec.key==='plan'&&before.plan.version==='unavailable') {
          result.plan=[];errors.plan='Plan guardado opcional no disponible; el escenario automático no depende de él.';return;
        }
        try {
          const options = { query: spec.query as string, params: { brand: filters.brand, className: filters.className, year: 2026, previousYear: 2025, firstYear: 2024 },
            location, maximumBytesBilled: String(spec.limit), jobTimeoutMs: 30_000 };
          let [dry] = await client.createQueryJob({ ...options, dryRun: true });
          let estimated = Number(dry.metadata.statistics?.totalBytesProcessed);
          if (Number.isFinite(estimated) && estimated > spec.limit && 'fallbackQuery' in spec) {
            before[spec.key].detailEstimatedBytes = estimated;
            notices[spec.key + 'Business'] = 'Detalle por Negocio pendiente: ' + estimated + ' bytes estimados superan el limite ' + spec.limit + '. Se conservo el total sin inventar el desglose.';
            options.query = spec.fallbackQuery;
            [dry] = await client.createQueryJob({ ...options, dryRun: true });
            estimated = Number(dry.metadata.statistics?.totalBytesProcessed);
          }
          if (!Number.isFinite(estimated) || estimated > spec.limit) throw new GtcHistoryReadError(spec.table + ': presupuesto excedido; ' + estimated + ' bytes estimados, máximo ' + spec.limit + '.', 413, estimated);
          const [job] = await client.createQueryJob(options);
          const [rows] = await job.getQueryResults();
          const [metadata] = await job.getMetadata();
          result[spec.key] = rows as QueryRow[];
          Object.assign(before[spec.key], { estimatedBytes: estimated, processedBytes: Number(metadata.statistics?.totalBytesProcessed),
            billedBytes: Number(metadata.statistics?.query?.totalBytesBilled), jobId: job.id });
        } catch (error) { result[spec.key] = []; if(spec.key === 'commercialBusiness' && error instanceof GtcHistoryReadError && error.status === 413) notices[spec.key] = error.message; else errors[spec.key] = safeError(error); }
      }));
      let after: Record<string, SegmentSource>;
      try { after = await versions(specs); } catch (error) { cache.delete(key); throw new GtcHistoryReadError(safeError(error), 502); }
      if (Object.keys(before).some(k => k!=='plan'&&before[k].version !== after[k]?.version)) throw new GtcHistoryReadError('Las fuentes cambiaron durante la carga. Reintente; no se mezclaron versiones.', 503);
      if(includeSavedPlan && before.plan.version!==after.plan.version) {
        result.plan=[];before.plan=after.plan;errors.plan='El plan opcional cambió durante la lectura; no se aplicó al escenario automático.';
      }
      // Query numeric values are already MM CLP; invalid source values remain null.
      for (const [kind, rows] of Object.entries(result)) {
        if (kind === 'receipts') continue;
        for (const row of rows) for (const [field, value] of Object.entries(row)) {
          if (typeof value === 'number' && !Number.isFinite(value)) row[field] = null;
        }
      }
      const text = (v: unknown): string | null => typeof v === 'string' ? v : null;
      const plan = (result.plan ?? []).map(r => ({ month: Number(r.month), opening: num(r.opening), closing: num(r.closing), sales: num(r.sales), cost: num(r.cost), receipts: num(r.receipts), adjustments: num(r.adjustments), id: stamp(r.id), version: stamp(r.version) }));
      if (plan.length && (plan.length !== 12 || new Set(plan.map(r => r.month)).size !== 12
        || new Set(plan.map(r => JSON.stringify([r.id, r.version]))).size !== 1)) {
        result.plan = []; errors.plan = 'Plan anual inconsistente: no se utilizaron sus ingresos.'; plan.length = 0;
      }
      const body: SegmentReconstructionData = { savedPlanRequested: includeSavedPlan, schemaVersion: 2, source: 'bigquery', kind: 'reconstruction-2026', brand: filters.brand, className: filters.className, year: 2026,
        fetchedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + 300_000).toISOString(), sources: before, errors, notices,
        commercial: (result.commercial ?? []).map(r => ({ ...('business' in r ? { business: text(r.business) } : {}), year: Number(r.year), month: Number(r.month), collection: text(r.collection), gender: text(r.gender), type: text(r.type), sales: num(r.sales), cost: num(r.cost), units: num(r.units), records: Number(r.records), invalidSales: Number(r.invalidSales), invalidCost: Number(r.invalidCost), invalidUnits: Number(r.invalidUnits) })),
        commercialBusinesses: (result.commercialBusiness ?? []).map(r => ({ ...('business' in r ? { business: text(r.business) } : {}), year: Number(r.year), month: Number(r.month), collection: text(r.collection), gender: text(r.gender), type: text(r.type), sales: num(r.sales), cost: num(r.cost), units: num(r.units), records: Number(r.records), invalidSales: Number(r.invalidSales), invalidCost: Number(r.invalidCost), invalidUnits: Number(r.invalidUnits) })),
        financial: (result.financial ?? []).map(r => ({ year: Number(r.year), month: Number(r.month), collection: text(r.collection), opening: num(r.opening), closing: num(r.closing), receipts: num(r.receipts), sales: num(r.sales), cost: num(r.cost), adjustments: num(r.adjustments) })),
        original: (result.original ?? []).map(r => ({ year: Number(r.year), month: Number(r.month), collection: text(r.collection), closing: num(r.closing), records: Number(r.records), invalid: Number(r.invalid), invalidDates: Number(r.invalidDates), dates: Array.isArray(r.dates) ? r.dates.map(String) : [] })),
        receipts: buildSegmentReceipts(result.receipts ?? []),
        toolbox: (result.toolbox ?? []).map(r => ({ ...('business' in r ? { business: text(r.business) } : {}), scenario: stamp(r.scenario), month: Number(r.month), origin: stamp(r.origin), sales: num(r.sales), cost: num(r.cost), records: Number(r.records), invalid: Number(r.invalid), execution: stamp(r.execution), latestExecution: stamp(r.latestExecution) })), plan,
      };
      if (cache.size >= 20) cache.delete(cache.keys().next().value!);
      // Errors are not cached as complete answers; retry performs the failed reads again.
      if (!Object.keys(errors).length) cache.set(key, { body: structuredClone(body), checked: now() });
      return body;
    })();
    pending.set(key, task);
    try { return structuredClone(await task); } finally { pending.delete(key); }
  };
  // Read-only reuse in the new intermediate view; never insert a partial dataset into the collection cache.
  return Object.assign(read, { peekObservedSources(filters: Pick<GtcHistoryFilters,'brand'|'className'|'year'>, sources: Record<string,SegmentSource>) {
    const held=cache.get(JSON.stringify([filters.brand,filters.className,filters.year,false]));
    if(filters.year!==2026||!held||Date.parse(held.body.expiresAt)<=now()||held.body.schemaVersion!==2||!held.body.commercialBusinesses?.length
      ||['financial','original','commercial','commercialBusiness'].some(k=>!sources[k]||sources[k].version!==held.body.sources[k]?.version||held.body.errors[k]))return null;
    return structuredClone(held.body);
  }});
}
