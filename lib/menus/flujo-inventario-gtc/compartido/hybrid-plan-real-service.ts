import { applicationOrigin } from '../../../compartido/google-login';
import approvedPilot from '../../../../config/hybrid-persistence-pilot.json' with { type: 'json' };
import { hybridLocalStartup, hybridFrozenMode } from '../../../compartido/hybrid-local-mode';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { createHybridPlanAuthorizer } from './hybrid-plan-access';
import { createHybridPlanEndpoints } from './hybrid-plan-endpoints';
import { createHybridPlanStorageBackend } from './hybrid-plan-storage-backend';
import { createHybridBigQueryStorageClient } from './hybrid-plan-bigquery';
import { createHybridTrustedOriginalResolver, createHybridSessionOriginalRegistry } from './hybrid-plan-server-originals';
import { hybridOriginalSourceService } from './hybrid-plan-source-registry';
import { EXPERIMENTAL_PLANNING_POLICIES } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime';
import { saveAssert } from './hybrid-plan-save-transport';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridPlanStorageClient } from './hybrid-plan-storage-backend';
import type { CurrentHybridRecoverySources } from './hybrid-plan-recovery';

export interface HybridRealConfiguration {
  projectId: string; maximumBytesBilled: string; readMaximumBytesBilled: string; contexts: AnnualPlanFilters[];
}
/** Missing any required option keeps I/O closed. No financial budget or authorization is implicit. */
export function hybridRealConfiguration(env: NodeJS.ProcessEnv = process.env): HybridRealConfiguration | null {
  const writes=env.HYBRID_REAL_PERSISTENCE_ENABLED==='true',reads=env.HYBRID_REAL_PERSISTENCE_READS_ENABLED==='true';
  if (!writes&&!reads) return null;
  const startup = hybridLocalStartup(env.NODE_ENV, env.NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION, env.NEXT_PUBLIC_HYBRID_LOCAL_MERRELL);
  if (startup?.kind === 'merrell' && hybridFrozenMode(env.NODE_ENV, env.NEXT_PUBLIC_HYBRID_LOCAL_MERRELL, env.HYBRID_LOCAL_MERRELL_FROZEN)) return null;
  const projectId = env.HYBRID_REAL_PERSISTENCE_PROJECT_ID ?? '', readMaximumBytesBilled = env.HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED ?? '',
    maximumBytesBilled = writes ? env.HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED ?? '' : readMaximumBytesBilled;
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projectId) || !/^[1-9][0-9]{0,18}$/.test(maximumBytesBilled) || !/^[1-9][0-9]{0,18}$/.test(readMaximumBytesBilled)) return null;
  try {
    const raw = writes ? env.HYBRID_REAL_PERSISTENCE_CONTEXTS ?? '' : '[]';
    if (raw.length > 16384) return null;
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || writes&&!values.length || values.length > 32) return null;
    const contexts = values.map(parseAnnualPlanFilters);
    if(contexts.some(c=>!approvedPilot.contexts.some(p=>p.brand===c.brand&&p.className===c.className&&p.year===c.year)))return null;
    if (new Set(contexts.map(c => JSON.stringify(c))).size !== contexts.length) return null;
    return { projectId, maximumBytesBilled, readMaximumBytesBilled, contexts };
  } catch { return null; }
}

