import { readFileSync } from 'node:fs';

// Reuse the established real-component navigation and GET-replay harness.
const harness = readFileSync(new URL('./cell-tooltip-control.browser.mjs', import.meta.url), 'utf8');
const boundary = harness.indexOf('const before=await setup(true),after=await setup(false);');
if (boundary < 0) throw Error('Replay harness boundary changed; review the presentation test adapter.');
let bootstrap = harness.slice(0, boundary)
  .replace('Control de tooltips · Regresión visual', 'Resumen de ingresos · Capturas de regresión')
  .replace("import React from 'react';import{createRoot}", "import React from 'react';import{ReplenishmentIncomeSummary}from'./components/menus/flujo-inventario-gtc/compartido/replenishment-income-summary';import{createRoot}")
  .replace("createRoot(document.getElementById('app')).render(", "const root=createRoot(document.getElementById('app'));globalThis.renderIncomeOverview=(distribution,scope,anchor)=>root.render(React.createElement(ReplenishmentIncomeSummary,{distribution,scope,anchor}));root.render(")
  .replace("api.onLoad({filter:/\\.module\\.css$/}", "if(!baseline)api.onLoad({filter:/replenishment-income-summary\\.tsx$/},args=>({contents:readFileSync(args.path,'utf8').replace('const heading = useId(), chartHeading = useId();','globalThis.__incomeProbe={distribution,scope,anchor}; const heading = useId(), chartHeading = useId();'),loader:'tsx',resolveDir:dirname(args.path)}));api.onLoad({filter:/\\.module\\.css$/}");

