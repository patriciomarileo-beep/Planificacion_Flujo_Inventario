import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = pathToFileURL(process.cwd() + '/');
const state = globalThis.__googleSsoTest = { cookies: {}, session: { user: null, status: 401 }, identity: { sub: 'verified-sub', email: 'active@forus.cl' },
  user: { email: 'active@forus.cl', personId: '123', role: 'PLANIFICADOR FINANCIERO', allowedBrands: null }, exchanges: [], reads: [], unavailable: false };
const stub = source => 'data:text/javascript,' + encodeURIComponent(source);
const navigation = stub(`export function redirect(destination) { throw Object.assign(new Error('Redirect'), {destination}); }`);
const headers = stub(`export async function cookies() { return {get(name) { const value=globalThis.__googleSsoTest.cookies[name]; return value ? {value} : undefined; }}; }`);
const exchange = stub(`export {applicationOrigin, googleAuthorizationUrl, GoogleLoginError} from ${JSON.stringify(new URL('lib/compartido/google-login.ts',root).href)};
  export async function exchangeGoogleCode(code, flow) { globalThis.__googleSsoTest.exchanges.push({code,flow}); return globalThis.__googleSsoTest.identity; }`);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/server') return next('next/server.js', context);
    if (specifier === 'next/navigation') return {url:navigation,shortCircuit:true};
    if (specifier === 'next/headers') return {url:headers,shortCircuit:true};
    if (specifier === '@/lib/compartido/google-login' && context.parentURL?.endsWith('/auth/google/callback/route.ts')) return {url:exchange,shortCircuit:true};
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2),root).href;
    if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for(const ext of ['.ts','.tsx']) {try{return next(specifier+ext,context);}catch{}}
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if(url.endsWith('/lib/compartido/auth-service.ts')) return {format:'module',shortCircuit:true,source:`
      export async function getSessionAccess() { return globalThis.__googleSsoTest.session; }
      export async function readCompanyAccess(email,force) { const s=globalThis.__googleSsoTest; s.reads.push({email,force}); if(s.unavailable) throw new Error('Private database error'); return s.user; }`};
    if(url.endsWith('/components/compartido/dashboard-shell.tsx')) return {format:'module',shortCircuit:true,source:'export function DashboardShell() {}'};
    if(url.endsWith('.tsx')) return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText};
    return next(url,context);
  },
});
process.env.FORUS_SESSION_SECRET='test-sso-session-secret-with-at-least-32-characters';
process.env.APP_URL='http://localhost:3000';
process.env.GOOGLE_REDIRECT_URI='http://localhost:3000/';
process.env.GOOGLE_CLIENT_ID='test-sso.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET='test-only-secret';
process.env.ALLOWED_EMAIL_DOMAIN='forus.cl';
const {NextRequest}=await import('next/server.js');
const {createGoogleFlow,readGoogleFlow,readSession,SESSION_COOKIE_NAME,GOOGLE_FLOW_COOKIE_NAME}=await import('./auth.ts');
const {GET:start}=await import('../../app/api/(compartido)/auth/google/route.ts');
const {GET:callback}=await import('../../app/api/(compartido)/auth/google/callback/route.ts');
const {default:home}=await import('../../app/(compartido)/page.tsx');
const {default:login}=await import('../../app/(compartido)/login/page.tsx');
const request=(path,cookies={})=>new NextRequest('http://localhost:3000'+path,{headers:{cookie:Object.entries(cookies).map(([key,value])=>`${key}=${value}`).join('; ')}});
const destination=response=>new URL(response.headers.get('location'));
test.beforeEach(()=>{state.cookies={};state.session={user:null,status:401};state.user={email:'active@forus.cl',personId:'123',role:'PLANIFICADOR FINANCIERO',allowedBrands:null};state.exchanges=[];state.reads=[];state.unavailable=false;});

test('entry automatically checks an existing Google session and an authorized local session bypasses login',async()=>{
  await assert.rejects(home({searchParams:Promise.resolve({})}),error=>error.destination==='/api/auth/google?mode=silent');
  const response=await start(request('/api/auth/google?mode=silent'));
  const url=destination(response),flowCookie=response.cookies.get(GOOGLE_FLOW_COOKIE_NAME).value;
  assert.equal(url.origin,'https://accounts.google.com');assert.equal(url.searchParams.get('prompt'),'none');
  assert.equal(readGoogleFlow(flowCookie,url.searchParams.get('state')).mode,'silent');
  assert.equal(state.reads.length,0);assert.equal(response.headers.get('Cache-Control'),'no-store');
  state.session={user:{...state.user,sub:'verified-sub'},status:200};state.cookies={[SESSION_COOKIE_NAME]:'existing'};
  assert.equal((await home({searchParams:Promise.resolve({})})).props.role,'PLANIFICADOR FINANCIERO');
  await assert.rejects(login({searchParams:Promise.resolve({})}),error=>error.destination==='/');
  const existing=await start(request('/api/auth/google',{[SESSION_COOKIE_NAME]:'existing'}));
  assert.equal(destination(existing).pathname,'/');assert.equal(existing.cookies.get(GOOGLE_FLOW_COOKIE_NAME),undefined);
});

