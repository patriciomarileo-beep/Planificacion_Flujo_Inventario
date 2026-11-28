
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const project = process.cwd();
const auxiliary = createRequire(resolve(project, '../forus-intelligence-dashboard/package.json'));
const { build } = auxiliary('esbuild');
const { chromium } = auxiliary('playwright');
const entry = [
"import React, {useState} from 'react';",
"import {createRoot} from 'react-dom/client';",
"import {ProyeccionesFlujoInventario as Original} from './components/flujo-inventario/flujo-inventario-proyecciones';",
"import {ProyeccionesFlujoInventario as Recovered} from './components/menus/flujo-inventario-gtc/proyecciones/flujo-inventario-gtc-proyecciones';",
"import {PlanningDisplayProvider as Display1} from './components/flujo-inventario/planning-display';",
"import {PlanningDisplayProvider as Display2} from './components/menus/flujo-inventario-gtc/compartido/planning-display';",
"import {FlujoInventarioGtc} from './components/menus/flujo-inventario-gtc/flujo-inventario-gtc';",
"function App(){const [year,setYear]=useState(Number(new URLSearchParams(location.search).get('year')||2027)); const props={active:true,brand:'CATERPILLAR',className:'CALZADO',historicalYears:[2024,2025,2026],selectedYear:year,catalogLoading:false,catalogError:null,view:'planning'}; if(new URLSearchParams(location.search).has('root'))return <FlujoInventarioGtc/>; return <><label>Test year<select aria-label='Test year' value={year} onChange={e=>setYear(Number(e.target.value))}><option>2026</option><option>2027</option></select></label><div id='v1'><Display1><Original {...props}/></Display1></div><div id='v2'><Display2><Recovered {...props}/></Display2></div></>};",
"createRoot(document.getElementById('app')).render(<App/>);"
].join('\n');
const bundle = await build({stdin:{contents:entry,resolveDir:project,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'css-reference',setup(api){api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,key)=>String(key)})',loader:'js'}));}}]});
const css=readFileSync(resolve(project,'app/(compartido)/globals.css'),'utf8')+'\n'+readFileSync(resolve(project,'components/flujo-inventario/flujo-inventario.module.css'),'utf8')+'\n'+readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/flujo-inventario-gtc.module.css'),'utf8');
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);}
 else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><style>'+css+'</style><div id="app"></div><script src="/bundle.js"></script>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const versions={history:'fixture-history',toolbox:'fixture-toolbox'}, cacheVersion=JSON.stringify(versions);
const names=['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'];
const monthPoint=(month,mult=1)=>({month,sales:(100+month)*mult,totalSales:(100+month)*mult,cost:-(100+month)*mult*.45,realCost:-(100+month)*mult*.45,
 records:4,salesRecords:4,realRecords:4,nullRecords:0,nullCostRecords:0});
const history=year=>Array.from({length:12},(_,i)=>({year,month:i+1,opening:500,closing:500,sales:100+i,margin:55,cost:45+i,receipts:70+i,adjustments:0,
 quality:'observed',salesEvidence:1,receiptsEvidence:1,source:'bigquery'}));
const saved2026={id:'fixture-2026',year:2026,brand:'CATERPILLAR',className:'CALZADO',updatedAt:'2026-11-15T12:00:00Z',updatedBy:'fixture@example.test',
 months:history(2026).map((r,i)=>({...r,phase:'projection',readOnly:false,closing:i===11?812.75:500,missing:[],salesOrigin:'Fixture',receiptsOrigin:'Fixture',marginOrigin:'Fixture',businessDetails:names.map((name,j)=>({name,sales:r.sales*(j+1)/10,cost:r.cost*(j+1)/10,margin:(1-r.cost/r.sales)*100}))}))};
