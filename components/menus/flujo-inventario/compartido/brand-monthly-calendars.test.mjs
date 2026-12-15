import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)&&!c.parentURL?.includes('/node_modules/')){try{return n(s+'.ts',c);}catch{}}return n(s,c);}});
const { brandMonthlyCalendars } = await import('./brand-monthly-calendars.ts');
const { allBrandsCalendars } = await import('./all-brands-calendars.ts');
const { calculatePlanningFinancialDays } = await import('./planning-financial-days.ts');
const { buildDashboardFinancialSummary } = await import('../reporteria/dashboard-financial-summary-model.ts');
const { collectionPurchasesFromMonthlyPlan } = await import('../reporteria/collection-purchases-plan.ts');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const history = (className, opening, cost) => ({className,rows:Array.from({length:12},(_,i)=>({year:2026,month:i+1,opening,closing:opening,
  sales:cost/0.6,cost,receipts:cost,adjustments:0,margin:40,source:'bigquery',quality:'observed',salesEvidence:1,receiptsEvidence:1}))});
const plan = (className,year,opening,cost,receipt) => ({brand:'KEDS',className,year,id:`${className}-${year}`,updatedAt:'2026-11-26',updatedBy:'planner@forus.cl',
  months:Array.from({length:12},(_,i)=>({year,month:i+1,phase:'projection',readOnly:false,opening:opening+i*(receipt-cost),closing:opening+(i+1)*(receipt-cost),
    sales:cost/0.6,cost,margin:40,receipts:receipt,adjustments:0,salesOrigin:'Guardado',receiptsOrigin:'Supuesto manual',missing:[]}))});
const options = (overrides={}) => ({brand:'KEDS',years:[2027,2028,2029,2030,2031,2032],history:[history('CALZADO',100,60),history('VESTUARIO',300,120)],
  plans:[],sources:[],receipts:null,boundary:{year:2026,month:10},...overrides});
const find = (rows,year,month) => rows.find(row=>row.year===year&&row.month===month);

test('all future years consolidate actual saved class balances and recalculate financial days from summed amounts',()=>{
 const input=options();
 input.plans=input.years.flatMap(year=>[plan('CALZADO',year,100,60,70),plan('VESTUARIO',year,300,120,125)]);
 const before=structuredClone(input),result=brandMonthlyCalendars(input);
 assert.equal(result.months.length,72);
 for(const year of input.years)for(let month=1;month<=12;month++){
  const row=find(result.months,year,month);
  near(row.receipts,195);near(row.cost,180);near(row.closing,400+15*month);
  near(calculatePlanningFinancialDays(result.months,year,month).value,(400+15*month)/(180/30));
 }
 const summary=buildDashboardFinancialSummary({year:2032,current:result.months,previous:result.months,older:result.months});
 near(summary.rows[0].values[5],(400+15*6)/6);
 near(summary.rows[2].values[5],(400+15*12)/6);
 near(summary.rows[2].values[2],Array.from({length:12},(_,i)=>(400+15*(i+1))/6).reduce((a,b)=>a+b,0)/12);
 near(summary.rows[3].values[5],365/summary.rows[2].values[5]);
 assert.deepEqual(input,before);
});

test('a saved receipt change updates class balances, the shared sheet, collection purchases and financial summary in later years',()=>{
 const a=plan('CALZADO',2028,100,60,60),b=plan('VESTUARIO',2028,300,120,120);
 const input=options({years:[2027,2028,2029],plans:[a,b]});
 const before=brandMonthlyCalendars(input);
 // This is the monthly snapshot after editing the June receipt and saving the sheet.
 for(const row of a.months){if(row.month===6)row.receipts+=300;if(row.month>=6)row.closing+=300;if(row.month>6)row.opening+=300;}
 const after=brandMonthlyCalendars(input);
 near(find(after.months,2028,6).closing-find(before.months,2028,6).closing,300);
 near(find(after.months,2028,12).closing-find(before.months,2028,12).closing,300);
 near(find(after.months,2029,1).opening-find(before.months,2029,1).opening,300);
 near(calculatePlanningFinancialDays(after.months,2028,6).value-calculatePlanningFinancialDays(before.months,2028,6).value,50);
 const raw={source:'bigquery',brand:'KEDS',className:'__TOTAL_BRAND__',year:2028,collections:[]};
 const purchases=collectionPurchasesFromMonthlyPlan(raw,{...raw,plans:[],months:after.months,classMonths:after.classes});
 const winter=purchases.collections.find(row=>row.collection==='INVIERNO 2028');
 assert.equal(winter.classes.find(row=>row.className==='CALZADO').months[5].value,360);
 const summary=buildDashboardFinancialSummary({year:2029,current:after.months,previous:after.months,older:after.months});
 near(summary.rows[2].values[4],calculatePlanningFinancialDays(after.months,2028,12).value);
 near(summary.rows[2].values[3],calculatePlanningFinancialDays(after.months,2027,12).value);
});

