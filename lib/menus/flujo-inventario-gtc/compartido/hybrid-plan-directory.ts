import { createHash } from 'node:crypto';
import { accessScope, canAccessBrand } from '../../../compartido/company-policy';
import { ANNUAL_PLAN_TABLE } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { createVersionedReader } from '../../flujo-inventario/compartido/inventory-source-cache';
import type { BigQuery } from '@google-cloud/bigquery';
import type { CompanyUser } from '../../../compartido/company-policy';

export interface SavedPlanDirectoryItem {
  brand:string; className:string; year:number; id:string|null; author:string|null; savedAt:string|null;
  sheets:number; genders:number; types:number; state:'general-only'|'candidate'|'incompatible'; reasons:string[];
}
export interface SavedPlanDirectory { source:'bigquery'; items:SavedPlanDirectoryItem[]; checkedAt:string }
const tables=[ANNUAL_PLAN_TABLE,ANNUAL_PLAN_TABLE+'_GENERO',ANNUAL_PLAN_TABLE+'_GENERO_TIPO'];
// No monetary columns or detail JSON. A missing whole branch cannot be certified here.
export const HYBRID_PLAN_DIRECTORY_SQL=`WITH raw AS (
${tables.map((table,i)=>`SELECT '${['general','gender','type'][i]}' AS level, MARCA, CLASE, ANIO, MES,
  ${i?'GENERO':'CAST(NULL AS STRING)'} AS GENERO, ${i===2?'TIPO':'CAST(NULL AS STRING)'} AS TIPO,
  ID_GUARDADO, ACTUALIZADO_POR, CAST(ACTUALIZADO_EN AS STRING) AS saved_at,
  TO_JSON_STRING(STRUCT(MARCA,CLASE,ANIO)) AS context_key
