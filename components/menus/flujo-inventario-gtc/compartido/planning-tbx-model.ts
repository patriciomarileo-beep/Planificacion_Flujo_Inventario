import { planningModelIdentity } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
export type TbxRead = 'stock'|'receipts'|'commercial';
export interface TbxContext { brand:string;className:string;year:number }
export type TbxRawRow = Record<string,string|number|null>;
export interface TbxTableData { table:string;revision:string;rows:TbxRawRow[] }
export interface TbxReadStats { id:TbxRead;jobId:string|null;estimatedBytes:number;processedBytes:number;billedBytes:number;cacheHit:boolean }
export interface PlanningTbxBundle {
  schemaVersion:1;model:'tbx';identity:PlanningModelIdentity;context:TbxContext;sourceKey:string;
  checkedAt:string;expiresAt:string;fetchedAt:string;tables:Record<TbxRead,TbxTableData>;
  unitPolicy:'unconfirmed-original-units';stockPolicy:'unconfirmed-snapshot-no-sum';
  capabilities:{read:true;edit:false;project:false;applyFinancial:false};stats:TbxReadStats[];
}
export const TBX_TABLES:Readonly<Record<TbxRead,string>>=Object.freeze({
  stock:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX',
  receipts:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_RECEPCION_TBX',
  commercial:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_VENTA_COSTO_TBX',
});
export const TBX_MAXIMUM_BYTES=Object.freeze({stock:389021696,receipts:10485760,commercial:442499072});
export const TBX_TOTAL_ESTIMATED_LIMIT=1500000000;
export function tbxLocalEnabled(mode:string|undefined,local:string|undefined,test:string|undefined):boolean {
  return local==='lectura'&&(mode==='development'||test==='true');
}
export function parseTbxContext(params:URLSearchParams):TbxContext|null {
  const brand=params.get('marca')?.trim().toUpperCase()??'',className=params.get('clase')?.trim().toUpperCase()??'',year=Number(params.get('anio'));
  if(!brand||!className||[brand,className].some(v=>v.length>120||v.startsWith('__')||/[\u0000-\u001f]/.test(v))||![2024,2025,2026].includes(year))return null;
  return {brand,className,year};
}
export function validateTbxBundle(value:unknown,context:TbxContext,identity:PlanningModelIdentity,now=Date.now()):PlanningTbxBundle {
  if(!value||typeof value!=='object')throw Error('Paquete TBX inválido.');
  const b=value as PlanningTbxBundle;
  if(b.schemaVersion!==1||b.model!=='tbx'||(['brand','className','year']as const).some(k=>b.context?.[k]!==context[k])
    ||b.identity?.model!=='tbx'||b.identity.permissionScope!==planningModelIdentity(identity).permissionScope
    ||typeof b.sourceKey!=='string'||!b.sourceKey||b.unitPolicy!=='unconfirmed-original-units'||b.stockPolicy!=='unconfirmed-snapshot-no-sum'
    ||b.capabilities?.read!==true||b.capabilities?.edit!==false||b.capabilities.project!==false||b.capabilities.applyFinancial!==false
    ||!Number.isFinite(Date.parse(b.checkedAt))||Date.parse(b.checkedAt)>now+60000||Date.parse(b.checkedAt)>=Date.parse(b.expiresAt)||Date.parse(b.expiresAt)<=now)
    throw Error('Contexto, permisos, revisión o vigencia TBX incompatibles.');
  for(const id of ['stock','receipts','commercial'] as const){const t=b.tables?.[id];
    if(t?.table!==TBX_TABLES[id]||typeof t.revision!=='string'||!t.revision||!Array.isArray(t.rows))throw Error('Fuente TBX incompleta o incompatible.');
    for(const row of t.rows){const year=Number(row.ANO),month=Number(row.MES);
      const required=id==='stock'?['STOCK_COST','STOCK_UNIT']:id==='receipts'?['receipts_original_unit','units_original','source_rows','known_cost_rows','known_unit_rows']:['sales_original_unit','cost_original_unit','units_original','source_rows','known_sales_rows','known_cost_rows','known_unit_rows'];
      if([...required,'ANO','MES','GENERO_ID','GENERO_NAME','TIPO_NAME','COLECCION_NAME'].some(k=>!(k in row)))throw Error('Contrato de columnas TBX incompleto.');
      if(id!=='stock'&&(!Number.isSafeInteger(Number(row.source_rows))||Number(row.source_rows)<1||['known_cost_rows','known_unit_rows',...(id==='commercial'?['known_sales_rows']:[])].some(k=>!Number.isSafeInteger(Number(row[k]))||Number(row[k])<0||Number(row[k])>Number(row.source_rows))))throw Error('Conteos de calidad TBX incompatibles.');
      if(!Number.isInteger(month)||month<1||month>12||!(year===context.year||id==='stock'&&year===context.year-1&&month===12)
        ||Object.values(row).some(v=>v!==null&&typeof v!=='string'&&typeof v!=='number'||typeof v==='number'&&!Number.isFinite(v)))throw Error('Registro TBX fuera del contexto o inválido.');
    }
  }
  return b;
}
