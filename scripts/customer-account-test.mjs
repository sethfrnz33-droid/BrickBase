import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {productionRequest} from "../checkout/worker.mjs";
import {verifyCustomerSession} from "../checkout/customer-account.mjs";
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const realFetch=globalThis.fetch;
let jwksCalls=0;
globalThis.fetch=async (url,options)=>{assert.equal(url,"https://clerk.brickecu.com/.well-known/jwks.json");assert.equal(options.redirect,"error");jwksCalls++;return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test-signing-key",alg:"RS256",use:"sig"}]});};
test.after(()=>{globalThis.fetch=realFetch;});
const now=Math.floor(Date.now()/1000),origin="https://brickecu.com";
const token=(over={},header={alg:"RS256",typ:"JWT",kid:"test-signing-key"})=>{const part=x=>Buffer.from(JSON.stringify(x)).toString("base64url");const body=part(header)+"."+part({iss:"https://clerk.brickecu.com",azp:origin,sub:"user_Alice",sid:"sess_Test",iat:now,nbf:now-1,exp:now+60,...over});return body+"."+sign("RSA-SHA256",Buffer.from(body),privateKey).toString("base64url")};
const db=new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("../checkout/firmware-license-schema.sql",import.meta.url),"utf8"));db.exec("INSERT INTO firmware_entitlement(account_id,paid_session_id) VALUES ('user_Alice','paid_a'),('user_Bob','paid_b'); INSERT INTO firmware_flash_grant(account_id,grant_id,release_id) VALUES ('user_Alice','a1','r1');");
const env={CUSTOMER_ACCOUNTS_ENABLED:"true",CLERK_PUBLISHABLE_KEY:"pk_live_"+Buffer.from("clerk.brickecu.com$").toString("base64url"),FIRMWARE_DB:{prepare(sql){return{bind(...args){return{async first(){return db.prepare(sql).get(...args)||null}}}}}},ASSETS:{fetch:async()=>new Response("account",{headers:{"content-type":"text/html"}})}};
const req=(path="/api/account/me",jwt,options={})=>new Request(origin+path,{...options,headers:{...(jwt?{authorization:"Bearer "+jwt}:{}),...options.headers}});
test("account routes are disabled without production configuration and never reveal secrets",async()=>{
 assert.deepEqual(await (await productionRequest(req("/api/account/config"),{})).json(),{enabled:false});
 const config=await (await productionRequest(req("/api/account/config"),env)).json();assert.equal(config.enabled,true);assert.equal(config.publishableKey,env.CLERK_PUBLISHABLE_KEY);assert.equal(Object.hasOwn(config,"CLERK_JWT_KEY"),false);
 assert.equal((await productionRequest(req(),{})).status,503);assert.equal((await productionRequest(req(),env)).status,401);
 assert.equal((await productionRequest(req("/api/account/me",token(),{method:"POST"}),env)).status,405);
 assert.equal((await productionRequest(req("/api/account/me?account_id=user_Bob",token()),env)).status,400);
 assert.equal((await productionRequest(req("/api/account/me",token(),{headers:{origin:"https://evil.example"}}),env)).status,403);
 assert.equal((await productionRequest(new Request("https://orders.brickecu.com/api/account/me"),env)).status,404);
});
test("signed sessions are verified and each customer sees only their own quota",async()=>{
 const alice=await productionRequest(req(undefined,token()),env);assert.equal(alice.status,200);assert.match(alice.headers.get("cache-control"),/no-store/);const a=await alice.json();assert.equal(a.firmware.remaining,4);assert.equal(a.firmware.flashingAvailable,false);assert.equal(a.firmware.purchaseAvailable,false);assert.equal(JSON.stringify(a).includes("paid_a"),false);
 const b=await (await productionRequest(req(undefined,token({sub:"user_Bob"})),env)).json();assert.equal(b.firmware.remaining,5);
 const c=await (await productionRequest(req(undefined,token({sub:"user_Charlie"})),env)).json();assert.equal(c.firmware.status,"not_purchased");assert.equal(c.firmware.remaining,0);
 for(const over of [{iss:"https://evil.example"},{azp:"https://evil.example"},{exp:now-1},{nbf:now+60},{iat:now+60},{sid:""},{sts:"pending"},{act:{sub:"user_Admin"}},{sub:123},{exp:now+500}])assert.equal(await verifyCustomerSession(req(undefined,token(over)),env,now),null);
 for(const alg of ["none","HS256"])assert.equal(await verifyCustomerSession(req(undefined,token({},{alg,typ:"JWT"})),env,now),null);
 const parts=token().split(".");parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);assert.equal(await verifyCustomerSession(req(undefined,parts.join(".")),env,now),null);
 const bad=await productionRequest(req(undefined,token()),{...env,FIRMWARE_DB:{prepare(){throw Error("offline")}}});assert.equal(bad.status,503);
});
test("account page canonicalizes origin and forbids embedding and device permissions",async()=>{
 const r=await productionRequest(req("/account"),env);assert.equal(r.status,200);assert.match(r.headers.get("content-security-policy"),/frame-ancestors 'none'/);assert.match(r.headers.get("permissions-policy"),/serial=\(\)/);assert.match(r.headers.get("cache-control"),/no-store/);
 const redirect=await productionRequest(new Request("https://www.brickecu.com/account.html"),env);assert.equal(redirect.headers.get("location"),origin+"/account");
});

