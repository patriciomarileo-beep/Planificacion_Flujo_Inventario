import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {encodeHybridSaveTransport:encode,decodeHybridSaveTransport:decode,HYBRID_SAVE_LIMITS:L,saveDigest}=await import('./hybrid-plan-save-transport.ts');
const packet={version:1,expected:{general:null,gender:null,type:null},plan:{format:'hybrid-applied-plan',version:1,tables:{general:[],gender:[],type:[]}}};
const request=(body,headers={})=>new Request('http://localhost:3000/save',{method:'POST',body,headers:{'Content-Type':'application/json','Content-Encoding':'gzip','X-Hybrid-Content-SHA256':saveDigest(body),...headers}});
test('bounded gzip transport recovers JSON without modifying nulls, zeros or source metadata',async()=>{
 const encoded=encode(packet);assert.deepEqual(await decode(request(encoded.body)),packet);
});
for(const [name,headers,status] of [
 ['wrong encoding',{'Content-Encoding':'br'},415],['wrong content type',{'Content-Type':'text/plain'},415],
 ['missing digest',{'X-Hybrid-Content-SHA256':''},400],['wrong digest',{'X-Hybrid-Content-SHA256':'0'.repeat(64)},400],
 ['false length',{'Content-Length':'1'},400],['negative length',{'Content-Length':'-1'},413],
 ['announced oversized',{'Content-Length':String(L.wireBytes+1)},413],
])test(name,async()=>{const b=encode(packet).body;await assert.rejects(decode(request(b,headers)),e=>e.status===status);});
test('actual streaming size is checked even without Content-Length',async()=>{
 let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(L.wireBytes));c.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});
 const req=new Request('http://localhost:3000/save',{method:'POST',body:stream,duplex:'half',headers:{'Content-Type':'application/json','Content-Encoding':'gzip','X-Hybrid-Content-SHA256':'0'.repeat(64)}});
 await assert.rejects(decode(req),e=>e.status===413);assert(cancelled);
});
test('malformed gzip and invalid JSON are rejected',async()=>{
 for(const b of [Buffer.from('bad'),gzipSync('not json')])await assert.rejects(decode(request(b)),e=>e.code==='compressed-json');
});
test('decompression is bounded against highly compressible oversized content',async()=>{
 const b=gzipSync(' '.repeat(L.jsonBytes+1));await assert.rejects(decode(request(b)),e=>e.code==='compressed-json');
});
test('outbound oversized JSON is rejected before transmission',()=>{
 assert.throws(()=>encode({...packet,extra:'x'.repeat(L.jsonBytes)}),e=>e.status===413);
});
for(const raw of [{...packet,version:2},{...packet,unknown:1},null])test('unversioned envelope is rejected '+JSON.stringify(raw)?.slice(0,35),async()=>{
 await assert.rejects(decode(request(gzipSync(JSON.stringify(raw)))),e=>e.code==='envelope');
});

test('one large scenario per instance is admitted before decompression; concurrent uploads are rejected safely',async()=>{
 const {createHybridSaveHandler}=await import('./hybrid-plan-save-coordinator.ts');
 let controller;
 const stream=new ReadableStream({start(c){controller=c;}});
 const user={email:'test@forus.cl',personId:'test',role:'PLANIFICADOR FINANCIERO',allowedBrands:null};
 const handler=createHybridSaveHandler({mode:'local-simulation',origin:'http://localhost:3000',
  authorize:async()=>({user,permissionScope:'test',status:200}),original:async()=>{throw Error('must not load');},
  backend:{kind:'local-simulation',lookup:async()=>null,submit:async()=>{throw Error('must not submit');}},
  projectId:'forus-analitica-test-datalake',maximumBytesBilled:'1000000000',now:()=>Date.now()});
 const url='http://localhost:3000/save?year=2026&brand=CATERPILLAR&className=CALZADO';
 const headers={origin:'http://localhost:3000','Content-Type':'application/json','Content-Encoding':'gzip','X-Hybrid-Content-SHA256':'0'.repeat(64)};
 const first=handler(new Request(url,{method:'POST',body:stream,duplex:'half',headers}));
 await new Promise(r=>setTimeout(r,5));
 const second=await handler(new Request(url,{method:'POST',body:new Uint8Array(),headers}));assert.equal(second.status,429);
 controller.close();assert.equal((await first).status,400);
});
