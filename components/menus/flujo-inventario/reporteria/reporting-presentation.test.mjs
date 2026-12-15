import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) return next(new URL('../../../../' + specifier.slice(2) + '.ts', import.meta.url).href, context);
  if (specifier.startsWith('.') && !extname(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { buildReportingPresentation, PRESENTATION_OWNER } = await import('./reporting-presentation-model.ts');
const { createReportingPresentation } = await import('./reporting-presentation.ts');
const { collectionPurchasesFromMonthlyPlan } = await import('./collection-purchases-plan.ts');
const { buildCollectionPurchaseSummary, collectionPurchaseMonths } = await import('./dashboard-collection-summary-model.ts');
const { brandMonthlyCalendars } = await import('../compartido/brand-monthly-calendars.ts');
const { buildDashboardFinancialSummary } = await import('./dashboard-financial-summary-model.ts');
const { calculatePlanningFinancialDays } = await import('../compartido/planning-financial-days.ts');
const requirePptx = createRequire(import.meta.resolve('pptxgenjs'));
const JSZip = requirePptx('jszip');

export function presentationFixture() {
  const months = (year, first, second, margin) => Array.from({ length: 12 }, (_, index) => {
    const sales = (index < 6 ? first : second) / 6;
    return { year, month: index + 1, sales, cost: sales * (1 - margin / 100), margin, closing: 1500 + index * 40, receipts: 300 };
  });
  const current = months(2026, 11161.6, 11116.8, 57.3), previous = months(2025, 9670, 10109, 56.5);
  const older = months(2024, 9000, 9606, 54), budget = months(2026, 12000, 13000, 57.5);
  return { brand: 'KEDS', className: 'CALZADO', year: 2026, current, previous, older,
    accountingMargin: { source: 'bigquery', table: 'Toolbox', brand: 'KEDS', className: 'CALZADO', year: 2026, scenario: '2026E', executionDate: '2026-11-18',
      months: current.map(row => ({ month: row.month, value: row.sales * 0.4, records: 1 })) },
    previousFinancial: previous, olderFinancial: older,
    sheet: { year: 2026, current, previous, older, budget, budgetExecutionDate: '2026-11-18' },
    budgetSource: { year: 2026, scenarios: [{ scenario: '2026_E', executionDate: '2026-11-18', months: budget.map(row => ({
      month: row.month, sales: row.sales, cost: -row.cost, records: 1, nullRecords: 0, nullCostRecords: 0,
    })) }] },
    purchases: { source: 'bigquery', brand: 'KEDS', className: 'CALZADO', year: 2026, collections: ['INVIERNO2026', 'VERANO2026'].map(collection => ({
      collection, classes: [{ className: 'CALZADO', months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, value: 100 + index })) }],
    })) },
    collection: 'VERANO2026', fullYear: false, moneyDecimals: 0, generatedAt: new Date('2026-11-25T16:30:00Z'),
  };
}
async function archive(input) {
  const model = buildReportingPresentation(input), presentation = createReportingPresentation(model);
  return { model, zip: await JSZip.loadAsync(await presentation.write({ outputType: 'nodebuffer', compression: true })) };
}

test('the PowerPoint purchase table uses exactly the same edited monthly receipts as the web summary', async () => {
  const input = presentationFixture();
  input.purchases = collectionPurchasesFromMonthlyPlan(input.purchases, { brand: input.brand, className: input.className,
    year: input.year, plans: [], months: [{ year: input.year, month: 7, receipts: 1234.56789, receiptsOrigin: 'Supuesto manual' }] });
  const selected = input.purchases.collections.find(row => row.collection === input.collection);
  const web = buildCollectionPurchaseSummary(selected, collectionPurchaseMonths(input.collection));
  const { model, zip } = await archive(input);
  assert.deepEqual(model.purchases.summary, web);
  assert.equal(model.purchases.summary.total.values[0], 1234.56789);
  assert.equal(model.purchases.summary.total.total, 1779.56789);
  assert.ok(Object.keys(zip.files).some(path => path.startsWith('ppt/slides/')));
});