FROM \`${table}\`
WHERE (@allBrands OR UPPER(TRIM(MARCA)) IN UNNEST(@brands))`).join('\nUNION ALL\n')}
), sheets AS (
  SELECT context_key, level, GENERO, TIPO, COUNT(*) AS records,
    COUNT(DISTINCT IF(MES BETWEEN 1 AND 12,MES,NULL)) AS months,
    COUNTIF(MES IS NULL OR MES NOT BETWEEN 1 AND 12) AS invalid_months
  FROM raw GROUP BY context_key,level,GENERO,TIPO
), sheet_health AS (
  SELECT child.*, child.level='type' AND parent.level IS NULL AS orphan
  FROM sheets AS child LEFT JOIN sheets AS parent
    ON child.level='type' AND parent.level='gender' AND child.context_key=parent.context_key
      AND (parent.GENERO=child.GENERO OR (parent.GENERO IS NULL AND child.GENERO IS NULL))
), structure AS (
  SELECT context_key, COUNT(*) AS sheets, COUNTIF(level='general') AS generals,
    COUNTIF(level='gender') AS genders, COUNTIF(level='type') AS types,
    COUNTIF(records!=12 OR months!=12 OR invalid_months>0) AS invalid_sheets,
    COUNTIF(orphan) AS orphan_types
  FROM sheet_health GROUP BY context_key
), metadata AS (
  SELECT context_key, MARCA AS brand, CLASE AS className, ANIO AS year,
    IF(COUNT(DISTINCT ID_GUARDADO)=1,MIN(ID_GUARDADO),NULL) AS id,
    IF(COUNT(DISTINCT ACTUALIZADO_POR)=1,MIN(ACTUALIZADO_POR),NULL) AS author,
    IF(COUNT(DISTINCT saved_at)=1,MIN(saved_at),NULL) AS savedAt,
    COUNT(DISTINCT ID_GUARDADO) AS ids, COUNT(DISTINCT ACTUALIZADO_POR) AS authors,
    COUNT(DISTINCT saved_at) AS dates,
    COUNTIF(ID_GUARDADO IS NULL OR TRIM(ID_GUARDADO)='' OR ACTUALIZADO_POR IS NULL
      OR TRIM(ACTUALIZADO_POR)='' OR saved_at IS NULL) AS missing_metadata
  FROM raw GROUP BY context_key,MARCA,CLASE,ANIO
)
SELECT metadata.* EXCEPT(context_key), structure.* EXCEPT(context_key)
FROM metadata JOIN structure USING(context_key)
ORDER BY brand,className,year DESC`;

export function classifySavedPlan(row:Record<string,unknown>):SavedPlanDirectoryItem {
  const number=(key:string)=>Number(row[key]), reasons:string[]=[];
  const brand=typeof row.brand==='string'?row.brand:'',className=typeof row.className==='string'?row.className:'';
  const validKey=(v:string,max:number)=>!!v&&v===v.trim().toUpperCase()&&v.length<=max&&!/[\u0000-\u001f]/.test(v)&&!v.startsWith('__');
  if(!validKey(brand,120)||!validKey(className,80)||!Number.isInteger(number('year'))||number('year')<2000||number('year')>2100)reasons.push('Contexto inválido');
  const counters=['sheets','generals','genders','types','invalid_sheets','orphan_types','ids','authors','dates','missing_metadata'];
  if(counters.some(k=>!Number.isSafeInteger(number(k))||number(k)<0))reasons.push('Conteos inválidos');
  if(number('generals')!==1)reasons.push('Falta Marca/Clase');
  if(number('invalid_sheets')!==0)reasons.push('Meses ausentes, duplicados o inválidos');
  if(number('orphan_types')!==0)reasons.push('Tipos sin Género padre');
  const id=typeof row.id==='string'?row.id:null,author=typeof row.author==='string'?row.author:null,savedAt=typeof row.savedAt==='string'?row.savedAt:null;
  if(number('ids')!==1||number('authors')!==1||number('dates')!==1||number('missing_metadata')!==0||!id||!author||!savedAt||!Number.isFinite(Date.parse(savedAt)))reasons.push('Identificadores, autores o fechas incompatibles');
  const onlyGeneral=number('genders')===0&&number('types')===0;
  if(!onlyGeneral&&(number('genders')===0||number('types')===0))reasons.push('Niveles incompletos');
  if(!onlyGeneral&&(!id||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))reasons.push('Identificador no compatible');
  return {brand,className,year:number('year'),id,author,savedAt,sheets:number('sheets'),genders:number('genders'),types:number('types'),
    state:reasons.length?'incompatible':onlyGeneral?'general-only':'candidate',reasons};
}

type Access={user:CompanyUser|null;status:number};
export function createSavedPlanDirectory(options:{client:Pick<BigQuery,'query'|'dataset'>;authorize:(request:Request)=>Promise<Access>;
  enabled:()=>boolean;maximumBytesBilled:string;location?:string;now?:()=>number}) {
  const now=options.now??Date.now;
  // Reuse the existing bounded versioned reader. One metadata result, no financial graph.
  const reader=createVersionedReader(()=>({pending:null as Promise<SavedPlanDirectory>|null}));
  const revisions=async()=>Promise.all(tables.map(async table=>{
    const [projectId,dataset,name]=table.split('.');
    const [m]=await options.client.dataset(dataset,{projectId}).table(name).getMetadata();
    if(!m.lastModifiedTime)throw Error('metadata-unavailable');
    return [m.lastModifiedTime,m.etag,m.numRows,m.streamingBuffer??null];
  }));
  return async(request:Request):Promise<Response>=>{
    const headers={'Cache-Control':'private, no-store'};
    if(!options.enabled()||!(/^[1-9][0-9]{0,18}$/.test(options.maximumBytesBilled)))return Response.json({error:'El listado requiere autorización explícita y un límite individual de lectura.'},{status:423,headers});
    try {
      const access=await options.authorize(request);
      if(!access.user)return Response.json({error:'Se requiere una sesión corporativa vigente.'},{status:access.status===401?401:403,headers});
      const user=access.user,scope=accessScope(user);
      if(user.allowedBrands!==null&&(!Array.isArray(user.allowedBrands)||user.allowedBrands.some(b=>typeof b!=='string')))throw Error('invalid-permissions');
      if(user.allowedBrands?.length===0)return Response.json({source:'bigquery',items:[],checkedAt:new Date(now()).toISOString()},{headers});
      const before=JSON.stringify(await revisions()),key=createHash('sha256').update(JSON.stringify([scope,before])).digest('hex');
      const cached=reader(key);
      if(new URL(request.url).searchParams.get('refresh')==='1')cached.pending=null;
      if(!cached.pending)cached.pending=(async()=>{
        const [rows]=await options.client.query({query:HYBRID_PLAN_DIRECTORY_SQL,params:{allBrands:user.allowedBrands===null,brands:user.allowedBrands??[]},
          types:{allBrands:'BOOL',brands:['STRING']},location:options.location??'us-east4',maximumBytesBilled:options.maximumBytesBilled,useQueryCache:true});
        if(JSON.stringify(await revisions())!==before)throw Error('directory-revision-changed');
        const items=(rows as Record<string,unknown>[]).map(classifySavedPlan);
        if(items.some(item=>!canAccessBrand(user,item.brand)))throw Error('directory-scope');
        return {source:'bigquery' as const,items,checkedAt:new Date(now()).toISOString()};
      })().catch(error=>{cached.pending=null;throw error;});
      const result=await cached.pending, refreshed=await options.authorize(request);
      if(!refreshed.user||accessScope(refreshed.user)!==scope)return Response.json({error:'Los permisos cambiaron durante la lectura.'},{status:403,headers});
      return Response.json(result,{headers});
    } catch(error) {
      console.warn('[V2 Híbrido] Listado no disponible',{code:error instanceof Error&&['directory-revision-changed','metadata-unavailable','directory-scope'].includes(error.message)?error.message:'directory-read-failed'});
      return Response.json({error:'No se pudo verificar el listado de planificaciones. No se interpreta como ausencia de datos.'},{status:503,headers});
    }
  };
}