let serveSavedPlan=true;
function legacyResponseFor(url){const u=new URL(url), year=Number(u.searchParams.get('anio')||2027), common={source:'bigquery',cacheVersion};
 if(u.pathname==='/api/flujo-inventario-version')return{...common,versions};
 if(u.pathname==='/api/inventory-history/options')return{...common,combinations:[2024,2025,2026].map(year=>({brand:'CATERPILLAR',className:'CALZADO',year,rowCount:12,monthsWithMovements:12}))};
 if(u.pathname==='/api/inventory-history')return{...common,rows:history(year),warnings:[],complete:true};
 if(u.pathname==='/api/inventory-annual-plan')return{...common,plan:year===2026&&serveSavedPlan?saved2026:null};
 if(u.pathname==='/api/flujo-inventario-sales')return{...common,brand:'CATERPILLAR',className:'CALZADO',year,table:'fixture.table',
 scenarios:[{scenario:year<2026?String(year):year+'_E',executionDate:'2026-11-15T12:00:00Z',months:Array.from({length:12},(_,i)=>monthPoint(i+1)),
 businessDetails:names.map((name,j)=>({name,months:Array.from({length:12},(_,i)=>monthPoint(i+1,(j+1)/10))}))}]};
 if(u.pathname==='/api/inventory-budget')return{...common,brand:'CATERPILLAR',className:'CALZADO',year:2027,scenario:'2027_E',origin:'VENTAS_PRESUPUESTO',availability:'available',warnings:[],allZero:false,
 businesses:names,businessScope:'all',rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:100+i+1,records:4,nullRecords:0,zeroRecords:0,negativeRecords:0,status:'available',costSigned:-(100+i+1)*.45,costCandidate:(100+i+1)*.45,nullCostRecords:0,positiveCostRecords:0,commercialMarginPercent:55,marginStatus:'available',marginReason:'fixture'}))};

 if(u.pathname==='/api/flujo-inventario-gtc/options')return{...common,brand:'CATERPILLAR',years:[2025,2026],fetchedAt:'2026-11-15T12:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 combinations:['INVIERNO-2028','INVIERNO-2027','INVIERNO-2026','INVIERNO-2025','INVIERNO-2024','VERANO-2027'].flatMap(collection=>['HOMBRE','MUJER'].map(gender=>({
 brand:'CATERPILLAR',className:'CALZADO',collection,gender,type:'BOTIN',years:[2025,2026]})))};
 if(u.pathname==='/api/flujo-inventario-gtc/history'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year,collection:u.searchParams.get('coleccion'),gender:u.searchParams.get('genero'),type:u.searchParams.get('tipo')};
 const collection=JSON.parse(filters.collection);
 return{source:'bigquery',kind:'participaciones',table:'controlled.commercial',filters,
 sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,
 points:['BRICK & MORTAR',...names.slice(1)].flatMap(business=>Array.from({length:12},(_,i)=>{
 const m=i+1;let share;
 if(collection==='INVIERNO-2026'&&year===2026)share=m<3?(business==='WHOLESALE'?1.4:.1):m<9?.5:null;
 else if(collection==='INVIERNO-2025'&&year===2025)share=m<3?.1:m<9?.4:m<12?.05:null;
 else if(collection==='INVIERNO-2025'&&year===2026)share=.05;
 else if(collection==='INVIERNO-2024'&&year===2025)share=.03;
 else if(collection==='INVIERNO-2027'&&year===2026)share=.01;
 else if(collection==='INVIERNO-2026'&&year===2025)share=.01;
 else share=null;
 if(business==='WHOLESALE'&&[1,12].includes(m)&&((collection==='INVIERNO-2026'&&year===2026)||(collection==='INVIERNO-2025'&&year===2025)))share=1.4;
 return{month:m,business,totalSales:100,selectedSales:share===null?null:share*100,share:share!==null&&share<=1?share:null,
 records:4,selectedRecords:share===null?0:1,status:share===null?'missing':share>1?'not-calculable':'available',
 warnings:share>1?['Participación superior al 100%']:[]};
 }))};
 }
 if(u.pathname==='/api/flujo-inventario-gtc/receipts'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),collection:u.searchParams.get('coleccion'),
 firstYear:Number(u.searchParams.get('desde')),lastYear:Number(u.searchParams.get('hasta'))};
 const rows=Array.from({length:(filters.lastYear-filters.firstYear+1)*12},(_,index)=>{
 const year=filters.firstYear+Math.floor(index/12),month=index%12+1;
 const sourceCollection=JSON.parse(filters.collection);
 const value=sourceCollection==='INVIERNO-2026'?(year===2026&&month===1?40:year===2026&&month===2?30:year===2026&&month===3?20:year===2026&&month===5?10:year===2025&&month===11?5:year===2025&&month===12?6:null)
 :sourceCollection==='INVIERNO-2025'?(year===2026&&month===4?7:null)
 :sourceCollection==='INVIERNO-2027'?(year===2026&&month===11?8:null):null;
 return {year,month,collection:JSON.parse(filters.collection).replace(/[- ]/g,''),records:value===null?0:1,
 value,sourceValue:value,status:value===null?'missing':'available',warnings:value===null?['Sin registros']:[]};});
 return {source:'bigquery',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',filters,rows,
 sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 estimatedBytes:1,billedBytes:1,warnings:[]};
 }


 if(u.pathname==='/api/flujo-inventario-gtc/stock-composition'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year:Number(u.searchParams.get('anio'))};
 return{source:'bigquery',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',filters,
 sourceVersion:'2026-11-03T15:03:24.372Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:['Synthetic unvalidated stock fixture'],
 rows:[2025,2024].flatMap(year=>[['INVIERNO'+(year+1),60],['INVIERNO'+year,10],['VERANO'+year,20],['COLEGIO2006',5],[null,5]].map(([collection,value])=>({
 year,month:12,collection,value,records:1,adjustment:0,warnings:['Coverage unvalidated; published ledger only']})))};
 }
 throw new Error('Unexpected API '+u.pathname);
}

