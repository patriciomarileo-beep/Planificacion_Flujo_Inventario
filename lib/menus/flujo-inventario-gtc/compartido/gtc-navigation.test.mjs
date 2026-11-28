import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(s.startsWith('.')&&existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const { GTC_ALL:A,gtcValue:v,gtcOptions,reconcileGtcSelection }=await import('./gtc-catalog.ts');
const {emptyNavigationSession:empty,hierarchyOptions:options,selectNavigation:choose,visitNavigation:visit,
  reconcileNavigation:reconcile,activeNavigationSelection:active,rememberedKey,navigationScopeKey:key}=await import('./gtc-navigation.ts');
const row=(gender,type,collection,years=[2024])=>({brand:'CATALOG',className:'CLASS',gender,type,collection,years});
const rows=[row('MUJER','BOTIN','INVIERNO-2026'),row('MUJER','BOTA','INVIERNO-2024'),
 row('HOMBRE','ZAPATILLA','VERANO-2026'),row(null,null,null)];
const complete=()=>choose(choose(choose(empty(),'gender',v('MUJER'),rows),'type',v('BOTIN'),rows),'collection',v('INVIERNO-2026'),rows);
test('parent-only options retain historical years and exact NULL identity',()=>{
 assert.deepEqual(options(rows,'gender',empty().selection),[v('HOMBRE'),v('MUJER'),v(null)].sort((a,b)=>JSON.parse(a)?.localeCompare(JSON.parse(b),'es-CL')??0).sort((a,b)=>a===v(null)?1:b===v(null)?-1:0));
 assert.deepEqual(options(rows,'collection',complete().selection),[v('INVIERNO-2026')]);
 assert.ok(options(rows,'gender',empty().selection).includes(v(null)));
 assert.notEqual(v(null),A);
});
test('confirmed route opens the exact existing 2026 segment context',()=>{
 const s=complete();assert.equal(s.level,'collection');assert.deepEqual(s.selection,{gender:v('MUJER'),type:v('BOTIN'),collection:v('INVIERNO-2026')});
});
test('ascending retains the full confirmed route and masks only the active data scope',()=>{
 const s=complete(),g=visit(s,'gender');
 assert.equal(g.selection,s.selection);
 assert.deepEqual(g.selection,s.selection);
 assert.deepEqual(active(g),{gender:v('MUJER'),type:A,collection:A});
 assert.equal(g.remembered[rememberedKey('type',g.selection)],v('BOTIN'));
 assert.deepEqual(active(visit(s,'type')),{gender:v('MUJER'),type:v('BOTIN'),collection:A});
 assert.deepEqual(active(visit(s,'general')),empty().selection);
 assert.deepEqual(visit(g,'collection'),s);
 assert.deepEqual(s.selection,complete().selection);
});
test('changing gender clears descendants and rejects incompatible options',()=>{
 const s=choose(complete(),'gender',v('HOMBRE'),rows);
 assert.deepEqual(s.selection,{gender:v('HOMBRE'),type:A,collection:A});
 assert.equal(choose(s,'type',v('BOTIN'),rows),s);
 assert.deepEqual(options(rows,'type',s.selection),[v('ZAPATILLA')]);
});
test('reconciliation drops invalid branches without overwriting remembered paths',()=>{
 const s=complete(),r=reconcile(rows.filter(x=>x.gender!=='MUJER'),s);assert.equal(r.level,'general');
 assert.deepEqual(r.selection,empty().selection);assert.deepEqual(r.remembered,s.remembered);
 assert.equal(reconcile(rows,s),s);
});
test('session keys isolate brands, classes and planned years',()=>{
 const s={brand:'A',className:'B',year:2026};const keys=[key(s),key({...s,brand:'C'}),key({...s,className:'D'}),key({...s,year:2027})];
 assert.equal(new Set(keys).size,4);
});
test('legacy Collection-only selection and existing catalogue contracts are retained',()=>{
 const s={...empty(),selection:{collection:v('INVIERNO-2026'),gender:A,type:A},legacy:true,level:'collection'};
 assert.equal(reconcile(rows,s),s);
 assert.deepEqual(reconcile(rows,s).selection,reconcileGtcSelection(rows,s.selection));
 assert.ok(gtcOptions(rows,'collection',complete().selection).includes(v('VERANO-2026')));
});
test('returning to a type masks Collection, without forgetting it or inventing financial values',()=>{
 const s=visit(complete(),'type');assert.equal(s.selection.gender,v('MUJER'));assert.equal(s.selection.type,v('BOTIN'));assert.equal(active(s).collection,A);
 assert.equal(s.selection.collection,v('INVIERNO-2026'));
 assert.ok(!('stock' in s));assert.ok(!('receipts' in s));
});

test('clicking the active legacy Collection breadcrumb retains its existing planning path',()=>{
 const s={...empty(),selection:{collection:v('INVIERNO-2026'),gender:A,type:A},legacy:true,level:'collection'};
 assert.equal(visit(s,'collection'),s);
 assert.deepEqual(active(visit(s,'general')),empty().selection);
 assert.deepEqual(visit(s,'general').selection,s.selection);
});

test('a completed route can visit all four levels and return directly with one action',()=>{
 const original=complete();let s=original;
 for(const level of ['type','gender','general','gender','collection','general','type','collection']){
  s=visit(s,level);assert.equal(s.level,level);assert.deepEqual(s.selection,original.selection);
 }
 assert.deepEqual(s,original);
});
test('confirming the same gender keeps its compatible descendants without activating the detail',()=>{
 const original=complete(),s=choose(original,'gender',v('MUJER'),rows);
 assert.deepEqual(s.selection,original.selection);assert.equal(s.level,'gender');
 assert.equal(active(s).type,A);assert.equal(active(s).collection,A);
 assert.deepEqual(visit(s,'collection').selection,original.selection);
});
test('a changed gender retains only descendants that remain jointly compatible',()=>{
 const expanded=[...rows,row('HOMBRE','BOTIN','INVIERNO-2026')];
 const s=choose(complete(),'gender',v('HOMBRE'),expanded);
 assert.deepEqual(s.selection,{gender:v('HOMBRE'),type:v('BOTIN'),collection:v('INVIERNO-2026')});
 assert.equal(s.level,'gender');assert.deepEqual(active(s),{gender:v('HOMBRE'),type:A,collection:A});
});
test('a changed type drops an incompatible Collection and keeps the selected gender',()=>{
 const s=choose(complete(),'type',v('BOTA'),rows);
 assert.deepEqual(s.selection,{gender:v('MUJER'),type:v('BOTA'),collection:A});
 assert.equal(s.level,'type');assert.equal(visit(s,'collection'),s);
});
test('catalog reconciliation never promotes the active parent to a deeper remembered level',()=>{
 const s=visit(complete(),'gender'),updated=rows.filter(r=>r.collection!=='INVIERNO-2026');
 const reconciled=reconcile([...updated,row('MUJER','BOTIN','VERANO-2026')],s);
 assert.equal(reconciled.level,'gender');assert.equal(reconciled.selection.type,v('BOTIN'));
 assert.equal(reconciled.selection.collection,A);assert.equal(active(reconciled).type,A);
});
test('unselected levels cannot become active and revisiting the current level is stable',()=>{
 const s=empty();assert.equal(visit(s,'collection'),s);assert.equal(visit(s,'gender'),s);assert.equal(visit(s,'general'),s);
});
test('navigation leaves route and memory unchanged until a selection is confirmed',()=>{
 const s=complete(),before=structuredClone(s);const parent=visit(s,'gender');
 assert.deepEqual(s,before);assert.equal(parent.remembered,s.remembered);
 assert.deepEqual(parent.selection,before.selection);
 assert.deepEqual(active(parent),{gender:v('MUJER'),type:A,collection:A});
});
