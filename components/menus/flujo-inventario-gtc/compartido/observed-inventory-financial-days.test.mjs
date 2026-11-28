import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {intermediatePlanningRows:rows}=await import('./intermediate-planning-rows.ts');
const {observedPlanningHistory:history,validateObservedPlanningSnapshot:check}=await import('./observed-inventory-planning.ts');
const {calculatePlanningFinancialDays:days}=await import('./planning-financial-days.ts');
const fixture=JSON.parse(readFileSync(new URL('./observed-inventory-financial-days.fixture.json',import.meta.url),'utf8')),snapshot=fixture.snapshot,all='__GTC_ALL__';
const scope={brand:snapshot.brand,className:snapshot.className,year:2026,collection:all,gender:'"MUJER"',type:all};
const type=name=>({...scope,type:JSON.stringify(name)}),row=(rs,id)=>rs.find(r=>r.id===id);
const state=s=>({active:true,snapshot:s,error:null,loading:false});
const build=(sc=scope,s=snapshot,h=history(s,sc),f=state(s))=>rows(sc,h,'ready',null,f);
const indicator=(rs,m)=>row(rs,'financial-days').cells[m-1];
const cost=(s,name,m)=>s.study.input.months.find(a=>a.month===m).costs.find(c=>c.groupId===JSON.stringify(['MUJER',name]));

test('the captured 24 November package remains a compatible joint source contract',()=>{assert.equal(snapshot.fetchedAt,'2026-11-24T12:39:06.932Z');check(snapshot,scope,Date.parse(snapshot.fetchedAt)+1000);assert.equal(snapshot.study.input.composition.groups.length,25);});

test('MUJER calculates provisional financial days from aggregate stock and all compatible costs',()=>{const r=build(),h=history(snapshot,scope),series=h.rows.map((m,i)=>({year:2026,month:m.month,closing:row(r,'closing').cells[i].value,cost:m.cost}));for(const [m,expected]of [[1,'382.03'],[6,'152.85'],[9,'166.38']]){const c=indicator(r,m);assert.equal(c.value.toFixed(2),expected);assert.equal(c.value,days(series,2026,m).value);assert.equal(c.availability,'provisional');assert.equal(c.dayDecimals,2);}});

test('all previously available type indicators remain bit-for-bit identical and all other values stay intact',()=>{for(const base of fixture.evidence.baseline){const sc={...scope,gender:JSON.stringify(base.gender),type:JSON.stringify(base.type)},rs=build(sc);base.financialDays.forEach((v,i)=>{if(v!==null)assert.equal(indicator(rs,i+1).value,v,base.gender+'/'+base.type+'/'+(i+1));});const untouched=rs.filter(r=>r.id!=='financial-days').map(r=>({id:r.id,cells:r.cells.map(c=>c.value),periods:Object.fromEntries(Object.entries(r.periodCells).map(([k,c])=>[k,c.value]))}));assert.deepEqual(untouched,base.otherRows,base.gender+'/'+base.type);}});

test('BOTIN retains its January, June and September figures and BOTA retains zero days at a zero closing',()=>{const r=build(type('BOTIN'));for(const [m,v]of [[1,'620.77'],[6,'117.44'],[9,'143.67']])assert.equal(indicator(r,m).value.toFixed(2),v);assert.equal(indicator(build(type('BOTA')),9).value,0);});

test('provisional warnings include earlier YTD months and never claim an operationally certified zero',()=>{const c=indicator(build(),9);assert.match(c.provenance,/source-zero-provisional/);assert.match(c.provenance,/1\/2026: SLIP ON/);assert.match(c.provenance,/GUILLERMINA/);assert.match(c.provenance,/ZAPATO/);assert.match(c.provenance,/No certifica cobertura operacional/);assert.match(c.provenance,/Pendiente de validación financiera/);assert.doesNotMatch(indicator(build(type('BOTIN')),9).provenance,/Intervienen meses sin costo registrado/);});