/** Composition root only: same coordinator, transaction, codec, recovery and evaluator as simulation. */
export function createHybridRealPlanService(options: {
  config: HybridRealConfiguration; enabled(): boolean; readEnabled?:()=>boolean; origin: string;
  authorize(request: Request): Promise<{ user: CompanyUser | null; status: number }>;
  client?: HybridPlanStorageClient;
  original?: (context: AnnualPlanFilters, scope: string, user?: CompanyUser, request?: Request) => Promise<CurrentHybridRecoverySources>;
  now?: () => number;
}) {
  const readEnabled=options.readEnabled??options.enabled;
  const gate = { mode: 'bigquery' as const, realEnabled: ()=>options.enabled()||readEnabled() }, now = options.now ?? Date.now;
  const client = options.client ?? createHybridBigQueryStorageClient({ gate, projectId: options.config.projectId });
  const backend = createHybridPlanStorageBackend({ ...gate, ...options.config, client });
  const pilotAllows = (context: AnnualPlanFilters) => options.config.contexts.some(c =>
    c.brand === context.brand && c.className === context.className && c.year === context.year);
  const authorize = createHybridPlanAuthorizer(async request => {
    const context = parseAnnualPlanFilters(Object.fromEntries(new URL(request.url).searchParams));
    const readOnly=request.method==='GET'&&new URL(request.url).searchParams.get('intent')!=='originals';
    saveAssert(readOnly||pilotAllows(context), 403, 'storage-context', 'Contexto fuera de la autorización de persistencia.');
    return options.authorize(request);
  });
  const currentOriginal=options.original ?? createHybridTrustedOriginalResolver({ sources: hybridOriginalSourceService, now });
  const registered=createHybridSessionOriginalRegistry({original:currentOriginal,now});
  const registerOriginals=async(request:Request)=>{
    const access=await authorize(request);saveAssert(access.user,access.status===401?401:403,'authentication','Debes iniciar sesion corporativa.');
    return registered.register(parseAnnualPlanFilters(Object.fromEntries(new URL(request.url).searchParams)),access.permissionScope,access.user,
      request.headers.get('x-hybrid-original-fingerprint')??'',request);
  };
  const registerRecoveredOriginals:NonNullable<Parameters<typeof createHybridPlanEndpoints>[0]>['registerRecoveredOriginals']=async(plan,request)=>{
    const access=await authorize(request);saveAssert(access.user,access.status===401?401:403,'authentication','Debes iniciar sesion corporativa.');
    const saved=plan.archive.checkpoint,context=parseAnnualPlanFilters(saved.original.identity);
    const captured=registered.registerRecovered(context,access.permissionScope,access.user,saved,
      saved.applied.financial?.policies??EXPERIMENTAL_PLANNING_POLICIES);
    // Presentation hint only. Every POST still checks the pilot and current permissions.
    return {...captured,registration:{...captured.registration,canReplace:options.enabled()&&pilotAllows(context)}};
  };
  return createHybridPlanEndpoints({ ...gate, ...options.config, realEnabled:options.enabled, readEnabled, origin: options.origin, now, backend, authorize,
    originalMode:'session-capture',original:registered.resolve,revalidateOriginal:registered.resolve,currentOriginal,registerOriginals,registerRecoveredOriginals,
    policies: EXPERIMENTAL_PLANNING_POLICIES });
}

const state = globalThis as typeof globalThis & { __hybridRealPlanServiceV1?: { key: string; endpoints: ReturnType<typeof createHybridPlanEndpoints> } };
export function hybridRealPlanService(authorize: Parameters<typeof createHybridRealPlanService>[0]['authorize']) {
  const config = hybridRealConfiguration();
  if (!config) return createHybridPlanEndpoints(); // Before SDK construction, authorization or data I/O.
  const origin = applicationOrigin(), key = JSON.stringify([config, process.env.HYBRID_REAL_PERSISTENCE_ENABLED==='true',process.env.HYBRID_REAL_PERSISTENCE_READS_ENABLED==='true',origin, process.cwd(), process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT]);
  if (state.__hybridRealPlanServiceV1?.key !== key) {
    const compatible = () => JSON.stringify([hybridRealConfiguration(), process.env.HYBRID_REAL_PERSISTENCE_ENABLED==='true',process.env.HYBRID_REAL_PERSISTENCE_READS_ENABLED==='true',applicationOrigin(), process.cwd(), process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT]) === key;
    const enabled=()=>compatible()&&process.env.HYBRID_REAL_PERSISTENCE_ENABLED==='true';
    const readEnabled=()=>compatible()&&process.env.HYBRID_REAL_PERSISTENCE_READS_ENABLED==='true';
    state.__hybridRealPlanServiceV1 = { key, endpoints: createHybridRealPlanService({ config, enabled, readEnabled, origin, authorize }) };
  }
  return state.__hybridRealPlanServiceV1.endpoints;
}