test('December automatic income moved from next winter to the calendar summer is included in PowerPoint', async () => {
  const input = presentationFixture();
  const filters = { brand: input.brand, className: input.className };
  input.purchases.collections.push({ collection: 'INVIERNO2027', classes: [{ className: input.className, months: [{ month: 12, value: 792.913776 }] }] });
  input.purchases = collectionPurchasesFromMonthlyPlan(input.purchases, { ...filters, year: 2026, months: [], plans: [],
    sourcedReceipts: { source: 'bigquery', ...filters, months: [{ year: 2026, month: 12, value: 792.913776, origin: 'Respaldo COMPRA' }] } });
  const { model, zip } = await archive(input);
  assert.equal(model.purchases.collection, 'VERANO2026');
  assert.equal(model.purchases.summary.total.values.at(-1), 792.913776);
  assert.ok(Math.abs(model.purchases.summary.total.total - 1332.913776) < 1e-10);
  assert.equal(input.purchases.collections.find(row => row.collection === 'INVIERNO2027').classes[0].months[0].value, 0);
  assert.ok(Object.keys(zip.files).some(path => path.startsWith('ppt/slides/')));
});

test('future consolidated purchases and financial days match the monthly sheet in the actual PowerPoint', async () => {
  const year=2031;
  const plans=[2029,2030,2031].flatMap(year=>['CALZADO','VESTUARIO'].map((className,index)=>({year,brand:'KEDS',className,
    months:Array.from({length:12},(_,i)=>({year,month:i+1,phase:'projection',opening:100+index*200,closing:100+index*200,
      sales:100+index*100,cost:60+index*60,margin:40,receipts:60+index*60,adjustments:0,
      salesOrigin:'Guardado',receiptsOrigin:'Supuesto manual',missing:[]}))})));
  const calendar=brandMonthlyCalendars({brand:'KEDS',years:[2029,2030,2031],history:[],plans,sources:[],receipts:null,boundary:{year:2026,month:10}});
  const current=calendar.months.filter(row=>row.year===year),previous=calendar.months.filter(row=>row.year===year-1),older=calendar.months.filter(row=>row.year===year-2);
  const input={...presentationFixture(),year,className:'__TOTAL_BRAND__',current,previous,older,previousFinancial:previous,olderFinancial:older,
    accountingMargin:null,budgetSource:null,collection:'VERANO 2031',sheet:{year,current,previous,older,budget:[],budgetExecutionDate:null},
    purchases:collectionPurchasesFromMonthlyPlan({source:'bigquery',brand:'KEDS',className:'__TOTAL_BRAND__',year,collections:[]},
      {brand:'KEDS',className:'__TOTAL_BRAND__',year,months:current,plans,classMonths:calendar.classes})};
  const {model,zip}=await archive(input);
  assert.deepEqual(model.financial,buildDashboardFinancialSummary({year,current,previous,older}));
  for(let month=1;month<=12;month++)assert.equal(model.charts[1].current[month-1],calculatePlanningFinancialDays(current,year,month).value);
  assert.equal(model.purchases.summary.total.total,1080);
  const xml=(await Promise.all(Object.keys(zip.files).filter(path=>/^ppt\/slides\/slide\d+\.xml$/.test(path)).map(path=>zip.file(path).async('string')))).join('\n');
  assert.ok(xml.includes('2031'));assert.ok(xml.includes('VERANO 2031'));assert.ok(!xml.includes('NaN'));
});
const slides = zip => Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

test('snapshot uses the current filters, exact commercial values, selected collection and original financial precision', () => {
  const input = presentationFixture(), before = structuredClone(input);
  const model = buildReportingPresentation(input);
  assert.equal(model.owner, 'Planificación Financiera Forus');
  assert.equal(model.brand, 'KEDS'); assert.equal(model.year, 2026);
  assert.ok(Math.abs(model.commercial.annual[0].values[0] - 22278.4) < 1e-8);
  assert.ok(Math.abs(model.commercial.annual[1].values[0] - 57.3) < 1e-8);
  assert.ok(Math.abs(model.annualAccountingMargin.value - 40) < 1e-8);
  assert.equal(model.annualAccountingMargin.count, 12);
  assert.deepEqual(model.purchases.months, [7, 8, 9, 10, 11, 12]);
  assert.equal(model.purchases.summary.total.total, 651);
  assert.equal(model.charts[0].current[0], input.current[0].closing);
  assert.deepEqual(input, before);
  input.current[0].sales += 12.3456789;
  const changed = buildReportingPresentation(input);
  assert.ok(Math.abs(changed.commercial.annual[0].values[0] - model.commercial.annual[0].values[0] - 12.3456789) < 1e-8);
  assert.equal(model.commercial.annual[0].values[0], buildReportingPresentation(before).commercial.annual[0].values[0]);
});

