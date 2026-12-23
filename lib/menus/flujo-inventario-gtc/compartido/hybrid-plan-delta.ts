/** Optional browser transport only. Persisted archives remain self-contained. */
export const MAX_DELTA_BYTES = 48 * 1024 * 1024;
const BLOCK = 64;
export interface HybridSaveDelta { baseHash: string; archiveHash: string; localGzip: Uint8Array }

/** Index sparse blocks, then extend exact matches across shifted regions of the JSON graph.
 * Wire format: output length followed by literals (+length, bytes) or copies (-length, offset).
 * Hash collisions only cost compression, since every copied byte must match. */
export function diffHybridArchive(base: Uint8Array, next: Uint8Array): Uint8Array | undefined {
  if (base.length > MAX_DELTA_BYTES || next.length > MAX_DELTA_BYTES || next.length < BLOCK) return;
  const index = new Int32Array(1 << 20);
  const view = (a: Uint8Array) => new DataView(a.buffer, a.byteOffset, a.length);
  const before = view(base), after = view(next);
  const key = (v: DataView, i: number) => (Math.imul(v.getUint32(i) ^ v.getUint32(i + 39), 0x9e3779b1)
    ^ Math.imul(v.getUint32(i + 17) ^ v.getUint32(i + 60), 0x85ebca6b)) >>> 12;
  for (let i = 0; i + BLOCK <= base.length; i += BLOCK) index[key(before, i)] = i + 1;
  const out = new Uint8Array(next.length), words = view(out);
  let used = 0, start = 0;
  const write = (n: number) => { words.setInt32(used, n); used += 4; };
  const literal = (end: number) => {
    if (end > start) { write(end - start); out.set(next.subarray(start, end), used); used += end - start; }
  };
  write(next.length);
  for (let i = 0; i + BLOCK <= next.length; i++) {
    let offset = index[key(after, i)] - 1;
    if (offset < 0) continue;
    let length = 0;
    while (i + length < next.length && base[offset + length] === next[i + length]) length++;
    if (length < BLOCK) continue;
    let from = i;
    while (from > start && offset > 0 && base[offset - 1] === next[from - 1]) { from--; offset--; }
    literal(from);
    start = i + length;
    write(from - start); write(offset);
    i = start - 1;
  }
  if (used + 4 + next.length - start >= next.length) return;
  literal(next.length);
  return out.subarray(0, used);
}

export function restoreHybridArchive(base: Uint8Array, patch: Uint8Array): Uint8Array {
  const words = new DataView(patch.buffer, patch.byteOffset, patch.length);
  const size = words.getUint32(0);
  if (!size || size > MAX_DELTA_BYTES || patch.length >= size) throw Error('Invalid archive length');
  const out = new Uint8Array(size);
  let target = 0, literal = false;
  for (let at = 4; at < patch.length;) {
    const n = words.getInt32(at); at += 4;
    const length = Math.abs(n), source = n < 0 ? base : patch;
    const offset = n < 0 ? words.getUint32(at) : at;
    if (!n || (n > 0 && literal) || (n < 0 && length < BLOCK) || target + length > size || offset + length > source.length)
      throw Error('Invalid archive range');
    out.set(source.subarray(offset, offset + length), target);
    literal = n > 0;
    target += length;
    at += n < 0 ? 4 : length;
  }
  if (target !== size) throw Error('Incomplete archive');
  return out;
}
