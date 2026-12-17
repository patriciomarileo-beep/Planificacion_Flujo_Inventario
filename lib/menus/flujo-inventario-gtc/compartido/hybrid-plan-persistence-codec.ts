import { packHybridFinancialTexts, unpackHybridFinancialTexts } from '../../../../components/menus/flujo-inventario-gtc/compartido/financial-text-archive';
/** Lossless plain-data graph codec. It never registers a restored checkpoint as a live session. */
export type GraphAtom = null | boolean | number | string | ['ref', number] | ['string', number] | ['undefined'] | ['negative-zero'];
export interface GraphNode {
  kind: 'object' | 'null-object' | 'array';
  length?: number;
  entries: Array<[string, GraphAtom]>;
}
export interface FinancialArchiveGraph { version: 1; root: GraphAtom; nodes: GraphNode[]; strings: string[] }
// A verified post-recovery apply contains 298,966 objects. Byte/depth bounds remain unchanged.
const MAX_NODES = 350_000, MAX_DEPTH = 300, MAX_ENTRIES = 3_000_000;
const fail = (message: string): never => { throw Error('Archivo financiero inválido: ' + message); };
const integer = (v: unknown, max: number): v is number => Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= max;

export function encodeFinancialArchive(value: unknown): FinancialArchiveGraph {
  value = packHybridFinancialTexts(value);
  const nodes: GraphNode[] = [], strings: string[] = [];
  const objects = new WeakMap<object, number>(), active = new WeakSet<object>(), pool = new Map<string, number>();
  let entries = 0;
  function encode(v: unknown, depth: number): GraphAtom {
    if (depth > MAX_DEPTH) return fail('profundidad excesiva.');
    if (v === undefined) return ['undefined'];
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return fail('importe no finito.');
      return Object.is(v, -0) ? ['negative-zero'] : v;
    }
    if (typeof v === 'string') {
      if (v.length < 32) return v;
      let index = pool.get(v);
      if (index === undefined) { index = strings.length; strings.push(v); pool.set(v, index); }
      return ['string', index];
    }
    if (typeof v !== 'object') return fail('sólo se admiten datos planos.');
    if (active.has(v)) return fail('referencia circular.');
    const held = objects.get(v);
    if (held !== undefined) return ['ref', held];
    const prototype: unknown = Object.getPrototypeOf(v);
    if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) return fail('prototipo no admitido.');
    if (Reflect.ownKeys(v).some(key => typeof key !== 'string')) return fail('clave simbólica.');
    const index = nodes.length;
    if (index >= MAX_NODES) return fail('demasiados objetos.');
    const node: GraphNode = { kind: Array.isArray(v) ? 'array' : prototype === null ? 'null-object' : 'object', entries: [] };
    if (Array.isArray(v)) node.length = v.length;
    nodes.push(node); objects.set(v, index); active.add(v);
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(v))) {
      if (Array.isArray(v) && key === 'length') continue;
      if (Array.isArray(v) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= v.length)) return fail('propiedad de matriz inválida.');
      if (!descriptor.enumerable || !('value' in descriptor)) return fail('descriptor no serializable.');
      if (++entries > MAX_ENTRIES) return fail('demasiadas propiedades.');
      node.entries.push([key, encode(descriptor.value, depth + 1)]);
    }
    active.delete(v); return ['ref', index];
  }
  const root = encode(value, 0);
  return { version: 1, root, nodes, strings };
}

export function decodeFinancialArchive(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return fail('cabecera ausente.');
  const graph = raw as FinancialArchiveGraph;
  if (graph.version !== 1 || !Array.isArray(graph.nodes) || graph.nodes.length > MAX_NODES
    || !Array.isArray(graph.strings) || graph.strings.some(s => typeof s !== 'string')) return fail('versión o tablas inválidas.');
  const values: object[] = [], marks = new Map<number, 'active' | 'complete'>();
  let entries = 0;
  for (const node of graph.nodes) {
    if (!node || !['object', 'null-object', 'array'].includes(node.kind) || !Array.isArray(node.entries)) return fail('nodo inválido.');
    if (node.kind === 'array' && !integer(node.length, MAX_ENTRIES)) return fail('longitud inválida.');
    values.push(node.kind === 'array' ? new Array(node.length) : Object.create(node.kind === 'null-object' ? null : Object.prototype) as object);
  }
  function decode(atom: GraphAtom, depth: number): unknown {
    if (depth > MAX_DEPTH) return fail('profundidad excesiva.');
    if (atom === null || typeof atom === 'string' || typeof atom === 'boolean') return atom;
    if (typeof atom === 'number') { if (!Number.isFinite(atom)) return fail('número no finito.'); return atom; }
    if (!Array.isArray(atom)) return fail('referencia inválida.');
    if (atom.length === 1 && atom[0] === 'undefined') return undefined;
    if (atom.length === 1 && atom[0] === 'negative-zero') return -0;
    if (atom.length !== 2 || !integer(atom[1], Number.MAX_SAFE_INTEGER)) return fail('índice inválido.');
    const index = atom[1];
    if (atom[0] === 'string') { if (index >= graph.strings.length) return fail('cadena ausente.'); return graph.strings[index]; }
    if (atom[0] !== 'ref' || index >= values.length) return fail('objeto ausente.');
    if (marks.get(index) === 'active') return fail('referencia circular.');
    if (marks.get(index) === 'complete') return values[index];
    marks.set(index, 'active');
    const node = graph.nodes[index], keys = new Set<string>();
    for (const item of node.entries) {
      if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== 'string' || keys.has(item[0])) return fail('propiedad duplicada.');
      const [key, child] = item; keys.add(key);
      if (++entries > MAX_ENTRIES) return fail('demasiadas propiedades.');
      if (node.kind === 'array' && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= node.length!)) return fail('índice de matriz inválido.');
      Object.defineProperty(values[index], key, { value: decode(child, depth + 1), enumerable: true, writable: true, configurable: true });
    }
    marks.set(index, 'complete'); return values[index];
  }
  const result = decode(graph.root, 0);
  if (marks.size !== graph.nodes.length) return fail('objetos sin referencia.');
  return unpackHybridFinancialTexts(result);
}
