import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
const root = new URL('../../../../', import.meta.url);
registerHooks({ resolve(s,c,next) {
  if (s.startsWith('@/')) return {url:new URL(s.slice(2)+'.ts',root).href,shortCircuit:true};
  try { return next(s,c); } catch(error) {
    if (s.startsWith('.') && c.parentURL) { const u=new URL(s+'.ts',c.parentURL); if(existsSync(u))return {url:u.href,shortCircuit:true}; }
    throw error;
  }
} });
const {hybridStorageColumns,hybridLocalStorageRowJson}=await import('./hybrid-plan-storage-identity.ts');
const {HYBRID_SAVE_TRANSACTION_SQL}=await import('./hybrid-plan-save-transaction.ts');
const general=['ANIO','MES','MARCA','CLASE','STOCK_INICIAL','VENTA_NETA','MARGEN_PCT','INGRESOS_PREVISTOS','AJUSTES_PREVISTOS','SALIDAS_COSTO','STOCK_FINAL','VENTA_REFERENCIA_ANTERIOR','VARIACION_PCT','DIAS_INVENTARIO','DIAS_COBERTURA','GMROI','ROYALTY','DETALLE_JSON','ID_GUARDADO','ACTUALIZADO_EN','ACTUALIZADO_POR'];
for(const level of ['general','gender','type']) test('shared royalty does not duplicate or reorder hybrid '+level+' columns',()=>{
 const expected=[...general,...(level!=='general'?['GENERO']:[]),...(level==='type'?['TIPO']:[])];
 assert.deepEqual(hybridStorageColumns(level),expected);
 assert.equal(hybridStorageColumns(level).filter(c=>c==='ROYALTY').length,1);
 const row=Object.fromEntries(expected.map(c=>[c,c==='ROYALTY'?null:c==='MES'?1:c]));
 assert.equal(hybridLocalStorageRowJson(row,level),JSON.stringify(row));
});
test('coordinated transaction has one royalty column per insert after Patricio integration',()=>{
 const insertColumns=[...HYBRID_SAVE_TRANSACTION_SQL.matchAll(/WHEN NOT MATCHED BY TARGET THEN INSERT \(([^)]+)\)/g)];
 assert.equal(insertColumns.length,3);
 for(const match of insertColumns){const columns=match[1].split(',').map(c=>c.trim());assert.equal(columns.filter(c=>c==='ROYALTY').length,1);assert.equal(new Set(columns).size,columns.length);}
});
