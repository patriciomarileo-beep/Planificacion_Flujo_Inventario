import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import ts from 'typescript';

const browserPath = [process.env.PLANNING_TEST_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));

test('sheet keyboard navigation works in a real browser across editable, readonly, disabled and expanded cells',
  { skip: !browserPath, timeout: 45000 }, async t => {
    const profile = mkdtempSync(join(tmpdir(), 'planning-grid-test-'));
    // This isolated browser only loads the local fixture, with no account or application credentials.
    const browser = spawn(browserPath, ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--disable-sync', 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
    let startupError;
    browser.on('error', error => { startupError = error; });
    let socket;
    t.after(() => { socket?.close(); if (browser.exitCode === null) browser.kill(); });
    const portFile = join(profile, 'DevToolsActivePort');
    const deadline = Date.now() + 15000;
    while (!existsSync(portFile) && Date.now() < deadline && !startupError) await new Promise(resolve => setTimeout(resolve, 100));
    if (startupError) throw startupError;
    assert.ok(existsSync(portFile), 'Browser debugging endpoint must start');
    const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(8000) })).json();
    socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    const pending = new Map();
    let sequence = 0;
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data), request = pending.get(message.id);
      if (request) { pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method} ${params.expression?.slice(0, 90) ?? params.key ?? ''}`)); }, 8000);
      pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true });
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    assert.equal(await evaluate('1 + 1'), 2);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const source = ts.transpileModule(readFileSync(new URL('./planning-grid-navigation.ts', import.meta.url), 'utf8'),
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace(/\bexport /g, '');
    const td = (id, contents) => `<td id="${id}" data-planning-cell tabindex="-1">${contents}</td>`;
    const input = (id, disabled = false) => td(id, `<input id="${id}-input" type="number" step="any" value="12.34" ${disabled ? 'disabled' : ''}>`);
    const row = (id, cells) => `<tr id="${id}"><th>${id}</th>${cells.join('')}</tr>`;
    const html = `<div id="sheet" tabindex="0"><table><tbody>
      <tr><th>Group heading</th><td colspan="4">Skipped</td></tr>
      ${row('first', [td('a1', '100'), input('a2'), td('a3', 'TOTAL H1'), input('a4')])}
      ${row('second', [td('b1', '200'), input('b2', true), td('b3', 'TOTAL H1'), input('b4')])}
      <tr><td colspan="5">Explanatory note</td></tr>
      ${row('last', [input('c1'), input('c2'), td('c3', 'TOTAL H1'), input('c4')])}
    </tbody></table></div>`;
    await evaluate(`{
      ${source}
      document.body.innerHTML = ${JSON.stringify(html)};
      window.errors = []; window.changes = 0;
      window.addEventListener('error', event => window.errors.push(event.message));
      const root = document.getElementById('sheet');
      root.addEventListener('focus', event => { if (event.target === root) focusPlanningGrid(root); }, true);
      root.addEventListener('blur', event => event.target.removeAttribute('data-planning-editing'), true);
      root.addEventListener('input', () => window.changes++);
      root.addEventListener('keydown', event => navigatePlanningGrid({
        key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey,
        nativeEvent: event, defaultPrevented: event.defaultPrevented, target: event.target, currentTarget: root,
        preventDefault: () => event.preventDefault(),
      }), true);
      root.focus();
    }`);
    const active = () => evaluate('document.activeElement.id');
    const key = async (name, modifiers = 0) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, modifiers });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, modifiers });
    };
    assert.deepEqual(await evaluate('window.errors'), []);
    assert.equal(await active(), 'a1');
    await key('ArrowRight'); assert.equal(await active(), 'a2-input');
    await key('ArrowDown'); assert.equal(await active(), 'b2');
    await key('ArrowDown'); assert.equal(await active(), 'c2-input');
    await key('ArrowUp'); assert.equal(await active(), 'b2');
    await key('ArrowRight'); assert.equal(await active(), 'b3');
    await key('ArrowRight'); assert.equal(await active(), 'b4-input');
    await key('Enter'); assert.equal(await active(), 'c4-input');
    await key('ArrowDown'); assert.equal(await active(), 'c4-input');
    await key('Enter', 8); assert.equal(await active(), 'b4-input');
    await key('ArrowUp'); assert.equal(await active(), 'a4-input');
    await key('ArrowRight'); assert.equal(await active(), 'a4-input');
    assert.equal(await evaluate('window.changes'), 0, 'Arrows and Enter must never change amounts');
    await key('F2'); await key('ArrowLeft'); assert.equal(await active(), 'a4-input');
    await key('Escape'); await key('ArrowLeft'); assert.equal(await active(), 'a3');
    await key('ArrowLeft'); assert.equal(await active(), 'a2-input');
    await send('Input.insertText', { text: '57.25' });
    assert.equal(await evaluate('document.activeElement.value'), '57.25', 'Typing replaces the selected amount');
    await key('ArrowRight'); assert.equal(await active(), 'a3');
    assert.equal(await evaluate('document.getElementById("a2-input").value'), '57.25');
    const expanded = row('expanded', [td('d1', 'History'), input('d2'), td('d3', 'Total'), input('d4')]);
    await evaluate(`document.getElementById('last').insertAdjacentHTML('beforebegin', ${JSON.stringify(expanded)}); document.getElementById('b2').focus();`);
    await key('ArrowDown'); assert.equal(await active(), 'd2-input');
    await evaluate("document.getElementById('expanded').remove(); document.getElementById('b2').focus();");
    await key('ArrowDown'); assert.equal(await active(), 'c2-input');
    assert.deepEqual(await evaluate('window.errors'), []);
    socket.send(JSON.stringify({ id: ++sequence, method: 'Browser.close' }));
    await new Promise(resolve => { socket.addEventListener('close', resolve, { once: true }); setTimeout(resolve, 1000); });
  });