test('consolidated budget amounts are used in the PowerPoint cost comparison', () => {
  const input = presentationFixture();
  input.budgetMonths = Array.from({length:12}, (_,index) => ({ year:input.year, month:index+1, cost:77 }));
  const model = buildReportingPresentation(input);
  assert.equal(model.costs.months[0].values[2], 77);
  assert.equal(model.costs.annual.values[2], 924);
});

test('presentation does not show a collection from another year', () => {
  const input = presentationFixture();
  input.purchases.collections.push({ ...input.purchases.collections[0], collection: 'INVIERNO 2027' });
  input.collection = 'INVIERNO 2027';
  const model = buildReportingPresentation(input);
  assert.equal(model.purchases.summary, null);
  assert.equal(model.purchases.collection, '');
  assert.match(model.purchases.message, /Sin compras/);
});

test('missing purchases, monthly values and comparison bases never become artificial zeroes', () => {
  const input = presentationFixture();
  input.current[3].closing = null; input.current[4].cost = null;
  input.current[2].closing = 0;
  input.purchases.collections[1].classes[0].months[8].value = null;
  let model = buildReportingPresentation(input);
  assert.equal(model.charts[0].current[2], 0); assert.equal(model.charts[0].current[3], null);
  assert.equal(model.costs.annual.values[0], null);
  assert.equal(model.purchases.summary.total.total, null);
  input.purchases.brand = 'ROCKFORD';
  model = buildReportingPresentation(input);
  assert.equal(model.purchases.summary, null);
  assert.ok(model.purchases.message.includes('Sin compras'));
  assert.throws(() => buildReportingPresentation({ ...input, year: 2027 }), /filtros/);
});

test('the actual PPTX contains every reporting section, two editable charts and the department signature on every slide', async () => {
  const input = presentationFixture(); input.current[2].closing = 0; input.current[3].closing = null;
  const { model, zip } = await archive(input);
  const paths = slides(zip);
  assert.equal(paths.length, 10);
  const xml = await Promise.all(paths.map(path => zip.file(path).async('string')));
  for (const page of xml) {
    assert.ok(page.includes(PRESENTATION_OWNER));
    assert.ok(!page.includes('NaN')); assert.ok(!page.includes('Infinity'));
  }
  const content = xml.join('\n');
  assert.ok(xml[0].includes('Margen contable del año'));
  assert.ok(xml[0].includes('40,0%'));
  assert.ok(!xml[0].includes('Margen estimado'));
  for (const label of ['Visión anual', 'Acumulado y saldo del año', 'Venta por temporada', 'VERANO2026', 'Días financieros', 'Stock final proyectado', 'Ejecución mensual y presupuesto', 'Diferencias y acumulados mensuales', 'Visión por trimestre']) assert.ok(content.includes(label), label);
  const core = await zip.file('docProps/core.xml').async('string');
  assert.ok(core.includes(`<dc:creator>${PRESENTATION_OWNER}</dc:creator>`));
  const charts = Object.keys(zip.files).filter(name => /^ppt\/charts\/chart\d+\.xml$/.test(name));
  assert.equal(charts.length, 2);
  const stock = await zip.file(charts[0]).async('string');
  const financialDays = await zip.file(charts[1]).async('string');
  for (const chart of [stock, financialDays]) {
    assert.ok(chart.includes('<c:barChart>'), 'Stock and financial days both use column charts');
    assert.ok(chart.includes('<c:barDir val="col"/>'));
    assert.ok(chart.includes('<c:grouping val="clustered"/>'));
    assert.ok(!chart.includes('<c:lineChart>'));
    assert.ok(chart.includes('val="0055A4"')); assert.ok(chart.includes('val="9EAFBF"'));
  }
  assert.ok(stock.includes('<c:pt idx="2"><c:v>0</c:v></c:pt>'));
  assert.ok(stock.includes('<c:pt idx="3"><c:v></c:v></c:pt>'));
  assert.equal(Object.keys(zip.files).filter(name => name.endsWith('.xlsx')).length, 2);
  assert.ok(model.fileName.endsWith('.pptx'));
  const closing = xml.at(-1);
  for (const label of ['Visión consolidada del negocio', 'Visión anual', 'Acumulado y saldo del año', 'Venta por temporada', 'YTD', 'YTG', 'Inv.', 'Ver.', 'Plan de compras', 'Días financieros y rotación', 'Stock final proyectado', 'Días financieros', 'VERANO2026', 'Margen contable del año: 40,0%']) assert.ok(closing.includes(label), label);
  assert.equal((closing.match(/<a:tbl>/g) ?? []).length, 3, 'The closing dashboard contains all three editable tables');
  const overviewTables = closing.match(/<a:tbl>[\s\S]*?<\/a:tbl>/g);
  assert.equal((overviewTables[0].match(/<a:tr /g) ?? []).length, 7, 'One header and all six commercial rows share the closing table');
  for (const [tableIndex, tableXml] of overviewTables.entries()) {
    const dataRows = [...tableXml.matchAll(/<a:tr[^>]*>([\s\S]*?)<\/a:tr>/g)].slice(tableIndex === 1 ? 2 : 1);
    for (const row of dataRows) for (const run of row[1].matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
      const value = run[1].match(/<a:t>([^<]*)<\/a:t>/)?.[1];
      if (value && /^[+−\-]?\d/.test(value)) assert.ok(Number(run[1].match(/\bsz="(\d+)"/)?.[1]) >= 1000, `Larger numeric text: ${value}`);
    }
    for (const inset of tableXml.matchAll(/\bmar[LRBT]="(\d+)"/g)) assert.ok(Number(inset[1]) <= 38100, 'Table margins remain in points and cannot expand the slide');
  }
  assert.ok(!closing.includes('<c:chart'), 'The closing charts use labeled overlapping shapes rather than a default chart style');
  assert.ok(closing.includes('val="526584"')); assert.ok(closing.includes('val="8F929C"'));
});

