import assert from'node:assert/strict';
import {createHash}from'node:crypto';
import * as prior from'./planning-scenario-financial.fixtures.mjs';
export {prior};export const {x,f,policies,request,apply,draft,session,views,publication,freezeScenario}=prior;
export const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
export const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const same=(a,b)=>assert.equal(hash(a),hash(b));
export const near=prior.x.near;
export const captured=()=>prior.x.capturedIndicators();
export function point(s,scope=prior.f.type('BOTIN'),month=12){
 const m=s.commerce.months.find(m=>m.month===month);
 return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):
 m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
}
export const cost=(scope=prior.f.type('BOTIN'),value='40',month=12,costPolicy='sales-weighted-cost-change')=>({kind:'set-cost',scope,value,month,costPolicy});
export function brick(s,scope=prior.f.type('BOTIN')){
 return s.businessDistribution.scopes.find(p=>p.id===(scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null])))
 .lines.find(l=>l.label==='BRICK & LIFE');
}
export const businessCost=(s,scope=prior.f.type('BOTIN'),value='20',month=12)=>({kind:'set-business-cost',scope,value,month,
 businessId:brick(s,scope).id,...(scope.kind==='type'?{}:{costPolicy:'sales-weighted-cost-change'})});
export const sales=(scope=prior.f.type('BOTIN'),value='100',month=12)=>prior.f.action(scope,value,month,'effective-shares');
export const margin=(scope=prior.f.type('BOTIN'),value='60',month=12)=>({kind:'set-margin',scope,value,month,marginPolicy:'sales-weighted-cost-change'});
export function run(s,action,id='op-'+s.version){
 const result=applyPlanningScenario(s,{id,scenarioKey:s.identity.key,expectedVersion:s.version,action});
 assert.equal(result.ok,true,result.ok?'':result.code+': '+result.reason);return result.scenario;
}
export function reject(s,action,code){
 const result=applyPlanningScenario(s,{id:'rejected',scenarioKey:s.identity.key,expectedVersion:s.version,action});
 assert.equal(result.ok,false);assert.equal(result.scenario,s);if(code)assert.equal(result.code,code,result.reason);return result;
}
export function protect(s,scope,field='cost',month=12,businessId){
 return run(s,{kind:'protect-commercial',scope,month,field,value:true,...(businessId?{businessId}:{})},'lock-'+s.version);
}
export function protectSlip(s,month=12){return protect(s,prior.f.type('SLIP ON'),'cost',month);}
export const cell=(s,scope=prior.f.type('BOTIN'),month=12)=>brick(s,scope).months.find(p=>p.month===month).value;
