import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';

// Run in a DIFFERENT container/process group from Next. No GCP credentials are required or accepted.
const origin = process.env.HYBRID_CERT_ORIGIN ?? 'http://backend:8080', token = process.env.HYBRID_CERT_TOKEN;
if (!token) throw Error('HYBRID_CERT_TOKEN is required for the isolated harness.');
const playwright = process.env.HYBRID_CERT_PLAYWRIGHT_PACKAGE
  ? createRequire(process.env.HYBRID_CERT_PLAYWRIGHT_PACKAGE)('playwright') : await import('playwright');
const { chromium } = playwright;
const result = { kind: 'ISOLATED_STANDALONE_CAPTURE_AND_SIMULATED_SDK', phases: [], memory: [], batches: [], navigation: [], failures: [], limits: { backend: 1073741824, requests: 20 } };
const output = process.env.HYBRID_CERT_OUTPUT ?? 'hybrid-certification-results.json';
const persist = () => writeFileSync(output, JSON.stringify(result, null, 2));
async function api(query, options = {}) {
  const start = performance.now();
  const response = await fetch(origin + '/api/hybrid-cert?' + query, { ...options, headers: { 'x-hybrid-cert-token': token, ...options.headers } });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { status: response.status, bytes: bytes.length, ms: performance.now() - start, json: () => JSON.parse(new TextDecoder().decode(bytes)) };
}
async function workerHeap(session, targetId) {
  const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: false });
  try {
    return await new Promise((resolve, reject) => {
      const id = Math.floor(Math.random() * 1000000000), timeout = setTimeout(() => { session.off('Target.receivedMessageFromTarget', on); reject(Error('Worker heap timeout')); }, 10000);
      const on = event => { if (event.sessionId !== sessionId) return; const message = JSON.parse(event.message); if (message.id === id) { clearTimeout(timeout); session.off('Target.receivedMessageFromTarget', on); resolve(message.result ?? message.error); } };
      session.on('Target.receivedMessageFromTarget', on);
      void session.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method: 'Runtime.getHeapUsage' }) }).catch(reject);
    });
  } finally { await session.send('Target.detachFromTarget', { sessionId }).catch(() => {}); }
}
async function measure(label, page, session) {
  const backend = (await api('kind=metrics')).json(), targets = await session.send('Target.getTargets');
  result.memory.push({ label, at: Date.now(), backend, browserHeap: await page.evaluate(() => performance.memory ? {
    used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize } : null),
    browserWorkers: await Promise.all(targets.targetInfos.filter(t => t.type === 'worker').map(async t => ({ targetId: t.targetId, url: t.url, heap: await workerHeap(session, t.targetId) }))),
    driver: process.memoryUsage() });
  assert.equal(backend.nodeEnv, 'production'); assert.equal(backend.frozenEnabled, false); assert.equal(backend.localEnabled, false);
  assert.equal(Number(backend.cgroup.max), 1073741824, 'Next must run with an actual Linux 1 GiB cgroup');
  assert(!backend.cgroup.events?.match(/oom_kill\s+[1-9]/), 'OOM detected'); persist();
}
const browser = await chromium.launch({ headless: true, args: ['--enable-precise-memory-info'] });
const context = await browser.newContext({ extraHTTPHeaders: { 'x-hybrid-cert-token': token }, viewport: { width: 1440, height: 1100 } });
const page = await context.newPage(), cdp = await browser.newBrowserCDPSession();
page.on('pageerror', error => { result.failures.push(error.message); persist(); });
try {
  const bootstrap = (await api('kind=bootstrap')).json(), selected = bootstrap.context;
  // Only the isolated browser sees synthetic auth and transport routing. Product routes stay unchanged.
  await page.route('**/api/auth/access', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: bootstrap.user }) }));
  const financialUrls = new Set();
  await page.route('**/api/flujo-inventario-gtc/**', route => {
    const url = new URL(route.request().url()), resource = url.pathname;
    const storage = resource.endsWith('/hybrid-plan');
    if (!storage) { url.searchParams.set('kind', 'financial'); url.searchParams.set('resource', resource); financialUrls.add(url.search); }
    url.pathname = '/api/hybrid-cert'; return route.continue({ url: url.toString() });
  });
  await page.goto(origin + '/cert', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__hybridCertRuntime?.active.entry && !window.__hybridCertRuntime.active.error, {}, { timeout: 120000 });
  const inspect = () => page.evaluate(async () => {
    const rt = window.__hybridCertRuntime, e = rt.active.entry, s = e.session, v = s.applied.financial?.scenario ?? s.applied.commercial;
    const data = JSON.stringify({ flow: v.inventory.scopes, commerce: v.commerce.months, indicators: v.indicators.points, royalty: s.hybridRoyalty ?? e.hybridRoyalty });
    return { sheets: v.inventory.scopes.length, rows: v.inventory.scopes.reduce((n, p) => n + p.months.length, 0), version: s.applied.version,
      operations: v.operations.length, saved: !!e.saved, digest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)))).map(v => v.toString(16).padStart(2, '0')).join('') };
  });
  result.initial = await inspect(); assert.equal(result.initial.sheets, 24); assert.equal(result.initial.rows, 288); await measure('initial', page, cdp);
  const nav = page.getByRole('navigation', { name: 'Niveles de planificación' });
  const general = async () => { await nav.getByRole('button', { name: selected.brand + ' / ' + selected.className, exact: true }).click(); };
  const choose = async (field, value) => {
    const change = nav.getByRole('button', { name: 'Cambiar ' + field, exact: true });
    if (await change.count()) await change.click(); else await nav.getByRole('button', { name: field, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Seleccionar ' + field, exact: true }), select = dialog.getByRole('combobox');
    if (value === undefined) { const choices = await select.locator('option').evaluateAll(xs => xs.map(x => ({ value: x.value, text: x.text }))); await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click(); return choices; }
    await select.selectOption(value); await dialog.getByRole('button', { name: 'Aceptar', exact: true }).click(); await page.locator('table').first().waitFor();
  };
  result.navigation.push('General');
  for (const gender of await choose('Género')) { await general(); await choose('Género', gender.value); result.navigation.push(gender.text);
    for (const type of await choose('Tipo')) { await choose('Tipo', type.value); result.navigation.push(gender.text + '/' + type.text); await general(); await choose('Género', gender.value); } }
  await general(); assert.equal((await inspect()).digest, result.initial.digest); await measure('navigation', page, cdp);
  await choose('Género', JSON.stringify('MUJER')); await choose('Tipo', JSON.stringify('BOTIN'));
  const target = page.getByRole('spinbutton', { name: /^Venta neta.*Dic/ }).first(), base = Number(await target.inputValue());
  const candidate = async value => { await target.fill(String(value)); await target.press('Enter'); await page.waitForFunction(() => {
    const r = window.__hybridCertRuntime; const s = r.registry.existingEditor(r.active.entry).snapshot(); return s.canApply || s.error;
  }); const error = await page.evaluate(() => { const r = window.__hybridCertRuntime; return r.registry.existingEditor(r.active.entry).snapshot().error; }); assert.equal(error, null); };
  const apply = async () => { const version = (await inspect()).version; await page.getByRole('button', { name: 'Aplicar al escenario', exact: true }).click(); await page.waitForFunction(v => window.__hybridCertRuntime.active.entry.session.applied.version === v, version + 1); };
  for (let i = 0; i < 3; i++) {
    await candidate(base + 1); await page.getByRole('button', { name: 'Descartar cambios', exact: true }).click();
    await candidate(base + 1); const t = performance.now(); await apply(); result.phases.push({ name: 'Apply ' + i, ms: performance.now() - t });
    const restore = target.locator('xpath=ancestor::td').getByRole('button'); await restore.focus(); await restore.press('Enter');
    await page.waitForFunction(() => { const r = window.__hybridCertRuntime; return r.registry.existingEditor(r.active.entry).snapshot().canApply; }); await apply();
    assert.equal((await inspect()).digest, result.initial.digest); await measure('cycle-' + i, page, cdp);
  }
  await candidate(base + 1); await apply(); result.beforeRecovery = await inspect();
  await page.getByRole('button', { name: 'GUARDAR', exact: true }).click();
  await page.waitForFunction(() => { const r = window.__hybridCertRuntime, s = r.planClient.state(r.active.context); return !s.busy && (s.confirmation || s.error); }, {}, { timeout: 120000 });
  assert.equal(await page.evaluate(() => { const r = window.__hybridCertRuntime; return r.planClient.state(r.active.context).error; }), null);
  await measure('trusted-server-save-simulated', page, cdp);
  const recovery = async () => { const t = performance.now(); await page.getByRole('combobox', { name: 'Planificación', exact: true }).selectOption('saved'); await page.waitForFunction(() => window.__hybridCertRuntime.active.entry.saved?.ready, {}, { timeout: 120000 }); return performance.now() - t; };
  result.coldRecoveryMs = await recovery(); result.recovered = await inspect(); assert.equal(result.recovered.digest, result.beforeRecovery.digest); await measure('cold-recovery', page, cdp);
  const start = performance.now(); await page.getByRole('button', { name: 'Volver a consultar el plan guardado', exact: true }).click();
  await page.waitForFunction(() => { const r = window.__hybridCertRuntime; return !r.planClient.state(r.active.context).busy; }); result.hotRecoveryMs = performance.now() - start;
  await candidate(base + 2); await apply(); await measure('edit-after-recovery', page, cdp);
  const queries = [...financialUrls];
  for (const count of [1, 2, 5, 10, 20]) {
    const t = performance.now(), replies = await Promise.all(Array.from({ length: count }, (_, i) => api(queries[i % queries.length].slice(1))));
    assert(replies.every(r => r.status === 200)); result.batches.push({ count, ms: performance.now() - t, responses: replies.map(({ status, bytes, ms }) => ({ status, bytes, ms })) }); await measure('concurrent-' + count, page, cdp);
  }
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(10000); await measure('idle-' + i, page, cdp); }
  result.final = await inspect(); assert.equal(result.final.sheets, 24); assert.equal(result.final.rows, 288); assert.equal(result.failures.length, 0);
  const backend = result.memory.at(-1).backend; assert.equal(backend.counters.financialQueries, 0); assert.equal(backend.counters.financialDryRuns, 0);
  result.complete = true; persist();
} catch (error) { result.failures.push(error.message); persist(); throw error; }
finally { await browser.close(); }
