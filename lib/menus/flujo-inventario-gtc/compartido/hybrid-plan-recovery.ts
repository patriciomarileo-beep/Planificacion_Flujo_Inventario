import { assertHybridExecution } from './hybrid-plan-execution';
import type { HybridPersistenceMode, HybridStorageKind } from './hybrid-plan-execution';
import { hybridRecoveryOriginalsMatch } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
export { hybridRecoveryOriginalsMatch } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import { canAccessBrand, canEditCompanyData } from '../../../compartido/company-policy';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { hybridStorageRowSql, hybridStorageSha, hybridStorageContentHash } from './hybrid-plan-storage-identity';
import { HYBRID_PLAN_TABLES, HYBRID_PLAN_LIMITS, hybridPlanTablesBytes, restoreHybridPlanPersistence } from './hybrid-plan-persistence';
import { saveAssert, HybridSaveError, encodeHybridSaveTransport } from './hybrid-plan-save-transport';
import { freezeScenario } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import { financialGraphEqual } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity';
import { recoverPlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery';
import { createPlanningEditorEngine } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine';
import { planningRuntimeSnapshotContent, planningRuntimeValidityCurrent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { PlanningRuntimeValidity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridPreparedPlan, HybridMonthlyRecord, RestoredHybridPlan } from './hybrid-plan-persistence';
import type { HybridSaveHeads, HybridSaveLevel } from './hybrid-plan-save-transport';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { FrozenPlanningScenario } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';

const LEVELS = ['general', 'gender', 'type'] as const;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export interface HybridStoredPlanRow { level: HybridSaveLevel; rowJson: string; oversized?:boolean }
export interface HybridRecoveryQuery {
  query: string; params: AnnualPlanFilters & { rowLimit: number };
  location: 'us-east4'; maximumBytesBilled: string; useQueryCache: false;
}
/** One job/snapshot, including all current heads: do not filter away an independently changed General. */
export function prepareHybridRecoveryQuery(context: AnnualPlanFilters, maximumBytesBilled: string): HybridRecoveryQuery {
  const checked = parseAnnualPlanFilters(context);
  saveAssert(/^[1-9][0-9]{0,18}$/.test(maximumBytesBilled), 400, 'recovery-budget', 'Falta el l\u00edmite de lectura.');
  const union = LEVELS.map(level => {
    return `SELECT '${level}' AS level, ${hybridStorageRowSql(level)} AS rowJson
FROM \`${HYBRID_PLAN_TABLES[level]}\` AS t
WHERE ANIO = @year AND MARCA = @brand AND CLASE = @className`;
  }).join('\nUNION ALL\n');
  return { query: `WITH bounded AS (${union}\nLIMIT @rowLimit), sized AS (
SELECT level, rowJson, BYTE_LENGTH(rowJson) AS row_bytes, SUM(BYTE_LENGTH(rowJson)) OVER() AS total_bytes FROM bounded)
SELECT level, IF(row_bytes <= ${HYBRID_PLAN_LIMITS.detailBytes+65536} AND total_bytes <= ${HYBRID_PLAN_LIMITS.packageBytes}, rowJson, NULL) AS rowJson,
row_bytes > ${HYBRID_PLAN_LIMITS.detailBytes+65536} OR total_bytes > ${HYBRID_PLAN_LIMITS.packageBytes} AS oversized FROM sized`,
    params: { ...checked, rowLimit: HYBRID_PLAN_LIMITS.rows + 1 }, location: 'us-east4', maximumBytesBilled, useQueryCache: false };
}
export interface CurrentHybridRecoverySources { session: PlanningScenarioSession; policies: ScenarioPlanningPolicies; validity: PlanningRuntimeValidity }
/** Same identity projection already used by V2: execution evidence is retained but is not financial content. */
export interface HybridRecoveryDependencies {
  mode: HybridPersistenceMode; realEnabled?: () => boolean; maximumBytesBilled: string; policies: ScenarioPlanningPolicies; now(): number;
  authorize(request: Request): Promise<{ user: CompanyUser | null; permissionScope: string; status: number }>;
  backend: { kind: HybridStorageKind; snapshot(query: HybridRecoveryQuery): Promise<AsyncIterable<HybridStoredPlanRow>> };
  // Current originals use normal authorized readers; failure never erases the stored plan.
  current(context: AnnualPlanFilters, permissionScope: string, user?: CompanyUser, request?: Request): Promise<CurrentHybridRecoverySources | null>;
}
export interface RecoveredHybridPlanning {
  kind: 'saved-hybrid-planning'; simulated?: boolean; namespace: string; automatic: false;
  archive: RestoredHybridPlan; plan: HybridPreparedPlan; expected: HybridSaveHeads;
  sourceState: 'same' | 'changed' | 'unverifiable';
  editable: boolean; reasons: readonly string[]; validity?:PlanningRuntimeValidity|null;
  editor(): ReturnType<typeof createPlanningEditorEngine>;
}
function validateContext(request: Request) {
  const url = new URL(request.url), id = url.searchParams.get('id');
  saveAssert(id === null || UUID.test(id), 400, 'recovery-id', 'Identificador de guardado inv\u00e1lido.');
  let context: AnnualPlanFilters;
  try { context = parseAnnualPlanFilters(Object.fromEntries(url.searchParams)); }
  catch { throw new HybridSaveError(400, 'recovery-context', 'Selecciona marca, clase y a\u00f1o individuales.'); }
  return { context, id };
}
/** Detached server reader. Neither a public route nor a real BigQuery client is installed. */
export function createHybridPlanRecovery(deps: HybridRecoveryDependencies) {
  type Loaded = { plan: HybridPreparedPlan; archive: RestoredHybridPlan; hashes: Record<HybridSaveLevel,string[]> };
  // Bound memory to one archive. Concurrent callers share only an immutable read;
  // authorization, current-source checks and mutable editors remain per request.
  let active: { key: string; read: Promise<Loaded>; callers: number } | undefined;
  async function load(context: AnnualPlanFilters, requestedId: string | null, permissionScope: string): Promise<Loaded> {
  const query = prepareHybridRecoveryQuery(context, deps.maximumBytesBilled);
  let stream: AsyncIterable<HybridStoredPlanRow>;
  try { stream = await deps.backend.snapshot(query); }
  catch (error) {
    if(error&&typeof error==='object'&&'name'in error&&error.name==='HybridSaveError'&&'status'in error&&[401,403,409,413,423,429].includes(Number(error.status))&&'code'in error&&typeof error.code==='string'&&/^(storage|recovery)-/.test(error.code))throw error;
    throw new HybridSaveError(503, 'recovery-read', 'No se pudo leer la planificaci\u00f3n guardada. No se sustituye por datos autom\u00e1ticos.'); }
  const tables: HybridPreparedPlan['tables'] = { general: [], gender: [], type: [] };
  let id = requestedId;
  const hashes: Record<HybridSaveLevel,string[]> = {general:[],gender:[],type:[]};
  let totalBytes = 0, count = 0;
  try {
    for await (const result of stream) {
      saveAssert(result.oversized!==true,413,'recovery-size','La planificación excede los límites de recuperación.');
      saveAssert(LEVELS.includes(result.level) && typeof result.rowJson === 'string', 409, 'recovery-row', 'Registro guardado incompatible.');
      const size = Buffer.byteLength(result.rowJson); totalBytes += size; count++;
      saveAssert(count <= HYBRID_PLAN_LIMITS.rows && size <= HYBRID_PLAN_LIMITS.detailBytes + 65536
        && totalBytes <= HYBRID_PLAN_LIMITS.packageBytes, 413, 'recovery-size', 'La planificaci\u00f3n excede los l\u00edmites de recuperaci\u00f3n.');
      let row: HybridMonthlyRecord;
      try { row = JSON.parse(result.rowJson); } catch { throw new HybridSaveError(409, 'recovery-row', 'Registro guardado da\u00f1ado.'); }
      saveAssert(row && typeof row.ID_GUARDADO === 'string' && UUID.test(row.ID_GUARDADO),409,'recovery-head-conflict','Identificador vigente incompatible.');
      id ??= row.ID_GUARDADO;
      hashes[result.level].push(hybridStorageSha(result.rowJson));
      saveAssert(row && row.ID_GUARDADO === id, 409, 'recovery-head-conflict',
        'Los niveles no pertenecen al mismo guardado. General pudo cambiar independientemente.');
      tables[result.level].push(row);
    }
  } catch (error) {
    if (error && typeof error === 'object' && 'name' in error && error.name === 'HybridSaveError'
      && 'status' in error && typeof error.status === 'number' && 'code' in error
      && typeof error.code === 'string' && /^(storage|recovery)-/.test(error.code)) throw error;
    throw new HybridSaveError(503, 'recovery-read', 'La lectura qued\u00f3 incompleta; no se activa una planificaci\u00f3n parcial.');
  }
  saveAssert(count > 0, 404, 'recovery-not-found', 'No existe la planificaci\u00f3n solicitada.');
  saveAssert(LEVELS.every(level => tables[level].length > 0), 409, 'recovery-incomplete', 'Falta uno de los niveles del guardado.');
  let manifest;
  try { manifest = JSON.parse(tables.general[0].DETALLE_JSON).hybrid.manifest; }
  catch { throw new HybridSaveError(409, 'recovery-legacy', 'General no conserva el contrato coordinado del H\u00edbrido.'); }
  saveAssert(manifest?.save?.identity?.model === 'hybrid' && manifest.save.identity.permissionScope === permissionScope,
    403, 'recovery-scope', 'Los permisos actuales no corresponden al contexto financiero guardado.');
  saveAssert(LEVELS.every(l => tables[l].every(r => typeof r.DETALLE_JSON === 'string')), 409, 'recovery-row', 'Falta el detalle financiero de un registro.');
  const identity = { model: 'hybrid' as const, permissionScope: permissionScope };
  const plan: HybridPreparedPlan = { format: 'hybrid-applied-plan', version: 1, tables,
    sizes: { archiveBytes: manifest.archive?.bytes, compressedBytes: manifest.archive?.compressedBytes,
      jsonBytes: hybridPlanTablesBytes(tables), largestDetailBytes: Math.max(...LEVELS.flatMap(l => tables[l].map(r => Buffer.byteLength(r.DETALLE_JSON)))) } };
  let archive: RestoredHybridPlan;
  try { archive = restoreHybridPlanPersistence(plan, { ...context, identity }); }
  catch { throw new HybridSaveError(409, 'recovery-integrity', 'El guardado no supera las comprobaciones de integridad y completitud.'); }
  return { plan: freezeScenario(plan) as HybridPreparedPlan, archive, hashes };
  }
  return async (request: Request): Promise<RecoveredHybridPlanning> => {
    assertHybridExecution(deps,deps.backend.kind);
    saveAssert(request.method === 'GET', 405, 'recovery-method', 'M\u00e9todo de recuperaci\u00f3n no permitido.');
    const { context, id } = validateContext(request);
    let access: Awaited<ReturnType<HybridRecoveryDependencies['authorize']>>;
    try { access = await deps.authorize(request); }
    catch { throw new HybridSaveError(503, 'recovery-auth-unavailable', 'No se pudo comprobar la autorizaci\u00f3n corporativa.'); }
    saveAssert(access.user, [401,403,503].includes(access.status) ? access.status : 403, 'recovery-auth', 'Se requiere autorizaci\u00f3n corporativa vigente.');
    saveAssert(typeof access.permissionScope === 'string' && access.permissionScope.length > 0 && access.permissionScope.length <= 4096,
      403, 'recovery-scope', 'Falta un contexto de permisos v\u00e1lido.');
    saveAssert(canAccessBrand(access.user, context.brand), 403, 'recovery-brand', 'No tienes acceso a esta marca.');
    const key = JSON.stringify([context, id, access.permissionScope]);
    saveAssert(!active || active.key === key && active.callers < 8, 429, 'recovery-busy',
      'Ya se est\u00e1 recuperando una planificaci\u00f3n o se alcanz\u00f3 el l\u00edmite de solicitudes simult\u00e1neas.');
    const flight = active ??= { key, read: load(context, id, access.permissionScope), callers: 0 };
    flight.callers++;
    try {
      const { plan, archive, hashes } = await flight.read;
      const savedId = archive.metadata.id;
      // A caller may wait behind a read. Never reuse the first caller's authorization.
      let refreshed: Awaited<ReturnType<HybridRecoveryDependencies['authorize']>>;
      try { refreshed = await deps.authorize(request); }
      catch { throw new HybridSaveError(503, 'recovery-auth-unavailable', 'No se pudo renovar la autorizaci\u00f3n corporativa.'); }
      saveAssert(refreshed.user && refreshed.permissionScope === access.permissionScope
        && refreshed.user.email === access.user.email && canAccessBrand(refreshed.user, context.brand),
        403, 'recovery-auth', 'La autorizaci\u00f3n cambi\u00f3 durante la recuperaci\u00f3n.');
      access = refreshed;
      const saved = archive.checkpoint, policies = saved.applied.financial?.policies;
      let current: CurrentHybridRecoverySources | null = null;
      try { current = await deps.current(context, access.permissionScope, refreshed.user!, request); } catch { /* Preserve the archive, mark current sources unverifiable. */ }
      let sourceState: RecoveredHybridPlanning['sourceState'] = 'unverifiable';
      try {
        if (current && planningRuntimeValidityCurrent(current.validity, deps.now()))
          sourceState = financialGraphEqual(current.session.sources, saved.sources) && hybridRecoveryOriginalsMatch(current.session.original, saved.original) ? 'same' : 'changed';
      } catch { current = null; }
      const selectedPolicies = policies ?? deps.policies;
      saveAssert(selectedPolicies, 409, 'recovery-policy', 'Falta un perfil compatible para verificar la planificaci\u00f3n original.');
      try { recoverPlanningScenarioSession(saved, selectedPolicies); }
      catch { throw new HybridSaveError(409, 'recovery-financial', 'El aplicado guardado no supera las validaciones financieras de V2.'); }
      const reasons = [
        ...(!canEditCompanyData(refreshed.user) ? ['read-only-role'] : []),
        ...(sourceState !== 'same' ? ['sources-' + sourceState] : []),
        ...(!financialGraphEqual(deps.policies, selectedPolicies) || current && !financialGraphEqual(current.policies, selectedPolicies) ? ['policies-changed'] : []),
      ];
      assertHybridExecution(deps,deps.backend.kind);
      const editable = reasons.length === 0;
      const expected = Object.fromEntries(LEVELS.map(l => [l, { id:savedId, count: plan.tables[l].length,
        updatedAt: archive.metadata.updatedAt,contentHash:hybridStorageContentHash(hashes[l]) }])) as HybridSaveHeads;
      let editor: ReturnType<typeof createPlanningEditorEngine> | undefined;
      return { kind: 'saved-hybrid-planning', automatic: false, simulated: deps.backend.kind==='local-simulation',
        namespace: JSON.stringify(['hybrid', 'saved', savedId, context, access.permissionScope]), archive, plan, expected: freezeScenario(expected), sourceState,
        editable, reasons: Object.freeze(reasons),validity:sourceState==='same'?current?.validity:null,
        editor() {
          saveAssert(editable, 409, 'recovery-edit-blocked', 'Se conserva el guardado; revisa fuentes, permisos y pol\u00edticas antes de continuar editando.');
          return editor ??= createPlanningEditorEngine(saved.original, saved.sources, selectedPolicies, () => Date.now(), saved);
        } };
    } finally { if (--flight.callers === 0 && active === flight) active = undefined; }
  };
}
/** Reuse the bounded Stage 3 wire format. No uncompressed multi-megabyte response is exposed. */
export function hybridRecoveryResponse(recovered: RecoveredHybridPlanning): Response {
  const encoded = encodeHybridSaveTransport({ version: 1, plan: recovered.plan, expected: recovered.expected });
  return new Response(new Uint8Array(encoded.body), { headers: { ...encoded.headers,
    'Cache-Control': 'private, no-store', 'X-Hybrid-Plan-Mode': 'saved', 'X-Hybrid-Save-ID': recovered.archive.metadata.id } });
}
