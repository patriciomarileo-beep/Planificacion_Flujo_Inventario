import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {createHybridPlanRecovery,prepareHybridRecoveryQuery}=await import('./hybrid-plan-recovery.ts');
const id='90328723-e3a4-469d-9eea-17445aa3e418';
const user={email:'local@forus.cl',personId:'local-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:['CATERPILLAR']};
const req=()=>new Request('http://localhost/recover?year=2026&brand=CATERPILLAR&className=CALZADO&id='+id);
function setup(overrides={}){
 let calls=0;const base={mode:'local-simulation',policies:{},maximumBytesBilled:'1000000000',now:()=>Date.now(),
 authorize:async()=>({user,status:200,permissionScope:'local-scope'}),current:async()=>null,
 backend:{kind:'local-simulation',snapshot:async()=>{calls++;return(async function*(){})();}},...overrides};
 return{read:createHybridPlanRecovery(base),get calls(){return calls;}};
}
test('a foreign module error preserves its expected recovery status without instanceof',async()=>{
 const error={name:'HybridSaveError',status:413,code:'recovery-size',message:'bounded'};
 const local=setup({backend:{kind:'local-simulation',snapshot:async()=> (async function*(){throw error;})()}});
 await assert.rejects(local.read(req()),e=>e===error);
});
test('an unclassified backend error remains a read failure and cannot turn into an empty plan',async()=>{
 const local=setup({backend:{kind:'local-simulation',snapshot:async()=> (async function*(){throw {status:403,code:'external-permission',secret:'must not leak'};})()}});
 await assert.rejects(local.read(req()),e=>e.status===503&&!e.message.includes('must not leak'));
});
test('same-scope concurrent recovery shares one read; a failure releases the slot',async()=>{
 let release,calls=0;const gate=new Promise(r=>release=r);
 const local=setup({backend:{kind:'local-simulation',snapshot:async()=>{calls++;await gate;return(async function*(){})();}}});
 const first=local.read(req()),second=local.read(req());
 // Attach rejection handlers before releasing the shared read.
 const results=Promise.allSettled([first,second]);await new Promise(r=>setTimeout(r,5));assert.equal(calls,1);
 release();for(const r of await results){assert.equal(r.status,'rejected');assert.equal(r.reason.status,404);}
 await assert.rejects(local.read(req()),e=>e.status===404);assert.equal(calls,2);
});
test('another save or permission context cannot join an in-flight archive',async()=>{
 let release;const gate=new Promise(r=>release=r);
 const local=setup({backend:{kind:'local-simulation',snapshot:async()=>{await gate;return(async function*(){})();}}});
 const first=local.read(req()),done=Promise.allSettled([first]);await new Promise(r=>setTimeout(r,5));
 const other=new Request(req().url.replace(id,'ad239a1d-0341-4ca2-ae9e-3af99235c997'));
 await assert.rejects(local.read(other),e=>e.status===429);release();await done;
});
test('concurrent callers are bounded to eight without launching extra reads',async()=>{
 let release,calls=0;const gate=new Promise(r=>release=r);
 const local=setup({backend:{kind:'local-simulation',snapshot:async()=>{calls++;await gate;return(async function*(){})();}}});
 const done=Promise.allSettled(Array.from({length:8},()=>local.read(req())));await new Promise(r=>setTimeout(r,5));
 await assert.rejects(local.read(req()),e=>e.status===429);assert.equal(calls,1);release();await done;
});

for(const [name,change,status] of [
 ['public mode',{mode:'blocked'},423],['missing authentication',{authorize:async()=>({user:null,status:401,permissionScope:''})},401],
 ['brand permission',{authorize:async()=>({user:{...user,allowedBrands:['KEDS']},status:200,permissionScope:'local'})},403],
])test(name+' performs no storage read',async()=>{const local=setup(change);await assert.rejects(local.read(req()),e=>e.status===status);assert.equal(local.calls,0);});
test('recovery uses GET only',async()=>{
 const local=setup();await assert.rejects(local.read(new Request(req(),{method:'POST'})),e=>e.status===405);assert.equal(local.calls,0);
});
for(const url of ['http://localhost/recover','http://localhost/recover?id=not-a-uuid','http://localhost/recover?year=bad&id='+id])test('invalid context is rejected '+url,async()=>{
 const local=setup();await assert.rejects(local.read(new Request(url)),e=>e.status===400);assert.equal(local.calls,0);
});
test('query budget cannot be omitted or supplied by untrusted text',()=>{
 const context={year:2026,brand:'CATERPILLAR',className:'CALZADO'};
 for(const limit of ['',null,'-1','1;DELETE FROM x'])assert.throws(()=>prepareHybridRecoveryQuery(context,limit));
});

test('authorization service failures do not expose their internal message or become missing data',async()=>{
 const local=setup({authorize:async()=>{throw Error('private-token-must-not-leak');}});
 await assert.rejects(local.read(req()),e=>e.status===503&&e.code==='recovery-auth-unavailable'&&!e.message.includes('private-token'));
 assert.equal(local.calls,0);
});
test('missing permission scope is rejected before storage access',async()=>{
 const local=setup({authorize:async()=>({user,status:200,permissionScope:''})});
 await assert.rejects(local.read(req()),e=>e.status===403);assert.equal(local.calls,0);
});

const {hybridPlanTablesBytes}=await import('./hybrid-plan-persistence.ts');
for(const tables of [{general:[],gender:[],type:[]},{type:[{text:'MUJER / BOTÍN 𝄞',null:null,zero:0}],general:[{a:'\\ \" \n',number:1.23456789}],gender:[{},{}]}])
 test('bounded monthly JSON counting equals the original whole-package serialization '+Object.values(tables).map(r=>r.length).join('/'),()=>{
  assert.equal(hybridPlanTablesBytes(tables),Buffer.byteLength(JSON.stringify(tables)));
 });
