import { assertHybridExecution } from './hybrid-plan-execution';
import type { HybridPersistenceMode, HybridStorageKind } from './hybrid-plan-execution';
import { decodeHybridBrowserSave, hybridReceiptGeneralPlan, hybridBrowserExpectedHeads } from './hybrid-plan-browser-server';
import { HYBRID_BROWSER_PROTOCOL } from './hybrid-plan-browser';
import { canAccessBrand, canEditCompanyData } from '../../../compartido/company-policy';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { restoreHybridPlanPersistence, releaseHybridPlanRecoveryCache } from './hybrid-plan-persistence';
import { prepareHybridSaveTransaction, validateHybridSaveHeads } from './hybrid-plan-save-transaction';
import { decodeHybridSaveTransport, HybridSaveError, saveAssert, saveDigest } from './hybrid-plan-save-transport';
import { financialGraphEqual, deeplyImmutableFinancialData } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity';
import { planningSessionOriginalIntact } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session';
import { recoverPlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery';
import { createHybridPlanRecovery, hybridRecoveryOriginalsMatch } from './hybrid-plan-recovery';
import type { HybridRecoveryQuery, HybridStoredPlanRow } from './hybrid-plan-recovery';
import { planningRuntimeValidityCurrent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { PlanningRuntimeValidity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridPreparedPlan, HybridSaveMetadata } from './hybrid-plan-persistence';
import type { HybridSaveJob } from './hybrid-plan-save-transaction';

export const HYBRID_PUBLICATION_BLOCK = 'real-hybrid-storage-disabled';
export interface HybridSaveReceipt { id: string; updatedAt: string; updatedBy: string; counts: { general: number; gender: number; type: number } }
export interface HybridSavedJob { fingerprint: string; receipt: HybridSaveReceipt }
export interface HybridPendingJob { fingerprint:string; pending:true }
/** Storage capability, never an authorization: the coordinator also checks its execution gate. */
export interface HybridLocalSaveBackend {
  kind: HybridStorageKind;
  snapshot(query: HybridRecoveryQuery): Promise<AsyncIterable<HybridStoredPlanRow>>;
  lookup(jobId: string): Promise<HybridSavedJob | HybridPendingJob | null>;
  submit(job: HybridSaveJob, fingerprint: string): Promise<HybridSaveReceipt>;
}
export interface HybridSaveDependencies {
  mode: HybridPersistenceMode; origin: string; realEnabled?: () => boolean; requireAbsent?: boolean;
  // Both values must come from the existing corporate authorizer, never request fields.
  authorize(request: Request): Promise<{ user: CompanyUser | null; permissionScope: string; status: number }>;
  // This resolver must use trusted server sources. A client archive is not an original-source proof.
  original(context: AnnualPlanFilters, permissionScope: string, user?: CompanyUser, request?: Request): Promise<{
    session: PlanningScenarioSession; validity: PlanningRuntimeValidity; policies: ScenarioPlanningPolicies;
  }>;
  revalidateOriginal?: HybridSaveDependencies['original'];
  backend: HybridLocalSaveBackend;
  projectId: string; maximumBytesBilled: string; readMaximumBytesBilled?: string; now(): number;
}
/** Validate the detached archive against trusted originals and the existing V2 evaluator. */
export function validateHybridSaveCheckpoint(checkpoint: PlanningScenarioSession, trusted: PlanningScenarioSession,
  policies: ScenarioPlanningPolicies, royaltyAuthority?:{previous?:PlanningScenarioSession['hybridRoyalty'];confirmed?:boolean}) {
  saveAssert(planningSessionOriginalIntact(trusted) && trusted.applied.version === 0 && !trusted.draft
    && deeplyImmutableFinancialData(trusted,true), 409, 'trusted-original', 'Faltan originales financieros registrados en el servidor.');
  saveAssert(financialGraphEqual(checkpoint.sources, trusted.sources) && hybridRecoveryOriginalsMatch(checkpoint.original, trusted.original),
    409, 'source-conflict', 'Cambiaron los originales, revisiones, contexto o permisos.');
  const royalty=checkpoint.hybridRoyalty;
  saveAssert(royalty===undefined||!royalty.source&&!trusted.hybridRoyalty?.source&&!royaltyAuthority?.previous?.source||financialGraphEqual(royalty,trusted.hybridRoyalty)
    ||financialGraphEqual(royalty,royaltyAuthority?.previous)||royaltyAuthority?.confirmed===true,
    409,'royalty-source','Royalty no coincide con la fuente autorizada ni con la planificación vigente verificada.');
  if(checkpoint.applied.version>0){
    const proof=checkpoint.applied.financial,publication=checkpoint.applied.publicationRequest;
    saveAssert(proof&&publication&&checkpoint.applied.publicationId===publication.id
      &&proof.baseAppliedVersion+1===checkpoint.applied.version&&publication.token.appliedVersion===proof.baseAppliedVersion
      &&checkpoint.applied.version<=checkpoint.applied.commercial.operations.length
      &&financialGraphEqual(publication.currentSources,trusted.sources)&&financialGraphEqual(proof.policies,policies),
      409,'applied-version','El aplicado no conserva su publicación, revisiones y políticas.');
  }
  // Match ALL trusted financial content first. Replay the archived immutable source with Stage 4.1,
  // so jobId/lease renewal cannot alter proofs or require duplicating the full source graph.
  try { recoverPlanningScenarioSession(checkpoint,policies); }
  catch { throw new HybridSaveError(409,'financial-validation','El aplicado no supera las validaciones financieras de V2.'); }

}
function rebindMetadata(plan: HybridPreparedPlan, metadata: HybridSaveMetadata): HybridPreparedPlan {
  const tables = { general: [], gender: [], type: [] } as HybridPreparedPlan['tables'];
  for (const level of ['general', 'gender', 'type'] as const) tables[level] = plan.tables[level].map(row => {
    const detail = JSON.parse(row.DETALLE_JSON); detail.hybrid.manifest.save = metadata;
    return { ...row, ID_GUARDADO: metadata.id, ACTUALIZADO_EN: metadata.updatedAt,
      ACTUALIZADO_POR: metadata.updatedBy, DETALLE_JSON: JSON.stringify(detail) };
  });
  return { ...plan, tables };
}
/** The backend factory remains detached from the UI. Real I/O requires a live explicit gate. */
export function createHybridSaveHandler(deps: HybridSaveDependencies) {
  // Same-instance coalescing is an optimization; durable idempotency is the stable job ID + transaction CAS.
  let validating = 0;
  const pending = new Map<string, { fingerprint: string; task: Promise<HybridSaveReceipt> }>();
  return async (request: Request): Promise<Response> => {
    const respond = (value: unknown, status: number) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
    let admitted = false;
    try {
      assertHybridExecution(deps,deps.backend.kind);
      saveAssert(request.method === 'POST', 405, 'method', 'M\u00e9todo no permitido.');
      saveAssert(request.headers.get('origin') === deps.origin && new URL(request.url).origin === deps.origin,
        403, 'origin', 'Origen de solicitud no autorizado.');
      const access = await deps.authorize(request);
      saveAssert(access.user, [401,403,503].includes(access.status) ? access.status : 403, 'authentication', 'Debes iniciar sesi\u00f3n con autorizaci\u00f3n corporativa.');
      saveAssert(canEditCompanyData(access.user), 403, 'role', 'No tienes permisos de guardado.');
      saveAssert(typeof access.permissionScope==='string'&&access.permissionScope.length>0&&access.permissionScope.length<=4096,403,'scope','Falta un ámbito de permisos vigente.');
      const author=access.user.email, permissionScope=access.permissionScope;
      let context: AnnualPlanFilters;
      try { context = parseAnnualPlanFilters(Object.fromEntries(new URL(request.url).searchParams)); }
      catch { throw new HybridSaveError(400, 'context', 'Selecciona marca, clase y a\u00f1o individuales.'); }
      saveAssert(canAccessBrand(access.user, context.brand), 403, 'brand', 'No tienes acceso a esta marca.');
      saveAssert(validating < 1, 429, 'concurrency', 'Hay demasiados escenarios en validaci\u00f3n.');
      validating++; admitted = true;
      const browser=request.headers.get('x-hybrid-transport')===HYBRID_BROWSER_PROTOCOL;
      let trustedValue: Awaited<ReturnType<HybridSaveDependencies['original']>>|undefined;
      const trustedOriginal=async()=>trustedValue??=await deps.original(context,permissionScope,access.user!,request);
      let previousRoyalty:PlanningScenarioSession['hybridRoyalty'];
      const inspectExisting=async(expected: Parameters<typeof validateHybridSaveHeads>[0])=>{
        const inspect=createHybridPlanRecovery({mode:deps.mode,realEnabled:deps.realEnabled,backend:deps.backend,maximumBytesBilled:deps.readMaximumBytesBilled??deps.maximumBytesBilled,
          policies:(await trustedOriginal()).policies,now:deps.now,authorize:()=>deps.authorize(request),current:async()=>null});
        const inspectUrl=new URL(request.url);inspectUrl.searchParams.delete('id');
        let observed;
        try { const previous=await inspect(new Request(inspectUrl,{headers:request.headers}));observed=previous.expected;previousRoyalty=previous.archive.checkpoint.hybridRoyalty; }
        catch(error){
          if(!(error&&typeof error==='object'&&'status'in error&&error.status===404&&'code'in error&&error.code==='recovery-not-found'))throw error;
          observed={general:null,gender:null,type:null};
        }
        saveAssert(financialGraphEqual(observed,expected),409,'existing-plan-conflict','La planificación vigente cambió; no se reemplazó ninguna hoja.');
      };
      // Validate the stored plan BEFORE expanding the incoming browser graph. This keeps
      // replacement from retaining two complete financial archives simultaneously.
      if(browser){
        const id=request.headers.get('idempotency-key');
        saveAssert(typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id),400,'save-id','Identificador inválido.');
        const expected=hybridBrowserExpectedHeads(request);validateHybridSaveHeads(expected);
        const prior=await deps.backend.lookup('hybrid_save_'+saveDigest(JSON.stringify([context,id])));
        if(deps.requireAbsent)saveAssert(Object.values(expected).every(v=>v===null),409,'first-save-only','Esta autorizacion permite crear solo si las tres tablas estan vacias.');
        if(!prior)await inspectExisting(expected);
        releaseHybridPlanRecoveryCache();
      }

      const decoded=browser?await decodeHybridBrowserSave(request,{id:request.headers.get('idempotency-key')??'',updatedAt:new Date(deps.now()).toISOString(),updatedBy:author,identity:{model:'hybrid',permissionScope}}):null;
      const envelope = decoded?.envelope??await decodeHybridSaveTransport(request); validateHybridSaveHeads(envelope.expected);
      if(deps.requireAbsent)saveAssert(Object.values(envelope.expected).every(v=>v===null),409,'first-save-only','Esta autorizacion no permite reemplazar ninguna planificacion.');
      const identity = { model: 'hybrid' as const, permissionScope };
      const requestId=request.headers.get('idempotency-key');
      let claimed;
      try { claimed=JSON.parse(envelope.plan.tables.general[0].DETALLE_JSON).hybrid.manifest; }
      catch { throw new HybridSaveError(400,'invalid-packet','Falta el contrato del escenario completo.'); }
      saveAssert(claimed?.format==='hybrid-applied-plan'&&claimed.version===1&&financialGraphEqual(claimed.context,context)
        &&financialGraphEqual(claimed.save?.identity,identity)&&typeof requestId==='string'
        &&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId)
        &&claimed.save.id===requestId&&claimed.save.updatedBy===author,403,'save-identity',
        'El contexto, identificador y autor no corresponden a la sesión autorizada.');
      const trusted=await trustedOriginal();
      const checkWriteAccess=async(recheckSources=false)=>{
        assertHybridExecution(deps,deps.backend.kind);
        const refreshed=await deps.authorize(request);
        saveAssert(refreshed.user&&refreshed.permissionScope===permissionScope&&refreshed.user.email===author
          &&canEditCompanyData(refreshed.user)&&canAccessBrand(refreshed.user,context.brand),403,'authorization-changed',
          'La autorización cambió durante la validación; no se guardó ninguna hoja.');
        if(recheckSources&&deps.revalidateOriginal){
          const current=await deps.revalidateOriginal(context,permissionScope,refreshed.user,request);
          saveAssert(financialGraphEqual(current.session.sources,trusted.session.sources)&&hybridRecoveryOriginalsMatch(current.session.original,trusted.session.original)
            &&planningRuntimeValidityCurrent(current.validity,deps.now()),409,'source-conflict','Los originales cambiaron antes de enviar la transaccion.');
        }
        saveAssert(planningRuntimeValidityCurrent(trusted.validity,deps.now()),409,'expired','Las fuentes deben revalidarse antes de guardar.');
      };
      await checkWriteAccess();
      // Only compact rows/chunks are held here. No financial archive is decoded twice concurrently.
      const metadata:HybridSaveMetadata={id:requestId,updatedAt:new Date(deps.now()).toISOString(),updatedBy:author,identity};
      const plan=rebindMetadata(envelope.plan,metadata),prepared=prepareHybridSaveTransaction(plan,envelope.expected,deps);
      const {job,fingerprint}=prepared,key=job.jobReference.jobId;
      const confirmed=await deps.backend.lookup(key);
      if(confirmed){
        saveAssert(confirmed.fingerprint===fingerprint,409,'id-reused','El identificador ya pertenece a otro contenido.');
        saveAssert(!('pending'in confirmed),409,'save-pending','El mismo guardado sigue en curso; consulta su estado antes de reintentar.');
      }else if(!browser){
        await inspectExisting(envelope.expected);
      }
      // Verify the ORIGINAL incoming metadata before rebinding; mixed saves cannot be hidden by canonicalization.
      let restored;
      try { restored=decoded?{checkpoint:decoded.checkpoint}:restoreHybridPlanPersistence(envelope.plan,{...context,identity}); }
      catch { throw new HybridSaveError(400,'invalid-packet','Escenario incompleto, incompatible o modificado.'); }
      if(deps.requireAbsent&&trusted.session.hybridRoyalty?.source)saveAssert(restored.checkpoint.hybridRoyalty,409,'royalty-source','Falta el Royalty disponible en los originales confiables.');
      validateHybridSaveCheckpoint(restored.checkpoint,trusted.session,trusted.policies,{previous:previousRoyalty,confirmed:!!confirmed});
      await checkWriteAccess();
      if(confirmed)return respond({...confirmed.receipt,reused:true,simulated:deps.backend.kind==='local-simulation',plan:hybridReceiptGeneralPlan(plan,confirmed.receipt)},200);
      const prior = pending.get(key);
      if (prior) {
        saveAssert(prior.fingerprint === fingerprint, 409, 'id-reused', 'El identificador ya pertenece a otro contenido.');
        const receipt=await prior.task;return respond({...receipt,reused:true,simulated:deps.backend.kind==='local-simulation',plan:hybridReceiptGeneralPlan(plan,receipt)},200);
      }
      saveAssert(pending.size < 8, 429, 'concurrency', 'Hay demasiados guardados en curso.');
      const task = (async () => {
        const existing = await deps.backend.lookup(key);
        if (existing) {
          saveAssert(existing.fingerprint === fingerprint, 409, 'id-reused', 'El identificador ya pertenece a otro contenido.');
          saveAssert(!('pending'in existing),409,'save-pending','El mismo guardado sigue en curso.');
          return existing.receipt;
        }
        // Exactly one submission. On uncertain failure, caller retries the SAME ID; never automatically resubmit.
        await checkWriteAccess(true);
        return deps.backend.submit(job, fingerprint);
      })();
      pending.set(key, { fingerprint, task });
      try { const receipt=await task;return respond({...receipt,simulated:deps.backend.kind==='local-simulation',requestBytes:prepared.requestBytes,plan:hybridReceiptGeneralPlan(plan,receipt)},200); }
      finally { if (pending.get(key)?.task === task) pending.delete(key); }
    } catch (error) {
      // Shape-based classification survives separate Next module instances. Never expose SQL or credentials.
      if (error && typeof error === 'object' && 'name' in error && error.name === 'HybridSaveError'
        && 'status' in error && 'code' in error && typeof error.code === 'string'
        && typeof error.status === 'number' && [400,401,403,405,409,413,415,423,429,503].includes(error.status))
        return respond({ error: error instanceof Error ? error.message : 'Guardado rechazado.', code: error.code }, error.status);
      if (error instanceof HybridSaveError) return respond({ error: error.message, code: error.code }, error.status);
      return respond({ error: 'No se confirm\u00f3 el guardado; conserva el escenario y reintenta con el mismo identificador.', code: 'save-unconfirmed' }, 503);
    } finally { if (admitted) validating--; }
  };
}
