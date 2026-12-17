import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/image') return { url: 'data:text/javascript,export default function Image(){return null}', shortCircuit: true };
    if (specifier.startsWith('@/')) {
      const url = new URL('../../' + specifier.slice(2), import.meta.url).href;
      for (const extension of ['.ts', '.tsx']) { try { return next(url + extension, context); } catch {} }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    const stub = source => ({ format: 'module', source, shortCircuit: true });
    if (url.endsWith('/user-administration.tsx')) return stub('export function UserAdministration(){return null}');
    if (url.endsWith('/flujo-inventario.tsx')) return stub(`import {createElement} from 'react';
      export function FlujoInventario(props){return createElement('div', {'data-inventory-readonly': String(props.readOnly)})}`);
    if (url.endsWith('/resumen-ejecutivo.tsx')) return stub(`import {createElement} from 'react';
      export function ResumenEjecutivo(props){return createElement('div', {'data-summary-readonly': String(props.readOnly)})}`);
    if (url.endsWith('/flujo-inventario-gtc.tsx')) return stub(`import {createElement} from 'react';
      export function FlujoInventarioGtc(props){return createElement('div', {'data-v2-all-brands': String(props.allowAllBrands)})}`);
    if (url.endsWith('/planning-scenario-runtime-provider.tsx')) return stub(`import {createElement} from 'react';
      export function PlanningScenarioRuntimeProvider(props){return createElement('div', {'data-scenario-permissions': props.permissionScope}, props.children)}`);
    if (url.endsWith('/inventory-module-views.tsx')) return stub(`import {createElement,Fragment} from 'react';
      export function InventoryModuleViews(props){return createElement(Fragment, null, props.original, props.second)}`);
    if (url.endsWith('/planning-preload.ts')) return stub('export async function preloadInventoryEntry(){}');
    if (url.endsWith('.tsx')) return stub(ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText);
    return next(url, context);
  },
});
const { DashboardShell } = await import('./dashboard-shell.tsx');
const render = role => renderToStaticMarkup(createElement(DashboardShell, {
  role, email: 'test@forus.cl', permissionScope: role, scenarioPermissionScope: 'scenario-' + role,
}));

test('executive navigation includes every consultation menu and propagates read-only access to both modules', () => {
  const html = render('EJECUTIVO COMERCIAL');
  assert.match(html, /Resumen ejecutivo/);
  assert.match(html, /Flujo Inventario/);
  assert.doesNotMatch(html, /Usuarios y permisos/);
  assert.match(html, /data-inventory-readonly="true"/);
  assert.match(html, /data-summary-readonly="true"/);
  assert.doesNotMatch(html, /Flujo Inventario \(G/);
  assert.doesNotMatch(html, /data-v2-all-brands/);
});

test('existing editing roles retain their permissions and user administration remains administrator-only', () => {
  for (const role of ['ADMINISTRADOR', 'PLANIFICADOR FINANCIERO', 'ANALISTA COMERCIAL']) {
    const html = render(role);
    assert.match(html, /data-inventory-readonly="false"/);
    assert.match(html, /data-summary-readonly="false"/);
    assert.match(html, /Flujo Inventario \(G/);
    assert.match(html, /data-scenario-permissions="scenario-/);
    assert.match(html, new RegExp('data-v2-all-brands="' + String(role !== 'ANALISTA COMERCIAL') + '"'));
    assert.equal(html.includes('Usuarios y permisos'), role === 'ADMINISTRADOR');
  }
});
