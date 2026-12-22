import { isFrozenScenarioData } from './planning-scenario-model';

/** Exact graph comparison for immutable scenario data. Shared objects are visited once, not serialized repeatedly. */
export function financialGraphEqual(left:unknown,right:unknown):boolean {
  const visited=new WeakMap<object,WeakSet<object>>();
  function same(a:unknown,b:unknown):boolean {
    if(Object.is(a,b))return true;
    if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
    if(Array.isArray(a)!==Array.isArray(b)||Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
    let paired=visited.get(a);if(paired?.has(b))return true;
    if(!paired){paired=new WeakSet();visited.set(a,paired);}paired.add(b);
    const keys=Object.keys(a);
    if(keys.length!==Object.keys(b).length)return false;
    for(const key of keys)if(!Object.prototype.hasOwnProperty.call(b,key)
      ||!same((a as Record<string,unknown>)[key],(b as Record<string,unknown>)[key]))return false;
    return true;
  }
  return same(left,right);
}
const reusableRecoveryProofs=new WeakSet<object>();
/** Frozen plain data cannot mutate after registration. Frozen Dates/Maps/accessors are not accepted as source proof. */
export function deeplyImmutableFinancialData(value:unknown,recoveryProof=false):boolean {
  const visited=new WeakSet<object>(),proven:object[]=[];
  function check(v:unknown):boolean {
    if(v===null||typeof v!=='object')return typeof v!=='function';
    if(recoveryProof&&(isFrozenScenarioData(v)||reusableRecoveryProofs.has(v)))return true;
    if(visited.has(v))return true;visited.add(v);
    if(!Object.isFrozen(v)||![Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(v)))return false;
    const valid=Reflect.ownKeys(v).every(key=>{
      const d=Object.getOwnPropertyDescriptor(v,key)!;
      return typeof key==='string'&&'value'in d&&check(d.value);
    });
    if(valid&&recoveryProof)proven.push(v);return valid;
  }
  const valid=check(value);if(valid&&recoveryProof)proven.forEach(v=>reusableRecoveryProofs.add(v));return valid;
}
