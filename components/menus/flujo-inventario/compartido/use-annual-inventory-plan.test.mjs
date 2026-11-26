import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Exercise real requests, effects and state without a browser or network.
let current;
globalThis.__annualPlanHooks = {
  useState(initial) {
    const harness = current, index = harness.index++;
    if (!(index in harness.slots)) harness.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [harness.slots[index], update => { harness.slots[index] = typeof update === 'function' ? update(harness.slots[index]) : update; }];
  },
  useRef(initial) {
    const index = current.index++;
    return current.slots[index] ??= { current: initial };
  },
  useMemo(read) { current.index++; return read(); },
  useEffect(effect, deps) {
    const harness = current, index = harness.index++;
    const previous = harness.slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      previous?.cleanup?.();
      harness.slots[index] = { deps };
      harness.effects.push(() => { harness.slots[index].cleanup = effect(); });
    }
  },
};
const reactStub = 'data:text/javascript,' + encodeURIComponent('export const { useState, useRef, useMemo, useEffect } = globalThis.__annualPlanHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-annual-inventory-plan.ts')) return { url: reactStub, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { useAnnualInventoryPlan } = await import('./use-annual-inventory-plan.ts');
const {simulateInventory,buildProjectionContext}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = (year, id) => ({ year, id, brand: 'CATERPILLAR', className: 'CALZADO', updatedAt:'2026-11-26T16:30:00.000Z', updatedBy:'planner@forus.cl',
  months:Array.from({length:12},(_,i)=>({year,month:i+1,phase:'projection',opening:100,closing:100,sales:200,margin:40,receipts:120,cost:120,adjustments:0,
    previousYearSales:100,variation:100,inventoryDays:25,coverageDays:null,gmroi:null,salesOrigin:'Supuesto mensual',receiptsOrigin:'Supuesto manual',missing:[]})) });
function harness(t) {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const h = { slots: [], effects: [], index: 0, requests: [], props: { active: true, year: 2026, signature: 'initial' } };
  h.savedEvents=[];
  window.addEventListener('inventory-annual-plan-saved',event=>h.savedEvents.push(event.detail));
  globalThis.fetch = (url, options) => new Promise((resolve, reject) => h.requests.push({ url, options, reject,
    finish: (body, status = 200) => resolve(Response.json(body, { status })) }));
  h.render = (props = {}) => {
    Object.assign(h.props, props); current = h; h.index = 0;
    h.value = useAnnualInventoryPlan(h.props.active, 'CATERPILLAR', 'CALZADO', h.props.year, h.props.signature, h.props.comparisonYears ?? []);
    for (const effect of h.effects.splice(0)) effect();
    return h.value;
  };
  t.after(() => { for (const slot of h.slots) slot?.cleanup?.(); globalThis.fetch = originalFetch;
    if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow; });
  return h;
}

test('reselecting a year re-reads BigQuery, including a previously absent plan', async t => {
  const h = harness(t);
  assert.equal(h.render().loading, true);
  h.requests[0].finish({ source: 'bigquery', plan: null }); await settle();
  assert.equal(h.render().plan, null); assert.equal(h.value.loading, false);
  h.render({ year: 2027 }); h.requests[1].finish({ source: 'bigquery', plan: null }); await settle();
  assert.equal(h.render({ year: 2026 }).loading, false);
  assert.equal(h.requests.length, 3);
  assert.match(h.requests[2].url, /anio=2026/);
  h.requests[2].finish({ source: 'bigquery', plan: plan(2026, 'newly-saved') }); await settle();
  assert.equal(h.render().plan.id, 'newly-saved'); assert.equal(h.value.plan.months[0].sales, 200);
  assert.equal(h.value.loading, false);
});

test('fresh reads preserve the dirty state of pending local edits', async t => {
  const h = harness(t); h.render();
  h.requests[0].finish({ source: 'bigquery', plan: plan(2026, 'first') }); await settle();
  assert.equal(h.render({ signature: 'local-sale-edit' }).dirty, true);
  h.render({ active: false }); h.render({ active: true });
  assert.equal(h.value.loading, false);
  assert.equal(h.value.plan.id, 'first');
  h.requests[1].finish({ source: 'bigquery', plan: plan(2026, 'latest') }); await settle();
  assert.equal(h.render().plan.id, 'latest'); assert.equal(h.value.dirty, true);
});

test('aborted responses and read failures cannot replace the selected year with stale or fallback data', async t => {
  const h = harness(t); h.render(); h.render({ year: 2027 });
  h.requests[1].finish({ source: 'bigquery', plan: plan(2027, 'selected') }); await settle();
  h.requests[0].finish({ source: 'bigquery', plan: plan(2026, 'late') }); await settle();
  assert.equal(h.render().plan.id, 'selected'); assert.equal(h.value.savedMonths.length, 12);
  h.render({ active: false }); h.render({ active: true });
  h.requests[2].finish({ error: 'Permisos insuficientes' }, 503); await settle();
  assert.equal(h.render().readError, 'Permisos insuficientes'); assert.equal(h.value.plan.id, 'selected');
});

test('late reads cannot overwrite a successful save and another year remains independent', async t => {
  const h = harness(t); h.render();
  h.requests[0].finish({ source: 'bigquery', plan: plan(2026, 'first') }); await settle(); h.render();
  const saving = h.value.save(h.value.plan.months);
  h.render({ active: false }); h.render({ active: true });
  h.requests[1].finish({ source: 'bigquery', plan: plan(2026, 'saved') }); await saving;
  h.requests[2].finish({ source: 'bigquery', plan: plan(2026, 'old-read') }); await settle();
  assert.equal(h.render().plan.id, 'saved');
  const savingAgain = h.value.save(h.value.plan.months); h.render({ year: 2027 });
  h.requests[3].finish({ source: 'bigquery', plan: plan(2026, 'saved-again') }); await savingAgain;
  h.requests[4].finish({ source: 'bigquery', plan: plan(2027, 'other-year') }); await settle();
  assert.equal(h.render().plan.id, 'other-year');
});

test('first save confirms only after BigQuery succeeds and immediately exposes the returned twelve months without a reload',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({source:'bigquery',plan:null});await settle();h.render({signature:'edited'});
  assert.equal(h.value.dirty,true);assert.equal(h.value.confirmation,null);
  const saved=plan(2026,'saved-first');saved.months[11].receipts=792.913776;saved.months[11].closing=772.913776;
  const operation=h.value.save(saved.months);h.render();
  assert.equal(h.value.saving,true);assert.equal(h.value.confirmation,null);
  const request=JSON.parse(h.requests[1].options.body);
  assert.equal(request.expectedId,null);assert.equal(request.months[11].receipts,792.913776);
  assert.deepEqual([request.brand,request.className,request.year],['CATERPILLAR','CALZADO',2026]);
  h.requests[1].finish({source:'bigquery',plan:saved});await operation;h.render();
  assert.equal(h.value.plan.months[11].receipts,792.913776);assert.equal(h.value.savedMonths[11].closing,772.913776);
  const simulation=simulateInventory(buildProjectionContext([]),{growth:0,margin:40,manualOpening:null,salesBases:{},receipts:{},adjustments:{},savedMonths:h.value.savedMonths});
  const displayed=scenarioYearMonths(simulation.months,[],2026);
  assert.equal(displayed[11].receipts,792.913776);assert.equal(displayed[11].closing,772.913776);
  assert.equal(h.value.confirmation.id,'saved-first');assert.equal(h.value.confirmation.updatedBy,'planner@forus.cl');
  assert.equal(h.value.saving,false);assert.equal(h.value.dirty,false);assert.equal(h.value.pristine,true);
  assert.equal(h.requests.length,2,'The committed response updates the form without another BigQuery read');
  assert.deepEqual(h.savedEvents,[{brand:'CATERPILLAR',year:2026}]);
});

