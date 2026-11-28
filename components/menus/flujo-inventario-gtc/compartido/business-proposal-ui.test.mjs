import test from 'node:test';import assert from 'node:assert/strict';import{existsSync,readFileSync}from'node:fs';import{registerHooks}from'node:module';import{fileURLToPath}from'node:url';
import ts from 'typescript';import React from 'react';import{renderToStaticMarkup}from'react-dom/server';
registerHooks({
 resolve(s,c,n){if(s.endsWith('.module.css'))return{url:'data:text/javascript,export default new Proxy({},{get:(_,k)=>String(k)})',shortCircuit:true};try{return n(s,c)}catch(e){for(const ext of['.ts','.tsx']){const url=new URL(s+ext,c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true}}throw e}},
 load(url,c,n){if(!url.endsWith('.tsx'))return n(url,c);return{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText}},
});
const{BusinessProposalPanel,BusinessProposalTotalRow,AggregateReferenceRow,businessProposalRows,unmappedBusinessRows}=await import('./business-proposal-panel.tsx');
const{PlanningDisplayProvider}=await import('./planning-display.tsx');
const{MonthlyPlanningReferenceRow}=await import('./monthly-planning-grid.tsx');
const scope={brand:'CATERPILLAR',className:'CALZADO',year:2027,collection:'"INVIERNO-2027"',gender:'"HOMBRE"',type:'"BOTIN"'};
const baseline={...scope,ready:true,origin:'Base agregada de referencia',hasLocalEdits:false,rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,opening:4972.26,sales:100,cost:40,receipts:50})),businesses:{'2027-3':[{name:'ECOMMERCE',sales:60,cost:30,margin:50},{name:'BRICK & LIFE',sales:40,cost:10,margin:75}]}};
const proposal={scope,referenceKey:'source',sourceModifiedAt:'version',aggregateVersion:null,aggregateOrigin:'Base de referencia',sourceTable:'source.table',snapshotTime:'snapshot',months:Array.from({length:12},(_,i)=>({month:i+1,warnings:[],unmapped:['BRICK & MORTAR'],entries:[{name:'ECOMMERCE',sales:i===2?30:null,cost:i===2?15:null,margin:50,share:i===2?.5:null,numerator:10,denominator:20,status:i===2?'Estimado':'Sin participación válida',explanation:'Venta × participación'},{name:'BRICK & LIFE',sales:null,cost:null,margin:75,share:null,status:'Correspondencia pendiente',explanation:'Sin correspondencia'}]}))};
const render=element=>renderToStaticMarkup(React.createElement(PlanningDisplayProvider,null,element));
const table=elements=>render(React.createElement('table',null,React.createElement('tbody',null,elements)));

test('proposal actions identify the full aggregated reference and the explicitly adopted estimate',()=>{
 const html=render(React.createElement(BusinessProposalPanel,{scope,baseline,proposal,loading:false,error:null,onAdopt(){},onUndo(){},onRetry(){}}));
 assert.match(html,/Propuesta de planificación por negocio/);assert.match(html,/Base Marca\/Clase 2027/);assert.match(html,/no se copian como stock ni ingresos/);
 assert.match(html,/BRICK &amp; MORTAR no se convierte automáticamente en BRICK &amp; LIFE/);
 assert.match(html,/aria-label="Proponer negocios Mar"[^>]*checked/);assert.doesNotMatch(html,/aria-label="Proponer negocios Ene"[^>]*checked/);
 assert.match(html,/Adoptar propuesta de ventas por negocio/);assert.doesNotMatch(html,/Guardar cambios/);
});

test('reference and estimated business rows remain separate, with fifteen periods and pending full totals',()=>{
 const rows=businessProposalRows(scope,baseline,proposal,'sales');assert.equal(rows.length,4);
 const html=table(rows.map(row=>React.createElement(MonthlyPlanningReferenceRow,{key:row.id,row})));
 assert.match(html,/Base · ECOMMERCE/);assert.match(html,/Estimado · ECOMMERCE/);assert.equal((html.match(/<td\b/g)||[]).length,60);assert.doesNotMatch(html,/<input/);
 const totals=table(React.createElement(BusinessProposalTotalRow,{scope,proposal}));assert.match(totals,/Pendiente/);assert.doesNotMatch(totals,/>30</);
});

test('unmapped commercial amounts stay visible as historical evidence without becoming planned values',()=>{
 const reference={filters:{year:2026},table:'source.table',sourceModifiedAt:'version',points:[{month:3,business:'BRICK & MORTAR',records:5,selectedSales:419.550354,totalSales:1188.22278,warnings:[]}]};
 const rows=unmappedBusinessRows(baseline,reference);assert.equal(rows.length,1);assert.equal(rows[0].cells[2].value,419.550354);
 const html=table(React.createElement(MonthlyPlanningReferenceRow,{row:rows[0]}));assert.match(html,/Histórico sin correspondencia/);assert.match(html,/No se asigna a un negocio Toolbox/);
 const opening=table(React.createElement(AggregateReferenceRow,{scope,baseline,field:'opening'}));assert.match(opening,/No distribuido/);assert.match(opening,/4.972/);
});