test('exported annual accounting KPI stays pending without a matching source, rather than using the estimated margin', () => {
  const input = presentationFixture();
  input.accountingMargin.brand = 'ROCKFORD';
  let model = buildReportingPresentation(input);
  assert.equal(model.annualAccountingMargin.value, null);
  assert.ok(model.commercial.annual[1].values[0] !== null);
  input.accountingMargin.brand = input.brand;
  input.accountingMargin.months[11].value = null;
  model = buildReportingPresentation(input);
  assert.equal(model.annualAccountingMargin.count, 11);
  assert.ok(Math.abs(model.annualAccountingMargin.value - 40) < 1e-8);
});

test('full-year collections and long class lists are paged without dropping months or classes', async () => {
  const input = presentationFixture(); input.fullYear = true;
  const base = input.purchases.collections[1].classes[0];
  input.purchases.collections[1].classes = Array.from({ length: 11 }, (_, index) => ({ ...base, className: 'CLASE ' + index }));
  const { zip } = await archive(input);
  const pages = await Promise.all(slides(zip).map(path => zip.file(path).async('string')));
  assert.equal(pages.length, 13);
  for (let index = 0; index < 11; index++) assert.ok(pages.some(page => page.includes(`CLASE ${index}</a:t>`)));
  const purchasePages = pages.filter(page => page.includes('Compras · VERANO2026'));
  assert.equal(purchasePages.length, 4);
  assert.ok(purchasePages.some(page => page.includes('Ene–Jun')));
  assert.ok(purchasePages.some(page => page.includes('Jul–Dic')));
  const closingPurchases = pages.at(-1).match(/<a:tbl>[\s\S]*?<\/a:tbl>/g).at(-1);
  assert.equal((closingPurchases.match(/<a:tr /g) ?? []).length, 13);
  for (let index = 0; index < 11; index++) assert.ok(closingPurchases.includes(`Clase ${index}</a:t>`));
  for (const month of ['Ene-26', 'Jun-26', 'Jul-26', 'Dic-26']) assert.ok(closingPurchases.includes(month));
});

