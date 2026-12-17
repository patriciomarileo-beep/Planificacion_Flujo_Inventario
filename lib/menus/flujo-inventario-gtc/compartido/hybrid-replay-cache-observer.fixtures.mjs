/** Test-only counters. The load hook observes the existing reducer; no source file is changed. */
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
const eventKey=Symbol.for('synthetic-merrell-stage51-cache-observer');
const roots=new WeakMap();let serial=0,phase='unmarked';const events=[];
globalThis[eventKey]=event=>{
 const {original,...data}=event;if(original){assert.equal(original.identity.brand,'MERRELL');assert.equal(original.identity.className,'CALZADO');assert.equal(original.identity.year,2026);let root=roots.get(original);if(!root){root=++serial;roots.set(original,root);}data.root=root;}
 events.push({...data,phase});
};
const callback="globalThis[Symbol.for('synthetic-merrell-stage51-cache-observer')]";
registerHooks({load(url,context,next){const result=next(url,context);let source;
 if(url.endsWith('/planning-scenario-financial-validation.ts')){
  source=typeof result.source==='string'?result.source:Buffer.from(result.source).toString('utf8');
  const begin=source.indexOf('function replayHybrid('),end=source.indexOf('\nfunction replay(',begin);assert(begin>=0&&end>begin);let body=source.slice(begin,end);
  const probe=(stage)=>`${callback}?.({kind:'replay',stage:'${stage}',original,requested:commands.length,start,slots:entries.map(e=>e.commands.length),recovery,protectedOperations:typeof protectedState==='undefined'?null:protectedState?.operations.length,protectedPresent:typeof protectedState==='undefined'||!protectedState?null:protectedState===original||entries.some(e=>e.state===protectedState)});`;
  const marker='  // Rebuild only material transitions for recovery;';assert(body.includes(marker));body=body.replace(marker,'  '+probe('begin')+'\n'+marker);
  assert(body.includes('  return state;'));body=body.replace('  return state;','  '+probe('end')+'\n  return state;');source=source.slice(0,begin)+body+source.slice(end);return{...result,source};
 }
 if(url.endsWith('/planning-scenario-operations.ts')){
  source=typeof result.source==='string'?result.source:Buffer.from(result.source).toString('utf8');const marker='function restoreOperations(next: PlanningScenario, action: ScenarioAction) {';assert(source.includes(marker));source=source.replace(marker,marker+`\n  ${callback}?.({kind:'restore',operations:next.operations.length,active:next.operations.filter(o=>o.active).length,action:action.kind});`);return{...result,source};
 }
 return result;
}});
export const cacheTrace={events,mark(value){phase=value;},reset(){events.length=0;},summary(){const begin=events.filter(e=>e.kind==='replay'&&e.stage==='begin'),end=events.filter(e=>e.kind==='replay'&&e.stage==='end');return{replayCalls:begin.length,fullFromOriginal:begin.filter(e=>e.requested>0&&e.start===0).length,fullExistingHistories:begin.filter(e=>e.requested>1&&e.start===0).length,replayedTransitions:begin.reduce((n,e)=>n+e.requested-e.start,0),restoreResets:events.filter(e=>e.kind==='restore').length,maxSlots:Math.max(0,...events.filter(e=>e.kind==='replay').map(e=>e.slots.length)),protectedEvictions:end.filter(e=>e.protectedPresent===false).length};}};
