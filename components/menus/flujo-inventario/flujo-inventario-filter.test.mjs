import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';

const root = new URL('../../../', import.meta.url);
globalThis.__inventoryFilter = { slots: [], index: 0 };
const react = 'data:text/javascript,' + encodeURIComponent(`
  export const useState = initial => { const h = globalThis.__inventoryFilter, i = h.index++;
    if (!(i in h.slots)) h.slots[i] = initial;
    return [h.slots[i], value => { h.slots[i] = typeof value === 'function' ? value(h.slots[i]) : value; }]; };
  export const useEffect = () => {};
  export const useMemo = fn => fn();
  export const useRef = value => ({ current: value });
  export const useId = () => 'test-brand';
`);
const stubs = {
  './compartido/use-inventory-catalog': `export const useInventoryCatalog = () => ({ catalog: [
    {brand:'A',className:'CALZADO',year:2025},{brand:'B',className:'VESTUARIO',year:2025},
    {brand:'B',className:'CALZADO',year:2026}], brands:['A','B'], loading:false, error:null, retry() {} });`,
  './compartido/use-planning-cache': `export const usePlanningRevision = () => 0; export const usePlanningCacheUpdates = () => null;`,
  './compartido/use-planning-filters-ready': `export const usePlanningFiltersReady = active => active;`,
  './compartido/planning-data-cache': `export const planningDataCache = { accessDenied: () => false };`,
  './compartido/flujo-inventario-proyecciones': `export const ProyeccionesFlujoInventario = () => null;`,
  './compartido/consolidated-brands': `export function ConsolidatedBrands() { return null; }`,
  './compartido/planning-display': `export const PlanningDisplayProvider = () => null;`,
  './diccionario/flujo-inventario-detalle-financiero': `export const DiccionarioFlujoInventario = () => null;`,
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/brand-combobox.tsx') && specifier === 'react') return { url: react, shortCircuit: true };
    if (context.parentURL?.endsWith('/flujo-inventario.tsx')) {
      if (specifier === 'react') return { url: react, shortCircuit: true };
      if (stubs[specifier]) return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const url = new URL(specifier.slice(2), root).href;
      for (const ext of ['.ts', '.tsx']) { try { return next(url + ext, context); } catch {} }
      return next(url, context);
    }
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for (const ext of ['.ts', '.tsx']) { try { return next(specifier + ext, context); } catch {} }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText };
    return next(url, context);
  },
});

const { FlujoInventario } = await import('./flujo-inventario.tsx');
const { BrandCombobox } = await import('./compartido/brand-combobox.tsx');

test('brand selector toggles individual choices and TODAS while remaining open', () => {
  globalThis.__inventoryFilter.slots = [];
  let value = [];
  const renderSelector = () => { globalThis.__inventoryFilter.index = 0; return elements(BrandCombobox({
    brands: ['A', 'B', 'C'], value, includeAllBrands: true, disabled: false, placeholder: 'Selecciona una marca',
    onChange: next => { value = next; },
  })); };
  let tree = renderSelector();
  tree.find(item => item.type === 'button').props.onClick();
  tree = renderSelector();
  const options = () => tree.filter(item => item.props?.role === 'option');
  options()[1].props.onClick();
  tree = renderSelector();
  options()[2].props.onClick();
  assert.deepEqual(value, ['A', 'B']);
  tree = renderSelector();
  assert.equal(tree.find(item => item.props?.role === 'listbox').props['aria-multiselectable'], true);
  assert.equal(options()[1].props['aria-selected'], true);
  assert.equal(options()[2].props['aria-selected'], true);
  options()[0].props.onClick();
  assert.deepEqual(value, ['A', 'B', 'C']);
  tree = renderSelector();
  assert.equal(options()[0].props['aria-selected'], true);
  options()[0].props.onClick();
  assert.deepEqual(value, []);
});
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object') return [];
  return [node, ...elements(node.props?.children)];
}
function render(role = 'ADMINISTRADOR') { globalThis.__inventoryFilter.index = 0; return elements(FlujoInventario({ role })); }

