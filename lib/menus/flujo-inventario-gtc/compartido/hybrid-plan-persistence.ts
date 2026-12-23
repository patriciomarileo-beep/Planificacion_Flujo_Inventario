import { withHybridGeneralRoyalty } from '../../../../components/menus/flujo-inventario-gtc/compartido/hybrid-general-royalty';
import { validateHybridRoyalty } from '../../../../components/menus/flujo-inventario-gtc/compartido/hybrid-royalty-snapshot';
import { hybridScenarioMetadataPrefix } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-text';
import { recoverPlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery';
import { EXPERIMENTAL_PLANNING_POLICIES } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime';
import { createHash } from 'node:crypto';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, constants as zlibConstants } from 'node:zlib';
import { ANNUAL_PLAN_TABLE, parseAnnualPlanFilters, validateAnnualPlanMonths } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { ANNUAL_PLAN_NUMBERS } from '../../flujo-inventario/compartido/inventory-annual-plan-store';
import { deeplyImmutableFinancialData, financialGraphEqual } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity';
import { freezeScenario, scenarioAssert } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import { planningSessionOriginalIntact } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session';
import { effectivePlanningRuntimeRows } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-presentation';
import { indicatorKey, indicatorScopeId } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-indicators-model';
import { encodeFinancialArchive } from './hybrid-plan-persistence-codec';
import { decodeFinancialArchiveJson } from './hybrid-plan-archive-json';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { FrozenPlanningScenario, ScenarioScope, ScenarioReadonly } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import type { MonthlyGridRow, MonthlyValueCell } from '../../../../components/menus/flujo-inventario-gtc/compartido/monthly-planning-grid';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { PlanningModelIdentity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';

export const HYBRID_PLAN_FORMAT = 'hybrid-applied-plan';
export const HYBRID_PLAN_VERSION = 1;
export const HYBRID_PLAN_TABLES = {
  general: ANNUAL_PLAN_TABLE, gender: ANNUAL_PLAN_TABLE + '_GENERO', type: ANNUAL_PLAN_TABLE + '_GENERO_TIPO',
} as const;
export const HYBRID_PLAN_LIMITS = Object.freeze({
  archiveBytes: 192 * 1024 * 1024, compressedBytes: 8 * 1024 * 1024,
  detailBytes: 2 * 1024 * 1024, packageBytes: 24 * 1024 * 1024, rows: 12_000,
});
const CHUNK_BYTES = 1024 * 1024;
type Level = keyof typeof HYBRID_PLAN_TABLES;
type Numbers = { [K in Exclude<typeof ANNUAL_PLAN_NUMBERS[keyof typeof ANNUAL_PLAN_NUMBERS], 'ROYALTY'>]: number | null };
export type HybridMonthlyRecord = Numbers & {
  ANIO: number; MES: number; MARCA: string; CLASE: string; ROYALTY: number | null;
  DETALLE_JSON: string; ID_GUARDADO: string; ACTUALIZADO_EN: string; ACTUALIZADO_POR: string;
  GENERO?: string | null; TIPO?: string | null;
};
export interface HybridSaveMetadata {
  id: string; updatedAt: string; updatedBy: string; identity: PlanningModelIdentity;
}
export interface HybridPreparedPlan {
  format: typeof HYBRID_PLAN_FORMAT; version: typeof HYBRID_PLAN_VERSION;
  tables: Record<Level, HybridMonthlyRecord[]>;
  sizes: { archiveBytes: number; compressedBytes: number; jsonBytes: number; largestDetailBytes: number };
}
interface ArchiveDescriptor {
  encoding: 'gzip-base64-graph-v1' | 'brotli-base64-graph-v1'; sha256: string; compressedSha256: string;
  bytes: number; compressedBytes: number; chunks: number;
}
interface Manifest {
  format: typeof HYBRID_PLAN_FORMAT; version: 1; context: AnnualPlanFilters; save: HybridSaveMetadata;
  appliedVersion: number; scenarioVersion: number; scopes: ScenarioScope[]; archive: ArchiveDescriptor;
}
interface HybridRowDetail {
  manifest: Manifest; scope: ScenarioScope;
  evidence: {
    archivePoint: { scopeId: string; month: number; scenario: 'applied-financial' | 'applied-original' };
    accounting: unknown; accountingBasis: 'contable' | 'comercial';
    flow: { partial: boolean; availability: string; provenance: string; identity: unknown; continuity: unknown };
    commercial: { partial: boolean; provenance: string; salesLedger: string | null; costLedger: string | null };
    receipt: unknown;
    royalty?: {amountMMCLP:number|null;percent:number|null;cell:MonthlyValueCell|null};
  };
  chunk?: { index: number; data: string };
}
export interface HybridPlanDetailV1 {
  phase: 'bridge' | 'projection'; readOnly: boolean; sourceLabel: string;
  salesOrigin: string; costOrigin: string; marginOrigin: string; receiptsOrigin: string; missing: string[];
  hybrid: HybridRowDetail;
}
export interface RestoredHybridPlan {
  kind: 'archived-hybrid-plan'; activeSession: false;
  checkpoint: ScenarioReadonly<PlanningScenarioSession>; metadata: HybridSaveMetadata;
}
const hash = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const bytes = (v: string) => Buffer.byteLength(v, 'utf8');
/** Count the identical UTF-8 wire JSON without allocating a second whole multi-megabyte package. */
export function hybridPlanTablesBytes(tables: HybridPreparedPlan['tables']): number {
  const levels=['general','gender','type'] as const;
  let total=bytes('{"general":[],"gender":[],"type":[]}');
  for(const level of levels){
    total+=Math.max(0,tables[level].length-1);
    for(const row of tables[level])total+=bytes(JSON.stringify(row));
  }
  return total;
}
const plainJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const value = (v: unknown): number | null => {
  scenarioAssert(v === null || typeof v === 'number' && Number.isFinite(v), 'persistence-number', 'Importe inválido; pendiente debe ser NULL.');
  return v as number | null;
};
const summary = (s: string) => {
  const suffix = ' · Procedencia íntegra conservada en DETALLE_JSON.hybrid y su archivo financiero.';
  return s.length <= 500 ? s : s.slice(0, 500 - suffix.length) + suffix;
};
const monthList = (months: readonly { month: number }[]) => {
  scenarioAssert(months.length === 12 && new Set(months.map(m => m.month)).size === 12
    && months.every(m => Number.isInteger(m.month) && m.month >= 1 && m.month <= 12),
  'persistence-months', 'Se requieren los doce meses únicos de cada alcance.');
};
function metadata(raw: HybridSaveMetadata): HybridSaveMetadata {
  scenarioAssert(raw && Object.keys(raw).sort().join() === 'id,identity,updatedAt,updatedBy'
    && raw.identity && Object.keys(raw.identity).sort().join() === 'model,permissionScope',
  'persistence-metadata', 'Metadatos de guardado desconocidos.');
  scenarioAssert(raw && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.id),
    'persistence-save-id', 'Identificador de guardado inválido.');
  scenarioAssert(typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt))
    && new Date(raw.updatedAt).toISOString() === raw.updatedAt, 'persistence-date', 'Fecha de guardado inválida.');
  scenarioAssert(typeof raw.updatedBy === 'string' && raw.updatedBy.trim() === raw.updatedBy && raw.updatedBy.length > 0
    && raw.updatedBy.length <= 320 && !/[\u0000-\u001f]/.test(raw.updatedBy), 'persistence-author', 'Autor de guardado inválido.');
  scenarioAssert(raw.identity?.model === 'hybrid' && typeof raw.identity.permissionScope === 'string'
    && raw.identity.permissionScope.length > 0 && raw.identity.permissionScope.length <= 4096,
  'persistence-model', 'Sólo se admite la identidad del Modelo híbrido.');
  return structuredClone(raw);
}
function checkpointScenario(session: ScenarioReadonly<PlanningScenarioSession>): FrozenPlanningScenario {
  scenarioAssert(session?.mode === 'shadow-session' && session.domain === 'shadow' && session.draft === null,
    'persistence-applied', 'Aplica o descarta los cambios pendientes antes de preparar el guardado.');
  scenarioAssert(Number.isSafeInteger(session.applied.version) && session.applied.version >= 0,
    'persistence-version', 'Versión aplicada inválida.');
  const f = session.applied.financial;
  scenarioAssert(session.applied.version === 0 ? session.applied.publicationDomain === 'original' && !f
    : session.applied.publicationDomain === 'financial-memory' && !!f && f.mode === 'evaluated-financial-memory',
  'persistence-applied', 'Se requiere un escenario financiero aplicado, no un candidato de prueba.');
  const s = f?.scenario ?? session.applied.commercial;
  scenarioAssert(s.inventory && s.commerce && s.indicators && !s.tbx && s.unit === 'MMCLP',
    'persistence-dependencies', 'Falta el escenario financiero completo del Híbrido.');
  scenarioAssert(!f || f.scenarioKey === s.identity.key && f.scenarioVersion === s.version,
    'persistence-version', 'La evaluación financiera corresponde a otra versión.');
  scenarioAssert(session.sources.scenarioKey === session.original.identity.key
    && session.sources.sourceIdentity === session.original.sourceIdentity
    && financialGraphEqual(session.sources.revisions, session.original.identity.revisions),
  'persistence-revisions', 'Las revisiones no corresponden a los originales.');
  return s;
}
function scopesFor(s: FrozenPlanningScenario): ScenarioScope[] {
  const scopes = s.inventory!.scopes.map(p => p.scope), keys = scopes.map(indicatorScopeId);
  scenarioAssert(scopes.length > 0 && scopes.filter(p => p.kind === 'general').length === 1 && new Set(keys).size === keys.length,
    'persistence-scopes', 'Alcances ausentes o duplicados.');
  for (const scope of scopes) {
    scenarioAssert(['general', 'gender', 'type'].includes(scope.kind), 'persistence-scope', 'Nivel desconocido.');
    if (scope.kind !== 'general') scenarioAssert(typeof scope.gender === 'string' && scope.gender.trim().length > 0,
      'persistence-dimension', 'Género inválido; no se inventa una dimensión sin atribución.');
    if (scope.kind === 'type') scenarioAssert(typeof scope.type === 'string' && scope.type.trim().length > 0
      && scopes.some(p => p.kind === 'gender' && p.gender === scope.gender), 'persistence-dimension', 'Tipo o Género padre inválido.');
    const own = s.inventory!.scopes.find(p => p.id === indicatorScopeId(scope));
    scenarioAssert(own, 'persistence-scope', 'Clave de inventario incompatible.'); monthList(own.months);
  }
  monthList(s.commerce!.months); monthList(s.originals.months);
  return scopes.map(p => structuredClone(p)) as ScenarioScope[];
}
function assertIdentity(session: ScenarioReadonly<PlanningScenarioSession>, saved: HybridSaveMetadata): FrozenPlanningScenario {
  const s = checkpointScenario(session), original = session.original;
  const p = original.inventory?.source.hybridFinancialPreparation, effective = s.inventory!.source.hybridFinancialPreparation;
  scenarioAssert(p?.identity.model === 'hybrid' && effective?.identity.model === 'hybrid'
    && p.identity.permissionScope === saved.identity.permissionScope && effective.identity.permissionScope === saved.identity.permissionScope,
  'persistence-permissions', 'El escenario pertenece a otro modelo o contexto de permisos.');
  const context = parseAnnualPlanFilters(s.identity);
  scenarioAssert(financialGraphEqual(context, parseAnnualPlanFilters(original.identity))
    && financialGraphEqual(context, p.context) && financialGraphEqual(context, effective.context),
  'persistence-context', 'Los niveles no corresponden al mismo contexto financiero.');
  return s;
}
/** Original view values are projected through the same V2 presenter used by the editor. */
function monthlyProjection(session: ScenarioReadonly<PlanningScenarioSession>, scope: ScenarioScope, originalPoints: ReadonlyMap<string, NonNullable<FrozenPlanningScenario['indicators']>['points'][number]>, effectivePoints: ReadonlyMap<string, NonNullable<FrozenPlanningScenario['indicators']>['points'][number]>) {
  const s = checkpointScenario(session), original = session.original, id = indicatorScopeId(scope);
  const baseFlow = original.inventory!.scopes.find(p => p.id === id);
  scenarioAssert(baseFlow, 'persistence-scope', 'Original de alcance ausente.');
  const ids = ['sales', 'margin', 'opening', 'receipts', 'adjustments', 'cost', 'closing', 'variation', 'financial-days', 'coverage-days', 'gmroi'];
  const raw: MonthlyGridRow[] = ids.map(field => {
    const values = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1, flow = baseFlow.months.find(p => p.month === m)!;
      const c = original.commerce!.originals.months.find(p => p.month === m)!;
      const point = scope.kind === 'general' ? c.general : scope.kind === 'gender'
        ? c.genders.find(p => p.gender === scope.gender)! : c.groups.find(p => p.id === id)!;
      scenarioAssert(point, 'persistence-commercial', 'Alcance comercial ausente.');
      const sale = original.originals.months.find(p => p.month === m)!;
      const salePoint = scope.kind === 'general' ? sale.general : scope.kind === 'gender'
        ? sale.genders.find(p => p.gender === scope.gender)! : sale.groups.find(p => p.id === id)!;
      const indicator = originalPoints.get(indicatorKey(scope,field as import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-indicators-model').ScenarioIndicatorId,{kind:'month',month:m}));
      if (indicator) return structuredClone(indicator.cell) as MonthlyValueCell;
      if (field === 'cost' && flow.originalCells?.cost) return structuredClone(flow.originalCells.cost) as MonthlyValueCell;
      const v = field === 'sales' ? salePoint.presentation?.value ?? point.sales
        : field === 'margin' ? point.marginPercent : field === 'cost' ? point.cost
        : flow[field as 'opening' | 'receipts' | 'adjustments' | 'closing'];
      return { kind: 'value' as const, value: value(v), provenance: field === 'sales' || field === 'margin' || field === 'cost' ? point.provenance : flow.provenance };
    });
    return { id: field, label: field, unit: 'MM CLP', kind: 'calculated', cells: values,
      semester: { rule: field === 'opening' ? 'opening' : field === 'closing' ? 'closing' : 'sum',
        values: values.map((p, i) => ({ month: i + 1, value: p.value ?? null })) } };
  });
  return effectivePlanningRuntimeRows(s, scope, raw, session.applied.financial?.accounting, effectivePoints, false);
}
function projections(session: ScenarioReadonly<PlanningScenarioSession>, saved: HybridSaveMetadata) {
  const s = assertIdentity(session, saved), scopes = scopesFor(s), context = parseAnnualPlanFilters(s.identity);
  const originalPoints=new Map(session.original.indicators!.points.map(p=>[p.key,p])),effectivePoints=new Map(s.indicators!.points.map(p=>[p.key,p]));
  validateHybridRoyalty(session);
  const royalty=session.hybridRoyalty;
  const describe=(text:string)=>summary(hybridScenarioMetadataPrefix(s,text,501));
  const records: Array<{ level: Level; row: Omit<HybridMonthlyRecord, 'DETALLE_JSON'>; detail: Omit<HybridPlanDetailV1, 'hybrid'>; evidence: HybridRowDetail['evidence']; scope: ScenarioScope }> = [];
  for (const scope of scopes) {
    const id = indicatorScopeId(scope), mapped = monthlyProjection(session, scope, originalPoints, effectivePoints), level = scope.kind;
    const royaltyRow=royalty&&scope.kind==='general'?withHybridGeneralRoyalty({identity:saved.identity,scope,context,rows:mapped,
      royalty:null,commercial:null,snapshot:royalty}).find(r=>r.id==='royalty'):undefined;
    for (let month = 1; month <= 12; month++) {
      const flow = s.inventory!.scopes.find(p => p.id === id)!.months.find(p => p.month === month)!;
      const m = s.commerce!.months.find(p => p.month === month)!;
      const c = scope.kind === 'general' ? m.general : scope.kind === 'gender' ? m.genders.find(p => p.id === id)! : m.groups.find(p => p.id === id)!;
      scenarioAssert(c, 'persistence-commercial', 'Mes comercial incompleto.');
      const cell = (field: string) => mapped.find(p => p.id === field)!.cells[month - 1] as MonthlyValueCell;
      const reference = effectivePoints.get(indicatorKey(scope,'variation',{kind:'month',month}));
      const nullableReference = typeof reference?.audit.denominator === 'number' ? reference.audit.denominator : null;
      const numbers: Numbers = {
        STOCK_INICIAL: value(cell('opening').value), VENTA_NETA: value(cell('sales').value), MARGEN_PCT: value(cell('margin').value),
        INGRESOS_PREVISTOS: value(cell('receipts').value), AJUSTES_PREVISTOS: value(cell('adjustments').value),
        SALIDAS_COSTO: value(cell('cost').value), STOCK_FINAL: value(cell('closing').value), VENTA_REFERENCIA_ANTERIOR: value(nullableReference),
        VARIACION_PCT: value(cell('variation').value), DIAS_INVENTARIO: value(cell('financial-days').value),
        DIAS_COBERTURA: value(cell('coverage-days').value), GMROI: value(cell('gmroi').value),
      };
      const readOnly = !session.original.originals.months.find(p => p.month === month)!.editable;
      const generalMonth = scope.kind === 'general' ? s.inventory!.general.find(p => p.month === month) : undefined;
      const row = { ANIO: context.year, MES: month, MARCA: context.brand, CLASE: context.className, ...numbers, ROYALTY: scope.kind==='general'&&royaltyRow?(royaltyRow.cells[month-1] as MonthlyValueCell).value??null:null,
        ID_GUARDADO: saved.id, ACTUALIZADO_EN: saved.updatedAt, ACTUALIZADO_POR: saved.updatedBy,
        ...(scope.kind !== 'general' ? { GENERO: scope.gender } : {}), ...(scope.kind === 'type' ? { TIPO: scope.type } : {}) };
      const detail = { phase: readOnly ? 'bridge' as const : 'projection' as const, readOnly,
        sourceLabel: describe(generalMonth?.sourceLabel ?? flow.provenance), salesOrigin: describe(generalMonth?.salesOrigin ?? cell('sales').provenance),
        marginOrigin: describe(generalMonth?.marginOrigin ?? cell('margin').provenance),
        costOrigin: describe(generalMonth?.costOrigin ?? cell('cost').provenance), receiptsOrigin: describe(generalMonth?.receiptsOrigin ?? cell('receipts').provenance),
        missing: Object.entries({...numbers,...(royalty?{ROYALTY:row.ROYALTY}:{})}).filter(([, v]) => v === null).map(([k]) => k + ': pendiente; no equivale a cero.') };
      const accounting = scope.kind === 'general' ? session.applied.financial?.accounting.find(p => p.period.kind === 'month' && p.period.month === month)
        ?? { originalSource: s.indicators!.source.accounting?.months.find(p => p.month === month) ?? null, evaluated: false } : null;
      records.push({ level, row, detail, scope, evidence: {
        archivePoint: { scopeId: id, month, scenario: session.applied.financial ? 'applied-financial' : 'applied-original' },
        accounting, accountingBasis: scope.kind === 'general' ? 'contable' : 'comercial',
        flow: { partial: flow.partial, availability: flow.availability, provenance: describe(flow.provenance), identity: flow.identity, continuity: flow.continuity },
        commercial: { partial: c.partial, provenance: describe(c.provenance), salesLedger: c.salesLedger, costLedger: c.costLedger },
        ...(royalty?{royalty:{amountMMCLP:scope.kind==='general'?royalty.source?.months.find(p=>p.month===month)?.value??null:null,percent:row.ROYALTY,cell:scope.kind==='general'?royaltyRow!.cells[month-1] as MonthlyValueCell:null}}:{}),
        receipt: scope.kind === 'general' ? s.inventory!.source.hybridFinancialPreparation!.scopes.find(p => p.scope.kind === 'general')!.months.find(p => p.month === month)!.effectiveReceipts : null } });
    }
  }
  scenarioAssert(records.length <= HYBRID_PLAN_LIMITS.rows, 'persistence-size', 'Demasiados registros para un guardado coordinado.');
  return { context, scopes, records, s };
}

