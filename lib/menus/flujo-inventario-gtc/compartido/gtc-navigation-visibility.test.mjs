import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(s.startsWith('.')&&existsSync(u))return{url:u.href,shortCircuit:true};throw e}}});
const {GTC_ALL:A,gtcValue:v}=await import('./gtc-catalog.ts');
const {emptyNavigationSession,activeNavigationSelection,reconcileNavigation,navigationScopeKey,hierarchyOptions}=await import('./gtc-navigation.ts');
const {GTC_COLLECTION_NAVIGATION_ENABLED,visiblePlanningNavigation:visible,visiblePlanningSelection:selection}=await import('./gtc-navigation-visibility.ts');
const route=()=>({...emptyNavigationSession(),level:'collection',selection:{gender:v('MUJER'),type:v('BOTIN'),collection:v('INVIERNO-2026')},remembered:{collection:v('INVIERNO-2026')}});
test('the public V2 policy is off and a retained Collection route resolves to its exact Type without mutation',()=>{
 const original=route(),before=JSON.stringify(original),resolved=visible(original);
 assert.equal(GTC_COLLECTION_NAVIGATION_ENABLED,false);assert.equal(resolved.level,'type');assert.deepEqual(resolved.selection,{gender:v('MUJER'),type:v('BOTIN'),collection:A});
 assert.deepEqual(activeNavigationSelection(resolved),resolved.selection);assert.equal(resolved.remembered,original.remembered);assert.equal(JSON.stringify(original),before);
 assert.equal(visible(resolved),resolved);
});
test('partial legacy Collection routes fall back to the deepest known parent and never invent a Type',()=>{
 const original=route();
 const gender=visible({...original,legacy:true,selection:{...original.selection,type:A}});assert.equal(gender.level,'gender');assert.equal(activeNavigationSelection(gender).type,A);
 const general=visible({...original,legacy:true,selection:{collection:original.selection.collection,gender:A,type:A}});assert.equal(general.level,'general');assert.deepEqual(activeNavigationSelection(general),emptyNavigationSession().selection);
});
test('hidden Collection cannot constrain catalogue reconciliation of a valid Type',()=>{
 const rows=[{brand:'A',className:'B',gender:'MUJER',type:'BOTIN',collection:'OTHER',years:[2026]}];
 const resolved=reconcileNavigation(rows,visible({...route(),legacy:true}));assert.equal(resolved.level,'type');assert.equal(resolved.selection.type,v('BOTIN'));assert.equal(resolved.selection.collection,A);
 assert.deepEqual(hierarchyOptions(rows,'collection',resolved.selection),[v('OTHER')]);
});
test('the policy preserves context keys and active parent levels, including remembered descendants',()=>{
 const ctx={brand:'A',className:'B',year:2026},key=navigationScopeKey(ctx);
 for(const level of['general','gender','type']){const s={...route(),level},r=visible(s);assert.equal(r.level,level);assert.equal(r.selection.gender,s.selection.gender);assert.equal(r.selection.type,s.selection.type);assert.equal(navigationScopeKey(ctx),key);}
});
test('a single explicit enable restores the original Collection session and selectors support',()=>{
 const original=route();assert.equal(visible(original,true),original);assert.equal(selection(original.selection,true),original.selection);assert.equal(activeNavigationSelection(visible(original,true)).collection,original.selection.collection);
});
test('ordinary GT scopes retain their original references and no data dimension or financial fields are changed',()=>{
 const s={...route(),level:'type',selection:{gender:v('MUJER'),type:v('BOTIN'),collection:A}};assert.equal(visible(s),s);assert.equal(selection(s.selection),s.selection);
 assert.deepEqual(Object.keys(visible(route()).selection).sort(),['collection','gender','type']);assert.ok(!('cost' in visible(s)));assert.ok(!('stock' in visible(s)));
});