test('only administrators see the all-brands option while other roles retain multiple selection', () => {
  for (const role of ['ADMINISTRADOR', 'PLANIFICADOR FINANCIERO', 'ANALISTA COMERCIAL', 'EJECUTIVO COMERCIAL']) {
    globalThis.__inventoryFilter.slots = [];
    let tree = render(role);
    const brand = tree.find(item => item.type === BrandCombobox);
    assert.equal(brand.props.includeAllBrands, role === 'ADMINISTRADOR');
    brand.props.onChange(['A', 'B']);
    tree = render(role);
    assert.deepEqual(tree.find(item => item.type === BrandCombobox).props.value, ['A', 'B']);
    assert.ok(tree.some(item => item.type?.name === 'ConsolidatedBrands'));
  }
});

test('a non-administrator can select all individual brands without seeing the TODAS option or label', () => {
  globalThis.__inventoryFilter.slots = [];
  let value = ['A', 'B'];
  const selector = () => { globalThis.__inventoryFilter.index = 0; return elements(BrandCombobox({
    brands: ['A', 'B'], value, includeAllBrands: false, disabled: false, placeholder: 'Selecciona una marca',
    onChange: next => { value = next; },
  })); };
  let tree = selector();
  assert.equal(tree.find(item => item.props?.id === 'test-brand-value').props.children, '2 marcas seleccionadas');
  tree.find(item => item.type === 'button').props.onClick();
  tree = selector();
  const options = tree.filter(item => item.props?.role === 'option');
  assert.deepEqual(options.map(item => item.props.children[0].props.children), ['A', 'B']);
  options[0].props.onClick();
  assert.deepEqual(value, ['B']);
});

test('multiple brands offer their combined classes without loading a single-brand projection', () => {
  globalThis.__inventoryFilter.slots = [];
  let tree = render();
  let brand = tree.find(item => item.type === BrandCombobox);
  assert.equal(brand.props.includeAllBrands, true);
  brand.props.onChange(['A', 'B']);
  tree = render();
  brand = tree.find(item => item.type === BrandCombobox);
  assert.deepEqual(brand.props.value, ['A', 'B']);
  let label = tree.find(item => item.type === 'label' && Array.isArray(item.props.children) && item.props.children[0] === 'Clase');
  let select = label.props.children[1];
  assert.equal(select.props.disabled, false);
  assert.deepEqual(elements(select).filter(item => item.type === 'option').map(item => item.props.value), ['__ALL_CLASSES__', 'CALZADO', 'VESTUARIO']);
  select.props.onChange({ target: { value: 'VESTUARIO' } });
  tree = render();
  label = tree.find(item => item.type === 'label' && Array.isArray(item.props.children) && item.props.children[0] === 'Clase');
  select = label.props.children[1];
  assert.equal(select.props.value, 'VESTUARIO');
  const consolidated = tree.find(item => item.type?.name === 'ConsolidatedBrands');
  assert.ok(consolidated);
  assert.deepEqual(consolidated.props.brands, ['A', 'B']);
  assert.equal(consolidated.props.className, 'VESTUARIO');
  assert.equal(consolidated.props.view, 'planning');
  tree.find(item => item.props?.id === 'inventory-tab-dashboard').props.onClick();
  tree = render();
  assert.equal(tree.find(item => item.type?.name === 'ConsolidatedBrands').props.view, 'dashboard');
  assert.ok(tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario').every(item => item.props.active === false));
  tree.find(item => item.type === BrandCombobox).props.onChange(['A']);
  tree = render();
  assert.deepEqual(tree.find(item => item.type === BrandCombobox).props.value, ['A']);
  select = tree.find(item => item.type === 'label' && Array.isArray(item.props.children) && item.props.children[0] === 'Clase').props.children[1];
  assert.equal(select.props.value, 'CALZADO');
  assert.deepEqual(elements(select).filter(item => item.type === 'option').map(item => item.props.value), ['__ALL_CLASSES__', 'CALZADO']);
  tree.find(item => item.type === BrandCombobox).props.onChange([]);
  tree = render();
  assert.deepEqual(tree.find(item => item.type === BrandCombobox).props.value, []);
  select = tree.find(item => item.type === 'label' && Array.isArray(item.props.children) && item.props.children[0] === 'Clase').props.children[1];
  assert.equal(select.props.disabled, true);
});