type IncomingArchive = { zipped:Buffer; bytes:number; sha256:string; encoding:ArchiveDescriptor['encoding'] };
/** Validate one immutable input, then use its bytes directly for all three levels. */
export function prepareHybridPlanFromGzip<T=undefined>(raw:Buffer,zipped:Buffer|undefined,saved:HybridSaveMetadata,
  accept?:(plan:HybridPreparedPlan)=>T,validate?:(session:PlanningScenarioSession)=>void) {
  scenarioAssert(raw.length<=HYBRID_PLAN_LIMITS.archiveBytes&&(!zipped||zipped.length<=HYBRID_PLAN_LIMITS.compressedBytes),'persistence-size','Archivo demasiado grande.');
  const checkpoint=freezeScenario(decodeFinancialArchiveJson(raw)) as PlanningScenarioSession;
  if(validate)validate(checkpoint);
  else recoverPlanningScenarioSession(checkpoint,checkpoint.applied.financial?.policies??EXPERIMENTAL_PLANNING_POLICIES);
  const sha256=hash(raw);
  const prepare=(data:Buffer,encoding:IncomingArchive['encoding'])=>{
    const plan=monthlyPlan(checkpoint,saved,{zipped:data,bytes:raw.length,sha256,encoding});
    return {checkpoint,plan,prepared:accept?.(plan)};
  };
  if(zipped){
    try{return prepare(zipped,'gzip-base64-graph-v1');}
    catch(error){
      if(!error||typeof error!=='object'||!('code'in error)||!['bigquery-size','persistence-size'].includes(String(error.code)))throw error;
    }
  }
  return prepare(brotliCompressSync(raw,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:5}}),'brotli-base64-graph-v1');
}
export function prepareHybridPlanPersistence(session: PlanningScenarioSession, saved: HybridSaveMetadata): HybridPreparedPlan {
  return monthlyPlan(session,saved);
}
function monthlyPlan(session: PlanningScenarioSession, rawMetadata: HybridSaveMetadata, incoming?:IncomingArchive): HybridPreparedPlan {
  const saved = metadata(rawMetadata);
  scenarioAssert(planningSessionOriginalIntact(session) && deeplyImmutableFinancialData(session,true),
    'persistence-immutable', 'Se requiere una sesión registrada con originales y aplicado inmutables.');
  const projected = projections(session, saved);
  const text = incoming?'':JSON.stringify(encodeFinancialArchive(session)), archiveBytes = incoming?.bytes??bytes(text);
  scenarioAssert(archiveBytes <= HYBRID_PLAN_LIMITS.archiveBytes, 'persistence-size', 'El archivo financiero supera el tamaño permitido.');
  const zipped = incoming?.zipped??brotliCompressSync(Buffer.from(text, 'utf8'), { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } });
  scenarioAssert(zipped.length <= HYBRID_PLAN_LIMITS.compressedBytes, 'persistence-size', 'El archivo comprimido supera el tamaño permitido.');
  const archive: ArchiveDescriptor = { encoding: incoming?.encoding??'brotli-base64-graph-v1', sha256: incoming?.sha256??hash(text), compressedSha256: hash(zipped),
    bytes: archiveBytes, compressedBytes: zipped.length, chunks: Math.ceil(zipped.length / CHUNK_BYTES) };
  scenarioAssert(archive.chunks <= 12, 'persistence-size', 'El archivo no cabe en los doce registros generales.');
  const manifest: Manifest = { format: HYBRID_PLAN_FORMAT, version: 1, context: projected.context, save: saved,
    appliedVersion: session.applied.version, scenarioVersion: projected.s.version, scopes: projected.scopes, archive };
  const tables: HybridPreparedPlan['tables'] = { general: [], gender: [], type: [] };
  let largestDetailBytes = 0;
  for (const p of projected.records) {
    const chunkIndex = p.row.MES - 1;
    const detail: HybridPlanDetailV1 = { ...p.detail, hybrid: { manifest, scope: p.scope, evidence: p.evidence,
      ...(p.level === 'general' && chunkIndex < archive.chunks ? { chunk: { index: chunkIndex,
        data: zipped.subarray(chunkIndex * CHUNK_BYTES, (chunkIndex + 1) * CHUNK_BYTES).toString('base64') } } : {}) } };
    const json = JSON.stringify(detail), size = bytes(json);
    scenarioAssert(size <= HYBRID_PLAN_LIMITS.detailBytes, 'persistence-size', 'DETALLE_JSON supera el tamaño permitido.');
    largestDetailBytes = Math.max(largestDetailBytes, size);
    tables[p.level].push({ ...p.row, DETALLE_JSON: json });
  }
  const jsonBytes = hybridPlanTablesBytes(tables);
  scenarioAssert(jsonBytes <= HYBRID_PLAN_LIMITS.packageBytes, 'persistence-size', 'El paquete supera el tamaño permitido.');
  const result: HybridPreparedPlan = { format: HYBRID_PLAN_FORMAT, version: HYBRID_PLAN_VERSION, tables, sizes: { archiveBytes, compressedBytes: zipped.length, jsonBytes, largestDetailBytes } };
  // The legacy General reader must accept every scalar and its bounded top-level provenance.
  validateAnnualPlanMonths(tables.general.map(r => ({ ...JSON.parse(r.DETALLE_JSON), year: r.ANIO, month: r.MES,
    ...Object.fromEntries(Object.entries(ANNUAL_PLAN_NUMBERS).map(([k, column]) => [k, r[column]])) })), projected.context.year);
  return result;
}

