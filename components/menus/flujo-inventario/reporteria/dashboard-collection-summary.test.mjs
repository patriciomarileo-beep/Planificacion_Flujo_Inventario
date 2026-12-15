import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCollectionPurchaseSummary,collectionPurchaseMonths,defaultPurchaseCollection,isCollectionForYear} from './dashboard-collection-summary-model.ts';
const entry=(className,values)=>({className,months:Array.from({length:12},(_,i)=>({month:i+1,value:i<6?0:values[i-6]}))});
const data={collection:'VERANO 2027',classes:[entry('ACCESORIOS',[305,363,223,23,22,62.870778]),entry('CALZADO',[60,362,495,185,0,0]),entry('VESTUARIO',[354.375322,578,326.5,16.237051,59.008622,92.265561])]};
test('purchase summary reproduces the Rockford example with fixed zero advance/approval and full precision totals',()=>{
 const before=structuredClone(data),months=collectionPurchaseMonths(data.collection),s=buildCollectionPurchaseSummary(data,months);
 assert.deepEqual(months,[7,8,9,10,11,12]);assert.deepEqual(s.rows.map(r=>r.label),['CALZADO','VESTUARIO','ACCESORIOS']);
 assert.equal(s.rows[0].total,1102);assert.ok(Math.abs(s.rows[1].total-1426.386556)<1e-9);assert.ok(Math.abs(s.rows[2].total-998.870778)<1e-9);
 assert.equal(Math.round(s.total.total),3527);assert.ok(Math.abs(s.total.values[0]-719.375322)<1e-9);
 for(const row of[...s.rows,s.total]){assert.equal(row.advance,0);assert.equal(row.approved,0);assert.equal(row.toOrder,row.total);}
 assert.deepEqual(data,before);
});
test('collection and calendar year stay distinct and each period only sums its visible months',()=>{
 assert.deepEqual(collectionPurchaseMonths('INVIERNO 2027'),[1,2,3,4,5,6]);assert.equal(collectionPurchaseMonths('VERANO 2027',true).length,12);
 assert.equal(collectionPurchaseMonths('COLEGIO 2027').length,12);
 assert.equal(defaultPurchaseCollection([{collection:'INVIERNO 2026',classes:[]},data],2027),'VERANO 2027');
 const d=structuredClone(data);d.classes[0].months[0].value=50;
 assert.equal(buildCollectionPurchaseSummary(d,collectionPurchaseMonths(d.collection,true)).total.total-buildCollectionPurchaseSummary(d,collectionPurchaseMonths(d.collection)).total.total,50);
});
test('invalid or duplicate monthly purchases block totals without erasing the other classes; signed and zero purchases remain valid',()=>{
 const d=structuredClone(data);d.classes[0].months[6].value=null;
 let s=buildCollectionPurchaseSummary(d,collectionPurchaseMonths(d.collection));assert.equal(s.total.total,null);assert.equal(s.rows[0].total,1102);assert.equal(s.total.values[0],null);
 d.classes[0].months[6].value=-50;s=buildCollectionPurchaseSummary(d,collectionPurchaseMonths(d.collection));assert.equal(s.rows[2].values[0],-50);
 d.classes[0].months.push({...d.classes[0].months[6]});assert.equal(buildCollectionPurchaseSummary(d,[7]).rows[2].total,null);
});
test('only collection labels ending in the exact selected year are eligible',()=>{
 for(const name of ['VERANO2027','INVIERNO 2027','COLEGIO 2027',' verano 2027 '])assert.equal(isCollectionForYear(name,2027),true,name);
 for(const name of ['VERANO 2026','INVIERNO 2028','VERANO 12027','VERANO 20270','SIN AÑO'])assert.equal(isCollectionForYear(name,2027),false,name);
 assert.equal(defaultPurchaseCollection([{collection:'INVIERNO 2026',classes:[]}],2027),'');
 assert.equal(defaultPurchaseCollection([{collection:'INVIERNO 2026',classes:[]},{collection:'INVIERNO 2027',classes:[]}],2027),'INVIERNO 2027');
});
