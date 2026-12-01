import test from 'node:test';
import assert from 'node:assert/strict';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const {financialSummaryValue:value,financialSummarySubtitle:subtitle}=await import('./planning-financial-summary-presentation.ts');
const {intermediateSummary}=await import('./planning-financial-summary-source.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const result=(type=f.all,gender='MUJER')=>intermediateSummary({scope:{...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)},adapter,loading:false,error:null});
test('original GT results use shared 0/2 monetary formatting and one-decimal margin without mutation',()=>{
 const expected={MUJER:['7.138','54,7','2.396','868'],HOMBRE:['17.505','58,4','4.902','1.163'],BOTIN:['2.738','53,4','1.038','507'],ZAPATILLA:['3.759','56,2','1.088','225'],BOTA:['149','50,6','54','0']};
 for(const [name,labels]of Object.entries(expected)){const s=name==='MUJER'||name==='HOMBRE'?result(f.all,name):result(name),before=JSON.stringify(s);
  assert.deepEqual(s.indicators.map(i=>value(i,0)),labels);assert.equal(value(s.indicators[1],2),labels[1]);
  s.indicators.forEach(i=>{value(i,2);subtitle(i,s)});assert.equal(JSON.stringify(s),before);
 }
 assert.equal(value(result('BOTIN').indicators[0],2),'2.738,45');assert.equal(value(result('BOTA').indicators[3],2),'0,00');
});
test('unknown GT annuals stay Pendiente rather than zero or a partial sum',()=>{
 for(const name of['GUILLERMINA','SLIP ON'])for(const i of result(name).indicators){assert.equal(value(i,0),'Pendiente');assert.equal(value(i,2),'Pendiente');assert.equal(subtitle(i,result(name)),'Información anual insuficiente');}
});
test('very small nonzero amounts remain distinguishable from valid zero at the chosen precision',()=>{
 const c=result('BOTA').indicators[3];assert.equal(value(c,0),'0');
 for(const decimals of[0,2])for(const n of[1e-9,-1e-9])assert.equal(value({...c,value:n},decimals),(n<0?'≈ -':'≈ ')+(decimals===0?'0':'0,00'));
});
test('loading, error, revision and non-calculable labels do not leak retained numeric values',()=>{
 const c=result('BOTIN').indicators[0];for(const [state,label]of[['loading','Cargando'],['error','Error'],['incompatible','Datos incompatibles'],['expired','Revisión vencida'],['not-calculable','No calculable'],['pending','Pendiente']])assert.equal(value({...c,state},0),label);
});
test('subtitles identify attributed GT receipts and only label M2 when the original provenance contains its canonical notice',()=>{
 const s=result('BOTIN');assert.equal(subtitle(s.indicators[2],s),'Histórico atribuido + asignación');
 const g={...s,level:'general'},c={...s.indicators[2],provenance:['Other original source']};assert.equal(subtitle(c,g),'Ingresos anuales del escenario');
 c.provenance=['Estimación provisional: promedio del mismo mes de 2024 y 2025'];assert.equal(subtitle(c,g),'Histórico + estimación');
 assert.equal(subtitle(s.indicators[1],g),'Margen contable del escenario');
});