let restoredCache:{key:string;checkpoint:PlanningScenarioSession;projected:ReturnType<typeof projections>;restored:RestoredHybridPlan}|undefined;
/** A validated replacement no longer needs the previous decoded graph. Existing callers keep their immutable value. */
export function releaseHybridPlanRecoveryCache(){restoredCache=undefined;}
/** Hashes check integrity only. Restored data never grants access, freshness or live editor activation. */
export function restoreHybridPlanPersistence(raw: unknown, expected: AnnualPlanFilters & { identity: PlanningModelIdentity }): RestoredHybridPlan {
  scenarioAssert(raw && typeof raw === 'object', 'persistence-package', 'Paquete ausente.');
  const plan = raw as HybridPreparedPlan;
  scenarioAssert(plan.format === HYBRID_PLAN_FORMAT && plan.version === 1 && plan.tables && Object.keys(plan.tables).sort().join() === 'gender,general,type',
    'persistence-format', 'Formato de persistencia desconocido.');
  const levels = ['general', 'gender', 'type'] as const;
  scenarioAssert(levels.every(l => Array.isArray(plan.tables[l])) && levels.reduce((n, l) => n + plan.tables[l].length, 0) <= HYBRID_PLAN_LIMITS.rows,
    'persistence-size', 'Cantidad de registros inválida.');
  const all = levels.flatMap(level => plan.tables[level].map(row => ({ level, row })));
  scenarioAssert(all.length > 0 && hybridPlanTablesBytes(plan.tables) <= HYBRID_PLAN_LIMITS.packageBytes,
    'persistence-size', 'Paquete vacío o demasiado grande.');
  const parsed = all.map(({ level, row }) => {
    scenarioAssert(typeof row.DETALLE_JSON === 'string' && bytes(row.DETALLE_JSON) <= HYBRID_PLAN_LIMITS.detailBytes,
      'persistence-size', 'DETALLE_JSON ausente o demasiado grande.');
    const detail = JSON.parse(row.DETALLE_JSON) as HybridPlanDetailV1;
    scenarioAssert(detail?.hybrid?.manifest?.format === HYBRID_PLAN_FORMAT && detail.hybrid.manifest.version === 1,
      'persistence-format', 'Contrato DETALLE_JSON desconocido.');
    scenarioAssert(Object.keys(detail.hybrid).sort().join() === (detail.hybrid.chunk ? 'chunk,evidence,manifest,scope' : 'evidence,manifest,scope'),
      'persistence-format', 'Propiedades DETALLE_JSON desconocidas.');
    return { level, row, detail };
  });
  const manifest = parsed[0].detail.hybrid.manifest, saved = metadata(manifest.save), context = parseAnnualPlanFilters(expected);
  scenarioAssert(Object.keys(manifest).sort().join() === 'appliedVersion,archive,context,format,save,scenarioVersion,scopes,version',
    'persistence-format', 'Cabecera de guardado desconocida.');
  scenarioAssert(financialGraphEqual(context, manifest.context) && financialGraphEqual(expected.identity, saved.identity),
    'persistence-context', 'El guardado pertenece a otro contexto, modelo o permisos.');
  const a = manifest.archive;
  scenarioAssert((a?.encoding === 'gzip-base64-graph-v1' || a?.encoding === 'brotli-base64-graph-v1') && Number.isSafeInteger(a.bytes) && a.bytes > 0 && a.bytes <= HYBRID_PLAN_LIMITS.archiveBytes
    && Number.isSafeInteger(a.compressedBytes) && a.compressedBytes > 0 && a.compressedBytes <= HYBRID_PLAN_LIMITS.compressedBytes
    && Number.isSafeInteger(a.chunks) && a.chunks >= 1 && a.chunks <= 12
    && /^[a-f0-9]{64}$/.test(a.sha256) && /^[a-f0-9]{64}$/.test(a.compressedSha256),
  'persistence-archive', 'Descriptor de archivo inválido.');
  const keys = new Set<string>(), chunks = new Map<number, Buffer>();
  for (const { level, row, detail } of parsed) {
    scenarioAssert(financialGraphEqual(detail.hybrid.manifest, manifest), 'persistence-mixed', 'Se mezclaron guardados o versiones.');
    const scope = detail.hybrid.scope;
    scenarioAssert(scope?.kind === level && manifest.scopes.some(s => financialGraphEqual(s, scope)), 'persistence-scope', 'Nivel o alcance incompatible.');
    const allowed = [...new Set([...Object.values(ANNUAL_PLAN_NUMBERS), 'ANIO', 'MES', 'MARCA', 'CLASE', 'ROYALTY', 'DETALLE_JSON',
      'ID_GUARDADO', 'ACTUALIZADO_EN', 'ACTUALIZADO_POR', ...(level !== 'general' ? ['GENERO'] : []), ...(level === 'type' ? ['TIPO'] : [])])];
    scenarioAssert(Object.keys(row).length === allowed.length && Object.keys(row).every(k => allowed.includes(k)),
      'persistence-columns', 'Columnas ausentes o incompatibles con el esquema verificado.');
    scenarioAssert(row.ANIO === context.year && row.MARCA === context.brand && row.CLASE === context.className
      && row.ID_GUARDADO === saved.id && row.ACTUALIZADO_EN === saved.updatedAt && row.ACTUALIZADO_POR === saved.updatedBy
      && (scope.kind === 'general' || row.GENERO === scope.gender) && (scope.kind !== 'type' || row.TIPO === scope.type),
    'persistence-context', 'Identidad mensual incompatible.');
    scenarioAssert(Number.isInteger(row.MES) && row.MES >= 1 && row.MES <= 12, 'persistence-months', 'Mes inválido.');
    for (const column of [...Object.values(ANNUAL_PLAN_NUMBERS), 'ROYALTY'] as const) value(row[column]);
    const key = JSON.stringify([level, indicatorScopeId(scope), row.MES]);
    scenarioAssert(!keys.has(key), 'persistence-duplicate', 'Registro mensual duplicado.'); keys.add(key);
    const part = detail.hybrid.chunk;
    if (part) {
      scenarioAssert(level === 'general' && Number.isInteger(part.index) && part.index === row.MES - 1 && part.index < a.chunks
        && typeof part.data === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(part.data) && !chunks.has(part.index),
      'persistence-chunk', 'Fragmento duplicado o incompatible.');
      const content = Buffer.from(part.data, 'base64');
      scenarioAssert(content.toString('base64') === part.data, 'persistence-chunk', 'Base64 inválido.'); chunks.set(part.index, content);
    }
  }
  scenarioAssert(all.length === manifest.scopes.length * 12 && chunks.size === a.chunks,
    'persistence-incomplete', 'Guardado incompleto: faltan niveles, meses o fragmentos.');
  const compressed = Buffer.concat(Array.from({ length: a.chunks }, (_, i) => {
    const part = chunks.get(i); scenarioAssert(part, 'persistence-incomplete', 'Fragmento ausente.'); return part;
  }));
  scenarioAssert(compressed.length === a.compressedBytes && hash(compressed) === a.compressedSha256,
    'persistence-checksum', 'El archivo comprimido no coincide con el guardado.');
  const cacheKey=hash(JSON.stringify(manifest));
  const held=restoredCache?.key===cacheKey?restoredCache:undefined;
  let checkpoint:PlanningScenarioSession,projected:ReturnType<typeof projections>;
  if(held){checkpoint=held.checkpoint;projected=held.projected;}
  else {
  restoredCache=undefined;
  const uncompressed = (a.encoding === 'gzip-base64-graph-v1' ? gunzipSync : brotliDecompressSync)(compressed, { maxOutputLength: HYBRID_PLAN_LIMITS.archiveBytes });
  try{
    scenarioAssert(uncompressed.length === a.bytes && hash(uncompressed) === a.sha256,
      'persistence-checksum', 'El archivo financiero no coincide con el guardado.');
    // Immutable representation only; financial replay, authorization and row checks still
    // follow. This lets all 26+ projections reuse one weakly held metadata expansion.
    checkpoint=freezeScenario(decodeFinancialArchiveJson(uncompressed)) as PlanningScenarioSession;
  }finally{
    // This decompression allocation belongs only to this invocation. Decoded values are plain data,
    // never Buffer slices. Node 24 can release its backing store before replay, rather than waiting for GC.
    const storage=uncompressed.buffer as ArrayBuffer&{transfer?:(length:number)=>ArrayBuffer};
    if(uncompressed.byteOffset===0&&storage.byteLength===uncompressed.byteLength&&typeof storage.transfer==='function'){
      try{storage.transfer(0);}catch{ /* Small/pooled or non-transferable stores remain owned by Node. */ }
    }
  }
  projected=projections(checkpoint!, saved);
  }
  scenarioAssert(financialGraphEqual(projected.scopes, manifest.scopes) && financialGraphEqual(projected.context, manifest.context)
    && checkpoint.applied.version === manifest.appliedVersion && projected.s.version === manifest.scenarioVersion,
  'persistence-version', 'El archivo corresponde a otros originales o versión aplicada.');
  for (const expectedRow of projected.records) {
    const found = parsed.find(p => p.level === expectedRow.level && p.row.MES === expectedRow.row.MES
      && financialGraphEqual(p.detail.hybrid.scope, expectedRow.scope));
    scenarioAssert(found, 'persistence-incomplete', 'Alcance mensual ausente.');
    const { DETALLE_JSON: _detail, ...columns } = found.row;
    const { hybrid, ...legacy } = found.detail;
    scenarioAssert(financialGraphEqual(columns, expectedRow.row) && financialGraphEqual(legacy, plainJson(expectedRow.detail))
      && financialGraphEqual(hybrid.evidence, plainJson(expectedRow.evidence)),
    'persistence-content', 'Los registros mensuales no reproducen el escenario aplicado archivado.');
  }
  if(held)return held.restored;
  const restored=freezeScenario({kind:'archived-hybrid-plan',activeSession:false,checkpoint:checkpoint!,metadata:saved}) as RestoredHybridPlan;
  restoredCache={key:cacheKey,checkpoint:restored.checkpoint as PlanningScenarioSession,projected,restored};
  return restored;
}