test('successful silent SSO validates the current directory before issuing an application session',async()=>{
  const {flow,cookie}=createGoogleFlow(undefined,'silent');
  const response=await callback(request(`/api/auth/google/callback?state=${flow.state}&code=verified-code`,{[GOOGLE_FLOW_COOKIE_NAME]:cookie}));
  assert.equal(destination(response).pathname,'/');assert.equal(response.status,303);
  assert.deepEqual(state.reads,[{email:'active@forus.cl',force:true}]);assert.equal(state.exchanges.length,1);
  const issued=response.cookies.get(SESSION_COOKIE_NAME);
  assert.equal(readSession(issued.value).role,'PLANIFICADOR FINANCIERO');assert.equal(readSession(issued.value).email,'active@forus.cl');
  assert.equal(issued.httpOnly,true);assert.equal(issued.sameSite,'lax');assert.equal(issued.maxAge,8*3600);
  assert.equal(response.cookies.get(GOOGLE_FLOW_COOKIE_NAME).maxAge,0);
});

test('inactive, absent or unauthorized users are denied, and directory failures do not issue a session',async()=>{
  for(const unavailable of [false,true]){
    state.user=null;state.unavailable=unavailable;
    const {flow,cookie}=createGoogleFlow(undefined,'silent');
    const response=await callback(request(`/api/auth/google/callback?state=${flow.state}&code=verified-code`,{[GOOGLE_FLOW_COOKIE_NAME]:cookie}));
    assert.equal(destination(response).searchParams.get('error'),unavailable?'verification_unavailable':'access_denied');
    assert.equal(response.cookies.get(SESSION_COOKIE_NAME).maxAge,0);assert.ok(!response.headers.get('location').includes('Private'));
  }
});

test('missing SSO, consent or account selection returns to a stable login page instead of a redirect loop',async()=>{
  for(const error of ['login_required','consent_required','interaction_required','account_selection_required']){
    const {flow,cookie}=createGoogleFlow(undefined,'silent');
    const response=await callback(request(`/api/auth/google/callback?state=${flow.state}&error=${error}`,{[GOOGLE_FLOW_COOKIE_NAME]:cookie}));
    assert.equal(destination(response).pathname,'/login');assert.equal(destination(response).searchParams.get('error'),'sso_required');
    assert.equal(response.cookies.get(GOOGLE_FLOW_COOKIE_NAME).maxAge,0);
    await login({searchParams:Promise.resolve({error:'sso_required'})});
  }
  assert.equal(state.exchanges.length,0);assert.equal(state.reads.length,0);
  const explicit=await start(request('/api/auth/google'));
  assert.equal(destination(explicit).searchParams.get('prompt'),'select_account');
  const {flow,cookie}=createGoogleFlow();
  const cancelled=await callback(request(`/api/auth/google/callback?state=${flow.state}&error=access_denied`,{[GOOGLE_FLOW_COOKIE_NAME]:cookie}));
  assert.equal(destination(cancelled).searchParams.get('error'),'google_cancelled');
});

test('a caller cannot log in using an email, a forged flow, a mismatched state or a mode query on the callback',async()=>{
  for(const path of ['/api/auth/google/callback?email=active@forus.cl', '/api/auth/google/callback?code=x&state=forged&mode=silent']){
    const response=await callback(request(path,{[GOOGLE_FLOW_COOKIE_NAME]:'forged.payload'}));
    assert.equal(destination(response).searchParams.get('error'),'invalid_callback');
  }
  const {flow,cookie}=createGoogleFlow();
  const response=await callback(request(`/api/auth/google/callback?state=${flow.state}&error=login_required&mode=silent`,{[GOOGLE_FLOW_COOKIE_NAME]:cookie}));
  assert.equal(destination(response).searchParams.get('error'),'google_cancelled');
  assert.equal(state.reads.length,0);assert.equal(state.exchanges.length,0);
});

test('revoked local authorization is blocked before starting another Google flow',async()=>{
  for(const status of [403,503]){
    state.session={user:null,status};
    const response=await start(request('/api/auth/google?mode=silent',{[SESSION_COOKIE_NAME]:'existing'}));
    assert.equal(destination(response).pathname,'/login');assert.equal(destination(response).searchParams.get('error'),status===403?'access_denied':'verification_unavailable');
    assert.equal(response.cookies.get(GOOGLE_FLOW_COOKIE_NAME),undefined);
    await assert.rejects(home({searchParams:Promise.resolve({})}),error=>error.destination==='/login?error='+(status===403?'access_denied':'verification_unavailable'));
  }
});

test('a request authenticated by IAP bypasses Google OAuth without a local cookie and explicit logout stays on login',async()=>{
  state.session={user:{...state.user,sub:'accounts.google.com:123'},status:200};
  const response=await start(request('/api/auth/google?mode=silent'));
  assert.equal(destination(response).pathname,'/');assert.equal(response.cookies.get(GOOGLE_FLOW_COOKIE_NAME),undefined);
  assert.equal((await home({searchParams:Promise.resolve({})})).props.email,'active@forus.cl');
  await assert.rejects(login({searchParams:Promise.resolve({error:'sso_required'})}),error=>error.destination==='/');
  const signedOut=await login({searchParams:Promise.resolve({signed_out:'1'})});
  assert.ok(signedOut);assert.equal(state.exchanges.length,0);
});