test('double clicks cannot send duplicate writes and a conflict preserves the plan and pending local edits',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({source:'bigquery',plan:plan(2026,'before')});await settle();h.render({signature:'edited'});
  const first=h.value.save(h.value.plan.months),duplicate=h.value.save(h.value.plan.months);
  assert.equal(h.requests.length,2);await duplicate;
  h.requests[1].finish({error:'Otro usuario cambió este plan. Recarga el plan guardado antes de volver a guardar.'},409);await first;h.render();
  assert.equal(h.value.plan.id,'before');assert.equal(h.value.dirty,true);assert.equal(h.value.confirmation,null);
  assert.match(h.value.saveError,/Otro usuario/);assert.equal(h.value.saving,false);assert.equal(h.savedEvents.length,0);
  h.value.retry();h.render();h.requests[2].finish({source:'bigquery',plan:plan(2026,'concurrent-version')});await settle();h.render();
  assert.equal(h.value.dirty,true);assert.equal(h.value.saveError,null);
  const retry=h.value.save(h.value.plan.months);assert.equal(h.requests.length,4);
  assert.equal(JSON.parse(h.requests[3].options.body).expectedId,'concurrent-version');
  h.requests[3].finish({source:'bigquery',plan:plan(2026,'after')});await retry;h.render();
  assert.equal(h.value.confirmation.id,'after');assert.equal(h.value.saveError,null);
});

