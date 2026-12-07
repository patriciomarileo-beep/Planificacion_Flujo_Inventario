import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s, c, n) { try { return n(s, c); } catch (e) { if (s.startsWith('.') && c.parentURL) { const u = new URL(s + '.ts', c.parentURL); if (existsSync(u)) return { url: u.href, shortCircuit: true }; } throw e; } } });
const { scenarioCanonical } = await import('./planning-scenario-model.ts');
const { INTERMEDIATE_COMMERCIAL_METHOD } = await import('./intermediate-commercial-distribution.ts');
const { inventoryUnits, inventoryMoney } = await import('./inventory-distribution-money.ts');
const read = n => JSON.parse(readFileSync(new URL(n, import.meta.url), 'utf8'));

/** Deliberately synthetic edge cases. No database or captured business claims. */
export function syntheticScenarioInput({ rows = [['MUJER','A','30','12'],['MUJER','B','70','28']], unassigned = '0', brand = 'EXAMPLE' } = {}) {
  const context = { brand, className: 'CALZADO', year: 2026 }, revision = JSON.stringify({ toolbox: 'synthetic-cut' }), executionDate = '2026-11-30';
  const sales = Number(inventoryMoney(rows.filter(r=>r[2]!==null).reduce((n,r)=>n+inventoryUnits(r[2],9),inventoryUnits(unassigned,9)),9));
  const cost = rows.reduce((n,r)=>n+Number(r[3]??0),0);
  const monthPoint = (month, real) => ({ month, sales, totalSales:sales, cost:-cost, realCost:real?-cost:null, records:1, salesRecords:1, realRecords:real?1:0,
    nullRecords:0, nullCostRecords:0, origins:[real?'REAL':'FORECAST'] });
  const totals = {...context, source:'bigquery', table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL', selectionPolicy:'real-forecast-2026', cacheVersion:revision,
    scenarios:[{scenario:'2026E',executionDate,months:Array.from({length:10},(_,i)=>monthPoint(i+1,true)),businessDetails:[]},
      {scenario:'2026FR',executionDate,months:[11,12].map(m=>monthPoint(m,false)),businessDetails:[]}]};
  const projection={cutoffMonth:9,policy:'synthetic-projection'},snapshot='synthetic-snapshot';
  const commercial={...context,revision:JSON.stringify([INTERMEDIATE_COMMERCIAL_METHOD,brand,'CALZADO',2026,snapshot,revision,totals.scenarios.map(s=>[s.scenario,s.executionDate]),projection.policy]),projection,
    months:Array.from({length:12},(_,i)=>({month:i+1,mode:i<10?'observed':'estimated',status:rows.some(r=>r[2]===null)?'partial':'available',sales:String(sales),cost:String(cost),
      unassignedSales:unassigned,unassignedCost:'0',originalSales:sales,originalCost:cost,quantization:'Synthetic nine-decimal ledger',referenceYear:2025,
      scenario:i<10?'2026E':'2026FR',origin:i<10?'REAL':'FORECAST',provenance:'Synthetic test original',reason:'Synthetic pending data',
      allocations:rows.map(([gender,type,sales,cost])=>({id:JSON.stringify([gender,type]),gender,type,sales,cost,salesShare:null,costShare:null}))}))};
  const readScope=scope=>({scope,rows:[],indicator:(id,period)=>{
    const selected=rows.filter(r=>JSON.stringify(r[0])===scope.gender&&(scope.type==='__GTC_ALL__'||JSON.stringify(r[1])===scope.type));
    const known=selected.filter(r=>r[2]!==null),value=known.length?Number(inventoryMoney(known.reduce((n,r)=>n+inventoryUnits(r[2],9),0n),9)):null;
    const ids=selected.map(r=>JSON.stringify(r.slice(0,2))),included=known.map(r=>JSON.stringify(r.slice(0,2)));
    return{id,value,unit:'money',period,availability:value===null?'unavailable':'available',provenance:'Synthetic source',warning:undefined,status:undefined,
      partial:known.length!==selected.length,provisional:period.month>10,universe:{basis:'commercial',selectedIds:ids,includedIds:included,membersByMonth:[{year:2026,month:period.month,ids:included}]},
      pendingReason:value===null?{state:'unavailable',provenance:'Synthetic unknown'}:null,cell:{value,unit:'money',availability:value===null?'unavailable':'available',provenance:'Synthetic source'}};
  }});
  const revisions={snapshot,toolbox:revision,commercial:commercial.revision};
  return{context,datasetId:'synthetic-data',expectedDatasetId:'synthetic-data',revisions,expectedRevisions:{...revisions},commercial,totals,readScope,state:'ready'};
}
/** Original captured readers at the same cut as F.9.1A; existing engines build fixtures once. */
export async function capturedScenarioInput() {
  const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
  const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
  const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
  const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
  const f=await capturedIntermediateContext(),raw=read('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial-2026-11-30.fixture.json');
  const commercial=distributeBaseCommercial(f.s,raw.totals,{recoverCoverage:true,alignOctoberActual:true});
  const replenishment=simulateJointReplenishment(f.s,commercial,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
  const adapter=createIntermediatePlanningAdapter({...f.input,commercial:{distribution:commercial,loading:false,error:null},replenishment,coverageHorizon:null});
  const revisions={snapshot:f.s.revision,toolbox:raw.totals.cacheVersion,commercial:commercial.revision};
  return{context:f.context,datasetId:'captured-F91A-original-2026-11-30',expectedDatasetId:'captured-F91A-original-2026-11-30',revisions,expectedRevisions:{...revisions},
    commercial,totals:raw.totals,businesses:raw.detail,readScope:scope=>adapter.read(scope),state:'ready'};
}
export const sourceBytes=input=>scenarioCanonical({context:input.context,commercial:input.commercial,totals:input.totals,businesses:input.businesses,revisions:input.revisions});