test('closing dashboard keeps signed, zero and missing chart values and both years visible', async () => {
  const input = presentationFixture();
  input.current[0].closing = -1250; input.previous[0].closing = -900;
  input.current[1].closing = 0; input.current[2].closing = null;
  const { zip } = await archive(input);
  const page = await zip.file(slides(zip).at(-1)).async('string');
  for (const value of ['-1.250', '-900', '0', '—']) assert.ok(page.includes(`<a:t>${value}</a:t>`), value);
  for (const month of ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']) {
    assert.equal((page.match(new RegExp(`<a:t>${month}</a:t>`, 'g')) ?? []).length, 2, `${month}: both charts retain the twelve calendar months`);
  }
  assert.ok(!/NaN|Infinity/.test(page));
});

test('long purchase class labels remain in the closing monthly table without consolidating away their values', async () => {
  const input = presentationFixture(), base = input.purchases.collections[1].classes[0];
  const labels = Array.from({ length: 6 }, (_, index) => `CLASE ${index} CON UNA DESCRIPCIÓN COMERCIAL EXTENSA Y DETALLE ADICIONAL`);
  input.purchases.collections[1].classes = labels.map(className => ({ ...base, className }));
  const { zip } = await archive(input);
  const pages = await Promise.all(slides(zip).map(path => zip.file(path).async('string')));
  const closingPurchases = pages.at(-1).match(/<a:tbl>[\s\S]*?<\/a:tbl>/g).at(-1);
  assert.equal((closingPurchases.match(/<a:tr /g) ?? []).length, 8);
  for (const label of labels) assert.ok(closingPurchases.includes(label.charAt(0) + label.slice(1).toLocaleLowerCase('es')), label);
  for (const label of labels) assert.ok(pages.slice(0, -1).some(page => page.includes(label)), label);
});

test('closing purchases mirror the web columns, class values, indicators and total for the selected season or whole year', async () => {
  for (const fullYear of [false, true]) {
    const input = presentationFixture(); input.fullYear = fullYear; input.moneyDecimals = 2;
    const data = input.purchases.collections.find(row => row.collection === input.collection);
    data.classes.push({ className: 'VESTUARIO', months: data.classes[0].months.map(point => ({ ...point, value: point.month === 8 ? null : point.value + 20.345 })) });
    const { zip } = await archive(input), months = collectionPurchaseMonths(input.collection, fullYear);
    const expected = buildCollectionPurchaseSummary(data, months);
    const closing = await zip.file(slides(zip).at(-1)).async('string');
    for (const label of ['Compras por colección', 'Compra total del período', 'Aprobado', 'A pedir']) assert.ok(closing.includes(label), label);
    const table = closing.match(/<a:tbl>[\s\S]*?<\/a:tbl>/g).at(-1);
    const rows = [...table.matchAll(/<a:tr[^>]*>([\s\S]*?)<\/a:tr>/g)].map(row => [...row[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(cell => cell[1]));
    assert.deepEqual(rows[0], ['Clase', 'Adelanto', ...months.map(month => `${['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][month - 1]}-26`), 'TTL', 'Aprobado', 'A pedir']);
    assert.deepEqual(rows.slice(1), [...expected.rows, expected.total].map(row => [
      row === expected.total ? row.label : row.label.charAt(0) + row.label.slice(1).toLocaleLowerCase('es'),
      ...[row.advance, ...row.values, row.total, row.approved, row.toOrder].map(value => value === null ? '—' : new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)),
    ]));
    assert.ok(table.includes('003B71')); assert.ok(table.includes('E5F0FC'));
  }
});

test('unavailable data still produces a valid deck and filenames cannot escape the download location', async () => {
  const input = presentationFixture();
  input.brand = 'Marca / <Especial> & Asociados'; input.className = '__TOTAL_BRAND__'; input.purchases = null;
  input.purchaseError = 'An internal service error';
  input.current = []; input.previous = []; input.previousFinancial = []; input.olderFinancial = [];
  const { model, zip } = await archive(input);
  assert.equal(model.classLabel, 'TODAS LAS CLASES');
  assert.ok(!model.fileName.includes('/')); assert.ok(!model.fileName.includes('<')); assert.ok(!model.fileName.includes('&'));
  const content = (await Promise.all(slides(zip).map(path => zip.file(path).async('string')))).join('\n');
  assert.ok(content.includes('Sin información de compras disponible'));
  assert.ok(content.includes('Sin valores disponibles para los años comparados'));
  assert.ok(content.includes('&lt;Especial&gt; &amp; Asociados'));
  assert.ok(!content.includes('An internal service error'));
});
