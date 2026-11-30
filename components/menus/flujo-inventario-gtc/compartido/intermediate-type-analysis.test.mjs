import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {compatibleTypeAnalysis,openTypeAnalysis,typeAnalysisContextKey}=await import('./intermediate-type-analysis-navigation.ts');
const {emptyNavigationSession,selectNavigation,visitNavigation,activeNavigationSelection}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation.ts');

async function fixture(){
 const f=await capturedIntermediateContext(),rows=f.catalog.combinations;
 const gender=selectNavigation(emptyNavigationSession(),'gender',JSON.stringify('MUJER'),rows);
 const scope={...f.context,...activeNavigationSelection(gender)},key=typeAnalysisContextKey(scope,true);
 return {...f,rows,gender,scope,key};
}
test('analysis is a presentation state and leaves the confirmed gender selection untouched',async()=>{
 const f=await fixture(),before=structuredClone(f.gender),a=openTypeAnalysis(f.key);
 assert.equal(a.view,'analysis');assert.equal(compatibleTypeAnalysis(a,f.key,f.gender),a);assert.deepEqual(f.gender,before);
 assert.deepEqual(activeNavigationSelection(f.gender),{gender:JSON.stringify('MUJER'),type:f.all,collection:f.all});
});
test('existing transitions open pending Types too and return to the same Gender without losing descendants',async()=>{
 const f=await fixture();
 for(const type of['BOTIN','BOTA','GUILLERMINA','SLIP ON']){
  const n=selectNavigation(f.gender,'type',JSON.stringify(type),f.rows),state={scrollTop:81,month:9,indicator:'closing',ordering:'name'};
  const a={contextKey:f.key,view:'type',selectedType:JSON.stringify(type),state};
  assert.equal(compatibleTypeAnalysis(a,f.key,n),a);
  const back=visitNavigation(n,'gender'),analysis=openTypeAnalysis(f.key,a);
  assert.equal(analysis.state,state);assert.equal(back.selection.type,JSON.stringify(type));assert.equal(activeNavigationSelection(back).type,f.all);
  assert.equal(compatibleTypeAnalysis(analysis,f.key,back),analysis);
 }
});
test('different Brand, Class, Year or Gender cannot reuse the prior analysis',async()=>{
 const f=await fixture(),a=openTypeAnalysis(f.key);
 for(const patch of[{brand:'OTRA'},{className:'OTRA'},{year:2027},{gender:JSON.stringify('HOMBRE')}]){
  const next=typeAnalysisContextKey({...f.scope,...patch},true);assert.equal(compatibleTypeAnalysis(a,next,f.gender),null);
 }
 assert.equal(typeAnalysisContextKey(f.scope,false),null);
 assert.equal(typeAnalysisContextKey({...f.scope,gender:f.all},true),null);
 assert.equal(typeAnalysisContextKey({...f.scope,collection:JSON.stringify('VERANO 2026')},true),null);
 assert.equal(openTypeAnalysis('different',a).state.scrollTop,0);
});
test('ordinary Type selectors and Collection retain original navigation semantics',async()=>{
 const f=await fixture(),type=selectNavigation(f.gender,'type',JSON.stringify('BOTIN'),f.rows);
 const value=f.rows.find(r=>r.gender==='MUJER'&&r.type==='BOTIN').collection;
 const collection=selectNavigation(type,'collection',JSON.stringify(value),f.rows);
 assert.equal(collection.level,'collection');assert.equal(activeNavigationSelection(collection).collection,JSON.stringify(value));
 const a={contextKey:f.key,view:'type',selectedType:JSON.stringify('BOTIN'),state:{scrollTop:0}};
 assert.equal(compatibleTypeAnalysis(a,f.key,collection),null);
 assert.equal(compatibleTypeAnalysis(a,f.key,selectNavigation(type,'type',JSON.stringify('BOTA'),f.rows)),null);
 assert.equal(typeAnalysisContextKey({...f.scope,year:2025},true),null);
});
test('returning from analysis never invents a selection level or a financial scenario',async()=>{
 const f=await fixture(),a=openTypeAnalysis(f.key);
 assert.deepEqual(Object.keys(a).sort(),['contextKey','state','view']);
 assert.equal(compatibleTypeAnalysis(a,f.key,emptyNavigationSession()),null);
});