let blockCommercial=false;
function responseFor(url){
 const u=new URL(url);
 if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'){
 const year=Number(u.searchParams.get('anio')),filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year,collection:u.searchParams.get('coleccion'),gender:u.searchParams.get('genero'),type:u.searchParams.get('tipo')};
 if(blockCommercial)return{blocked:true,error:'179511998 bytes exceeds 100 MB',estimatedBytes:179511998};
 return{source:'bigquery',kind:'commercial-composition',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL',filters,sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,
 rows:Array.from({length:12},(_,i)=>['BRICK & MORTAR',...names.slice(1)].flatMap(business=>[['INVIERNO-'+year,60],['VERANO-'+year,30],['INVIERNO-'+(year-1),10]].map(([collection,sales])=>({year,month:i+1,business,collection,sales,records:5,invalidSales:0})))).flat()};
 }
 if(u.pathname==='/api/flujo-inventario-gtc/receipts'&&u.searchParams.get('modo')==='composicion'){
  const periods=u.searchParams.get('periodos').split(',').map(k=>({year:Number(k.slice(0,4)),month:Number(k.slice(5))}));
  return{source:'bigquery',kind:'receipt-composition',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',
   filters:{brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),periods},historyVersion:'fixture-history',
   sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:[],
   rows:periods.flatMap(p=>{const value=69+p.month;
    const base={...p,records:1,invalid:0,negative:0};
    return p.month===11?[{...base,collection:'INVIERNO'+(p.year+1),value:value/3},{...base,collection:'VERANO'+p.year,value:value*2/3}]
     :[{...base,collection:(p.month<6?'INVIERNO':p.month===12?'INVIERNO':'VERANO')+(p.year+(p.month===12?1:0)),value}];
   })};
 }
 return legacyResponseFor(url);
}

const browser=await chromium.launch({headless:true,channel:'msedge'});const reports=[];
async function setup(){const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 await ctx.addInitScript(()=>{const RealDate=Date;window.Date=class extends RealDate{constructor(...a){super(...(a.length?a:['2026-11-15T15:00:00Z']));}static now(){return new RealDate('2026-11-15T15:00:00Z').valueOf();}};});
 const calls=[],errors=[];await ctx.route('**/api/**',async route=>{const request=route.request();calls.push({url:request.url(),method:request.method()});
 if(request.method()!=='GET'){await route.fulfill({status:405,body:'Writes forbidden in browser validation'});return;}
 try{const body=responseFor(request.url());await route.fulfill({status:body.blocked?413:200,contentType:'application/json',body:JSON.stringify(body)});}
 catch(e){errors.push(String(e));await route.fulfill({status:500,body:JSON.stringify({error:String(e)})});}});
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));return{ctx,page,calls,errors};}
async function ready(page,year){await page.locator('#v1').getByRole('heading',{name:'Hoja mensual '+year,exact:true}).waitFor({timeout:15000});
 await page.locator('#v2').getByRole('heading',{name:'Hoja mensual '+year,exact:true}).waitFor({timeout:15000});
 await page.waitForFunction(y=>['v1','v2'].every(id=>{const x=document.querySelector('#'+id+' input[aria-label="Venta neta Ene '+y+' en MM CLP"]');return x&&x.value!==''}),year);}
