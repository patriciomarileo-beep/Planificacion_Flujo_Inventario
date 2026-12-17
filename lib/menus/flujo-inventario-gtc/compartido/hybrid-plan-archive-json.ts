import { unpackHybridFinancialTexts } from '../../../../components/menus/flujo-inventario-gtc/compartido/financial-text-archive';
/** Bounded v1 JSON graph reader. Build financial objects directly, without retaining a second graph of JSON tuples. */
export const FINANCIAL_GRAPH_LIMITS=Object.freeze({nodes:350000,depth:300,entries:3000000});
const bad=():never=>{throw Error('Archivo financiero inválido: estructura JSON, referencias o límites incompatibles.');};
type Data=Record<string,unknown>|unknown[];
export function decodeFinancialArchiveJson(input:Uint8Array):unknown {
  const b=input,N=FINANCIAL_GRAPH_LIMITS;
  const native=typeof Buffer==='undefined'?null:Buffer.from(input.buffer,input.byteOffset,input.byteLength);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const textBytes=(start:number,end:number,ascii=false)=>native?native.toString(ascii?'ascii':'utf8',start,end):decoder.decode(b.subarray(start,end));
  let at=0,entries=0,slots=0,root:unknown;
  const nodes:Data[]=[],strings:string[]=[],owners:number[]=[],keys:string[]=[],indices:number[]=[],tags:number[]=[];
  const small=new Map<string,string>();
  function ws(){while(at<b.length&&(b[at]===32||b[at]===9||b[at]===10||b[at]===13))at++;}
  function take(c:number){ws();if(b[at++]!==c)bad();}
  function text():string {
    take(34);const start=at;let end=start,escaped=false;
    for(;;){
      end=b.indexOf(34,end);if(end<0)bad();
      let slash=end-1,count=0;while(slash>=start&&b[slash--]===92)count++;
      if(count%2===0)break;escaped=true;end++;
    }
    at=end+1;
    let s='';
    if(escaped||b.subarray(start,end).includes(92)){
      try{s=JSON.parse(textBytes(start-1,end+1)) as string;}catch{bad();}
    }else{s=textBytes(start,end);if(/[\u0000-\u001f]/.test(s))bad();}
    if(s.length<128&&small.size<8192){const held=small.get(s);if(held!==undefined)return held;small.set(s,s);}
    return s;
  }
  function number():number {
    ws();const start=at;
    while(at<b.length&&((b[at]>=48&&b[at]<=57)||b[at]===45||b[at]===43||b[at]===46||b[at]===101||b[at]===69))at++;
    const token=textBytes(start,at,true);
    if(!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(token))bad();
    const n=Number(token);if(!Number.isFinite(n))bad();return n;
  }
  function assign(owner:number,key:string,value:unknown){
    if(owner===-1){root=value;return;}
    const target=nodes[owner] as Record<string,unknown>;
    if(key==='__proto__')Object.defineProperty(target,key,{value,writable:true,configurable:true,enumerable:true});
    else target[key]=value;
  }
  function atom(owner:number,key:string){
    ws();const c=b[at];
    if(c===34){assign(owner,key,text());return;}
    if(c===91){
      at++;const tag=text();
      if(tag==='undefined'||tag==='negative-zero'){take(93);assign(owner,key,tag==='undefined'?undefined:-0);return;}
      if(tag!=='ref'&&tag!=='string')bad();
      take(44);const n=number();if(!Number.isSafeInteger(n)||n<0)bad();take(93);
      owners.push(owner);keys.push(key);indices.push(n);tags.push(tag==='ref'?0:1);assign(owner,key,undefined);return;
    }
    for(const [token,value]of [['null',null],['true',true],['false',false]] as const){
      if(c===token.charCodeAt(0)){if(textBytes(at,at+token.length,true)!==token)bad();at+=token.length;assign(owner,key,value);return;}
    }
    assign(owner,key,number());
  }
  function node(){
    if(nodes.length>=N.nodes)bad();
    const index=nodes.length;let kind:string|undefined,length:number|undefined,hasEntries=false;
    let target:Data={};nodes.push(target);const fields=new Set<string>();
    take(123);
    for(;;){
      const field=text();if(fields.has(field))bad();fields.add(field);take(58);
      if(field==='kind'){
        kind=text();if(!['object','null-object','array'].includes(kind))bad();
        if(!hasEntries){target=kind==='array'?[]:Object.create(kind==='null-object'?null:Object.prototype) as Data;nodes[index]=target;}
      }else if(field==='length'){length=number();if(!Number.isSafeInteger(length)||length<0||length>N.entries)bad();}
      else if(field==='entries'){
        hasEntries=true;take(91);ws();
        if(b[at]!==93)for(;;){
          take(91);const key=text();if(Object.hasOwn(target,key)||++entries>N.entries)bad();
          if(Array.isArray(target)&&(!/^(0|[1-9][0-9]*)$/.test(key)||Number(key)>=N.entries))bad();
          take(44);atom(index,key);take(93);ws();if(b[at]!==44)break;at++;
        }
        take(93);
      }else bad();
      ws();if(b[at]!==44)break;at++;
    }
    take(125);if(!kind||!hasEntries)bad();
    if(kind==='array'){
      if(length===undefined||(slots+=length)>N.entries)bad();
      const props=Object.keys(target);
      if(props.some(k=>!/^(0|[1-9][0-9]*)$/.test(k)||Number(k)>=length!))bad();
      if(!Array.isArray(target)){const converted:unknown[]=new Array(length);for(const k of props)converted[Number(k)]=(target as Record<string,unknown>)[k];target=converted;nodes[index]=target;}
      else target.length=length!;
    }else{
      if(length!==undefined)bad();
      if(kind==='null-object'&&Object.getPrototypeOf(target)!==null)Object.setPrototypeOf(target,null);
    }
  }
  take(123);const fields=new Set<string>();
  for(;;){
    const field=text();if(fields.has(field))bad();fields.add(field);take(58);
    if(field==='version'){if(number()!==1)bad();}
    else if(field==='root')atom(-1,'');
    else if(field==='nodes'){
      take(91);ws();if(b[at]!==93)for(;;){node();ws();if(b[at]!==44)break;at++;}take(93);
    }else if(field==='strings'){
      take(91);ws();if(b[at]!==93)for(;;){if(strings.length>=N.entries)bad();strings.push(text());ws();if(b[at]!==44)break;at++;}take(93);
    }else bad();
    ws();if(b[at]!==44)break;at++;
  }
  take(125);ws();if(at!==b.length||fields.size!==4)bad();
  for(let i=0;i<owners.length;i++){
    const values=tags[i]===0?nodes:strings;if(indices[i]>=values.length)bad();assign(owners[i],keys[i],values[indices[i]]);
  }
  // Same reachability, cycle and depth protections as the ordinary graph decoder.
  const marks=new WeakMap<object,number>();let reached=0;
  function check(v:unknown,depth:number){
    if(depth>N.depth)bad();if(!v||typeof v!=='object')return;
    const mark=marks.get(v);if(mark===1)bad();if(mark===2)return;
    marks.set(v,1);for(const key of Object.keys(v))check((v as Record<string,unknown>)[key],depth+1);
    marks.set(v,2);reached++;
  }
  check(root,0);if(reached!==nodes.length)bad();
  return unpackHybridFinancialTexts(root);
}


/** Only release owned decode buffers. Decoded financial values never reference byte slices. */
export function releaseFinancialArchiveBytes(bytes:Uint8Array):void {
 const storage=bytes.buffer as ArrayBuffer&{transfer?:(length:number)=>ArrayBuffer};
 if(bytes.byteOffset===0&&storage.byteLength===bytes.byteLength&&typeof storage.transfer==='function')try{storage.transfer(0);}catch{}
}
