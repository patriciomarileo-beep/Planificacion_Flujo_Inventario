import test from 'node:test';
import assert from 'node:assert/strict';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {intermediateSummary}=await import('./planning-financial-summary-source.ts');
const {planningSheetState}=await import('./planning-sheet-state.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const result=(gender='MUJER',type=f.all,extra={})=>intermediateSummary({scope:{...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)},adapter,loading:false,error:null,...extra});
test('original quality and commercial universes remain distinct from financial completeness',()=>{
 const woman=result(),man=result('HOMBRE'),before=JSON.stringify([woman,man]);
 assert.match(planningSheetState({summary:woman,readOnly:true,provisional:true}).text,/Parcial.*Solo lectura.*Validación pendiente/);
 assert.match(planningSheetState({summary:man,readOnly:true,provisional:true}).warning,/Universo comercial variable/);
 assert.equal(planningSheetState({summary:result('MUJER','BOTIN'),readOnly:true,provisional:true}).warning,null);
 assert.equal(JSON.stringify([woman,man]),before);
});
test('pending, loading, errors, expiration and incompatible revisions are never presented as financial approval',()=>{
 for(const [s,label]of[[result('MUJER','GUILLERMINA'),'Indicadores pendientes'],[result('MUJER',f.all,{loading:true}),'Cargando'],[result('MUJER',f.all,{error:'Original reader error'}),'Error de datos'],[result('OTHER'),'Revisión o contexto incompatible']]){
  const p=planningSheetState({summary:s,readOnly:true,provisional:false});assert.ok(p.text.includes(label));assert.doesNotMatch(p.text,/aprobado|completo|certificado/i);
 }
 const expired=createIntermediatePlanningAdapter({...f.input,now:()=>Date.parse(f.s.expiresAt)+1});
 assert.match(planningSheetState({summary:result('MUJER',f.all,{adapter:expired}),readOnly:true,provisional:true}).text,/Revisión vencida/);
});
test('local editability and externally published incomplete trajectories remain presentation flags only',()=>{
 const s=result('MUJER','BOTA'),before=JSON.stringify(s);
 const p=planningSheetState({summary:s,readOnly:false,provisional:false,partial:true});
 assert.match(p.text,/Parcial.*Edición local/);assert.doesNotMatch(p.text,/Simulación provisional/);assert.equal(JSON.stringify(s),before);
});