async function snapshot(page,id){return page.locator('#'+id).evaluate(el=>({
 rows:[...el.querySelectorAll('table.planTable tbody tr')].map(row=>({label:row.querySelector('th')?.textContent,values:[...row.querySelectorAll('td')].map(td=>({input:td.querySelector('input')?.value??null,text:td.textContent}))})),
 kpis:[...el.querySelectorAll('.kpiGrid .kpi')].map(x=>x.textContent),
 charts:[...el.querySelectorAll('.planningChartSvg')].map(x=>x.textContent)
}));}
async function compare(page,label){await page.evaluate(()=>document.activeElement instanceof HTMLElement&&document.activeElement.blur());let a,b;for(let retry=0;retry<60;retry++){a=await snapshot(page,'v1');b=await snapshot(page,'v2');if(JSON.stringify(a)===JSON.stringify(b))return a;await new Promise(r=>setTimeout(r,25));}const diffs=a.rows.flatMap((r,i)=>JSON.stringify(r)===JSON.stringify(b.rows[i])?[]:[{label:r.label,changes:r.values.flatMap((v,j)=>JSON.stringify(v)===JSON.stringify(b.rows[i]?.values[j])?[]:[{cell:j,v1:v,v2:b.rows[i]?.values[j]}])}]);throw new Error('UI parity failed '+label+' '+JSON.stringify({diffs:diffs.slice(0,2),kpi1:a.kpis,kpi2:b.kpis}));}
try{
 for(const visit2026 of[false,true]){const h=await setup();const {page}=h;await page.goto(origin+'/?year='+(visit2026?2026:2027));
 await ready(page,visit2026?2026:2027);if(visit2026){await compare(page,'2026 before change');await page.getByLabel('Test year',{exact:true}).selectOption('2027');await ready(page,2027);}
 await compare(page,'initial '+visit2026);
 for(const id of['v1','v2']){for(const indicator of['Venta neta proyectada','Margen estimado','Salidas a costo'])
 await page.locator('#'+id).getByRole('button',{name:'Desplegar detalle de '+indicator+' por NEGOCIO_DETALLE',exact:true}).click();}
 await page.waitForFunction(()=>['v1','v2'].every(id=>document.querySelectorAll('#'+id+' [data-business-indicator="sales"]').length===4));
 const base=await compare(page,'business disclosure '+visit2026);
 assert.ok(base.kpis.every(value=>!value.includes('Pendiente')),'Fixture must populate all financial KPIs');assert.equal(base.charts.length,2);
 for(const edit of[{name:'Venta neta Ene 2027 en MM CLP',value:'222.123456'},{name:'Margen estimado Feb 2027 en porcentaje',value:'61.2345'},
 {name:'Ingresos previstos Mar 2027 en MM CLP',value:'123.456'},{name:'Salidas a costo Abr 2027 en MM CLP',value:'37.123'},
 {name:'Venta neta ECOMMERCE May 2027',value:'71.987654'}]){
 for(const id of['v1','v2']){const input=page.locator('#'+id).getByRole('spinbutton',{name:edit.name,exact:true});await input.fill(edit.value);await input.press('Tab');}
 await compare(page,edit.name);
 }
 for(const month of['Ene','Feb','Mar','Abr','May']){for(const id of['v1','v2'])await page.locator('#'+id).getByRole('button',{name:'Restaurar mes '+month+' 2027',exact:true}).click();}
 await compare(page,'restore');
 assert.equal(await page.locator('#v2').getByRole('button',{name:/Guardar.*BigQuery/}).count(),0);
 assert.ok(h.calls.every(r=>r.method==='GET'));assert.deepEqual(h.errors,[]);
 const opening=base.rows.find(r=>r.label?.startsWith('Stock inicial'))?.values[0].text;
 reports.push({path:visit2026?'2026 -> 2027':'direct 2027',rowCount:base.rows.length,opening,businesses:4,edits:5,restores:5,parity:true,getOnly:true});
 console.log('Controlled parity passed: '+reports[reports.length-1].path);await h.ctx.close();
 }





 serveSavedPlan=false;




 const h=await setup(),page=h.page;await page.goto(origin+'/?root=1');
 await page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await page.getByRole('heading',{name:'Hoja mensual 2027',exact:true}).waitFor();
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 const main=page.getByLabel('Planificación anual por Colección',{exact:true}),generate=main.getByRole('button',{name:'Generar planificación anual',exact:true});
 await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Generar planificación anual');return b&&!b.disabled;});
 const receipt=m=>page.getByRole('spinbutton',{name:'Ingresos previstos '+m+' 2027 en MM CLP',exact:true});
 const sale=(business,m)=>page.getByRole('spinbutton',{name:'Venta neta '+business+' '+m+' 2027',exact:true});
 assert.equal(Number(await receipt('Ene').inputValue()),70);assert.equal(Number(await receipt('Abr').inputValue()),73);
 assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-101*.1*.6)<1e-6);
 await generate.click();await page.getByRole('button',{name:'Confirmar y generar',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Resultado de planificación anual"]')?.textContent.includes('Planificación anual generada'));
 await page.getByRole('button',{name:'2 decimales',exact:true}).first().click();
 const row=label=>page.locator('table.planTable tbody tr').filter({has:page.locator('th',{hasText:label})}).first();
 const cells=label=>row(label).locator('td:not([data-semester]):not([data-annual])');
 for(const [label,expected] of [['Venta neta proyectada',[372.6,394.2,766.8]],['Salidas a costo',[167.67,177.39,345.06]]]) {
   for(const [selector,index] of [['td[data-semester="H1"]',0],['td[data-semester="H2"]',1],['td[data-annual]',2]]) {
     const text=await row(label).locator(selector).innerText();assert.ok(text.startsWith(new Intl.NumberFormat('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(expected[index])),label+' '+selector+' '+text);
   }
 }
 const before=await cells('Stock final proyectado').allTextContents();assert.equal(before.length,12);assert.ok(before.every(v=>!v.includes('Pendiente')));
 const sheet=await Promise.all(['Venta neta proyectada','Salidas a costo','Stock inicial','Ingresos previstos','Ajustes previstos','Stock final proyectado'].map(async label=>({label,cells:await cells(label).allTextContents()})));
 await receipt('Abr').fill('50');await receipt('Abr').press('Tab');const after=await cells('Stock final proyectado').allTextContents();assert.deepEqual(after.slice(0,3),before.slice(0,3));assert.notEqual(after[3],before[3]);assert.notEqual(after[11],before[11]);
 await page.getByRole('button',{name:'Restaurar mes Abr 2027',exact:true}).click();assert.deepEqual(await cells('Stock final proyectado').allTextContents(),before);
 await sale('BRICK & LIFE','Ene').fill('200');await sale('BRICK & LIFE','Ene').press('Tab');
 await page.getByLabel('Diferencia comercial frente a V1',{exact:true}).waitFor();
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2026'});
 assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-1.01)<1e-6);await page.getByLabel('Diferencia comercial frente a V1',{exact:true}).waitFor();
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});assert.equal(await sale('BRICK & LIFE','Ene').inputValue(),'200');
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();assert.equal(await page.getByLabel('Diferencia comercial frente a V1',{exact:true}).count(),0);
 const all=await page.getByLabel('Colección',{exact:true}).locator('option').first().getAttribute('value');
 const callsBefore=h.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='composicion-comercial').length;
 await page.getByLabel('Colección',{exact:true}).selectOption(all);
 const aggregateSale=page.getByRole('spinbutton',{name:'Venta neta Ene 2027 en MM CLP',exact:true});await aggregateSale.fill('222');await aggregateSale.press('Tab');
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 await page.waitForFunction(()=>Math.abs(Number(document.querySelector('input[aria-label="Venta neta Ene 2027 en MM CLP"]')?.value)-133.2)<1e-6);
 assert.equal(h.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='composicion-comercial').length,callsBefore);
 assert.equal(Number(await receipt('Abr').inputValue()),73);assert.deepEqual(h.errors,[]);assert.ok(h.calls.every(c=>c.method==='GET'));
 reports.push({data:'SYNTHETIC composition weights; actual original V2 engine and sheet',openings:12,closings:12,sheet,manualPreserved:true,sharedDiscrepancy:true,restore:true,aggregateEdit222ScalesTo133_2:true,cacheAcrossCollections:true,H11ReceiptsIntact:true});await h.ctx.close();
 blockCommercial=true;
 const blocked=await setup();await blocked.page.goto(origin+'/?root=1');await blocked.page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await blocked.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await blocked.page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 await blocked.page.getByText(/No se pudo preparar la composición comercial V1:/).waitFor();
 assert.equal(await blocked.page.getByRole('button',{name:'Generar planificación anual',exact:true}).isDisabled(),true);
 assert.equal(Number(await blocked.page.getByRole('spinbutton',{name:'Ingresos previstos Ene 2027 en MM CLP',exact:true}).inputValue()),70);
 assert.deepEqual(blocked.errors,[]);reports.push({budgetBlockVisible:true,noFalseGeneration:true,H11ReceiptsStillAvailable:true});await blocked.ctx.close();
 console.log(JSON.stringify({browser:'Edge',validation:'CONTROLLED only; composition BigQuery real read blocked at 179511998 bytes',reports},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