const checks = String.raw`
const before=await setup(true),after=await setup(false);
const panel=p=>p.locator('[data-income-distribution]');
const details=p=>p.locator('[data-planning-details]');
const total=(p,key)=>panel(p).locator('[data-income-value="period-'+key+'"]').getAttribute('data-value');
const globalAmounts=async p=>Promise.all(['general','minimum','additional','assigned','residual'].map(key=>total(p,key)));
const compare=async()=>assert.deepEqual(await measure(after.page),await measure(before.page));
const selectBoth=async(name,value,change=false)=>{for(const w of [before,after]){await choose(w.page,name,value,change);await w.page.waitForTimeout(120);}};
const expected=['1635.37702463','3.836045696','9.882148526','13.718194222','1621.658830408'];
const captures=[];
async function capture(p,name){const path=join(output,name+'.png');await panel(p).screenshot({path});captures.push(path);}
try{
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 reports.push('General planning unchanged, without an intermediate panel');
 await selectBoth('Género','MUJER');await compare();
 assert.equal(await details(after.page).evaluate(e=>e.open),false);assert.equal(await panel(after.page).isVisible(),false);
 await details(after.page).locator(':scope>summary').focus();await after.page.keyboard.press('Enter');await panel(after.page).waitFor();
 assert.equal(await panel(after.page).count(),1);assert.deepEqual(await globalAmounts(after.page),expected);
 assert.match(await panel(after.page).innerText(),/Referencia histórica 2025/);
 assert.match(await panel(after.page).innerText(),/Aprobación financiera pendiente/);assert.match(await panel(after.page).innerText(),/30 días/);
 assert.match(await panel(after.page).innerText(),/19\/25/);assert.equal(await panel(after.page).getByRole('combobox').count(),0);
 reports.push('One initially collapsed panel, keyboard expansion, exact global totals and structured provenance');
 const rawMonths=[['591.509217678','3.836045696','4.744943718','8.580989414','582.928228264'],['816.308074628','0','5.137204808','5.137204808','811.17086982'],['227.559732324','0','0','0','227.559732324']];
 for(let i=0;i<3;i++){
  const month=i+10,row=panel(after.page).locator('[data-income-month="'+month+'"]'),chart=panel(after.page).locator('[data-income-chart-month="'+month+'"]');
  const keys=['general','minimum','additional','assigned','residual'];
  const vals=await Promise.all(keys.map(k=>row.locator('[data-income-value="'+k+'"]').getAttribute('data-value')));assert.deepEqual(vals,rawMonths[i]);
  for(const key of ['general','minimum','additional','residual'])assert.equal(await chart.locator('[data-income-value="chart-'+key+'-'+month+'"]').getAttribute('data-value'),vals[keys.indexOf(key)]);
  const segments=await chart.locator('[data-income-category]').evaluateAll(es=>es.map(e=>({kind:e.dataset.incomeCategory,pct:Number(e.dataset.percent),width:e.getBoundingClientRect().width,bar:e.parentElement.clientWidth})));
  assert.equal(segments.length,3);
  for(const x of segments){assert.ok(Math.abs(x.width-x.bar*x.pct/100)<0.05,JSON.stringify(x));if(x.pct<1)assert.ok(x.width<x.bar*0.01+0.05);}
  assert.ok(Math.abs(Number(await row.locator('[data-income-percent]').getAttribute('data-value'))-Number(vals[3])/Number(vals[0])*100)<1e-12);
 }
 const meter=panel(after.page).getByRole('meter');assert.equal(await meter.count(),1);
 assert.ok(Math.abs(Number(await meter.getAttribute('aria-valuenow'))-13.718194222/1635.377024630*100)<1e-12);
 await capture(after.page,'ingresos-mujer-escritorio');
 reports.push('Chart/table share unrounded amounts; small segments retain real widths and readable labels');
 const original=await after.page.evaluate(()=>structuredClone(globalThis.__incomeProbe));
 const requests=after.calls.length;
 await selectBoth('Tipo','BOTIN');await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 await panel(after.page).locator('[data-income-local]>summary').click();assert.equal(await panel(after.page).locator('[data-income-value="local-11"]').getAttribute('data-value'),'0');
 await capture(after.page,'ingresos-botin-escritorio');
 await selectBoth('Tipo','BOTA',true);await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(120);}
 await selectBoth('Género','HOMBRE',true);await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 assert.equal(after.calls.length,requests);
 reports.push('MUJER/BOTIN/BOTA/HOMBRE preserve global totals and every financial cell without new endpoint calls');
 const toggle=after.page.getByRole('checkbox',{name:'Mostrar tooltips',exact:true});assert.equal(await toggle.isChecked(),false);
 await toggle.check();await table(after.page).locator('td[data-cell-details]').first().hover();await after.page.locator('[data-planning-cell-tooltip]').waitFor();
 await after.page.keyboard.press('Escape');await toggle.uncheck();
 await details(after.page).locator(':scope>summary').click();assert.equal(await details(after.page).evaluate(e=>e.open),false);await details(after.page).locator(':scope>summary').click();
 const hint=panel(after.page).getByLabel('Ayuda: Ingreso previsto',{exact:true});await hint.focus();assert.equal(await hint.getByRole('tooltip').isVisible(),true);await after.page.keyboard.press('Tab');
 reports.push('Existing disclosure, voluntary cell tooltips and keyboard panel help preserved');
 const mobile=await setup(false,true);
 try{
  await choose(mobile.page,'Género','MUJER');assert.equal(await details(mobile.page).evaluate(e=>e.open),false);
  await details(mobile.page).locator(':scope>summary').tap();await panel(mobile.page).waitFor();assert.deepEqual(await globalAmounts(mobile.page),expected);
  const b=await panel(mobile.page).evaluate(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}));
  assert.ok(b.left>=0&&b.right<=b.viewport+1&&!b.overflow,JSON.stringify(b));
  const scroll=panel(mobile.page).getByRole('region',{name:'Conciliación mensual de ingresos'});assert.ok(await scroll.evaluate(e=>e.scrollWidth>e.clientWidth));
  await scroll.focus();await mobile.page.keyboard.press('ArrowRight');await capture(mobile.page,'ingresos-mujer-movil');
  await choose(mobile.page,'Tipo','BOTA');assert.deepEqual(await globalAmounts(mobile.page),expected);await capture(mobile.page,'ingresos-bota-movil');assert.deepEqual(mobile.errors,[]);
 }finally{await mobile.ctx.close();}
 reports.push('Mobile layout fits viewport, retains numbers and uses a locally scrollable table');
 async function display(change){const v=structuredClone(original);change(v);await after.page.evaluate(x=>globalThis.renderIncomeOverview(x.distribution,x.scope,x.anchor),v);await after.page.waitForTimeout(80);}
 await display(v=>{const r=v.distribution.months[0].rows.find(r=>r.gender==='MUJER'&&r.type==='BOTA');Object.assign(r,{state:'infeasible',closing:null,candidateClosing:'-1',shortfall:'1'});v.distribution.months[0].shortfall='1';});
 assert.deepEqual(await globalAmounts(after.page),expected);assert.equal(await panel(after.page).locator('[data-income-month="10"]').getAttribute('data-state'),'infeasible');
 await panel(after.page).locator('[data-income-local]>summary').click();assert.ok(Number(await panel(after.page).locator('[data-income-value="local-10"]').getAttribute('data-value'))>0);
 reports.push('Infeasible grants remain in accounting and local known attribution');
 await display(v=>{v.distribution.months[1].budget=null;});
 assert.equal(await panel(after.page).locator('[data-income-period-state]').getAttribute('data-income-period-state'),'partial');
 assert.equal(await panel(after.page).locator('[data-income-month="11"] [data-income-value="general"]').getAttribute('data-value'),null);
 assert.equal(await panel(after.page).locator('[data-income-chart-month="11"] [data-income-category]').count(),0);
 assert.match(await panel(after.page).innerText(),/Subtotal parcial.*2\/3/);
 await display(v=>{v.distribution.months.forEach(m=>{m.budget=null;});});
 assert.equal(await panel(after.page).locator('[data-income-period-state]').getAttribute('data-income-period-state'),'pending');assert.equal(await total(after.page,'general'),null);
 reports.push('Missing anchors produce labeled partial or unavailable totals without fake zeroes or bars');
 await display(v=>{for(const m of v.distribution.months){Object.assign(m,{budget:'0',assigned:'0',residual:'0',minimumAssigned:'0',additionalAssigned:'0'});for(const r of m.rows)if(r.receipts!==null)Object.assign(r,{receipts:'0',minimumAssigned:'0',additionalAssigned:'0'});}});
 assert.equal(await total(after.page,'general'),'0');assert.equal(await panel(after.page).getByRole('meter').count(),0);assert.match(await panel(after.page).innerText(),/Porcentaje no aplicable/);
 await display(v=>{v.distribution.brand='KEDS';v.scope.brand='KEDS';v.anchor=null;});
 assert.match(await panel(after.page).innerText(),/KEDS \/ CALZADO \/ 2026/);assert.deepEqual(await globalAmounts(after.page),expected);assert.match(await panel(after.page).innerText(),/sin clasificación verificada/);
 reports.push('Zero budgets and another context work dynamically without invented ratios or approval');
 for(const w of [before,after]){
  if(w===after){await w.page.reload();await w.page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await w.page.waitForTimeout(500);}
  else await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();
  await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(400);
 }
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 reports.push('2027 and Collection remain unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 const report={passed:reports.length,reports,captures,source:'Verified 24-Nov-2026 captures; GET replay only, no BigQuery requests',financialRegression:'All monthly and period cells compared before/after in general, MUJER, BOTIN, BOTA, HOMBRE, 2027 and Collection'};
 writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
`;
try { await import('data:text/javascript;base64,' + Buffer.from(bootstrap + checks).toString('base64')); } catch (error) { console.error(error.message); console.error(error.stack?.split('\n').slice(0, 6).map(line => line.replace(/data:text\/javascript;base64,[^ )]+/g, '[replay]')).join('\n')); process.exit(1); }
