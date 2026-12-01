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
// Only surface bounded validation details in the protected, read-only price preview.
async function priceDiagnostic(res,secrets){
 const copy=res.clone(), diagnostic=await gatewayDiagnostic(res);
 if(res.status!==400&&res.status!==422)return diagnostic;
 try{
  const raw=(await copy.text()).slice(0,16384);
  let data;try{data=JSON.parse(raw);}catch{return diagnostic;}
  const messages=[];
  function visit(node,depth=0){
   if(depth>5||messages.length>=8||!node||typeof node!=="object")return;
   if(Array.isArray(node)){for(const entry of node.slice(0,12))visit(entry,depth+1);return;}
   for(const [key,value] of Object.entries(node)){
    if(typeof value==="string"&&/^(message|error_description|description|detail|title|code|errorCode|field|path|instancePath|schemaPath|reason|error)$/i.test(key))messages.push(value);
    else if(value&&typeof value==="object"&&/^(error|errors|fault|faults|details|violations|messages|invalidParams|validationErrors)$/i.test(key))visit(value,depth+1);
   }
  }
  visit(data);
  let detail=messages.join(" · ");
  for(const secret of secrets.filter(v=>typeof v==="string"&&v.length>0).sort((a,b)=>b.length-a.length))detail=detail.split(secret).join("[redacted]");
  detail=detail.replace(/Bearer\s+\S+|Basic\s+\S+|[A-Za-z0-9_-]{24,}(?:\.[A-Za-z0-9_-]+)*/gi,"[redacted]").replace(/[\u0000-\u001f\u007f]/g," ").slice(0,500);
  if(detail)diagnostic.reason+=" · "+detail;
 }catch{}
 return diagnostic;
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

// Read-only prelaunch rate preview. No label purchases or checkout changes.
export const previewParcels=Object.freeze({brickos:Object.freeze({weight:0.5,dimensions:Object.freeze({length:20,width:15,height:8})}),bigbrick:Object.freeze({weight:1,dimensions:Object.freeze({length:30,width:25,height:10})})});
const tracked=new Set(["DOM.RP","DOM.EP","DOM.XP","DOM.PC","USA.EP","USA.XP","USA.TP","INT.XP","INT.TP"]);
const moneyCents=v=>{if(typeof v!=="string"&&typeof v!=="number")return null;const s=String(v);if(!/^\d{1,5}(?:\.\d{1,2})?$/.test(s))return null;const [d,f=""]=s.split(".");const n=Number(d)*100+Number(f.padEnd(2,"0"));return n>0?n:null;};
export async function canadaPostRatePreview(input,env,fetcher=fetchDefault){
 const store=input?.policy==="store";
 const comparison=!store&&input?.product==="bigbrick-no-coverage";
 const product=comparison?"bigbrick":input?.product,country=input?.country;
 if(!Object.hasOwn(previewParcels,product)||typeof country!=="string"||! /^[A-Z]{2}$/.test(country)||typeof input.postal!=="string"||input.postal.length>16)return {state:"invalid_destination"};
 const postal=input.postal.toUpperCase().replace(/\s/g,"");
 if(country==="CA"&&!/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(postal)||country==="US"&&!/^\d{5}(?:-\d{4})?$/.test(postal))return {state:"invalid_destination"};
 const rp=pair(env,"CANADAPOST_RATING"),auth=await authorize(exists(rp)?rp:pair(env,"CANADAPOST"),fetcher);
 if(auth.state!=="authorized")return publicAuth(auth);
 const parcel=store?storeParcels[product]:previewParcels[product],customer=read(env,"CANADAPOST_CUSTOMER_NUMBER");
 if(customer&&!/^\d{1,10}$/.test(customer))return {state:"invalid_customer_number"};
 const scenario={quoteType:customer?"commercial":"counter",...(customer?{customerNumber:customer}:{}),originPostalCode:"V0H1Z0",parcelCharacteristics:parcel,destination:country==="CA"?{domestic:{postalCode:postal}}:country==="US"?{unitedStates:{zipCode:postal.slice(0,5)}}:{international:{countryCode:country}},...(!store&&product==="bigbrick"?{options:comparison?[{optionCode:"SO"}]:[{optionCode:"COV",optionAmount:800},{optionCode:"SO"}]}:{})};
 try{
  const headers={accept:"application/json","content-type":"application/json","accept-language":"en-CA",authorization:"Bearer "+auth.token};
  const platform=read(env,"CANADAPOST_PLATFORM_ID");if(platform)headers["platform-id"]=platform;
  const res=await fetcher(base+"/rating/v1/prices",{method:"POST",redirect:"manual",headers,body:JSON.stringify(scenario),signal:AbortSignal.timeout(15000)});
  if(!res.ok)return {state:"price_request_rejected",http:res.status,...await priceDiagnostic(res,[auth.token,rp.id,rp.secret,pair(env,"CANADAPOST").id,pair(env,"CANADAPOST").secret,platform,customer,postal,input.postal])};
  const data=await res.json();
  // Accept explicit quote containers, including a top-level array. Never infer a price from arbitrary fields.
  const candidates=[data,data?.quotes,data?.priceQuotes,data?.priceQuotes?.priceQuote,data?.quotes?.quote,data?.quotes?.priceQuote,data?.priceQuote,data?.prices,data?.rates,data?.data?.quotes,data?.data?.priceQuotes,data?.data?.priceQuotes?.priceQuote,data?.data];
  const list=candidates.find(Array.isArray);
  // Shape-only diagnostic: no response values, addresses, tokens or headers are returned.
  const shape=(value,depth=0)=>{
   if(value===null)return "null";
   if(depth>=5)return Array.isArray(value)?"array":typeof value;
   if(Array.isArray(value))return "["+(value.length?shape(value[0],depth+1):"empty")+"]";
   if(typeof value!=="object")return typeof value;
   return "{"+Object.keys(value).slice(0,25).filter(k=>/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(k)).map(k=>k+":"+shape(value[k],depth+1)).join(",")+"}";
  };
  const responseShape=()=>("Response structure: "+shape(data)).slice(0,1600);
  if(!list)return {state:"unrecognized_price_response",http:res.status,reason:responseShape()};
  const rates=[];
  for(const q of list){
   if(!q||typeof q!=="object"||!tracked.has(q.serviceCode))continue;
   if(country==="CA"&&!q.serviceCode.startsWith("DOM.")||country==="US"&&!q.serviceCode.startsWith("USA.")||country!=="CA"&&country!=="US"&&!q.serviceCode.startsWith("INT."))continue;
   const cents=moneyCents(q.priceDetails?.due??q.totalPriceIncludingOptions);
   if(!cents||cents>1000000)continue;
   const options=q.priceDetails?.options??q.options;
   const entries=Array.isArray(options)?options:Array.isArray(options?.option)?options.option:[];
   // Require explicit carrier evidence; do not infer that a requested option was included.
   const cov=entries.find(o=>o?.optionCode==="COV"),sig=entries.find(o=>o?.optionCode==="SO");
   // Canada Post returns coverage pricing qualifiers, not necessarily an echoed requested amount.
   const qual=cov?.qualifier;
   const nonnegativeCents=v=>v===0||v==="0"||v==="0.00"?0:moneyCents(v);
   const included=nonnegativeCents(qual?.includedAmount),step=moneyCents(qual?.stepSize),stepCost=moneyCents(qual?.stepCost),fee=nonnegativeCents(cov?.optionPrice),maximum=moneyCents(qual?.maxValue);
   const explicit=moneyCents(cov?.optionAmount??qual?.optionAmount);
   const calculated=included!==null&&step&&stepCost&&fee!==null&&fee%stepCost===0?included+fee/stepCost*step:null;
   const coverageCents=explicit??calculated;
   const coverageConfirmed=!!cov&&coverageCents===80000&&(maximum===null||maximum>=80000);
   const signatureConfirmed=!!sig;
   const evidence=entries.filter(o=>o?.optionCode==="COV"||o?.optionCode==="SO").map(o=>({code:o.optionCode,price:nonnegativeCents(o.optionPrice),qualifier:Object.fromEntries(Object.entries(o.qualifier??{}).filter(([k,v])=>/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)&&(typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))))}));
   rates.push({serviceCode:q.serviceCode,cents,coverageConfirmed,signatureConfirmed,coverageCents,evidence,eligible:store||!comparison&&(product!=="bigbrick"||coverageConfirmed&&signatureConfirmed)});
  }
  rates.sort((a,b)=>a.cents-b.cents);
  return {state:rates.length?"prices_received":"no_tracked_prices",http:res.status,product,country,parcel,quoteType:scenario.quoteType,estimatedPackaging:true,comparison,rates,...(!rates.length?{reason:responseShape()}:{}),...(!store&&product==="bigbrick"&&rates.length?{reason:rates.map(q=>q.serviceCode+" "+JSON.stringify(q.evidence)+" · coverage "+(q.coverageCents===null?"unverified":q.coverageCents/100)+" · signature "+(q.signatureConfirmed?"yes":"not returned")).join(" | ").slice(0,1800)}: {})};
 }catch{return {state:"price_transport_or_parse_error"};}
}

 // Store policy: matching standard cartons internationally; weight is provisional until measured.
 export const storeParcels=Object.freeze({brickos:Object.freeze({weight:0.5,dimensions:Object.freeze({length:22.5,width:15.5,height:7.62})}),bigbrick:Object.freeze({weight:1,dimensions:Object.freeze({length:37.9,width:26,height:12})})});
 export const domesticRates=Object.freeze({brickos:2000,bigbrick:2500});
 export async function storeShippingQuote(input,env,fetcher=fetchDefault){
  const product=input?.product,country=input?.country;
  if(!Object.hasOwn(storeParcels,product)||typeof country!=="string"||!/^[A-Z]{2}$/.test(country))return {state:"invalid_destination"};
  if(country==="CA")return {state:"prices_received",product,country,parcel:storeParcels[product],estimatedPackaging:true,quoteType:"flat_rate",rates:[{serviceCode:"CA.FLAT",cents:domesticRates[product],eligible:true}]};
  const d=await canadaPostRatePreview({product,country,postal:country==="US"?input.postal:"",policy:"store"},env,fetcher);
  if(d.state!=="prices_received")return d;
  const rates=d.rates.filter(q=>q.eligible).map(({serviceCode,cents})=>({serviceCode,cents,eligible:true}));
  return {...d,rates,state:rates.length?"prices_received":"no_tracked_prices"};
 }