test('unmodified classes use their own automatic receipts and history, while manual saved classes retain priority',()=>{
 const points=(amount)=>Array.from({length:12},(_,i)=>({year:2028,month:i+1,value:amount,origin:'COMPRA 2028'}));
 const receipts={source:'bigquery',brand:'KEDS',className:'__TOTAL_BRAND__',years:[2028],months:points(230),classes:[
  {className:'CALZADO',months:points(100)},{className:'VESTUARIO',months:points(130)}]};
 const input=options({years:[2028],receipts,plans:[plan('CALZADO',2028,100,60,80)]});
 const result=brandMonthlyCalendars(input);
 for(let month=1;month<=12;month++){
  near(find(result.months,2028,month).receipts,210);
  near(find(result.months,2028,month).closing,400+30*month);
 }
 const days=calculatePlanningFinancialDays(result.months,2028,12).value;
 const classDays=result.classes.map(group=>calculatePlanningFinancialDays(group.months,2028,12).value);
 assert.notEqual(days,classDays[0]+classDays[1]);assert.notEqual(days,(classDays[0]+classDays[1])/2);
});

test('null class balances or costs stay pending, genuine zero and negative values remain signed, and other brands cannot enter',()=>{
 const a=plan('CALZADO',2030,100,60,60),b=plan('VESTUARIO',2030,300,120,120);
 a.months[5].closing=null;a.months[5].missing=['Saldo pendiente'];
 a.months[7].cost=null;a.months[7].margin=null;
 a.months[0].closing=-300;b.months[0].closing=300;
 const result=brandMonthlyCalendars(options({years:[2030],plans:[a,b,{...plan('ACCESORIOS',2030,99999,100,100),brand:'OTRA'}]}));
 assert.equal(result.classes.length,2);assert.equal(find(result.months,2030,1).closing,0);
 assert.equal(find(result.months,2030,6).closing,null);
 assert.equal(calculatePlanningFinancialDays(result.months,2030,6).value,0);
 assert.equal(find(result.months,2030,8).cost,null);
 assert.equal(calculatePlanningFinancialDays(result.months,2030,12).value,0);
});

test('multi-brand mode retains Vestuario amounts when a different class has no data', () => {
 const clothing=plan('VESTUARIO',2026,300,120,120),accessories=plan('ACCESORIOS',2026,100,60,60);
 accessories.months[0] = {...accessories.months[0], sales:null,cost:null,opening:null,receipts:null,closing:null};
 const result=brandMonthlyCalendars(options({years:[2026], plans:[clothing,accessories], missingAsZero:true}));
 const total=find(result.months,2026,1), vested=find(result.classes.find(item=>item.className==='VESTUARIO').months,2026,1);
 assert.ok(total.sales>=vested.sales);
 assert.equal(total.sales,vested.sales + (find(result.classes.find(item=>item.className==='CALZADO').months,2026,1).sales ?? 0));
 assert.match(total.sourceLabel,/Datos faltantes considerados cero:.*ACCESORIOS/);
 const [grandTotal] = allBrandsCalendars([{brand:'7VEINTE',months:result.months}, {brand:'ANON',months:[{...total,sales:null}]}],
   [2026], {missingAsZero:true});
 assert.equal(grandTotal.sales,total.sales);
 assert.match(grandTotal.sourceLabel,/7VEINTE: Datos faltantes considerados cero: ACCESORIOS/);
 assert.match(grandTotal.sourceLabel,/ANON: sales/);
});

test('all-class consolidation retains available plans across brands and planning years', () => {
 for (const brand of ['KEDS', 'CATERPILLAR', 'MERRELL', 'OTRA MARCA']) {
  for (const year of [2026, 2027, 2028, 2029]) {
   const clothing = {...plan('VESTUARIO',year,300,120,120), brand};
   const accessories = {...plan('ACCESORIOS',year,100,60,60), brand};
   accessories.months = accessories.months.map(month => ({...month, sales:null, cost:null}));
   const result = brandMonthlyCalendars(options({brand, years:[year],
    history:[history('VESTUARIO',300,120),history('ACCESORIOS',100,60)], plans:[clothing,accessories], missingAsZero:true}));
   for (let month=1; month<=12; month++) {
    const total=find(result.months,year,month), available=find(result.classes.find(item=>item.className==='VESTUARIO').months,year,month);
    assert.equal(total.sales,available.sales,`${brand} ${year} mes ${month}`);
    assert.equal(total.cost,available.cost,`${brand} ${year} mes ${month}`);
    assert.match(total.sourceLabel,/Datos faltantes considerados cero:.*ACCESORIOS/);
   }
  }
 }
});

test('all-class calendars exclude services and uniforms from history, source classes and saved plans', () => {
 const service = plan('SERVICIOS',2027,9000,6000,6000);
 const uniforms = plan('UNIFORMES',2027,8000,5000,5000);
 const clothes = plan('VESTUARIO',2027,300,120,120);
 const result = brandMonthlyCalendars(options({years:[2027], plans:[service,uniforms,clothes],
  history:[history('SERVICIOS',9000,6000),history('UNIFORMES',8000,5000),history('VESTUARIO',300,120)], missingAsZero:true}));
 assert.deepEqual(result.classes.map(item => item.className), ['VESTUARIO']);
 assert.equal(result.months[0].sales, clothes.months[0].sales);
 assert.equal(result.months[0].opening, 300);
});
