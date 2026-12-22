import { financialTextReader, financialTextWriter, MAX_FINANCIAL_TEXT_BYTES } from './financial-text-pool';
import type { FinancialTextPool } from './financial-text-pool';

interface TextArchive { format: 'hybrid-financial-texts'; version: 1; pool: FinancialTextPool; references: Array<{ text: number }>; data: unknown }
const invalid = (): never => { throw Error('Archivo de textos financieros incompatible.'); };

/** Preserve aliases, undefined, sparse arrays, null prototypes and own prototype-like keys. */
function mapGraph(value: unknown, replace: (v: unknown) => { value: unknown } | undefined, decoded = false): unknown {
  const seen = new WeakMap<object, unknown>();
  const visit = (v: unknown): unknown => {
    const replacement = replace(v); if (replacement) return replacement.value;
    if (!v || typeof v !== 'object') return v;
    if (![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(v))) return v;
    const held = seen.get(v); if (held) return held;
    const ownKeys = Reflect.ownKeys(v).filter(key => !Array.isArray(v) || key !== 'length');
    // A freshly decoded archive is private mutable data. Resolve its text references in
    // place rather than holding another complete decoded financial graph in memory.
    const inPlace = decoded && ownKeys.every(key => Object.getOwnPropertyDescriptor(v, key)?.configurable);
    const out = inPlace ? v : Array.isArray(v) ? new Array(v.length) : Object.create(Object.getPrototypeOf(v)); seen.set(v, out);
    let changed = false;
    for (const key of ownKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(v, key)!;
      const mapped = 'value' in descriptor ? visit(descriptor.value) : undefined;
      if (inPlace && (!('value' in descriptor) || Object.is(mapped, descriptor.value))) continue;
      changed ||= 'value' in descriptor && mapped !== descriptor.value;
      Object.defineProperty(out, key, 'value' in descriptor ? { ...descriptor, value: mapped } : descriptor);
    }
    if (!changed && !inPlace) { seen.set(v, v); return v; }
    return out;
  };
  return visit(value);
}

/** Versioned envelope inside graph-v1; existing tables, transport and limits remain unchanged. */
export function packHybridFinancialTexts(value: unknown): unknown {
  const own = (v: unknown, key: string): unknown => v && typeof v === 'object' ? Object.getOwnPropertyDescriptor(v, key)?.value : undefined;
  if (own(value, 'mode') !== 'shadow-session'
    || own(own(own(own(own(own(value, 'original'), 'inventory'), 'source'), 'hybridFinancialPreparation'), 'identity'), 'model') !== 'hybrid') return value;
  const writer = financialTextWriter(), references: TextArchive['references'] = [], byText = new Map<number, {text:number}>();
  const data = mapGraph(value, v => {
    if (typeof v !== 'string' || v.length < 512) return undefined;
    const index = writer.intern(v);
    let reference = byText.get(index);
    if (!reference) { reference = {text:index}; byText.set(index, reference); references.push(reference); }
    return { value: reference };
  });
  return { format: 'hybrid-financial-texts', version: 1, pool: writer.pool, references, data } satisfies TextArchive;
}

export function unpackHybridFinancialTexts(value: unknown): unknown {
  const archive = value as TextArchive;
  if (!archive || archive.format !== 'hybrid-financial-texts') return value;
  if (archive.version !== 1 || Object.keys(archive).sort().join() !== 'data,format,pool,references,version'
    || !Array.isArray(archive.references) || archive.references.length > 350_000) invalid();
  const read = financialTextReader(archive.pool), refs = new Map<object, number>(), used = new Set<object>();
  if (archive.references.length > archive.pool.texts.length) invalid();
  let expandedBytes = 0; const textIds = new Set<number>();
  for (const ref of archive.references) {
    if (!ref || Object.getPrototypeOf(ref) !== Object.prototype || Object.keys(ref).join() !== 'text'
      || !Number.isSafeInteger(ref.text) || ref.text < 0 || ref.text >= archive.pool.texts.length || refs.has(ref)) invalid();
    refs.set(ref, ref.text);
    if (textIds.has(ref.text)) invalid(); textIds.add(ref.text);
    expandedBytes += read.byteLength(ref.text); if (expandedBytes > MAX_FINANCIAL_TEXT_BYTES) invalid();
  }
  const resolved = new Map<object,string>();
  const data = mapGraph(archive.data, v => {
    if (!v || typeof v !== 'object' || !refs.has(v)) return undefined;
    used.add(v);let text=resolved.get(v);if(text===undefined){text=read(refs.get(v)!);resolved.set(v,text);}return { value:text };
  }, true);
  if (used.size !== refs.size) invalid();
  return data;
}
