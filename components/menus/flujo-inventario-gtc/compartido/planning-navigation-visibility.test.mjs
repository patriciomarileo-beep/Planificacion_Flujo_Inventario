import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({
 resolve(s,c,next){if(s.endsWith('.module.css'))return{url:'data:text/javascript,export default new Proxy({},{get:(_,k)=>String(k)})',shortCircuit:true};try{return next(s,c)}catch(e){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}},
 load(url,c,next){if(!url.endsWith('.tsx'))return next(url,c);return{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText}},
});
const {PlanningNavigation}=await import('./planning-navigation.tsx');
const {GtcCommercialFilters}=await import('./gtc-commercial-filters.tsx');
const {GTC_ALL:A,gtcValue:v}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {emptyNavigationSession}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation.ts');
const rows=[{brand:'A',className:'B',gender:'MUJER',type:'BOTIN',collection:'INVIERNO-2026',years:[2026]},{brand:'A',className:'B',gender:'MUJER',type:'ZAPATILLA',collection:'VERANO-2026',years:[2026]}];
const session={...emptyNavigationSession(),level:'collection',legacy:true,selection:{gender:v('MUJER'),type:v('BOTIN'),collection:v('INVIERNO-2026')}};
const nav=options=>renderToStaticMarkup(React.createElement(PlanningNavigation,{brand:'A',className:'B',year:2026,session,rows,loading:false,error:null,onChoose(){},onVisit(){},...options}));
test('a retained Collection selection renders only General/Gender/Type, without its trailing separator',()=>{
 const html=nav({collectionEnabled:false});assert.match(html,/data-navigation-level="type"/);assert.doesNotMatch(html,/data-navigation-step="collection"|Cambiar Colección|INVIERNO-2026|→ Colección/);
 assert.equal((html.match(/lucide-chevron-right/g)||[]).length,2);assert.match(html,/MUJER/);assert.match(html,/BOTIN/);
});
test('Type is the last visible level and the reusable component retains its original optional Collection support',()=>{
 const s={...session,level:'type',selection:{...session.selection,collection:A}};
 assert.doesNotMatch(nav({collectionEnabled:false,session:s}),/Colección|Seleccionar Colección/);
 assert.match(nav({collectionEnabled:true,session:s}),/Colección/);assert.match(nav({session:s}),/Colección/);
});
test('advanced filters hide only Collection; original catalog rows and complete collection options remain intact',()=>{
 const before=JSON.stringify(rows),props={rows,selection:session.selection,catalog:null,loading:false,error:null,onChange(){},onRetry(){}};
 const html=renderToStaticMarkup(React.createElement(GtcCommercialFilters,{...props,collectionEnabled:false}));
 assert.doesNotMatch(html,/aria-label="Colección"/);assert.match(html,/aria-label="Género"/);assert.match(html,/aria-label="Tipo"/);assert.match(html,/ZAPATILLA/);
 const restored=renderToStaticMarkup(React.createElement(GtcCommercialFilters,{...props,collectionEnabled:true}));assert.match(restored,/aria-label="Colección"/);assert.match(restored,/VERANO-2026/);assert.equal(JSON.stringify(rows),before);
});
