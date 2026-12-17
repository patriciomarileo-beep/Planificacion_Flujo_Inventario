import test from'node:test';import assert from'node:assert/strict';import{existsSync,readFileSync}from'node:fs';import{registerHooks}from'node:module';
const root=new URL('../../../../../',import.meta.url);
registerHooks({resolve(s,c,n){if(s.startsWith('@/')){const u=new URL(s.slice(2)+'.ts',root);if(existsSync(u))return{url:u.href,shortCircuit:true};}try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {GET,POST,runtime}=await import('./route.ts');
for(const method of ['GET','POST'])test(method+' stays closed before credentials, query clients or payload parsing',async()=>{
 const r=await ({GET,POST}[method])(new Request('http://localhost/api/flujo-inventario-gtc/hybrid-plan?year=2026&brand=CATERPILLAR&className=CALZADO',
 {method,...(method==='POST'?{body:'not JSON'}:{})}));assert.equal(r.status,423);assert.equal((await r.json()).code,'real-hybrid-storage-disabled');assert.equal(r.headers.get('cache-control'),'private, no-store');
});
test('environment flags cannot enable the public executor',async()=>{
 process.env.HYBRID_REAL_WRITES_ENABLED='true';process.env.HYBRID_REAL_READS_ENABLED='true';
 try{assert.equal((await POST(new Request('http://localhost/api/x',{method:'POST'}))).status,423);}finally{delete process.env.HYBRID_REAL_WRITES_ENABLED;delete process.env.HYBRID_REAL_READS_ENABLED;}
});
test('specific route uses Node and never imports a real client or another model endpoint',()=>{
 assert.equal(runtime,'nodejs');const code=readFileSync(new URL('./route.ts',import.meta.url),'utf8');assert(!/inventoryBigQuery|annual-plan-version|createQueryJob/.test(code));assert(code.includes('createHybridPlanEndpoints()'));
});
