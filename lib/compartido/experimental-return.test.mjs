import test from 'node:test';import assert from 'node:assert/strict';import {registerHooks}from'node:module';
registerHooks({resolve(s,c,next){if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return next(s+'.ts',c);}catch{}}return next(s,c);}});
const {experimentalReturnPath}=await import('./experimental-return.ts');
const {createGoogleFlow,readGoogleFlow}=await import('./auth.ts');
const destination='/?modulo=flujo-inventario-gtc&escenarioV2=edicion';
test('experimental return is explicit, local and allowed only in development or explicit test',()=>{
 assert.equal(experimentalReturnPath(destination,'development'),destination);
 assert.equal(experimentalReturnPath(destination,'production'),undefined);
 assert.equal(experimentalReturnPath(destination,'production','true'),destination);
 assert.equal(experimentalReturnPath('/?modulo=flujo-inventario-gtc&escenarioV2=lectura','development'),'/?modulo=flujo-inventario-gtc&escenarioV2=lectura');
});
for(const value of ['https://evil.invalid','//evil.invalid','/\\evil.invalid','/%2f%2fevil.invalid','/?redirect=https://evil.invalid','/?modulo=flujo-inventario-gtc&escenarioV2=edicion#x',destination+'&extra=1',undefined,[destination]])
 test('unapproved destination cannot become a redirect: '+JSON.stringify(value),()=>assert.equal(experimentalReturnPath(value,'development'),undefined));
test('the approved destination is signed into the existing OAuth flow without changing normal login',()=>{
 const old={mode:process.env.NODE_ENV,secret:process.env.FORUS_SESSION_SECRET};process.env.NODE_ENV='development';process.env.FORUS_SESSION_SECRET='test-only-f93b2-session-secret-with-more-than-32-characters';
 try{
  const normal=createGoogleFlow();assert.equal('returnTo'in normal.flow,false);
  const {flow,cookie}=createGoogleFlow(undefined,'silent',destination);assert.equal(readGoogleFlow(cookie,flow.state).returnTo,destination);
  const parts=cookie.split('.'),body=JSON.parse(Buffer.from(parts[0],'base64url'));body.returnTo='https://evil.invalid';parts[0]=Buffer.from(JSON.stringify(body)).toString('base64url');
  assert.equal(readGoogleFlow(parts.join('.'),flow.state),null);assert.equal(readGoogleFlow(cookie,'wrong-state'),null);
  process.env.NODE_ENV='production';assert.equal(readGoogleFlow(cookie,flow.state),null);
 }finally{for(const [key,value]of [['NODE_ENV',old.mode],['FORUS_SESSION_SECRET',old.secret]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
