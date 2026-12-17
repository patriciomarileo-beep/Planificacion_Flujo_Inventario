import { scenarioAssert, freezeScenario } from './planning-scenario-model';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import type { FrozenPlanningScenario,PlanningScenario,ScenarioAction } from './planning-scenario-model';
const recoveryWorkingCopies=new WeakSet<object>();
const verifiedSources=new WeakSet<object>();
/** Registered only after full archive replay; never a flag read from stored/client JSON. */
export function registerVerifiedHybridRecoverySource(s:FrozenPlanningScenario){if(s.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid'&&Object.isFrozen(s.inventory.source))verifiedSources.add(s.inventory.source);}
export const hasVerifiedHybridRecoverySource=(s:FrozenPlanningScenario)=>!!s.inventory&&verifiedSources.has(s.inventory.source);
export const isHybridRecoveryWorkingCopy=(s:object)=>recoveryWorkingCopies.has(s);
const immutableHybridGraphs=new WeakSet<object>();
function immutableHybridGraph(value:unknown):boolean {
  const visited=new WeakSet<object>(),proven:object[]=[];
  const check=(v:unknown):boolean=>{
    if(v===null||typeof v!=='object')return typeof v!=='function';
    if(immutableHybridGraphs.has(v)||visited.has(v))return true;
    if(!Object.isFrozen(v)||![Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(v)))return false;
    visited.add(v);
    const valid=Reflect.ownKeys(v).every(key=>{
      const d=Object.getOwnPropertyDescriptor(v,key)!;
      return typeof key==='string'&&'value'in d&&check(d.value);
    });
    if(valid)proven.push(v);return valid;
  };
  const valid=check(value);if(valid)proven.forEach(v=>immutableHybridGraphs.add(v));return valid;
}
/** A private reducer workspace is backed by an immutable source, not by a JSON flag. */
export const canShareHybridFinancialData=(s:FrozenPlanningScenario)=>!s.tbx
  &&s.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid'
  &&(recoveryWorkingCopies.has(s)||immutableHybridGraph(s));
/** Plain-data clone for an already verified recovery graph. Primitive strings stay shared;
 * structuredClone copies large repeated provenance strings through its serialization buffer.
 */
export function copyHybridFinancialData<T>(value:T):T {
  const seen=new WeakMap<object,object>();
  function visit(v:unknown):unknown {
    if(v===null||typeof v!=='object')return v;
    const held=seen.get(v);if(held)return held;
    const target=Array.isArray(v)?new Array(v.length):Object.create(Object.getPrototypeOf(v)) as Record<string,unknown>;
    seen.set(v,target);
    for(const key of Object.keys(v)){
      const value=visit((v as Record<string,unknown>)[key]);
      if(key==='__proto__')Object.defineProperty(target,key,{value,enumerable:true,writable:true,configurable:true});
      else (target as Record<string,unknown>)[key]=value;
    }
    return target;
  }
  return visit(value) as T;
}
/** Hybrid reducer/recovery workspace, after proving deep immutability.
 * Original sources stay frozen; only writable monthly branches and intents get private copies.
 */
export function hybridRecoveryWorkingCopy(s:FrozenPlanningScenario,action?:ScenarioAction):PlanningScenario {
  scenarioAssert(s.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid'&&s.commerce&&s.businessDistribution&&s.indicators,
    'recovery-model','La copia de recuperación requiere originales Híbridos completos.');
  scenarioAssert(canShareHybridFinancialData(s),'recovery-model','La copia requiere un grafo Híbrido profundamente inmutable.');
  // Restoration replays may touch several months. A material action only writes its
  // month in sales/commerce/businesses; inventory and indicators replace their outputs.
  const restoring=!action||['restore-cost','restore-operation','undo-last','restore-month','restore-all'].includes(action.kind);
  const changes=(month:number)=>restoring||!!action&&'month'in action&&month===action.month;
  const months=<T extends {readonly month:number}>(values:readonly T[])=>values.map(v=>changes(v.month)?copyHybridFinancialData(v):v);
  const next={...s,
    months:months(s.months),operations:restoring?copyHybridFinancialData(s.operations):[...s.operations],
    commerce:{...s.commerce,months:months(s.commerce.months)},
    businessDistribution:{...s.businessDistribution,gt:months(s.businessDistribution.gt),
      scopes:s.businessDistribution.scopes.map(scope=>({...scope,lines:scope.lines.map(line=>({...line,months:months(line.months)}))}))},
    inventory:{...s.inventory,...(s.inventory.receiptPlan?{receiptPlan:copyHybridFinancialData(s.inventory.receiptPlan)}:{})},
    indicators:{...s.indicators},
  } as unknown as PlanningScenario;
  recoveryWorkingCopies.add(next);return next;
}

/** Reuse equal frozen branches after the existing calculators finish. No financial field
 * is omitted from equality. Mutable/private branches never become shared with a caller.
 */
export function shareHybridFinancialBranches<T>(previous:T,next:T):T {
  const seen=new WeakMap<object,unknown>();
  function visit(old:unknown,value:unknown):unknown {
    if(Object.is(old,value)||value===null||typeof value!=='object')return value;
    const held=seen.get(value);if(held!==undefined)return held;
    const comparable=old!==null&&typeof old==='object'&&Object.getPrototypeOf(old)===Object.getPrototypeOf(value)
      &&Object.isFrozen(old);
    if(![Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(value)))return value;
    const keys=Object.keys(value),oldKeys=comparable?Object.keys(old):[];
    const out=Array.isArray(value)?new Array(value.length):Object.create(Object.getPrototypeOf(value));
    seen.set(value,out);
    let equal=comparable&&keys.length===oldKeys.length&&(!Array.isArray(value)||value.length===(old as unknown[]).length);
    for(const key of keys){
      const before=comparable&&Object.prototype.hasOwnProperty.call(old,key)?(old as Record<string,unknown>)[key]:undefined;
      const child=visit(before,(value as Record<string,unknown>)[key]);
      equal&&=comparable&&Object.prototype.hasOwnProperty.call(old,key)&&Object.is(child,before);
      Object.defineProperty(out,key,{value:child,enumerable:true,writable:true,configurable:true});
    }
    const result=equal?old:out;seen.set(value,result);return result;
  }
  return visit(previous,next) as T;
}

/** Initial effective values may alias their baseline only after exact equality and deep
 * immutability. A later command always copies the affected month before any write.
 */
export function shareHybridOriginalBaselines(s:FrozenPlanningScenario):FrozenPlanningScenario {
  if(!canShareHybridFinancialData(s)||s.version!==0)return s;
  const same=<T>(value:T,base:T):T=>financialGraphEqual(value,base)?base:value;
  return freezeScenario({...s,months:same(s.months,s.originals.months),
    commerce:s.commerce?{...s.commerce,months:same(s.commerce.months,s.commerce.originals.months)}:undefined,
    businessDistribution:s.businessDistribution?{...s.businessDistribution,
      scopes:same(s.businessDistribution.scopes,s.businessDistribution.originals.scopes),
      gt:same(s.businessDistribution.gt,s.businessDistribution.originals.gt)}:undefined,
    inventory:s.inventory?{...s.inventory,distribution:same(s.inventory.distribution,s.inventory.originals.distribution),
      general:same(s.inventory.general,s.inventory.originals.general),scopes:same(s.inventory.scopes,s.inventory.originals.scopes),
      engineCommercialInput:same(s.inventory.engineCommercialInput,s.originals.commercial!)}:undefined,
    indicators:s.indicators?{...s.indicators,points:same(s.indicators.points,s.indicators.originals)}:undefined});
}
