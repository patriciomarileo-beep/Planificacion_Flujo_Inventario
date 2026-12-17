import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { BigQuery } from '@google-cloud/bigquery';
import { canAccessBrand, accessScope } from './company-policy';
import type { CompanyUser } from './company-policy';
import type { HybridLocalContext } from './hybrid-local-mode';
import { HYBRID_LOCAL_CONTEXT, hybridLocalScope } from './hybrid-local-mode';
import { createGtcCatalogReader, GTC_QUERY } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/options/reader';
import { createObservedInventoryReader, renewObservedPlanningValidity } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader';
import { SEGMENT_READS } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/segment-reader';
import { createTbxReader } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/reader';
import { TBX_QUERIES } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/queries';
import { createHybridLiveInventoryReader } from '../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/live-reader';
import { GTC_ALL } from '../menus/flujo-inventario-gtc/compartido/gtc-catalog';

type Json = Record<string, unknown>;
type MetadataClient = Pick<BigQuery, 'dataset'>;
interface SourceProof { table: string; version: string; schemaHash: string }
interface FileProof { path: string; sha256: string }
interface NativeProof extends FileProof { id: string; namespace: string; key: string; versions: Record<string, string> }
export interface HybridLocalManifest {
  schemaVersion: 1; context: HybridLocalContext; acquisition: string;
  capture: FileProof; sources: SourceProof[]; native: NativeProof[]; frozenMetadata?: FileProof; allOriginalResponses?: (FileProof & { id: string; kind: string })[];
}
interface Captured {
  query: string;
  original: { id: string; jobId: string; sqlHash: string; context: Json; parameters: Json; revisions: Record<string, string>; rows: unknown[] };
  jobMetadata: Json;
  metrics: { id: string; rows: number; originalHash: string; estimatedBytes: number; maximumBytesBilled: number; processedBytes: number; billedBytes: number };
}
interface Loaded { manifest: HybridLocalManifest; raw: Map<string, Captured>; native: Map<string, Json>; metadata: Map<string, Json> }
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const canonical = (v: unknown): string => JSON.stringify(v, (_key, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
const object = (v: unknown): Json => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Json : {};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
function immutable<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(immutable); Object.freeze(value); }
  return value;
}
export class HybridLocalCacheError extends Error {
  readonly status = 412;
  constructor(message: string) { super(message + ' No se ejecutaron consultas financieras ni dry runs.'); this.name = 'HybridLocalCacheError'; }
}
function assert(value: unknown, message: string): asserts value { if (!value) throw new HybridLocalCacheError(message); }
function monthly(value: unknown, fields: string[]) {
  if (!Array.isArray(value) || value.length !== 12 || new Set(value.map(r => object(r).month)).size !== 12) return false;
  return value.every(r => { const row = object(r); return Number.isInteger(row.month) && Number(row.month) >= 1 && Number(row.month) <= 12
    && fields.every(k => row[k] === null || typeof row[k] === 'number' && Number.isFinite(row[k])); });
}

