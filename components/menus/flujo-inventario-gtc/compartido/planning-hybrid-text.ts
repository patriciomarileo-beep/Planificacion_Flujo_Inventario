import { financialTextReader, financialTextWriter } from './financial-text-pool';
import { deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import { isHybridRecoveryWorkingCopy } from './planning-scenario-recovery-working-copy';
import type { FinancialTextPool } from './financial-text-pool';
import type { FrozenPlanningScenario, PlanningScenario } from './planning-scenario-model';

export interface HybridScenarioTexts { version: 1; namespace: string; pool: FinancialTextPool }
const TEXT_FIELDS = new Set(['provenance', 'originalProvenance', 'warning', 'reason', 'description', 'tooltipExplanation',
  'origin', 'sourceLabel', 'costOrigin', 'marginOrigin', 'receiptsOrigin', 'formula']);
export const initialHybridScenarioTexts = (namespace: string): HybridScenarioTexts => ({ version: 1, namespace, pool: { pieces: [], texts: [] } });
const prefix = (namespace: string) => '[[hybrid-text-v1:' + namespace + ':';
type HybridTextReader = ((text:string)=>string)&{prefix(text:string,limit:number):string};
const presentationReaders = new WeakMap<object, WeakRef<HybridTextReader>>();

function reader(state: HybridScenarioTexts) {
  if (state.version !== 1 || !/^[a-f0-9]{64}$/.test(state.namespace)) throw Error('Identidad de textos Híbridos incompatible.');
  const read = financialTextReader(state.pool), marker = prefix(state.namespace);
  const resolve = (text: string): string => {
    if (!text.includes(marker)) return text;
    let from = 0, output = '';
    for (;;) {
      const at = text.indexOf(marker, from); if (at < 0) return output + text.slice(from);
      const end = text.indexOf(']]', at + marker.length), id = text.slice(at + marker.length, end);
      if (end < 0 || !/^(0|[1-9][0-9]*)$/.test(id)) throw Error('Referencia de procedencia Híbrida inválida.');
      output += text.slice(from, at) + read(Number(id)); from = end + 2;
    }
  };
  const prefixText=(text:string,limit:number):string=>{
    if(!Number.isSafeInteger(limit)||limit<0||limit>192*1024*1024)throw Error('Límite de texto incompatible.');
    if(!text.includes(marker))return text.slice(0,limit);
    let from=0,output='';
    for(;;){
      const at=text.indexOf(marker,from),end=at<0?text.length:at;
      for(let i=from;i<end&&output.length<limit;i++)output+=text[i];
      if(output.length===limit||at<0)return output;
      const close=text.indexOf(']]',at+marker.length),id=text.slice(at+marker.length,close);
      if(close<0||!/^(0|[1-9][0-9]*)$/.test(id))throw Error('Referencia de procedencia Híbrida inválida.');
      for(const char of read.characters(Number(id))){if(output.length===limit)break;output+=char;}
      if(output.length===limit)return output;from=close+2;
    }
  };
  return Object.assign(resolve,{prefix:prefixText});
}

/** Lossless metadata representation. Source revisions, commands, hashes and all financial values remain untouched. */
export function compactHybridScenarioTexts(s: PlanningScenario): PlanningScenario {
  if (!s.hybridTexts) return s; // Old checkpoints keep their original representation and replay.
  if (s.inventory?.source.hybridFinancialPreparation?.identity.model !== 'hybrid'
    || s.hybridTexts.namespace !== s.sourceIdentity) throw Error('Referencias de otro modelo u original.');
  reader(s.hybridTexts); // Validate the entire reference DAG without expanding tooltips.
  const writer = financialTextWriter(), marker = prefix(s.sourceIdentity), previous = s.hybridTexts.pool;
  const intern = (text: string): string => {
    if (!text.includes(marker)) return text.length < 1024 ? text : marker + writer.intern(text) + ']]';
    const values: Array<string | {text:number}> = []; let from = 0;
    for (;;) {
      const at = text.indexOf(marker, from); if (at < 0) { if (from < text.length) values.push(text.slice(from)); break; }
      const end = text.indexOf(']]', at + marker.length), raw = text.slice(at + marker.length, end), id = Number(raw);
      if (end < 0 || !/^(0|[1-9][0-9]*)$/.test(raw) || !Number.isSafeInteger(id) || id >= previous.texts.length) throw Error('Referencia de procedencia Híbrida inválida.');
      if (at > from) values.push(text.slice(from, at));
      values.push({text:writer.copy(previous,id)}); from = end + 2;
    }
    const id = values.length === 1 && typeof values[0] !== 'string' ? values[0].text : writer.compose(values);
    return marker + id + ']]';
  };
  const seen = new WeakMap<object, unknown>();
  const visit = (value: unknown, field = ''): unknown => {
    if (typeof value === 'string') {
      if (!TEXT_FIELDS.has(field)) return value;
      return intern(value);
    }
    if (!value || typeof value !== 'object') return value;
    const held = seen.get(value); if (held) return held;
    const copy = (Array.isArray(value) ? new Array(value.length) : Object.create(Object.getPrototypeOf(value))) as Record<string, unknown>;
    seen.set(value, copy);
    let changed = false;
    for (const key of Object.keys(value)) { const old = (value as Record<string,unknown>)[key], next = visit(old,key); changed ||= next !== old;
      Object.defineProperty(copy, key, { value: next, enumerable: true, writable: true, configurable: true }); }
    if (!changed) { seen.set(value,value); return value; }
    return copy;
  };
  // Register original metadata first, giving every immutable baseline a stable dictionary prefix.
  // Numeric originals and the independently verified source/catalog graphs are unchanged.
  const originals = visit(s.originals) as PlanningScenario['originals'];
  const commerceOriginals = visit(s.commerce?.originals) as NonNullable<PlanningScenario['commerce']>['originals'];
  const businessOriginals = visit(s.businessDistribution?.originals) as NonNullable<PlanningScenario['businessDistribution']>['originals'];
  const inventoryOriginals = visit(s.inventory?.originals) as NonNullable<PlanningScenario['inventory']>['originals'];
  const indicatorOriginals = visit(s.indicators?.originals) as NonNullable<PlanningScenario['indicators']>['originals'];
  const next = { ...s, originals, months: visit(s.months) as PlanningScenario['months'],
    commerce: s.commerce ? { ...s.commerce, originals: commerceOriginals, months: visit(s.commerce.months) as typeof s.commerce.months } : undefined,
    businessDistribution: s.businessDistribution ? { ...s.businessDistribution, originals: businessOriginals, scopes: visit(s.businessDistribution.scopes) as typeof s.businessDistribution.scopes } : undefined,
    inventory: s.inventory ? { ...s.inventory, originals: inventoryOriginals, distribution: visit(s.inventory.distribution) as typeof s.inventory.distribution,
      general: visit(s.inventory.general) as typeof s.inventory.general, scopes: visit(s.inventory.scopes) as typeof s.inventory.scopes } : undefined,
    indicators: s.indicators ? { ...s.indicators, originals: indicatorOriginals, points: visit(s.indicators.points) as typeof s.indicators.points } : undefined,
    hybridTexts: { version: 1 as const, namespace: s.sourceIdentity, pool: writer.pool } };
  // Preserve the existing private recovery root and its adapter-validation proof across
  // a representation-only change; this never registers another source as trusted.
  // Frozen checkpoints and all other callers remain untouched.
  return isHybridRecoveryWorkingCopy(s) && !Object.isFrozen(s) ? Object.assign(s,next) : next;
}

function presentationReader(state:NonNullable<FrozenPlanningScenario['hybridTexts']>):HybridTextReader {
  const reusable=deeplyImmutableFinancialData(state,true);
  let expand=reusable?presentationReaders.get(state)?.deref():undefined;
  if(!expand){expand=reader(state as HybridScenarioTexts);if(reusable)presentationReaders.set(state,new WeakRef(expand));}
  return expand;
}
/** Bounded legacy summaries never materialize all of the original revision text. */
export function hybridScenarioMetadataPrefix(s:Pick<FrozenPlanningScenario,'hybridTexts'>,text:string,limit:number):string {
  return s.hybridTexts?presentationReader(s.hybridTexts).prefix(text,limit):text.slice(0,limit);
}
/** Presentation only: recover exact text, without changing or retaining old checkpoints. */
export function expandHybridScenarioMetadata<T>(s: Pick<FrozenPlanningScenario, 'hybridTexts'>, value: T): T {
  if (!s.hybridTexts) return value;
  const expand=presentationReader(s.hybridTexts);
  const resolve = expand, seen = new WeakMap<object, unknown>();
  const visit = (v: unknown): unknown => {
    if (typeof v === 'string') return resolve(v);
    if (!v || typeof v !== 'object' || ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(v))) return v;
    const held = seen.get(v); if (held) return held;
    const out = Array.isArray(v) ? new Array(v.length) : Object.create(Object.getPrototypeOf(v)); seen.set(v, out);
    for (const key of Object.keys(v)) Object.defineProperty(out, key, { value: visit((v as Record<string, unknown>)[key]), enumerable: true, writable: true, configurable: true });
    return out;
  };
  return visit(value) as T;
}
