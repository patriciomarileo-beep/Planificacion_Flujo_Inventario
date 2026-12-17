/** Lossless metadata storage. References never replace financial identities or permission proofs. */
export interface FinancialTextPool { pieces: string[]; texts: number[][] }
export const MAX_FINANCIAL_TEXT_BYTES = 192 * 1024 * 1024;
const invalid = (): never => { throw Error('Referencias de texto financiero incompatibles.'); };
export const textReference = (id: number, quoted = false) => -2 * id - (quoted ? 2 : 1);
const referencedText = (part: number) => Math.floor((-part - 1) / 2);
const quotedReference = (part: number) => (-part - 1) % 2 === 1;

function fragments(text: string): string[] {
  const result: string[] = []; let start = 0, rolling = 0;
  for (let i = 0; i < text.length; i++) {
    rolling = ((rolling << 5) - rolling + text.charCodeAt(i)) | 0;
    const size = i + 1 - start;
    if (size >= 128 && ((rolling & 511) === 0 || size >= 1024)) { result.push(text.slice(start, i + 1)); start = i + 1; }
  }
  if (start < text.length || !result.length) result.push(text.slice(start));
  return result;
}

export function financialTextWriter(seed?: FinancialTextPool) {
  const pool: FinancialTextPool = seed ? {pieces: [...seed.pieces], texts: [...seed.texts]} : {pieces: [], texts: []};
  const pieces = new Map(pool.pieces.map((part, id) => [part, id])), texts = new Map<string, number>();
  const programs = new Map(pool.texts.map((parts, id) => [JSON.stringify(parts), id]));
  const imported = new WeakMap<object, Map<number, number>>();
  const save = (parts: number[]): number => {
    const key = JSON.stringify(parts), held = programs.get(key); if (held !== undefined) return held;
    const id = pool.texts.length; pool.texts.push(parts); programs.set(key, id); return id;
  };
  const literal = (value: string, parts: number[]) => { for (const part of fragments(value)) {
    let id = pieces.get(part); if (id === undefined) {
      // A V8 substring can retain its entire multi-MiB parent after the document
      // map is released. Own only this <=1024-code-unit fragment, once per pool.
      const owned=part.split('').join('');
      id = pool.pieces.length; pieces.set(owned, id); pool.pieces.push(owned);
    }
    parts.push(id);
  } };
  const intern = (text: string): number => {
    if (text.length > MAX_FINANCIAL_TEXT_BYTES) invalid();
    const held = texts.get(text); if (held !== undefined) return held;
    const parts: number[] = []; let from = 0, at = text.indexOf('"');
    while (at >= 0) {
      let end = at + 1;
      while (end < text.length) { if (text[end] === '\\') { end += 2; continue; } if (text[end] === '"') break; end++; }
      if (end >= text.length) break;
      const token = text.slice(at, end + 1);
      if (token.length >= 256) { try {
        const child: unknown = JSON.parse(token);
        if (typeof child === 'string' && child.length < token.length && JSON.stringify(child) === token) {
          if (at > from) literal(text.slice(from, at), parts);
          parts.push(textReference(intern(child), true)); from = end + 1;
        }
      } catch { /* Non-JSON quoted prose remains literal, byte for byte. */ } }
      at = text.indexOf('"', end + 1);
    }
    if (from < text.length || !parts.length) literal(text.slice(from), parts);
    const id = save(parts); texts.set(text, id); return id;
  };
  const copy = (source: FinancialTextPool, index: number): number => {
    let ids = imported.get(source); if (!ids) { ids = new Map(); imported.set(source, ids); }
    const held = ids.get(index); if (held !== undefined) return held;
    const parts = source.texts[index].map(part => {
      if (part < 0) return textReference(copy(source, referencedText(part)), quotedReference(part));
      const value = source.pieces[part]; let id = pieces.get(value);
      if (id === undefined) { id = pool.pieces.length; pieces.set(value, id); pool.pieces.push(value); }
      return id;
    });
    const id = save(parts); ids.set(index, id); return id;
  };
  return {pool, intern, copy, compose(values: Array<string | {text: number}>): number {
    return save(values.map(value => typeof value === 'string' ? textReference(intern(value)) : textReference(value.text)));
  }};
}