/** Reuses authenticated originals only. This transport has NO financial SQL execution capability. */
export function createHybridLocalCache(options: {
  root: string; manifestPath: string; manifestHash: string; metadata?: MetadataClient; frozen?: boolean; now?: () => number; context?: HybridLocalContext;
}) {
  const now = options.now ?? Date.now;
  const context = options.context ?? HYBRID_LOCAL_CONTEXT;
  assert(!options.frozen || same(context, HYBRID_LOCAL_CONTEXT), 'La captura congelada pertenece a otro contexto.');
  const datasetIdentity = (options.frozen ? 'frozen-merrell-2026-12-15:' : 'verified-local:') + options.manifestHash;
  let loaded: Promise<Loaded> | undefined;
  let verification: Promise<Loaded> | undefined;
  const metadataPending = new Map<string, Promise<Json>>();
  const readers = new Map<string, ReturnType<typeof makeReaders>>();
  const counters = { reusedResults: 0, reusedEstimates: 0, metadataReads: 0, financialQueries: 0, financialDryRuns: 0 };
  function localPath(name: string) {
    const base = path.resolve(options.root, '.cache'), target = path.resolve(options.root, name);
    assert(target.startsWith(base + path.sep) && !name.includes('..'), 'Ruta de caché local incompatible.');
    return target;
  }
  async function verifiedFile(proof: FileProof) {
    assert(/^[a-f0-9]{64}$/.test(proof.sha256), 'Falta la huella de la caché autorizada.');
    let bytes: Buffer;
    try { bytes = await readFile(localPath(proof.path)); } catch { throw new HybridLocalCacheError('Falta un archivo de la carga autorizada del contexto seleccionado.'); }
    assert(bytes.length <= 25 * 1024 * 1024 && sha(bytes) === proof.sha256, 'La integridad de una caché autorizada cambió.');
    return bytes;
  }
  async function load(): Promise<Loaded> {
    // Check the pinned manifest on every request; immutable parsed originals are shared within this process.
    const bytes = await verifiedFile({ path: options.manifestPath, sha256: options.manifestHash });
    if (loaded) return loaded;
    loaded = (async () => {
      const m = JSON.parse(bytes.toString('utf8')) as HybridLocalManifest;
      assert(m.schemaVersion === 1 && same(m.context, context) && Number.isFinite(Date.parse(m.acquisition)), 'Manifiesto fuera del contexto local autorizado.');
      const tables = ['TB_TOTAL_STOCK_TBX', 'TB_RECEPCION_TBX', 'TB_PLAN_FLUJO_INVENTARIO', 'TB_INVENTARIO_HISTORICO', 'TB_TBX_VENTA_TRX_INV_ERP_CL', 'TB_CONSOLIDADA_TOOLBOX_CL'].map(t => 'forus-analitica-test-datalake.silver.ft_cl_planificacion_' + t);
      assert(m.sources.length === 6 && new Set(m.sources.map(s => s.table)).size === 6 && m.sources.every(s => tables.includes(s.table)) && m.native.length === 11, 'La carga local está incompleta.');
      const capturedMetadata = new Map<string, Json>();
      if (options.frozen) {
        assert(m.acquisition.startsWith('2026-12-15T') && m.frozenMetadata, 'Falta el contrato de captura congelada del 15/12/2026.');
        const saved = object(JSON.parse((await verifiedFile(m.frozenMetadata)).toString('utf8')));
        assert(same(saved.context, m.context) && Array.isArray(saved.tables) && saved.tables.length === 6, 'Metadatos de captura incompletos.');
        for (const value of saved.tables) {
          const entry = object(value), proof = m.sources.find(s => s.table === entry.table);
          const meta = { ...entry, schema: { fields: entry.fields } };
          assert(proof && !capturedMetadata.has(proof.table) && metadataVersion(meta) === proof.version
            && sha(JSON.stringify(meta.schema.fields)) === proof.schemaHash, 'Metadatos y revisiones de captura incompatibles.');
          capturedMetadata.set(proof.table, immutable(meta));
        }
      }
      const capture = object(JSON.parse((await verifiedFile(m.capture)).toString('utf8'))), body = object(capture.body);
      assert(body.source === 'bigquery' && same(body.context, context) && Array.isArray(body.raw) && body.raw.length === 7, 'Los siete originales no están completos.');
      const raw = new Map<string, Captured>();
      const sql = new Map<string, string>([['stock', TBX_QUERIES.stock], ['receipts', TBX_QUERIES.receipts], ['catalog', GTC_QUERY],
        ...SEGMENT_READS.filter(s => ['financial', 'original', 'commercial', 'commercialBusiness'].includes(s.key)).map(s => [s.key, s.query] as [string, string])]);
      for (const item of body.raw as Captured[]) {
        const r = item.original, stats = object(item.jobMetadata.statistics), q = object(object(item.jobMetadata.configuration).query);
        const status = object(item.jobMetadata.status), job = object(item.jobMetadata.jobReference), qs = object(stats.query);
        const expected = r.id === 'stock' ? { marca: context.brand, clase: context.className, anio: context.year, anio_anterior: context.year - 1 }
          : r.id === 'receipts' ? { marca: context.brand, clase: context.className, primer_anio: context.year, anio: context.year }
          : r.id === 'catalog' ? { brand: context.brand, blank: '' }
          : { ...context, previousYear: context.year - 1, firstYear: context.year - 2 };
        assert(sql.get(r.id) === item.query && sha(item.query) === r.sqlHash && same(r.parameters, expected) && same(r.context, context), 'SQL o parámetros de originales incompatibles.');
        assert(!raw.has(r.id) && Array.isArray(r.rows) && r.rows.length === item.metrics.rows && sha(JSON.stringify(r)) === item.metrics.originalHash, 'Resultado duplicado, incompleto o alterado.');
        assert(status.state === 'DONE' && !status.errorResult && qs.statementType === 'SELECT' && q.query === item.query && job.jobId === r.jobId && job.location === 'us-east4' && q.useLegacySql === false, 'El resultado no pertenece al job autorizado terminado.');
        const params = Object.fromEntries((q.queryParameters as Array<{ name: string; parameterValue: { value: string | number } }>).map(p => [p.name, p.parameterValue.value]));
        assert(same(Object.fromEntries(Object.entries(params).map(([k,v]) => [k, String(v)])), Object.fromEntries(Object.entries(expected).map(([k,v]) => [k, String(v)]))), 'Parámetros del job incompatibles.');
        assert(Object.entries(r.revisions).every(([table, revision]) => m.sources.some(s => s.table === table && s.version === revision)), 'Revisión de originales incompatible.');
        assert(Number.isSafeInteger(item.metrics.billedBytes) && item.metrics.billedBytes >= 0 && item.metrics.billedBytes <= item.metrics.maximumBytesBilled
          && Number(qs.totalBytesBilled) === item.metrics.billedBytes && Number(qs.totalBytesProcessed ?? stats.totalBytesProcessed) === item.metrics.processedBytes
          && item.metrics.estimatedBytes <= item.metrics.maximumBytesBilled, 'La evidencia de presupuesto no es válida.');
        raw.set(r.id, immutable(item));
      }
      assert(raw.size === sql.size, 'Faltan originales de la carga autorizada.');
      if (m.allOriginalResponses) {
        assert(m.allOriginalResponses.length === 38 && new Set(m.allOriginalResponses.map(p => p.id + ':' + p.kind)).size === 38, 'La evidencia de las 19 respuestas originales está incompleta.');
        await Promise.all(m.allOriginalResponses.map(p => verifiedFile(p)));
      }
      const native = new Map<string, Json>();
      for (const file of m.native) {
        const value = object(JSON.parse((await verifiedFile(file)).toString('utf8'))), b = object(value.body);
        assert(!native.has(file.id) && b.source === 'bigquery' && value.version === b.cacheVersion && same(JSON.parse(String(value.version)), file.versions), 'Contrato de caché nativa incompatible.');
        assert(path.basename(file.path) === sha(file.key) + '.json' && file.path.includes('/' + file.namespace + '/'), 'Clave de caché nativa incompatible.');
        const versions = Object.fromEntries(Object.entries(file.versions).map(([key,v]) => [key, v]));
        assert(Object.entries(versions).every(([key,v]) => m.sources.some(s => s.table.endsWith(key === 'history' ? 'TB_PLAN_FLUJO_INVENTARIO' : 'TB_CONSOLIDADA_TOOLBOX_CL') && s.version === v)), 'Revisión de caché nativa incompatible.');
        if (file.id === '09-filter-catalog') assert(same(b.brands, [context.brand]) && Array.isArray(b.combinations) && b.combinations.every(r => object(r).brand === context.brand), 'El catálogo parcial pertenece a otro contexto.');
        else if (file.id.startsWith('history-')) assert(monthly(b.rows, ['opening','closing','receipts','cost','sales','adjustments']) && (b.rows as Json[]).every(r => r.year === Number(file.id.slice(8))), 'Histórico de otro año o incompleto.');
        else assert(b.brand === context.brand && b.className === context.className && b.year === (file.id === 'budget-' + (context.year + 1) ? context.year + 1 : file.id === '03-sales-' + (context.year - 1) ? context.year - 1 : file.id === '04-sales-' + (context.year - 2) ? context.year - 2 : context.year), 'La respuesta nativa pertenece a otro contexto.');
        if (/^0[1-4]-/.test(file.id)) assert(Array.isArray(b.scenarios) && b.scenarios.length > 0 && b.scenarios.every(s => monthly(object(s).months, ['sales','cost'])), 'Contrato mensual comercial incompleto.');
        if (/^0[5-6]-/.test(file.id)) assert(monthly(b.months, ['value']), 'Contrato contable o Royalty incompleto.');
        if (file.id === 'budget-' + (context.year + 1)) assert(b.scenario === (context.year + 1) + '_E' && b.origin === 'VENTAS_PRESUPUESTO' && monthly(b.rows, ['sales','costSigned']), 'Contrato presupuestario incompatible.');
        native.set(file.id, immutable(b));
      }
      const ids = ['01-sales-' + context.year, '02-business-' + context.year, '03-sales-' + (context.year - 1), '04-sales-' + (context.year - 2), '05-accounting-' + context.year, '06-royalty-' + context.year, 'budget-' + (context.year + 1), '09-filter-catalog', ...[context.year - 2, context.year - 1, context.year].map(y => 'history-' + y)];
      assert(ids.every(id => native.has(id)), 'Faltan contratos nativos de la carga autorizada.');
      return { manifest: immutable(m), raw, native, metadata: capturedMetadata };
    })().catch(error => { loaded = undefined; throw error; });
    return loaded;
  }
  function metadataVersion(m: Json) {
    const streaming = object(m.streamingBuffer);
    return sha(JSON.stringify([m.lastModifiedTime, m.etag, m.numRows, streaming.oldestEntryTime,
      streaming.estimatedRows, streaming.estimatedBytes, m.externalDataConfiguration ? Math.floor(now() / 300000) : null]));
  }
  async function metadata(table: string) {
    if (options.frozen) {
      const saved = (await load()).metadata.get(table);
      assert(saved, 'La captura no contiene metadatos compatibles para esa fuente.');
      return structuredClone(saved);
    }
    if (metadataPending.has(table)) return metadataPending.get(table)!;
    const pending = (async () => {
      const state = await load(), proof = state.manifest.sources.find(s => s.table === table);
      assert(proof, 'Metadatos fuera del contexto autorizado.');
      const [projectId, dataset, tableId] = table.split('.'); counters.metadataReads++;
      assert(options.metadata, 'No hay un verificador disponible para las fuentes vigentes.');
      const [m] = await options.metadata.dataset(dataset, { projectId }).table(tableId).getMetadata();
      const version = metadataVersion(m as Json);
      const label = table.endsWith('TB_CONSOLIDADA_TOOLBOX_CL') ? 'Toolbox' : table.split('.').at(-1)!;
      assert(version === proof.version && sha(JSON.stringify(m.schema?.fields)) === proof.schemaHash, 'La caché local de ' + label + ' ya no coincide con su revisión o esquema en BigQuery. Se requiere una nueva carga autorizada.');
      return m as Json;
    })();
    metadataPending.set(table, pending);
    try { return await pending; } finally { metadataPending.delete(table); }
  }
  async function verify(user: CompanyUser) {
    assert(canAccessBrand(user, context.brand), 'El usuario actual no tiene acceso corporativo a la marca.');
    if (verification) return verification;
    verification = (async () => {
      const data = await load();
      // Concurrent routes share one verification, never one mutable financial scenario.
      await Promise.all([verifiedFile(data.manifest.capture), ...data.manifest.native.map(p => verifiedFile(p)), ...(options.frozen && data.manifest.frozenMetadata ? [verifiedFile(data.manifest.frozenMetadata)] : [])]);
      await Promise.all(data.manifest.sources.map(s => metadata(s.table)));
      return data;
    })();
    try { return await verification; } finally { verification = undefined; }
  }
  function makeReaders(data: Loaded, permissionScope: string) {
    const acquisition = Date.parse(data.manifest.acquisition);
    const client = {
      dataset(dataset: string, settings: { projectId?: string }) {
        return { table(name: string) { return { getMetadata: async () => [await metadata([settings.projectId, dataset, name].join('.'))] }; } };
      },
      async createQueryJob(input: { query: string; params?: Json; location?: string; dryRun?: boolean }) {
        const matches = [...data.raw.values()].filter(r => r.query === input.query && same(r.original.parameters, input.params));
        assert(input.location === 'us-east4' && matches.length === 1, 'No existe una respuesta original autorizada para esa lectura.');
        const saved = matches[0];
        await Promise.all(Object.keys(saved.original.revisions).map(metadata));
        if (input.dryRun) counters.reusedEstimates++; else counters.reusedResults++;
        // Original job and acquisition remain explicit; this never submits a job or a dry run to BigQuery.
        const m = structuredClone(saved.jobMetadata);
        if (input.dryRun) m.statistics = { ...object(m.statistics), totalBytesProcessed: String(saved.metrics.estimatedBytes) };
        return [{ id: saved.original.jobId, metadata: m, getMetadata: async () => [structuredClone(m)], getQueryResults: async () => [structuredClone(saved.original.rows)] }];
      },
    } as unknown as BigQuery;
    const catalog = createGtcCatalogReader(client, 'us-east4', () => acquisition);
    const observed = createObservedInventoryReader(client, 'us-east4', () => acquisition);
    const inventory = createTbxReader(client, 'us-east4', { now: () => acquisition, allowDataReads: () => true });
    const hybrid = createHybridLiveInventoryReader(async (context, permission, refresh) => {
      const r = await inventory.readInventory(context, permission, refresh), at = now();
      return { ...r, checkedAt: new Date(at).toISOString(), expiresAt: new Date(at + 300000).toISOString() };
    }, now);
    return { catalog, observed, hybrid, permissionScope };
  }
  const checkedContext = (params: URLSearchParams, allowYear = false) => {
    assert(params.get('marca') === context.brand && (params.get('clase') === null || params.get('clase') === context.className), 'Lectura fuera del contexto local autorizado.');
    if (params.has('anio')) assert((allowYear ? [context.year - 2, context.year - 1, context.year, context.year + 1] : [context.year]).includes(Number(params.get('anio'))), 'Año fuera del ensayo local.');
  };
  return { datasetIdentity, get counters() { return { ...counters }; }, async verify(user: CompanyUser) { await verify(user); }, async read(resource: string, params: URLSearchParams, user: CompanyUser) {
    const data = await verify(user), scope = sha(hybridLocalScope(accessScope(user), options.frozen ? datasetIdentity : null));
    let r = readers.get(scope);
    if (!r) { r = makeReaders(data, scope); readers.set(scope, r); if (readers.size > 2) readers.delete(readers.keys().next().value!); }
    let body: unknown;
    const native = (id: string) => { const b = data.native.get(id); assert(b, 'Falta una respuesta nativa compatible.'); return structuredClone(b); };
    if (resource.endsWith('/financial-history/options')) {
      const catalog = native('09-filter-catalog');
      body = { ...catalog, brands: [context.brand], combinations: (catalog.combinations as Json[]).filter(c => c.className === context.className && [context.year - 2, context.year - 1, context.year].includes(Number(c.year))) };
    } else if (resource.endsWith('/version')) body = { versions: Object.fromEntries(data.manifest.sources.filter(s => /TB_(PLAN_FLUJO_INVENTARIO|CONSOLIDADA_TOOLBOX_CL)$/.test(s.table)).map(s => [s.table.endsWith('TB_PLAN_FLUJO_INVENTARIO') ? 'history' : 'toolbox', s.version])) };
    else {
      checkedContext(params, true);
      if (resource.endsWith('/financial-history')) body = native('history-' + params.get('anio'));
      else if (resource.endsWith('/sales')) {
        const year = Number(params.get('anio'));
        body = native(year === context.year ? params.get('detalle') === 'negocio' ? '02-business-' + context.year : '01-sales-' + context.year : year === context.year - 1 ? '03-sales-' + (context.year - 1) : year === context.year - 2 ? '04-sales-' + (context.year - 2) : 'unsupported');
      } else if (resource.endsWith('/accounting-margin')) { checkedContext(params); body = native((params.get('metrica') === 'royalty' ? '06-royalty-' : '05-accounting-') + context.year); }
      else if (resource.endsWith('/budget')) body = native('budget-' + (context.year + 1));
      else if (resource.endsWith('/options')) {
        const c = await r.catalog(context.brand);
        // Freeze the hierarchy to the same 2024-2026 reference window as the captured financial package.
        const combinations = options.frozen ? c.combinations.filter(row => row.className === context.className && row.years.some(year => [2024, 2025, 2026].includes(year))) : c.combinations;
        body = { ...c, combinations, checkedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + 900000).toISOString() };
      } else if (resource.endsWith('/history')) {
        checkedContext(params);
        assert(params.get('detalle') === 'inventario-observado-2026' && ['coleccion','genero','tipo'].every(k => params.get(k) === GTC_ALL), 'Detalle fuera del contrato observado completo.');
        body = renewObservedPlanningValidity(await r.observed({ ...context, collection: GTC_ALL, gender: GTC_ALL, type: GTC_ALL }), now());
      } else if (resource.endsWith('/hybrid-sources')) {
        checkedContext(params); body = await r.hybrid.read(context, { model: 'hybrid', permissionScope: scope });
      } else throw new HybridLocalCacheError('Endpoint fuera del ensayo de cachés locales.');
    }
    await verify(user);
    return body;
  } };
}