test("JWKS requires known key ID and caches trusted public keys",async()=>{
 assert.ok(await verifyCustomerSession(req(undefined,token()),env,now));
 assert.equal(await verifyCustomerSession(req(undefined,token({},{alg:"RS256",typ:"JWT"})),env,now),null);
 assert.equal(await verifyCustomerSession(req(undefined,token({},{alg:"RS256",typ:"JWT",kid:"unknown",jku:"https://evil.example"})),env,now),null);
 assert.equal(jwksCalls,1);
});

test("browser boot passes Clerk v6 UI constructor and mounts sign-in only after load",async()=>{
 const {runInNewContext}=await import("node:vm");
 const source=readFileSync(new URL("../account.js",import.meta.url),"utf8");
 const nodes=new Map(),scripts=[];let loaded=false,mounted=false,listener;
 const element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:"",children:[],dataset:{},removeAttribute(){},replaceChildren(){},addEventListener(){}});return nodes.get(id)};
 const ClerkUI=function ClerkUI(){};
 const window={};
 const clerk={user:null,session:null,async load(options){assert.equal(options.ui.ClerkUI,ClerkUI);loaded=true;},mountSignIn(node){assert.ok(loaded);assert.equal(node,element("clerk-sign-in"));mounted=true;},unmountUserButton(){throw Error("unmount of absent user button");},addListener(fn){listener=fn;}};
 const document={getElementById:element,createElement(){return{setAttribute(){}}},head:{append(s){scripts.push(s.src);if(s.src.includes("/@clerk/ui@"))window.__internal_ClerkUICtor=ClerkUI;else window.Clerk=clerk;queueMicrotask(s.onload);}}};
 runInNewContext(source,{window,document,fetch:async()=>Response.json({enabled:true,publishableKey:env.CLERK_PUBLISHABLE_KEY,frontendApi:"https://clerk.brickecu.com"})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(scripts.length,2);assert.ok(loaded&&mounted);assert.equal(typeof listener,"function");assert.equal(element("account-auth").hidden,false);assert.equal(element("account-status").textContent,"Sign in or create your Brick ECU account.");
});

test("Clerk cookie fallback only serves same-origin requests and never overrides a bearer",async()=>{
 const cookie="language=en; __session="+token();
 const same={"sec-fetch-site":"same-origin","x-brick-session":"sess_Test",cookie};
 const request=(headers)=>productionRequest(req(undefined,undefined,{headers}),env);
 const r=await request(same);
 assert.equal(r.status,200);
 assert.equal((await r.json()).firmware.remaining,4);
 assert.match(r.headers.get("vary"),/Cookie/i);
 assert.equal((await request({cookie})).status,401);
 assert.equal((await request({"sec-fetch-site":"same-origin",cookie})).status,401);
 assert.equal((await request({...same,"x-brick-session":"sess_Other"})).status,401);
 assert.equal((await request({...same,"sec-fetch-site":"same-site"})).status,401);
 assert.equal((await request({...same,"sec-fetch-site":"cross-site"})).status,403);
 assert.equal((await request({...same,origin:"https://other.example"})).status,403);
 assert.equal((await request({...same,authorization:"Bearer malformed"})).status,401);
 assert.equal((await request({...same,cookie:cookie+"; __session="+token()})).status,401);
 assert.equal((await request({...same,cookie:"__session="+token({exp:now-1})})).status,401);
});

test("account page uses the same-origin cookie if Clerk JS cannot return a bearer",async()=>{
 const {runInNewContext}=await import("node:vm");
 const source=readFileSync(new URL("../account.js",import.meta.url),"utf8");
 const nodes=new Map(),calls=[];
 const element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:"",children:[],dataset:{},removeAttribute(){},replaceChildren(){},addEventListener(){}});return nodes.get(id)};
 const window={};
 const clerk={user:{id:"user_Alice"},session:{id:"sess_Test",async getToken(){throw Error("Browser token unavailable");}},async load(){},mountUserButton(){},addListener(){}};
 const document={getElementById:element,createElement(){return{setAttribute(){}}},head:{append(s){if(s.src.includes("/@clerk/ui@"))window.__internal_ClerkUICtor=()=>{};else window.Clerk=clerk;queueMicrotask(s.onload);}}};
 runInNewContext(source,{window,document,fetch:async(path,opts)=>{
  if(path==="/api/account/config")return productionRequest(req(path),env);
  assert.equal(path,"/api/account/me");
  assert.equal(opts.credentials,"same-origin");
  assert.equal(opts.headers.Authorization,undefined);
  assert.equal(opts.headers["X-Brick-Session"],"sess_Test");
  calls.push(path);
  return productionRequest(req(path,undefined,{headers:{"sec-fetch-site":"same-origin","x-brick-session":opts.headers["X-Brick-Session"],cookie:"__session="+token()}}),env);
 }});
 for(let i=0;i<200&&(!calls.length||element("account-dashboard").hidden);i++)await new Promise(resolve=>setTimeout(resolve,5));
 assert.deepEqual(calls,["/api/account/me"]);
 assert.equal(element("account-dashboard").hidden,false);
 assert.equal(element("flash-count").textContent,"4 / 5");
});