interface TextMeasure { bytes:number; quotes:number; slashes:number; shortControls:number; controls:number; lone:number; empty:boolean; firstLow:boolean; lastHigh:boolean }
const blankMeasure=():TextMeasure=>({bytes:0,quotes:0,slashes:0,shortControls:0,controls:0,lone:0,empty:true,firstLow:false,lastHigh:false});
function literalMeasure(text:string):TextMeasure {
  const m=blankMeasure();m.empty=!text.length;m.firstLow=text.charCodeAt(0)>=0xdc00&&text.charCodeAt(0)<=0xdfff;
  m.lastHigh=text.charCodeAt(text.length-1)>=0xd800&&text.charCodeAt(text.length-1)<=0xdbff;
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i);m.quotes+=c===34?1:0;m.slashes+=c===92?1:0;
    if([8,9,10,12,13].includes(c))m.shortControls++;else if(c<32)m.controls++;
    if(c<128)m.bytes++;else if(c<2048)m.bytes+=2;
    else if(c>=0xd800&&c<=0xdbff&&text.charCodeAt(i+1)>=0xdc00&&text.charCodeAt(i+1)<=0xdfff){m.bytes+=4;i++;}
    else {m.bytes+=3;if(c>=0xd800&&c<=0xdfff)m.lone++;}
  }
  return m;
}
function quotedMeasure(m:TextMeasure):TextMeasure {
  return {bytes:2+m.bytes+m.quotes+m.slashes+m.shortControls+5*m.controls+3*m.lone,
    quotes:m.quotes+2,slashes:2*m.slashes+m.quotes+m.shortControls+m.controls+m.lone,
    shortControls:0,controls:0,lone:0,empty:false,firstLow:false,lastHigh:false};
}
function appendMeasure(target:TextMeasure,value:TextMeasure){
  if(value.empty)return;
  const paired=!target.empty&&target.lastHigh&&value.firstLow;
  if(target.empty)target.firstLow=value.firstLow;
  target.bytes+=value.bytes-(paired?2:0);target.lone+=value.lone-(paired?2:0);
  for(const key of ['quotes','slashes','shortControls','controls'] as const)target[key]+=value[key];
  target.empty=false;target.lastHigh=value.lastHigh;
}
/** Validate the DAG and its exact UTF-8 expansion before allocating expanded strings. */
export function financialTextReader(raw: unknown, cacheBytes = 16 * 1024 * 1024) {
  if (!Number.isSafeInteger(cacheBytes) || cacheBytes < 0 || cacheBytes > 16 * 1024 * 1024) invalid();
  const pool = raw as FinancialTextPool;
  if (!pool || Object.getPrototypeOf(pool) !== Object.prototype || Object.keys(pool).sort().join() !== 'pieces,texts'
    || !Array.isArray(pool.pieces) || !Array.isArray(pool.texts) || pool.pieces.length > 3_000_000 || pool.texts.length > 350_000) invalid();
  let entries = 0, total = 0;
  const pieces:TextMeasure[]=[];for(const piece of pool.pieces){if(typeof piece!=='string')invalid();const m=literalMeasure(piece);total+=m.bytes;if(total>MAX_FINANCIAL_TEXT_BYTES)invalid();pieces.push(m);}
  for (const parts of pool.texts) {
    if (!Array.isArray(parts) || (entries += parts.length) > 3_000_000) invalid();
    for (const part of parts) if (!Number.isSafeInteger(part)
      || (part >= 0 ? part >= pool.pieces.length : referencedText(part) >= pool.texts.length)) invalid();
  }
  const marks = new Uint8Array(pool.texts.length), heights = new Uint16Array(pool.texts.length), measures:TextMeasure[]=[];
  const validate = (id: number, depth = 0): TextMeasure => {
    if (depth > 300 || marks[id] === 1) invalid(); if (marks[id] === 2) return measures[id];
    marks[id] = 1; let height = 1;const m=blankMeasure();
    for (const part of pool.texts[id]) {
      let next:TextMeasure;
      if(part>=0)next=pieces[part];
      else {const child=referencedText(part);next=validate(child,depth+1);height=Math.max(height,heights[child]+1);if(quotedReference(part))next=quotedMeasure(next);}
      appendMeasure(m,next);if(m.bytes>MAX_FINANCIAL_TEXT_BYTES)invalid();
    }
    if (height > 300) invalid(); heights[id] = height; marks[id] = 2;measures[id]=m;return m;
  };
  pool.texts.forEach((_, id) => validate(id));
  const expanded = new Map<number, string>(); let allocated = 0;
  const read = (id: number): string => {
    if (!Number.isSafeInteger(id) || id < 0 || id >= pool.texts.length) invalid();
    const held = expanded.get(id); if (held !== undefined) { expanded.delete(id); expanded.set(id,held); return held; }
    const values:string[]=[];
    for(const part of pool.texts[id]){
      let value=part>=0?pool.pieces[part]:read(referencedText(part));
      if(part<0&&quotedReference(part))value=JSON.stringify(value);
      values.push(value);
    }
    const text = values.join('');
    if (measures[id].bytes <= cacheBytes) {
      while (allocated + measures[id].bytes > cacheBytes && expanded.size) { const oldest=expanded.keys().next().value!;expanded.delete(oldest);allocated-=measures[oldest].bytes; }
      allocated += measures[id].bytes; expanded.set(id,text);
    }
    return text;
  };
  function* characters(id:number):Generator<string>{
    if(!Number.isSafeInteger(id)||id<0||id>=measures.length)invalid();
    for(const part of pool.texts[id]){
      if(part>=0){const text=pool.pieces[part];for(let i=0;i<text.length;i++)yield text[i];continue;}
      const iterator=characters(referencedText(part));
      if(!quotedReference(part)){yield* iterator;continue;}
      yield '"';let next=iterator.next();
      while(!next.done){
        const char=next.value,code=char.charCodeAt(0);let escaped:string|undefined;
        if(code===34)escaped='\\"';else if(code===92)escaped='\\\\';
        else if(code<32)escaped=({8:'\\b',9:'\\t',10:'\\n',12:'\\f',13:'\\r'} as Record<number,string>)[code]??'\\u'+code.toString(16).padStart(4,'0');
        else if(code>=0xd800&&code<=0xdbff){
          const following=iterator.next(),low=following.done?NaN:following.value.charCodeAt(0);
          if(low>=0xdc00&&low<=0xdfff){yield char;yield following.value!;next=iterator.next();continue;}
          escaped='\\u'+code.toString(16).padStart(4,'0');for(const unit of escaped)yield unit;next=following;continue;
        }else if(code>=0xdc00&&code<=0xdfff)escaped='\\u'+code.toString(16).padStart(4,'0');
        if(escaped!==undefined){for(const unit of escaped)yield unit;}else yield char;
        next=iterator.next();
      }
      yield '"';
    }
  }
  return Object.assign(read,{characters,byteLength(id:number){if(!Number.isSafeInteger(id)||id<0||id>=measures.length)invalid();return measures[id].bytes;}});
}
