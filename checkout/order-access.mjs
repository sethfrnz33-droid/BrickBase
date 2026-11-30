
export const ORDER_ORIGIN="https://orders.brickecu.com";
function decodePart(value){
 if(!/^[A-Za-z0-9_-]+$/.test(value))throw Error("invalid JWT segment");
 const padded=value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=");
 return Uint8Array.from(atob(padded),x=>x.charCodeAt(0));
}
export async function verifyOrderAccess(request,env,fetcher=(url,init)=>globalThis.fetch(url,init)){
 try{
  const team=env.ORDER_ACCESS_TEAM_DOMAIN,aud=env.ORDER_ACCESS_AUD,email=env.ORDER_ACCESS_EMAIL;
  if(typeof team!=="string"||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team)||typeof aud!=="string"||!aud.trim()||typeof email!=="string"||!email.trim())return false;
  const token=request.headers.get("cf-access-jwt-assertion")||"";
  if(token.length>16384)return false;
  const parts=token.split(".");if(parts.length!==3)return false;
  const decoder=new TextDecoder("utf-8",{fatal:true});
  const header=JSON.parse(decoder.decode(decodePart(parts[0]))),payload=JSON.parse(decoder.decode(decodePart(parts[1])));
  const now=Math.floor(Date.now()/1000);
  if(header.alg!=="RS256"||typeof header.kid!=="string"||payload.iss!==team||!Array.isArray(payload.aud)||!payload.aud.includes(aud)||!Number.isFinite(payload.exp)||payload.exp<=now||(payload.nbf!==undefined&&(!Number.isFinite(payload.nbf)||payload.nbf>now))||typeof payload.email!=="string"||payload.email.toLowerCase()!==email.trim().toLowerCase()||payload.type!=="app")return false;
  const response=await fetcher(team+"/cdn-cgi/access/certs",{redirect:"manual",signal:AbortSignal.timeout(5000)});
  if(!response.ok)return false;
  const jwks=await response.json();
  const jwk=Array.isArray(jwks.keys)?jwks.keys.find(k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")):null;
  if(!jwk)return false;
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodePart(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
 }catch{return false;}
}