test('new edits during a save remain pending and confirmation never appears on a different selected year',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({source:'bigquery',plan:plan(2026,'before')});await settle();h.render({signature:'sent'});
  const operation=h.value.save(h.value.plan.months);h.render({signature:'new-unsaved-edit'});
  h.requests[1].finish({source:'bigquery',plan:plan(2026,'saved')});await operation;h.render();
  assert.equal(h.value.confirmation.id,'saved');assert.equal(h.value.dirty,true);assert.equal(h.value.pristine,false);
  h.render({year:2027});assert.equal(h.value.confirmation,null);
});

test('incomplete, malformed or mismatched successful responses never confirm a save or invalidate other views',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({source:'bigquery',plan:plan(2026,'before')});await settle();h.render({signature:'edited'});
  const valid=plan(2026,'after');
  const invalid=[null,{source:'other',plan:valid},{source:'bigquery',plan:null},
    ...[{...valid,year:2027},{...valid,brand:'OTRA'},{...valid,className:'VESTUARIO'},{...valid,id:''},{...valid,updatedAt:'invalid'},
      {...valid,months:valid.months.slice(1)},{...valid,months:valid.months.map(row=>row.month===12?{...row,month:11}:row)}]
      .map(plan=>({source:'bigquery',plan}))];
  for(const response of invalid){
    const operation=h.value.save(h.value.plan.months);h.requests.at(-1).finish(response);await operation;h.render();
    assert.equal(h.value.plan.id,'before');assert.equal(h.value.confirmation,null);assert.equal(h.value.dirty,true);
    assert.match(h.value.saveError,/confirmar/);assert.equal(h.value.saving,false);assert.equal(h.savedEvents.length,0);
  }
});

test('network failures keep the local draft and last saved values and release the submission lock',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({source:'bigquery',plan:plan(2026,'before')});await settle();h.render({signature:'edited'});
  const operation=h.value.save(h.value.plan.months);h.requests[1].reject(new TypeError('Failed to fetch'));await operation;h.render();
  assert.equal(h.value.plan.id,'before');assert.equal(h.value.dirty,true);assert.equal(h.value.confirmation,null);
  assert.equal(h.value.saving,false);assert.match(h.value.saveError,/tus cambios siguen en la hoja/);
  const retry=h.value.save(h.value.plan.months);h.requests[2].finish({source:'bigquery',plan:plan(2026,'after')});await retry;h.render();
  assert.equal(h.value.confirmation.id,'after');
});

test('comparison years load saved monthly sheets without requiring prior navigation, and failures remain distinct from absent plans', async t => {
  const h = harness(t); h.render({ year: 2027, comparisonYears: [2026, 2025] });
  assert.equal(h.requests.length, 3);
  assert.deepEqual(h.value.comparisonPendingYears, [2025, 2026]);
  const request = year => h.requests.find(item => new URL(item.url, 'http://local').searchParams.get('anio') === String(year));
  request(2027).finish({ source: 'bigquery', plan: plan(2027, 'selected') });
  request(2026).finish({ source: 'bigquery', plan: plan(2026, 'comparison') });
  request(2025).finish({ error: 'No se pudo leer 2025' }, 503); await settle(); h.render();
  assert.equal(h.value.plan.id, 'selected'); assert.equal(h.value.readError, null);
  assert.equal(h.value.savedMonths.find(row => row.year === 2026).sales, 200);
  assert.equal(h.value.comparisonErrors[2025], 'No se pudo leer 2025');
  assert.deepEqual(h.value.comparisonPendingYears, []);
  h.value.retry(); h.render();
  const retry = h.requests.filter(item => new URL(item.url, 'http://local').searchParams.get('anio') === '2025').at(-1);
  retry.finish({ source: 'bigquery', plan: null });
  h.requests.filter(item => new URL(item.url, 'http://local').searchParams.get('anio') === '2027').at(-1).finish({ source: 'bigquery', plan: plan(2027, 'selected') });
  await settle(); h.render();
  assert.deepEqual(h.value.comparisonErrors, {}); assert.deepEqual(h.value.comparisonPendingYears, []);
  const count = h.requests.length;
  h.render({ year: 2028, comparisonYears: [2027, 2026] });
  assert.equal(h.requests.length, count + 1); // Existing monthly sheets stay in the common plan state.
});
