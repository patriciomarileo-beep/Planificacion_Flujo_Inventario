import { deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { PlanningEditorReply } from './planning-scenario-editor-engine';

type Atom = string | number | boolean | null | undefined;
type Value = { value:Atom } | { source:number } | { node:number } | { sourceString:number } | { string:number };
type Node = { array:Value[] } | { record:Array<[string,Value]> };
export interface PlanningEditorWire { version:1; sourceKey:string; root:Value; nodes:Node[]; strings:string[] }
const tables=new WeakMap<object,{ids:WeakMap<object,number>;objects:object[];strings:string[];stringIds:Map<string,number>}>();
/** One traversal of the registered immutable original, never a serialized fingerprint per edit. */
function sourceTable(original:FrozenPlanningScenario){
  let table=tables.get(original);
  if(table)return table;
  if(!(original.tbx||original.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid')||!deeplyImmutableFinancialData(original))throw Error('Original financiero inmutable requerido.');
  table={ids:new WeakMap(),objects:[],strings:[],stringIds:new Map()};
  const visit=(value:unknown)=>{
    if(typeof value==='string'&&value.length>64&&!table!.stringIds.has(value)){table!.stringIds.set(value,table!.strings.length);table!.strings.push(value);}
    if(value===null||typeof value!=='object'||table!.ids.has(value))return;
    table!.ids.set(value,table!.objects.length);table!.objects.push(value);
    for(const key of Object.keys(value).sort())visit((value as Record<string,unknown>)[key]);
  };
  visit(original);tables.set(original,table);return table;
}
/** Same Worker reply, with aliases and immutable original references preserved across realms. */
export function packPlanningEditorReply(reply:PlanningEditorReply,original:FrozenPlanningScenario):PlanningEditorWire{
  const source=sourceTable(original),nodes:Node[]=[],seen=new WeakMap<object,number>(),strings:string[]=[],stringIds=new Map<string,number>();
  const encode=(value:unknown):Value=>{
    if(typeof value==='string'&&value.length>64){
      const staticId=source.stringIds.get(value);if(staticId!==undefined)return {sourceString:staticId};
      let id=stringIds.get(value);if(id===undefined){id=strings.length;stringIds.set(value,id);strings.push(value);}
      return {string:id};
    }
    if(value===null||typeof value!=='object'){
      if(!['undefined','string','number','boolean'].includes(typeof value)&&value!==null)throw Error('Respuesta financiera no serializable.');
      return {value:value as Atom};
    }
    const held=source.ids.get(value);if(held!==undefined)return {source:held};
    const old=seen.get(value);if(old!==undefined)return {node:old};
    if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Contrato financiero incompatible.');
    const id=nodes.length;seen.set(value,id);nodes.push({array:[]});
    nodes[id]=Array.isArray(value)?{array:value.map(encode)}:{record:Object.entries(value).map(([key,item])=>[key,encode(item)])};
    return {node:id};
  };
  return {version:1,sourceKey:original.identity.key,root:encode(reply),nodes,strings};
}
/** Decode only after request/source/version guards. Static data belongs to this exact original. */
export function unpackPlanningEditorReply(wire:PlanningEditorWire,original:FrozenPlanningScenario):PlanningEditorReply{
  if(wire.version!==1||wire.sourceKey!==original.identity.key)throw Error('Respuesta de otro original financiero.');
  const source=sourceTable(original),objects=wire.nodes.map(node=>'array'in node?[]:{});
  const decode=(value:Value):unknown=>{
    if('value'in value)return value.value;
    if('sourceString'in value){const text=source.strings[value.sourceString];if(!Number.isSafeInteger(value.sourceString)||typeof text!=='string')throw Error('Procedencia original incompatible.');return text;}
    if('string'in value){const text=wire.strings[value.string];if(!Number.isSafeInteger(value.string)||typeof text!=='string')throw Error('Procedencia candidata incompatible.');return text;}
    if('source'in value){if(!Number.isSafeInteger(value.source)||!source.objects[value.source])throw Error('Referencia original incompatible.');return source.objects[value.source];}
    if(!Number.isSafeInteger(value.node)||!objects[value.node])throw Error('Referencia candidata incompatible.');
    return objects[value.node];
  };
  wire.nodes.forEach((node,i)=>{
    if('array'in node)for(const value of node.array)(objects[i] as unknown[]).push(decode(value));
    else for(const [key,value] of node.record)Object.defineProperty(objects[i],key,{value:decode(value),enumerable:true,writable:true,configurable:true});
  });
  for(const value of objects)Object.freeze(value);
  return decode(wire.root) as PlanningEditorReply;
}
