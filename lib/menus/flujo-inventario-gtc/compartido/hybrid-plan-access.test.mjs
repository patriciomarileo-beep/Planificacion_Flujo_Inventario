import test from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';import{existsSync}from'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {createHybridPlanAuthorizer}=await import('./hybrid-plan-access.ts');const{accessScope}=await import('../../../compartido/company-policy.ts');
const user={email:'local@forus.cl',personId:'person',role:'ANALISTA COMERCIAL',allowedBrands:['KEDS']};
test('corporate authorization supplies exactly the same scope as existing Hybrid sources',async()=>{
 const request=new Request('http://localhost/api/x',{headers:{'x-permission-scope':'forged','x-role':'ADMINISTRADOR'}});let received;
 const read=createHybridPlanAuthorizer(async req=>{received=req;return{user,status:200};});const value=await read(request);
 assert.equal(received,request);assert.equal(value.user,user);assert.equal(value.permissionScope,createHash('sha256').update(accessScope(user)).digest('hex'));
 assert.equal(value.user.role,'ANALISTA COMERCIAL');assert.deepEqual(value.user.allowedBrands,['KEDS']);
});
for(const status of [401,403,503])test('corporate status '+status+' is preserved without creating an archived grant',async()=>{
 const read=createHybridPlanAuthorizer(async()=>({user:null,status}));assert.deepEqual(await read(new Request('http://localhost/')),{user:null,status,permissionScope:''});
});
test('role and brand changes produce a different opaque scope',async()=>{
 const result=[];for(const member of [user,{...user,role:'EJECUTIVO COMERCIAL'},{...user,allowedBrands:['CATERPILLAR']}])result.push((await createHybridPlanAuthorizer(async()=>({user:member,status:200}))(new Request('http://localhost/'))).permissionScope);
 assert.equal(new Set(result).size,3);
});
