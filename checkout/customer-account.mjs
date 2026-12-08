// Read-only customer account API; no payment, firmware delivery or staff privileges.
const ORIGIN="https://brickecu.com";
const ISSUER="https://clerk.brickecu.com";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"private, no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow","referrer-policy":"no-referrer","vary":"Authorization"}});
function bytes(s){if(typeof s!=="string"||!s||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error("invalid encoding");return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));}
function obj(s){const x=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes(s)));if(!x||typeof x!=="object"||Array.isArray(x))throw Error("invalid token");return x;}
function publicConfig(env){
 if(env.CUSTOMER_ACCOUNTS_ENABLED!=="true"||typeof env.FIRMWARE_DB?.prepare!=="function")return null;
 const key=env.CLERK_PUBLISHABLE_KEY;
 if(typeof key!=="string"||!/^pk_live_[A-Za-z0-9_-]{1,512}={0,2}$/.test(key))return null;
 try{if(new TextDecoder().decode(bytes(key.slice(8).replace(/=+$/,"")))!=="clerk.brickecu.com$")return null;}catch{return null;}
 return {publishableKey:key,frontendApi:ISSUER};
}
// Pinned Clerk Frontend API: never use a token-provided URL or embedded key.
// Bounded cache and refresh cooldown limit network requests even with forged kids.
const JWKS_URL=ISSUER+"/.well-known/jwks.json";
let cachedKeys=new Map(),expires=0,lastAttempt=0,inflight=null;
async function refreshKeys(){
 if(inflight)return inflight;
 if(Date.now()-lastAttempt<30000&&lastAttempt!==0)throw Error("JWKS refresh throttled");
 lastAttempt=Date.now();
 inflight=(async()=>{
  const response=await fetch(JWKS_URL,{method:"GET",redirect:"error",headers:{accept:"application/json"},signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error("JWKS unavailable");
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw Error("oversized JWKS");chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const raw=new Uint8Array(size);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
  const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!Array.isArray(data.keys)||data.keys.length>32)throw Error("invalid JWKS");
  const keys=new Map();
  for(const jwk of data.keys){
   if(!jwk||jwk.kty!=="RSA"||jwk.alg!==undefined&&jwk.alg!=="RS256"||jwk.use!==undefined&&jwk.use!=="sig"||typeof jwk.kid!=="string"||!jwk.kid||jwk.kid.length>256)continue;
   if(keys.has(jwk.kid))throw Error("duplicate JWKS key");
   if(typeof jwk.n!=="string"||jwk.n.length>1024||typeof jwk.e!=="string"||jwk.e.length>12)continue;
   const key=await crypto.subtle.importKey("jwk",{kty:"RSA",n:jwk.n,e:jwk.e,alg:"RS256",ext:true},{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
   if(key.algorithm.modulusLength<2048||key.algorithm.modulusLength>4096)continue;
   keys.set(jwk.kid,key);
  }
  if(!keys.size)throw Error("no usable signing keys");
  cachedKeys=keys;expires=Date.now()+300000;
 })();
 try{await inflight;}finally{inflight=null;}
}
async function publicKey(kid){
 if(typeof kid!=="string"||!kid||kid.length>256)throw Error("invalid key id");
 if(Date.now()>=expires||!cachedKeys.has(kid))await refreshKeys();
 if(Date.now()>=expires||!cachedKeys.has(kid))throw Error("unknown or expired signing key");
 return cachedKeys.get(kid);
}
export async function verifyCustomerSession(request,env,now=Math.floor(Date.now()/1000)){
 if(!publicConfig(env))return null;
 const auth=request.headers.get("authorization")||"";
 if(auth.length>12000||!auth.startsWith("Bearer "))return null;
 const parts=auth.slice(7).split(".");if(parts.length!==3)return null;
 try{
  const [h,p,s]=parts,header=obj(h),claims=obj(p);
  if(header.alg!=="RS256"||header.typ!=="JWT"||header.crit!==undefined)return null;
  if(claims.iss!==ISSUER||claims.azp!==ORIGIN||claims.act!==undefined||claims.sts!==undefined&&claims.sts!=="active")return null;
  if(typeof claims.sub!=="string"||typeof claims.sid!=="string"||!/^user_[A-Za-z0-9]{1,128}$/.test(claims.sub)||!/^sess_[A-Za-z0-9]{1,128}$/.test(claims.sid))return null;
  if(![claims.exp,claims.nbf,claims.iat].every(Number.isSafeInteger)||claims.exp<=now||claims.nbf>now+5||claims.iat>now+5||claims.exp<=claims.iat||claims.exp-claims.iat>300)return null;
  if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",await publicKey(header.kid),bytes(s),new TextEncoder().encode(h+"."+p)))return null;
  return {accountId:claims.sub,sessionId:claims.sid};
 }catch{return null;}
}
export async function customerAccountRequest(request,env){
 const url=new URL(request.url);
 if(url.origin!==ORIGIN)return json({error:"Not found"},404);
 if(request.method!=="GET")return json({error:"Method not allowed"},405);
 if(request.headers.get("origin")&&request.headers.get("origin")!==ORIGIN||request.headers.get("sec-fetch-site")==="cross-site")return json({error:"Origin not allowed"},403);
 if(url.search)return json({error:"Unexpected query parameters"},400);
 const config=publicConfig(env);
 if(url.pathname==="/api/account/config")return json(config?{enabled:true,...config}:{enabled:false});
 if(url.pathname!=="/api/account/me")return json({error:"Not found"},404);
 if(!config)return json({error:"Customer accounts are not enabled."},503);
 const session=await verifyCustomerSession(request,env);
 if(!session)return json({error:"Sign in required."},401);
 try{
  const row=await env.FIRMWARE_DB.prepare("SELECT active,(SELECT COUNT(*) FROM firmware_flash_grant g WHERE g.account_id=e.account_id) AS used FROM firmware_entitlement e WHERE account_id=?").bind(session.accountId).first();
  const active=row?.active===1;
  if(row&&(!Number.isSafeInteger(row.used)||row.used<0||row.used>5))throw Error("invalid quota");
  return json({firmware:{status:active?"active":row?"inactive":"not_purchased",limit:5,remaining:active?5-row.used:0,otaFree:true,flashingAvailable:false,purchaseAvailable:false},orderHistoryAvailable:false,devicesAvailable:false});
 }catch{return json({error:"Account data temporarily unavailable."},503);}
}
export async function customerAccountPage(request,env){
 const url=new URL(request.url);
 if(!["https://brickecu.com","https://www.brickecu.com"].includes(url.origin))return json({error:"Not found"},404);
 if(!["GET","HEAD"].includes(request.method))return json({error:"Method not allowed"},405);
 if(url.origin!==ORIGIN||url.pathname!=="/account")return new Response(null,{status:302,headers:{location:ORIGIN+"/account","cache-control":"no-store"}});
 const asset=await env.ASSETS.fetch(new Request(ORIGIN+"/account",{method:request.method}));
 if(!asset.ok)return asset;
 const headers=new Headers(asset.headers);
 headers.set("cache-control","private, no-store");headers.set("x-robots-tag","noindex, nofollow");headers.set("x-content-type-options","nosniff");headers.set("referrer-policy","no-referrer");headers.set("x-frame-options","DENY");
 headers.set("permissions-policy","camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()");
 headers.set("content-security-policy","default-src 'self'; script-src 'self' https://clerk.brickecu.com https://challenges.cloudflare.com https://*.protect.clerk.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://img.clerk.com https://clerk.brickecu.com; connect-src 'self' https://clerk.brickecu.com https://*.protect.clerk.com:* https://img.clerk.com https://clerk-telemetry.com https://*.clerk-telemetry.com; frame-src 'self' https://clerk.brickecu.com https://challenges.cloudflare.com https://*.protect.clerk.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://clerk.brickecu.com");
 return new Response(asset.body,{status:asset.status,headers});
}