test('a zero-only audited group keeps its explicit zero costs, absent sales and noncalculable denominator',()=>{const rs=build(type('SLIP ON'));for(let m=1;m<=9;m++){assert.equal(row(rs,'cost').cells[m-1].value,0);assert.equal(row(rs,'sales').cells[m-1].value,null);assert.equal(indicator(rs,m).value,null);assert.match(indicator(rs,m).provenance,/denominador cero/);}});

test('a genuinely unknown group cost blocks the accumulated indicator without inventing zero',()=>{for(const mutate of [c=>c.value=null,c=>c.evidence='missing']){const s=structuredClone(snapshot);mutate(cost(s,'SLIP ON',1));for(const m of [1,6,9])assert.equal(indicator(build(scope,s),m).value,null);}});

test('source-only absences require the existing matching extraction audit and coverage cell',()=>{for(const mutate of [s=>s.study.coverage.audit.periods.find(p=>p.year===2026&&p.month===1).state='failed',s=>s.study.coverage.cells.find(c=>c.gender==='MUJER'&&c.type==='SLIP ON'&&c.month===1).kind='missing']){const s=structuredClone(snapshot);mutate(s);const c=indicator(build(scope,s),1);assert.equal(c.value,null);assert.match(c.provenance,/sin controles suficientes/);assert.doesNotMatch(c.provenance,/tratados provisionalmente como cero bajo controles/);}});

test('certified zeros remain usable without being relabeled as source-only assumptions',()=>{const s=structuredClone(snapshot);cost(s,'SLIP ON',1).evidence='certified-zero';const c=s.study.coverage.cells.find(c=>c.gender==='MUJER'&&c.type==='SLIP ON'&&c.month===1);c.kind='certified-zero';c.periodLoadConfirmed=true;const d=indicator(build(scope,s),1);assert.equal(d.value,indicator(build(),1).value);assert.doesNotMatch(d.provenance,/source-zero-provisional/);c.periodLoadConfirmed=false;assert.equal(indicator(build(scope,s),1).value,null);});

test('mixed financial, commercial and monthly source revisions remain unavailable',()=>{for(const mutate of [s=>s.sources.commercialBusiness.version='other',s=>s.study.input.context.financialRevision='other',s=>s.study.input.months[0].commercialRevision='other']){const s=structuredClone(snapshot);mutate(s);assert.equal(indicator(build(scope,s),1).value,null);}const h=history(snapshot,scope);h.sourceModifiedAt='other';assert.equal(indicator(build(scope,snapshot,h),1).value,null);});

test('null or nonfinite aggregate costs are not replaced when the commercial month has records',()=>{for(const value of [null,NaN,Infinity]){const h=history(snapshot,scope);h.rows[0].cost=value;assert.equal(indicator(build(scope,snapshot,h),1).value,null);}});

test('source errors and loading state cannot publish provisional days from a stale snapshot',()=>{for(const patch of [{error:'source unavailable'},{loading:true}])assert.equal(indicator(build(scope,snapshot,history(snapshot,scope),{...state(snapshot),...patch}),1).value,null);});

test('a missing intermediate month blocks subsequent YTD values but preserves earlier months',()=>{const s=structuredClone(snapshot);s.study.input.months=s.study.input.months.filter(m=>m.month!==4);const r=build(scope,s);assert.equal(indicator(r,1).value,indicator(build(),1).value);for(const m of [4,6,9])assert.equal(indicator(r,m).value,null);});

test('periods use June/December endpoints, never an average of type or month indicators',()=>{const r=build();assert.equal(row(r,'financial-days').periodCells[1].value,indicator(r,6).value);for(const p of [2,'year'])assert.equal(row(r,'financial-days').periodCells[p].value,null);const values=fixture.evidence.baseline.filter(g=>g.gender==='MUJER').map(g=>indicator(build(type(g.type)),9).value).filter(v=>v!==null);assert.notEqual(indicator(r,9).value,values.reduce((n,v)=>n+v,0)/values.length);});

test('indicator preparation never mutates source costs, evidence or stock allocations',()=>{const before=JSON.stringify(snapshot);build();build(type('BOTIN'));build(type('BOTA'));assert.equal(JSON.stringify(snapshot),before);});
