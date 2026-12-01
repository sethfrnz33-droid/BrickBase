// Private, non-billing connection diagnostics for the new Canada Post OAuth API.
const base="https://api.canadapost-postescanada.ca/prod/devportal-portaildesdeveloppeurs";
const read=(env,k)=>typeof env[k]==="string"?env[k].trim():"";
function pair(env,prefix){return {id:read(env,prefix+"_CLIENT_ID"),secret:read(env,prefix+"_CLIENT_SECRET")};}
const exists=p=>!!(p.id||p.secret);
const complete=p=>!!(p.id&&p.secret);
const same=(a,b)=>complete(a)&&complete(b)&&a.id===b.id&&a.secret===b.secret;
const fetchDefault=(url,init)=>globalThis.fetch(url,init);
async function authorize(p,fetcher){
 if(!complete(p))return {state:exists(p)?"incomplete_credentials":"missing_credentials"};
 try{
  const res=await fetcher(base+"/cpc-api-native-oauth-provider/oauth2/token",{method:"POST",redirect:"manual",headers:{"accept":"application/json","content-type":"application/x-www-form-urlencoded",authorization:"Basic "+btoa(new URLSearchParams({v:p.id}).toString().slice(2)+":"+new URLSearchParams({v:p.secret}).toString().slice(2))},body:new URLSearchParams({grant_type:"client_credentials",scope:"merchant"}),signal:AbortSignal.timeout(12000)});
  if(!res.ok)return {state:"oauth_rejected",http:res.status};
  let data;try{data=await res.json();}catch{return {state:"oauth_invalid_response",http:res.status};}
  if(typeof data.access_token!=="string"||!data.access_token||String(data.token_type).toLowerCase()!=="bearer")return {state:"oauth_invalid_response",http:res.status};
  return {state:"authorized",http:res.status,method:"basic",merchantScope:typeof data.scope==="string"?data.scope.split(/\s+/).includes("merchant"):null,token:data.access_token};
 }catch{return {state:"oauth_transport_error"};}
}
const publicAuth=({token,...safe})=>safe;
async function gatewayDiagnostic(res){
 const rawId=res.headers.get("x-global-transaction-id")||"";
 const transactionId=/^[a-fA-F0-9]{16,64}$/.test(rawId)?rawId:null;
 let reason="not_reported";
 try{
  const body=(await res.text()).slice(0,16384);
  if(/cannot find valid subscription|no valid subscription|subscription not found/i.test(body))reason="subscription_not_found";
  else if(/invalid token|invalid access token|token expired/i.test(body))reason="token_rejected";
  else if(/insufficient.scope/i.test(body))reason="insufficient_scope";
  else if(/platform.id/i.test(body))reason="platform_id_error";
  else if(body.trim())reason="other_gateway_error";
 }catch{}
 return {reason,...(transactionId?{transactionId}:{})};
}
async function ratingServices(auth,env,fetcher){
 if(auth.state!=="authorized")return {state:"not_checked"};
 try{
  const headers={accept:"application/json","accept-language":"en-CA",authorization:"Bearer "+auth.token};
  const platform=read(env,"CANADAPOST_PLATFORM_ID");
  if(platform)headers["platform-id"]=platform;
  const res=await fetcher(base+"/rating/v1/services",{method:"GET",redirect:"manual",headers,signal:AbortSignal.timeout(12000)});
  if(!res.ok)return {state:"service_rejected",http:res.status,platformHeaderSent:!!platform,...await gatewayDiagnostic(res)};
  let data;try{data=await res.json();}catch{return {state:"service_invalid_response",http:res.status};}
  if(!data||typeof data!=="object")return {state:"service_invalid_response",http:res.status};
  return {state:"services_response_received",http:res.status};
 }catch{return {state:"service_transport_error"};}
}
export async function canadaPostHealth(env,fetcher=fetchDefault){
 const ratingSpecific=pair(env,"CANADAPOST_RATING"),legacy=pair(env,"CANADAPOST"),shippingSpecific=pair(env,"CANADAPOST_SHIPPING");
 const rating=exists(ratingSpecific)?ratingSpecific:legacy;
 const shipping=exists(shippingSpecific)?shippingSpecific:rating;
 const shared=same(rating,shipping);
 const ra=await authorize(rating,fetcher);
 const sa=shared?ra:await authorize(shipping,fetcher);
 const services=await ratingServices(ra,env,fetcher);
 return {rating:{source:exists(ratingSpecific)?"rating":exists(legacy)?"general":"missing",oauth:publicAuth(ra),services},shipping:{source:exists(shippingSpecific)?"shipping":shared?"shared_rating":"missing",oauth:publicAuth(sa),api:{state:"not_verified_no_shipment_created"}},sharedCredentials:shared};
}
