import { gzipSync } from 'node:zlib';
import { hybridBoundOriginal } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import { currentRuntimeOriginalsReady, runtimeOriginalSources } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-current-source-compatibility';
import { hybridIndicatorOriginalContent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-original-content';
import { scenarioCanonical } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import type { FrozenPlanningScenario } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model';
import { assertHybridExecution } from './hybrid-plan-execution';
import type { HybridPersistenceMode, HybridStorageKind } from './hybrid-plan-execution';
import type { HybridTransportBase } from './hybrid-plan-browser-server';
import { MAX_DELTA_BYTES } from './hybrid-plan-delta';
import { decodeHybridBrowserSave, hybridReceiptGeneralPlan, hybridBrowserExpectedHeads } from './hybrid-plan-browser-server';
import { HYBRID_BROWSER_PROTOCOL } from './hybrid-plan-browser';
import { canAccessBrand, canEditCompanyData } from '../../../compartido/company-policy';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { restoreHybridPlanPersistence, releaseHybridPlanRecoveryCache } from './hybrid-plan-persistence';
import { prepareHybridSaveTransaction, validateHybridSaveHeads } from './hybrid-plan-save-transaction';
import { HYBRID_SAVE_LIMITS, decodeHybridSaveTransport, HybridSaveError, saveAssert, saveDigest } from './hybrid-plan-save-transport';
import { financialGraphEqual, deeplyImmutableFinancialData } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity';
import { planningSessionOriginalIntact } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session';
import { recoverPlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery';
import { createHybridPlanRecovery, hybridRecoveryOriginalsMatch } from './hybrid-plan-recovery';
import type { HybridRecoveryQuery, HybridStoredPlanRow, RecoveredHybridPlanning } from './hybrid-plan-recovery';
import type { HybridOriginalRegistration } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import { planningRuntimeValidityCurrent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { PlanningRuntimeValidity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridPreparedPlan, HybridSaveMetadata } from './hybrid-plan-persistence';
import type { HybridSaveJob } from './hybrid-plan-save-transaction';

export const HYBRID_PUBLICATION_BLOCK = 'real-hybrid-storage-disabled';
export interface HybridSaveReceipt { id: string; updatedAt: string; updatedBy: string; counts: { general: number; gender: number; type: number }; hashes?: Record<'general'|'gender'|'type',string> }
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
  mode: HybridPersistenceMode; origin: string; originalMode?:'session-capture'; realEnabled?: () => boolean; requireAbsent?: boolean;
  // Both values must come from the existing corporate authorizer, never request fields.
  authorize(request: Request): Promise<{ user: CompanyUser | null; permissionScope: string; status: number }>;
  // This resolver must use trusted server sources. A client archive is not an original-source proof.
  original(context: AnnualPlanFilters, permissionScope: string, user?: CompanyUser, request?: Request): Promise<{
    session: PlanningScenarioSession; validity: PlanningRuntimeValidity; policies: ScenarioPlanningPolicies; transportBase?: HybridTransportBase;
  }>;
  revalidateOriginal?: HybridSaveDependencies['original'];
  policies?: ScenarioPlanningPolicies;
  registerRecoveredOriginals?(plan:RecoveredHybridPlanning,request:Request):Promise<{
    registration:HybridOriginalRegistration;original:Awaited<ReturnType<HybridSaveDependencies['original']>>;
  }>;
  backend: HybridLocalSaveBackend;
  projectId: string; maximumBytesBilled: string; readMaximumBytesBilled?: string; now(): number;
}
/** Every differing field is logged in bounded batches. Unknown map keys are indexed, never disclosed. */
function reportOriginalDifferences(comparison:string,left:unknown,right:unknown) {
  const names=new Set('identity context model permissionScope brand className year datasetId key revisions snapshot toolbox commercial sources scenarioKey sourceIdentity catalogRevision financialSourceIdentity inventory indicators commerce businessDistribution originals months groups genders scopes points source version mode unit operations derived receipts costs sales cost margin marginAmount marginPercent opening closing adjustments ledger value original effective partial provisional availability policy policies sourceTable sourceRevision revision sourceModifiedAt historyVersion history anchor generalMonths budget accounting reference catalog study coverage input reconstruction audit periods state records primaryRecords businessRecords primaryCost businessCost difference sourceKey checkedAt expiresAt fetchedAt snapshotTime financialSourceIdentity sourceIdentity originals totals businesses distribution forecast generalReference sourceBoundary originalLedger effectiveLedger salesLedger costLedger month gender type id cells amounts units numerator denominator classification compatible selectedIds financialIds continuity tolerance records present readOnly status quality basis period universe membersByMonth includedIds'.split(' '));
  const seen=new WeakMap<object,WeakMap<object,{different:boolean}>>();let fields:string[]=[],part=0,total=0;
  const flush=()=>{if(fields.length){console.warn('[V2 Hibrido] Originales de guardado incompatibles',JSON.stringify({event:'hybrid-save-originals-conflict',comparison,part:++part,fields}));fields=[];}};
  const note=(path:string)=>{total++;fields.push(path);if(fields.length===64)flush();};
  const visit=(a:unknown,b:unknown,path:string)=>{
    if(Object.is(a,b))return;
    if(a===null||b===null||typeof a!=='object'||typeof b!=='object'){note(path);return;}
    if(Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))note(path+'.<prototype>');
    let partners=seen.get(a);const held=partners?.get(b);if(held){if(held.different)note(path+'.<shared-difference>');return;}
    if(!partners){partners=new WeakMap();seen.set(a,partners);}const pair={different:false},before=total;partners.set(b,pair);
    const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
    const keys=[...new Set([...Object.keys(x),...Object.keys(y)])];
    for(let i=0;i<keys.length;i++){
      const key=keys[i],segment=Array.isArray(a)&&/^\d+$/.test(key)?key:names.has(key)?key:'<field-'+i+'>';
      const at=path+'.'+segment;
      if(!Object.prototype.hasOwnProperty.call(x,key)||!Object.prototype.hasOwnProperty.call(y,key))note(at+'.<presence>');
      else visit(x[key],y[key],at);
    }
    pair.different=total>before;
  };
  visit(left,right,'originals');if(!total)note('originals.<compatibility-prerequisite>');flush();
}
/** Prove the EXISTING identity derivation before treating a dataset label as local to an instance. */
function originalBindingsVerified(session:PlanningScenarioSession):boolean {
  const s=session.original,i=s.identity,commerce=s.commerce,business=s.businessDistribution,inventory=s.inventory,indicators=s.indicators;
  if(!commerce||!business||!inventory||!indicators||typeof i.datasetId!=='string'||!i.datasetId)return false;
  let key=scenarioCanonical([{brand:i.brand,className:i.className,year:i.year,datasetId:i.datasetId,revisions:i.revisions},s.sourceIdentity]);
  key=scenarioCanonical([key,'effective-commercial-v1',commerce.sourceIdentity]);
  key=scenarioCanonical([key,'effective-businesses-v1',business.sourceIdentity]);
  key=scenarioCanonical([key,'shadow-inventory-fixed-m2-v1',inventory.sourceIdentity]);
  const indicatorId=saveDigest(scenarioCanonical([key,hybridIndicatorOriginalContent(indicators.source,true)]));
  if(indicatorId!==indicators.sourceIdentity)return false;
  key=scenarioCanonical([key,'shadow-effective-indicators-v1',indicatorId]);
  return key===i.key&&session.sources.scenarioKey===i.key&&session.sources.sourceIdentity===s.sourceIdentity
    &&session.sources.financialSourceIdentity===commerce.sourceIdentity&&financialGraphEqual(session.sources.revisions,i.revisions)
    &&commerce.originals.generalReference?.sourceIdentity===s.sourceIdentity
    &&session.sources.catalogRevision===scenarioCanonical([indicators.source.catalog.sourceModifiedAt,indicators.source.catalog.combinations]);
}
/** Compare the same trusted inputs as the browser AND every materialized original; never rewrite a checkpoint. */
export function hybridSaveOriginalsEquivalent(checkpoint:PlanningScenarioSession,trusted:PlanningScenarioSession):boolean {
  const identity=(s:PlanningScenarioSession)=>s.original.inventory?.source.hybridFinancialPreparation?.identity;
  const leftIdentity=identity(checkpoint),rightIdentity=identity(trusted);
  if(!leftIdentity||!rightIdentity){reportOriginalDifferences('model-permissions',leftIdentity,rightIdentity);return false;}
  const incoming=runtimeOriginalSources(trusted.original,rightIdentity);
  if(!incoming){reportOriginalDifferences('input-contract',false,true);return false;}
  // The outer coordinator validates the CURRENT server lease. The comparison uses that verified acquisition frame.
  let inputReasons:readonly string[]=[];
  const inputReady=currentRuntimeOriginalsReady({session:checkpoint,binding:{identity:leftIdentity}},incoming,Date.parse(incoming.snapshot.checkedAt),fields=>{inputReasons=fields;});
  if(!inputReady)console.warn('[V2 Hibrido] Originales de guardado incompatibles',
    JSON.stringify({event:'hybrid-save-originals-conflict',comparison:'financial-prerequisites',part:1,fields:inputReasons}));
  const identical=financialGraphEqual(checkpoint.sources,trusted.sources)&&financialGraphEqual(checkpoint.original,trusted.original);
  const leftBound=originalBindingsVerified(checkpoint),rightBound=identical?leftBound:originalBindingsVerified(trusted),bindings=leftBound&&rightBound;
  if(!bindings)reportOriginalDifferences('internal-bindings',leftBound,rightBound);
  // Each session keeps its own verified binding. Only compare derived labels AFTER
  // source equivalence and local binding verification; never alter the archived graph.
  const comparable=(s:FrozenPlanningScenario)=>bindings&&inputReady?hybridBoundOriginal(s):s;
  const originalEqual=identical||hybridRecoveryOriginalsMatch(comparable(checkpoint.original),comparable(trusted.original),
    (a,b)=>reportOriginalDifferences('complete-originals',a,b));
  // Relevant revisions/catalog are compared in the content proof above; the source
  // vector is already bound locally. Requiring cross-instance hash equality again
  // would turn presentation metadata back into a financial rejection.
  return inputReady&&bindings&&originalEqual;
}

/** Validate the detached archive against trusted originals and the existing V2 evaluator. */
export function validateHybridSaveCheckpoint(checkpoint: PlanningScenarioSession, trusted: PlanningScenarioSession,
  policies: ScenarioPlanningPolicies, royaltyAuthority?:{previous?:PlanningScenarioSession['hybridRoyalty'];confirmed?:boolean}) {
  saveAssert(planningSessionOriginalIntact(trusted) && trusted.applied.version === 0 && !trusted.draft
    && deeplyImmutableFinancialData(trusted,true), 409, 'trusted-original', 'Faltan originales financieros registrados en el servidor.');
  saveAssert(hybridSaveOriginalsEquivalent(checkpoint,trusted),
    409, 'source-conflict', 'Cambiaron los originales, revisiones, contexto o permisos.');
  const royalty=checkpoint.hybridRoyalty;
  saveAssert(royalty===undefined||!royalty.source&&!trusted.hybridRoyalty?.source&&!royaltyAuthority?.previous?.source||financialGraphEqual(royalty,trusted.hybridRoyalty)
    ||financialGraphEqual(royalty,royaltyAuthority?.previous)||royaltyAuthority?.confirmed===true,
    409,'royalty-source','Royalty no coincide con la fuente autorizada ni con la planificación vigente verificada.');
  // Recovery verifies the publication, source bindings, policies and financial proof once.
  if(checkpoint.applied.version>0)saveAssert(checkpoint.applied.version<=checkpoint.applied.commercial.operations.length,
    409,'applied-version','El aplicado no conserva su historial de operaciones.');
  try { recoverPlanningScenarioSession(checkpoint,policies,trusted); }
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
  // One validation and submission at a time. Job IDs provide durable idempotency across processes.
  let validating = 0;
  const validateExpected = (expected: Parameters<typeof validateHybridSaveHeads>[0]) => {
    validateHybridSaveHeads(expected);
    if (deps.requireAbsent) saveAssert(Object.values(expected).every(head => head === null), 409, 'first-save-only',
      'Esta autorizacion permite crear solo si las tres tablas estan vacias.');
    const heads=Object.values(expected);
    saveAssert(heads.every(head=>head===null)||heads.every(head=>head!==null&&head.id===heads[0]?.id),
      409,'existing-plan-conflict','Los tres niveles deben identificar el mismo guardado esperado. Se conserva el aplicado.');
  };
  return async (request: Request): Promise<Response> => {
    const started=performance.now(),timings:Record<string,number>={};
    const respond = (value: unknown, status: number) => {
      console.info('[V2 Hibrido] Tiempo de guardado',JSON.stringify({event:'hybrid-save-timing',status,totalMs:Math.round(performance.now()-started),...timings}));
      return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
    };
    let admitted = false;
    let tracking:Record<string,unknown>|undefined;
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
      const archivedId=browser?new URL(request.url).searchParams.get('id'):null;
      let trustedValue: Awaited<ReturnType<HybridSaveDependencies['original']>>|undefined;
      let recoveredRegistration:HybridOriginalRegistration|undefined;
      let archivedOriginalVerified=false;
      let base:HybridTransportBase|undefined;
      let expected,previousJob:HybridSavedJob|HybridPendingJob|null=null;
      const trustedOriginal=async()=>trustedValue??=await deps.original(context,permissionScope,access.user!,request);
      let previousRoyalty:PlanningScenarioSession['hybridRoyalty'];
      const inspectExisting=async(expected: Parameters<typeof validateHybridSaveHeads>[0],confirmedId?:string)=>{
        const inspect=createHybridPlanRecovery({mode:deps.mode,realEnabled:deps.realEnabled,backend:deps.backend,maximumBytesBilled:deps.readMaximumBytesBilled??deps.maximumBytesBilled,
          policies:deps.policies??(await trustedOriginal()).policies,now:deps.now,authorize:()=>deps.authorize(request)});
        const inspectUrl=new URL(request.url);inspectUrl.searchParams.delete('id');
        let observed,previous:RecoveredHybridPlanning|undefined;
        try { previous=await inspect(new Request(inspectUrl,{headers:request.headers}));observed=previous.expected;previousRoyalty=previous.archive.checkpoint.hybridRoyalty; }
        catch(error){
          if(!(error&&typeof error==='object'&&'status'in error&&error.status===404&&'code'in error&&error.code==='recovery-not-found'))throw error;
          observed={general:null,gender:null,type:null};
        }
        // A confirmed retry may read its own committed plan; the existing job fingerprint
        // is checked below and this path never submits a second transaction.
        saveAssert(financialGraphEqual(observed,expected)||!!confirmedId&&previous?.archive.metadata.id===confirmedId,
          409,'existing-plan-conflict','La planificación vigente cambió; no se reemplazó ninguna hoja.');
        if(archivedId){
          saveAssert(previous&&previous.editable&&(previous.archive.metadata.id===archivedId||previous.archive.metadata.id===confirmedId)
            &&deps.originalMode==='session-capture'&&deps.registerRecoveredOriginals,409,'session-original-unavailable','No se pudieron verificar los originales archivados del guardado vigente. Se conserva el aplicado.');
          const captured=await deps.registerRecoveredOriginals(previous,request);
          trustedValue=captured.original;recoveredRegistration=captured.registration;archivedOriginalVerified=true;
        }
      };
      // Restore missing archived originals before expanding the incoming graph;
      // an existing trusted reference needs no second download of the stored plan.
      const id=request.headers.get('idempotency-key');
      saveAssert(typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id),400,'save-id','Identificador inválido.');
      if(browser){
        expected=hybridBrowserExpectedHeads(request);validateExpected(expected);
        if(archivedId)saveAssert(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(archivedId)&&Object.values(expected).every(head=>head?.id===archivedId),409,'existing-plan-conflict',
          'El identificador recuperado no coincide con los tres niveles esperados. Se conserva el aplicado.');
        // The sole full-upload fallback is issued before job lookup, recovery or submission.
        const baseHash=request.headers.get('x-hybrid-base-sha256');
        if(baseHash!==null||request.headers.has('x-hybrid-archive-sha256')){
          saveAssert(archivedId&&deps.originalMode==='session-capture'&&baseHash&&/^[a-f0-9]{64}$/.test(baseHash)
            &&/^[a-f0-9]{64}$/.test(request.headers.get('x-hybrid-archive-sha256')??''),400,'invalid-delta','Referencia incremental inválida.');
          try{base=(await trustedOriginal()).transportBase;}
          catch(error){if(!(error&&typeof error==='object'&&'code'in error&&error.code==='session-original-unavailable'))throw error;}
          saveAssert(base&&base.id===archivedId&&base.hash===baseHash,409,'delta-base-unavailable','Falta la base del envío incremental.');
        }
        // A verified incremental replacement goes straight to jobs.insert. The backend
        // resolves an existing job ID against the same fingerprint on collision.
        const prior=previousJob=base?null:await deps.backend.lookup('hybrid_save_'+saveDigest(JSON.stringify([context,id])));
        if(!prior&&archivedId&&deps.originalMode==='session-capture'){
          // The registered immutable original is already server-trusted. The unchanged
          // transaction checks current ID/date/count/content before replacing any row.
          try{const trusted=await trustedOriginal();previousRoyalty=trusted.session.hybridRoyalty;archivedOriginalVerified=true;}
          catch(error){
            if(!(error&&typeof error==='object'&&'code'in error&&error.code==='session-original-unavailable'))throw error;
            await inspectExisting(expected);
          }
        }else if(!prior||archivedId)await inspectExisting(expected,prior&&!('pending'in prior)?prior.receipt.id:undefined);
        releaseHybridPlanRecoveryCache();
      }

      const metadata:HybridSaveMetadata={id,updatedAt:new Date(deps.now()).toISOString(),updatedBy:author,identity:{model:'hybrid',permissionScope}};
      const trusted=await trustedOriginal();
      const validate=(session:PlanningScenarioSession)=>{
        if(deps.requireAbsent&&trusted.session.hybridRoyalty?.source)saveAssert(session.hybridRoyalty,409,'royalty-source','Falta el Royalty disponible en los originales confiables.');
        const start=performance.now();
        validateHybridSaveCheckpoint(session,trusted.session,trusted.policies,{previous:previousRoyalty,confirmed:!!previousJob});
        timings.validationMs=Math.round(performance.now()-start);
      };
      const phase=performance.now();
      const decoded=browser?await decodeHybridBrowserSave(request,metadata,deps,expected,validate,base):null;
      if(decoded)Object.assign(timings,decoded.transport);
      const envelope=decoded?.envelope??await decodeHybridSaveTransport(request);
      if(!decoded){
        validateExpected(envelope.expected);
        // Legacy monthly packets supply their own metadata. Check it before rebinding.
        let raw;
        try{raw=JSON.parse(envelope.plan.tables.general[0].DETALLE_JSON).hybrid.manifest;}
        catch{throw new HybridSaveError(400,'invalid-packet','Falta el contrato del escenario completo.');}
        saveAssert(raw?.save?.id===id&&raw.save.updatedBy===author&&financialGraphEqual(raw.save.identity,metadata.identity)
          &&financialGraphEqual(raw.context,context),403,'save-identity','El guardado no corresponde a la sesión autorizada.');
      }
      const plan=decoded?envelope.plan:rebindMetadata(envelope.plan,metadata);
      const prepared=decoded?.prepared??prepareHybridSaveTransaction(plan,envelope.expected,deps);
      timings.packetMs=Math.round(performance.now()-phase)-(timings.validationMs??0);
      timings.requestBytes=prepared.requestBytes;
      const {job,fingerprint,compact}=prepared,claimed=compact.manifest;
      saveAssert(claimed.format==='hybrid-applied-plan'&&claimed.version===1&&financialGraphEqual(claimed.context,context)
        &&financialGraphEqual(claimed.save.identity,metadata.identity)&&claimed.save.id===id&&claimed.save.updatedBy===author,
        403,'save-identity','El contexto, identificador y autor no corresponden a la sesión autorizada.');
      if(!decoded){
        previousJob=await deps.backend.lookup(job.jobReference.jobId);
        if(!previousJob)await inspectExisting(envelope.expected);
        let restored;
        try { restored=restoreHybridPlanPersistence(envelope.plan,{...context,identity:metadata.identity}); }
        catch { throw new HybridSaveError(400,'invalid-packet','Escenario incompleto, incompatible o modificado.'); }
        validate(restored.checkpoint);
      }
      assertHybridExecution(deps,deps.backend.kind);
      const refreshed=await deps.authorize(request);
      saveAssert(refreshed.user&&refreshed.permissionScope===permissionScope&&refreshed.user.email===author
        &&canEditCompanyData(refreshed.user)&&canAccessBrand(refreshed.user,context.brand),403,'authorization-changed',
        'La autorización cambió durante la validación; no se guardó ninguna hoja.');
      // A verified archive is immutable for this request. A different session may replace
      // the shared registry; current permissions and transaction heads still gate the write.
      if(!previousJob&&deps.revalidateOriginal&&!archivedOriginalVerified){
        const current=await deps.revalidateOriginal(context,permissionScope,refreshed.user,request);
        saveAssert((deps.originalMode==='session-capture'?trusted.session===current.session:hybridSaveOriginalsEquivalent(trusted.session,current.session))
          &&(deps.originalMode==='session-capture'||planningRuntimeValidityCurrent(current.validity,deps.now())),409,'source-conflict','Los originales cambiaron antes de enviar la transaccion.');
      }
      saveAssert(deps.originalMode==='session-capture'||planningRuntimeValidityCurrent(trusted.validity,deps.now()),409,'expired','Las fuentes deben revalidarse antes de guardar.');
      const counts={general:plan.tables.general.length,gender:plan.tables.gender.length,type:plan.tables.type.length};
      const summary={simulated:deps.backend.kind==='local-simulation',originals:recoveredRegistration};
      const progress={pending:true,id,jobId:job.jobReference.jobId,...summary,
        plan:hybridReceiptGeneralPlan(plan,{...metadata,counts})};
      if(previousJob){
        saveAssert(previousJob.fingerprint===fingerprint,409,'id-reused','El identificador ya pertenece a otro contenido.');
        if('pending'in previousJob)return respond(progress,202);
        return respond({...summary,...previousJob.receipt,reused:true,plan:hybridReceiptGeneralPlan(plan,previousJob.receipt)},200);
      }
      // Return only monthly data. The Worker already holds the submitted archive.
      const view=archivedId?gzipSync(JSON.stringify(plan,(key,value)=>{
        if(key!=='DETALLE_JSON'||!value.includes('"chunk"'))return value;
        const detail=JSON.parse(value);delete detail.hybrid.chunk;return JSON.stringify(detail);
      }),{level:1}).toString('base64'):undefined;
      timings.viewBytes=view?.length??0;
      const result={...progress,view:view&&view.length<=HYBRID_SAVE_LIMITS.wireBytes?view:undefined};
      // A compression hint only. The browser can use this ID only after a confirmed receipt.
      if(decoded&&archivedId&&deps.originalMode==='session-capture'&&claimed.archive.bytes<=MAX_DELTA_BYTES)
        trusted.transportBase={id,hash:claimed.archive.sha256,compressed:compact.archive,brotli:claimed.archive.encoding==='brotli-base64-graph-v1'};
      tracking=result;
      const submitting=performance.now();
      let receipt;
      try{receipt=await deps.backend.submit(job,fingerprint);}
      finally{timings.submitMs=Math.round(performance.now()-submitting);}
      return respond({...result,...receipt,pending:false,requestBytes:prepared.requestBytes},200);
    } catch (error) {
      const detail=error&&typeof error==='object'?error as {code?:string;jobFailed?:boolean}:{};
      if(tracking&&!detail.jobFailed&&['save-pending','storage-unconfirmed','storage-receipt-unconfirmed'].includes(detail.code??''))return respond(tracking,202);
      // Shape-based classification survives separate Next module instances. Never expose SQL or credentials.
      if (error && typeof error === 'object' && 'name' in error && error.name === 'HybridSaveError'
        && 'status' in error && 'code' in error && typeof error.code === 'string'
        && typeof error.status === 'number' && [400,401,403,405,409,413,415,423,429,503].includes(error.status))
        return respond({ error: error instanceof Error ? error.message : 'Guardado rechazado.', code: error.code,...(detail.jobFailed?{failed:true}:{}) }, error.status);
      if (error instanceof HybridSaveError) return respond({ error: error.message, code: error.code }, error.status);
      return respond({ error: 'No se confirm\u00f3 el guardado; conserva el escenario y reintenta con el mismo identificador.', code: 'save-unconfirmed' }, 503);
    } finally { if (admitted) validating--; }
  };
}
