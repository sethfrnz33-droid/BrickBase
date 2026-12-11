import {customerAccountRequest,customerAccountPage} from "./customer-account.mjs";
import {canadaPostHealth,storeShippingQuote,domesticRates} from "./canadapost-health.mjs";
import {gmailConfigured,gmailHealth,notifyShipping,notifyPacking,notifyConfirmation,notifyMerchantOrder,notifyRefundOwner,notifyRefundCustomer,notificationStatus} from "./gmail-notifications.mjs";
export {ShippingNotification} from "./gmail-notifications.mjs";
import {ORDER_ORIGIN,orderAccessResult} from "./order-access.mjs";
import {deskHtml,deskJs,deskCss,liveDeskHtml,liveDeskJs} from "./order-desk-assets.mjs";
import {customerOrderPage,customerOrderScript} from "./customer-order.mjs";
import {compatibilityShare} from "./compatibility-share.mjs";
const LIVE_BUILD = "shopping-cart-v3";
const JSON_HEADERS = {"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex"};
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});
// Separate test and live credentials, APIs, webhooks and dashboards. Live creation fails closed.
function makeCheckout(live,sandbox=false){
const providerLive=live&&!sandbox,mode=providerLive?"live":"test",channel=sandbox?"sandbox":mode,prefix="/api/checkout-"+channel,page="/checkout-"+channel+".html";
const liveKey=env=>typeof env.STRIPE_LIVE_KEY==="string"&&(sandbox?/^rk_test_[A-Za-z0-9]+$/:/^(?:rk|sk)_live_[A-Za-z0-9]+$/).test(env.STRIPE_LIVE_KEY.trim())?env.STRIPE_LIVE_KEY.trim():null;
const webhookSecret=env=>live?env.STRIPE_LIVE_WEBHOOK_SECRET:env.STRIPE_TEST_WEBHOOK_SECRET;
const approvedRates=()=>({CA:{...domesticRates}});
const allowedCountries=env=>new Set(typeof env.LIVE_ALLOWED_COUNTRIES==="string"?env.LIVE_ALLOWED_COUNTRIES.split(",").map(x=>x.trim().toUpperCase()).filter(x=>/^[A-Z]{2}$/.test(x)):[]);
const zip5=v=>typeof v==="string"&&/^\d{5}(?:-\d{4})?$/.test(v.trim())?v.trim().slice(0,5):null;
const serviceNames={"CA.FLAT":"Canada Post flat-rate box","USA.EP":"Expedited Parcel USA","USA.XP":"Xpresspost USA","USA.TP":"Tracked Packet USA","INT.TP":"Tracked Packet International","INT.XP":"Xpresspost International"};
async function currentQuote(input,env,carrierFetch){
 if(!input||!sellable(input.product)||!allowedCountries(env).has(input.country))return null;
 if(input.country==="US"&&!zip5(input.postal))return null;
 const d=await storeShippingQuote({product:input.product,country:input.country,postal:input.country==="US"?zip5(input.postal):""},env,carrierFetch);
 if(d.state!=="prices_received")return null;
 const q=d.rates.find(x=>x.eligible&&Object.hasOwn(serviceNames,x.serviceCode)&&Number.isSafeInteger(x.cents)&&x.cents>0);
 return q?{shipping:q.cents,service:q.serviceCode,serviceName:serviceNames[q.serviceCode],postal:input.country==="US"?zip5(input.postal):"",estimatedPackaging:d.estimatedPackaging}:null;
}
const shippingMismatch=s=>s.metadata?.shipping_country==="US"&&s.metadata?.brick_shipping_service&&(!zip5(s.metadata.brick_quote_zip)||zip5((s.collected_information?.shipping_details||s.shipping_details)?.address?.postal_code)!==s.metadata.brick_quote_zip);
const rateLimitConfigured=env=>typeof env.CHECKOUT_QUOTE_LIMIT?.limit==="function"&&typeof env.CHECKOUT_SESSION_LIMIT?.limit==="function";
async function checkoutRateLimit(request,env,kind){
 const limiter=kind==="quote"?env.CHECKOUT_QUOTE_LIMIT:env.CHECKOUT_SESSION_LIMIT;
 if(typeof limiter?.limit!=="function")return json({error:"Checkout protection unavailable."},503);
 // Cloudflare supplies this header; a shared fallback limits requests lacking it.
 const key=request.headers.get("cf-connecting-ip")||"unknown";
 try{
  const result=await limiter.limit({key});
  if(result?.success===true)return null;
  if(result?.success===false)return new Response(JSON.stringify({error:"Too many requests. Retry in one minute."}),{status:429,headers:{...JSON_HEADERS,"retry-after":"60"}});
 }catch{}
 return json({error:"Checkout protection unavailable."},503);
}
function launchChecks(env){return {enabled:env.LIVE_CHECKOUT_ENABLED==="true",restrictedKey:!!liveKey(env),webhook:typeof env.STRIPE_LIVE_WEBHOOK_SECRET==="string"&&env.STRIPE_LIVE_WEBHOOK_SECRET.startsWith("whsec_"),webhookVerified:env.LIVE_WEBHOOK_VERIFIED==="true",taxMode:["stripe_tax","no_collection_confirmed"].includes(env.LIVE_TAX_MODE),termsApproved:env.LIVE_TERMS_APPROVED==="true",countries:allowedCountries(env).size>0,shippingRates:env.LIVE_SHIPPING_RATES_VERIFIED==="true",rateLimitReady:rateLimitConfigured(env)};}
const available=env=>Object.values(launchChecks(env)).every(Boolean);
const PRODUCTS = Object.freeze({
  brickos: { name: "BrickOS Wireless ECU Tuning Adapter", amount: 12900, shipping: [2000,2500,4000,5000] },
  bigbrick: { name: "Big Brick ECU", amount: 84900, shipping: [3000,4500,7500,9000] }
});
// Preserve historical product metadata for existing orders and private sandbox tests.
 const sellable=id=>Object.hasOwn(PRODUCTS,id)&&(!providerLive||id==="brickos");
 const MAX_CART_UNITS=10;
function cartItems(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length===0||Object.keys(value).some(id=>!Object.hasOwn(PRODUCTS,id)||!Number.isSafeInteger(value[id])||value[id]<1||value[id]>MAX_CART_UNITS))return null;
 const items=Object.keys(PRODUCTS).filter(id=>Object.hasOwn(value,id)).map(id=>({id,quantity:value[id]}));
 return items.reduce((n,x)=>n+x.quantity,0)<=MAX_CART_UNITS?items:null;
}
async function cartQuote(items,country,postal,env,carrierFetch){
 if(!items||items.some(x=>!sellable(x.id))||!allowedCountries(env).has(country)||country==="US"&&!zip5(postal))return null;
 const lines=await Promise.all(items.map(async x=>{
  const q=country==="CA"?{shipping:domesticRates[x.id],service:"CA.FLAT",serviceName:serviceNames["CA.FLAT"]}:await currentQuote({product:x.id,country,postal},env,carrierFetch);
  return q?{id:x.id,quantity:x.quantity,unitAmount:PRODUCTS[x.id].amount,unitShipping:q.shipping,service:q.service,serviceName:q.serviceName}:null;
 }));
 if(lines.some(x=>!x))return null;
 return {lines,shipping:lines.reduce((n,x)=>n+x.quantity*x.unitShipping,0),service:lines.map(x=>x.id+":"+x.service).join(","),serviceName:country==="CA"?"Canada Post flat-rate boxes": "Canada Post tracked shipping (separate parcels)",postal:country==="US"?zip5(postal):"",estimatedPackaging:true};
}
function cartParams(items,country,origin,env,verified){
 if(!live||!items||items.some(x=>!sellable(x.id))||!verified||!available(env)||!allowedCountries(env).has(country)||!ORIGINS.has(origin))return null;
 const lines=verified.lines,subtotal=lines.reduce((n,x)=>n+x.unitAmount*x.quantity,0);
 const first=lines[0],params=checkoutParams(first.id,country,origin,env,{...verified,shipping:first.unitShipping,service:first.service,serviceName:first.serviceName});
 if(!params)return null;
 for(const [index,x] of lines.entries()){
  const p="line_items["+index+"]";
  params.set(p+"[price_data][currency]","cad");params.set(p+"[price_data][unit_amount]",String(x.unitAmount));params.set(p+"[price_data][product_data][name]",(providerLive?"":"TEST ONLY - ")+PRODUCTS[x.id].name);params.set(p+"[quantity]",String(x.quantity));
  if(env.LIVE_TAX_MODE==="stripe_tax")params.set(p+"[price_data][tax_behavior]","exclusive");
 }
 params.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]",String(verified.shipping));
 params.set("shipping_options[0][shipping_rate_data][display_name]",verified.serviceName);
 params.set("metadata[product]","cart");params.set("metadata[brick_checkout_version]","2");
 params.set("metadata[brick_cart]",JSON.stringify(lines.map(x=>[x.id,x.quantity,x.unitAmount,x.unitShipping,x.service])));
 params.set("metadata[brick_subtotal]",String(subtotal));params.set("metadata[brick_shipping]",String(verified.shipping));params.set("metadata[brick_shipping_service]",verified.service);
 return params;
}
function cartSnapshot(raw,country){
 if(typeof raw!=="string"||raw.length>500)return null;
 try{
  const rows=JSON.parse(raw);if(!Array.isArray(rows)||!rows.length||rows.length>2)return null;
  const quantities=Object.create(null),items=[];
  for(const x of rows){if(!Array.isArray(x)||x.length!==5)return null;const [id,quantity,unitAmount,unitShipping,service]=x;
   if(!Object.hasOwn(PRODUCTS,id)||Object.hasOwn(quantities,id)||!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(unitAmount)||unitAmount<1||unitAmount>10000000||!Number.isSafeInteger(unitShipping)||unitShipping<1||unitShipping>10000000||!Object.hasOwn(serviceNames,service)||(country==="CA"?service!=="CA.FLAT":country==="US"?!service.startsWith("USA."):!service.startsWith("INT.")))return null;
   quantities[id]=quantity;items.push({id,name:PRODUCTS[id].name,quantity,unitAmount,unitShipping,service});
  }
  return cartItems(quantities)?items:null;
 }catch{return null;}
}
const REGIONS = [
  { label: "Canada", codes: ["CA"] },
  { label: "United States", codes: ["US"] },
  { label: "Europe / UK", codes: "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB IS LI NO CH".split(" ") },
  { label: "Australia / New Zealand", codes: ["AU","NZ"] }
];
const ORIGINS = new Set(sandbox?[ORDER_ORIGIN]:["https://brickecu.com","https://www.brickecu.com"]);
const STRIPE_VERSION = "2026-11-18.endive";
function quote(product,country,env={}) {
  if(typeof product!=="string"||!Object.hasOwn(PRODUCTS,product)||typeof country!=="string") return null;
  if(live){if(!allowedCountries(env).has(country)||country!=="CA")return null;const p=PRODUCTS[product];return {name:p.name,amount:p.amount,shipping:domesticRates[product],region:country};}
  const index=REGIONS.findIndex(r=>r.codes.includes(country));
  if(index<0) return null;
  const p=PRODUCTS[product];
  return {name:p.name,amount:p.amount,shipping:p.shipping[index],region:REGIONS[index].label};
}
function options(env) {
  return {test:!providerLive,...(live?{available:available(env)}:{}),products:Object.entries(PRODUCTS).filter(([id])=>sellable(id)&&(!live||allowedCountries(env).size>0)).map(([id,p])=>({id,name:p.name,amount:p.amount})),
    regions:live?[...allowedCountries(env)].sort().map(country=>({label:country,codes:[country],shipping:country==="CA"?Object.fromEntries(Object.entries(domesticRates).filter(([id])=>sellable(id))):{},liveQuote:country!=="CA"})):REGIONS.map((r,index)=>({label:r.label,codes:r.codes,shipping:Object.fromEntries(Object.entries(PRODUCTS).map(([id,p])=>[id,p.shipping[index]]))}))};
}
const sandboxOptions=env=>({...options(env),build:LIVE_BUILD,missing:Object.entries(launchChecks(env)).filter(([,ok])=>!ok).map(([name])=>({restrictedKey:"STRIPE_SANDBOX_KEY (restricted rk_test_ key)",webhook:"STRIPE_SANDBOX_WEBHOOK_SECRET (whsec_ signing secret)",rateLimitReady:"Cloudflare rate-limit bindings"}[name]||name))});
function checkoutParams(product,country,origin,env={},verified=null) {
   if(!sellable(product))return null;
  const q=live&&country!=="CA"&&verified&&Object.hasOwn(PRODUCTS,product)?{name:PRODUCTS[product].name,amount:PRODUCTS[product].amount,shipping:verified.shipping,region:country}:quote(product,country,env);
  if(!q||!ORIGINS.has(origin)||(live&&(!available(env)||!allowedCountries(env).has(country)))) return null;
  const params=new URLSearchParams({
    mode:"payment",
    integration_identifier:live?"brickecu-live-v1":"brickecu-test-zjrwknpa",
    "line_items[0][price_data][currency]":"cad",
    "line_items[0][price_data][unit_amount]":String(q.amount),
    "line_items[0][price_data][product_data][name]":(providerLive?"":"TEST ONLY - ")+q.name,
    "line_items[0][quantity]":"1",
    "shipping_address_collection[allowed_countries][0]":country,
    "shipping_options[0][shipping_rate_data][type]":"fixed_amount",
    "shipping_options[0][shipping_rate_data][display_name]":live?(verified?.serviceName||serviceNames["CA.FLAT"]):"Tracked shipping - "+q.region,
    "shipping_options[0][shipping_rate_data][fixed_amount][amount]":String(q.shipping),
    "shipping_options[0][shipping_rate_data][fixed_amount][currency]":"cad",
    "adaptive_pricing[enabled]":"false",
    "automatic_tax[enabled]":String(live&&env.LIVE_TAX_MODE==="stripe_tax"),
    "metadata[environment]":channel,
    "metadata[product]":product,
    "metadata[shipping_country]":country,
    success_url:origin+page+"?result=returned&session_id={CHECKOUT_SESSION_ID}",
    cancel_url:origin+page+"?result=cancelled"
  });
  if(live){params.set("metadata[brick_shipping_service]",verified?.service||"CA.FLAT");if(country==="US"){if(!verified?.postal)return null;params.set("metadata[brick_quote_zip]",verified.postal);params.set("custom_text[shipping_address][message]","Use the quoted ZIP code "+verified.postal+". Changing it requires a new shipping quote; otherwise shipment will be held for review.");}if(sandbox)params.set("integration_identifier","brickecu-sandbox-xqmrtepa");else params.delete("integration_identifier");params.set("consent_collection[terms_of_service]","required");params.set("metadata[brick_checkout_version]","1");params.set("metadata[brick_subtotal]",String(q.amount));params.set("metadata[brick_shipping]",String(q.shipping));params.set("metadata[brick_tax_mode]",env.LIVE_TAX_MODE);if(!sandbox)params.set("payment_method_types[0]","card");if(env.LIVE_TAX_MODE==="stripe_tax"){params.set("line_items[0][price_data][tax_behavior]","exclusive");params.set("shipping_options[0][shipping_rate_data][tax_behavior]","exclusive");}}
  return params;
}
async function readSmallJson(request) {
  if(!request.body) throw Error("body");
  const reader=request.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0,body="";
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>1024){await reader.cancel();throw Error("size");}
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
    return JSON.parse(body);
  } finally {reader.releaseLock();}
}

const validSessionId = id => typeof id==="string" && new RegExp("^cs_"+mode+"_[A-Za-z0-9]{8,250}$").test(id);
const keyFor = env => live?liveKey(env): typeof env.STRIPE_TEST_KEY==="string" && /^rk_test_[A-Za-z0-9]+$/.test(env.STRIPE_TEST_KEY.trim()) ? env.STRIPE_TEST_KEY.trim() : null;
const stripeHeaders = key => ({authorization:"Bearer "+key,"stripe-version":STRIPE_VERSION});
function orderDetails(s){
  if(!s || s.livemode!==providerLive || !validSessionId(s.id) || s.metadata?.environment!==channel || s.currency!=="cad" || s.mode!=="payment") return null;
  const product=s.metadata.product,country=s.metadata.shipping_country;
  if(typeof country!=="string"||!/^[A-Z]{2}$/.test(country))return null;
  const isCart=live&&s.metadata.brick_checkout_version==="2"&&product==="cart";
  const items=isCart?cartSnapshot(s.metadata.brick_cart,country):null;
  if(isCart?!items:!Object.hasOwn(PRODUCTS,product))return null;
  const q=isCart?{name:items.map(x=>x.quantity+" × "+x.name).join(" + "),amount:0,shipping:0}:live?{name:PRODUCTS[product].name,amount:0,shipping:0}:quote(product,country);if(!q)return null;
  let amount=q.amount,shipping=q.shipping,tax=0;
  if(live){if((!isCart&&s.metadata.brick_checkout_version!=="1")||!/^\d{1,8}$/.test(s.metadata.brick_subtotal||"")||!/^\d{1,8}$/.test(s.metadata.brick_shipping||"")||!["stripe_tax","no_collection_confirmed"].includes(s.metadata.brick_tax_mode))return null;amount=Number(s.metadata.brick_subtotal);shipping=Number(s.metadata.brick_shipping);tax=s.total_details?.amount_tax;if(amount<=0||!Number.isSafeInteger(tax)||tax<0||s.total_details?.amount_discount!==0)return null;if(s.metadata.brick_tax_mode==="no_collection_confirmed"&&(tax!==0||s.automatic_tax?.enabled!==false))return null;if(s.metadata.brick_tax_mode==="stripe_tax"&&(s.automatic_tax?.enabled!==true||(s.status==="complete"&&s.automatic_tax?.status!=="complete")))return null;if(s.status==="complete"&&s.payment_status==="paid"){const address=(s.collected_information?.shipping_details||s.shipping_details)?.address;if(address?.country!==s.metadata.shipping_country||!address.line1||!s.customer_details?.email||s.consent?.terms_of_service!=="accepted")return null;}}
  if(isCart&&(items.reduce((n,x)=>n+x.quantity*x.unitAmount,0)!==amount||items.reduce((n,x)=>n+x.quantity*x.unitShipping,0)!==shipping||items.map(x=>x.id+":"+x.service).join(",")!==s.metadata.brick_shipping_service))return null;
  if(!Number.isSafeInteger(s.amount_subtotal)||!Number.isSafeInteger(s.amount_total)||!Number.isSafeInteger(s.total_details?.amount_shipping)||s.amount_subtotal!==amount||s.total_details.amount_shipping!==shipping||s.amount_total!==amount+shipping+tax)return null;
  return {reference:"BE-"+s.id.slice(-12).toUpperCase(),product:q.name,items:items||[{id:product,name:q.name,quantity:1,unitAmount:amount,unitShipping:shipping,service:s.metadata.brick_shipping_service||""}],quantity:items?items.reduce((n,x)=>n+x.quantity,0):1,subtotal:s.amount_subtotal,shipping:s.total_details.amount_shipping,...(live?{tax,shippingReview:!!shippingMismatch(s),shippingService:s.metadata.brick_shipping_service||""}:{}),total:s.amount_total,currency:s.currency,country:s.metadata.shipping_country,state:s.status==="complete"&&s.payment_status==="paid"?(live&&s.metadata.brick_fulfillment==="cancelled"?"cancelled":"paid"):s.status==="expired"?"expired":s.status==="complete"?"pending":"incomplete",test:!providerLive};
}
async function stripeRead(stripeFetch,key,path){
  const response=await stripeFetch("https://api.stripe.com/v1/"+path,{method:"GET",redirect:"manual",headers:stripeHeaders(key),signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw Error("stripe read");
  return response.json();
}
async function confirmation(request,env,stripeFetch){
  if(request.method!=="POST") return json({error:"Method not allowed"},405);
  const origin=new URL(request.url).origin;
  if(!ORIGINS.has(origin)||request.headers.get("origin")!==origin) return json({error:"Origin not allowed"},403);
  const key=keyFor(env); if(!key) return json({error:live?"Payment verification is not configured.":"Test checkout verification is not configured."},503);
  let input;try{input=await readSmallJson(request);}catch{return json({error:"Invalid request"},400);}
  if(!input||!validSessionId(input.sessionId))return json({error:"Missing or invalid order reference."},400);
  try{
    const s=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.sessionId));
    const order=orderDetails(s);
    if(!order||s.id!==input.sessionId)return json({error:"Order could not be verified."},404);
    return json(order);
  }catch{return json({error:"Unable to verify payment with Stripe. Check again before paying twice."},502);}
}
async function signedEvent(request,secret){
  const header=request.headers.get("stripe-signature")||"";
  if(!secret||!secret.startsWith("whsec_")||header.length>4096) return null;
  const parts=header.split(",").map(p=>p.trim().split("="));
  const times=parts.filter(p=>p[0]==="t");
  const ts=times[0]?.[1];
  if(times.length!==1||!/^\d{1,12}$/.test(ts||"")||Math.abs(Date.now()/1000-Number(ts))>300)return null;
  const raw=await request.text(); if(raw.length>262144)return null;
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const message=enc.encode(ts+"."+raw);
  let valid=false;
  for(const p of parts.filter(p=>p[0]==="v1")){
    if(!/^[a-f0-9]{64}$/i.test(p[1]||""))continue;
    const sig=Uint8Array.from(p[1].match(/../g),x=>parseInt(x,16));
    if(await crypto.subtle.verify("HMAC",key,sig,message)){valid=true;break;}
  }
  if(!valid)return null;
  return JSON.parse(raw);
}
async function orderWebhook(request,env,stripeFetch){
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  const key=keyFor(env),secret=webhookSecret(env);
  if(!key||typeof secret!=="string"||!secret.startsWith("whsec_"))return json({error:live?"Payment webhook not configured":"Test webhook not configured"},503);
  let event;try{event=await signedEvent(request,secret);}catch{return json({error:"Invalid signature or payload"},400);}
  if(!event||event.livemode!==providerLive)return json({error:live?"Invalid payment event":"Invalid test event"},400);
  const types=["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed"];
  if(!types.includes(event.type))return json({received:true});
  const id=event.data?.object?.id;
  if(!validSessionId(id)||event.data?.object?.metadata?.environment!==channel)return json({received:true});
  try{
    const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(id));
    const order=orderDetails(session);
    if(!order||session.id!==id)return json({error:"Order validation failed"},400);
    // Stripe itself is the durable test order record. Never overwrite a shipping state on retries.
    if(order.state!=="paid")return json({received:true,state:order.state});
    const response=await stripeFetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(id),{
      method:"POST",redirect:"manual",headers:{...stripeHeaders(key),"content-type":"application/x-www-form-urlencoded","idempotency-key":"brick-paid-"+id},
      body:new URLSearchParams({"metadata[brick_verified_paid]":"1","metadata[brick_order_reference]":order.reference}),signal:AbortSignal.timeout(15000)
    });
    if(!response.ok)throw Error("stripe write");
    const emailOrder={...order,id:session.id,email:sandbox?env.ORDER_ACCESS_EMAIL:session.customer_details?.email||""};
    const merchant=live?await notifyMerchantOrder(emailOrder,env):null;
    const held=live&&shippingMismatch(session);
    const notification=held?{state:"shipping_hold"}:await customerConfirmation(emailOrder,env);
    // Separate persistent claims permit retry of either message without duplicating the other.
    const retry=[notification,merchant].some(n=>n&&(["retryable","unavailable"].includes(n.state)||live&&n.state==="not_configured"));
    return json({received:true,state:"paid",notification:notification.state,...(merchant?{merchantNotification:merchant.state}:{}),...(held?{shippingReview:true}:{})},retry?503:200);
  }catch{return json({error:"Order verification unavailable; retry delivery"},502);}
}


function adminOrder(session,ownerEmail=""){
 const order=orderDetails(session);
 if(!order||!["paid","cancelled"].includes(order.state))return null;
 const shipping=session.collected_information?.shipping_details||session.shipping_details||{};
 const address=shipping.address||{};
 return {...order,webhookVerified:session.metadata.brick_verified_paid==="1",id:session.id,created:session.created,customer:shipping.name||session.customer_details?.name||"",email:sandbox?ownerEmail:session.customer_details?.email||"",address:{line1:address.line1||"",line2:address.line2||"",city:address.city||"",state:address.state||"",postal_code:address.postal_code||"",country:address.country||""},refundStatus:live?session.metadata.brick_refund_status||"":"",fulfillment:["ready_to_pack","packed","shipped","cancelled"].includes(session.metadata.brick_fulfillment)?session.metadata.brick_fulfillment:"ready_to_pack",carrier:session.metadata.brick_carrier||"",tracking:session.metadata.brick_tracking||""};
}
async function paymentReview(session,stripeFetch,key,forRefund=false){
 if(live&&session.metadata?.brick_fulfillment==="cancelled")return {state:"refunded",reason:"Order cancelled; do not dispatch"};
 if(live&&!forRefund&&shippingMismatch(session))return {state:"review_required",reason:"Shipping ZIP differs from the quoted ZIP; hold fulfillment and arrange corrected shipping or refund."};
 const paymentId=typeof session.payment_intent==="string"?session.payment_intent:session.payment_intent?.id;
 if(typeof paymentId!=="string"||!/^pi_[A-Za-z0-9]+$/.test(paymentId))return {state:"review_required",reason:"PaymentIntent missing"};
 const intent=await stripeRead(stripeFetch,key,"payment_intents/"+encodeURIComponent(paymentId)+"?expand%5B%5D=latest_charge");
 const charge=intent.latest_charge;
 if(intent.id!==paymentId||intent.livemode!==providerLive||intent.status!=="succeeded"||intent.currency!=="cad"||intent.amount_received!==session.amount_total||!charge||typeof charge!=="object"||charge.livemode!==providerLive||charge.payment_intent!==paymentId||charge.currency!=="cad"||charge.amount!==session.amount_total||charge.paid!==true||charge.captured!==true||!Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||typeof charge.disputed!=="boolean"||typeof charge.refunded!=="boolean")return {state:"review_required",reason:"Payment or charge could not be verified"};
 if(charge.disputed)return {state:"disputed",reason:"Payment dispute flagged by Stripe"};
 if(charge.refunded||charge.amount_refunded>0)return {state:"refunded",reason:"Full or partial refund detected",amountRefunded:charge.amount_refunded,paymentId,fullyRefunded:charge.refunded===true&&charge.amount_refunded===session.amount_total};
 return {state:"clear",reason:"Paid and captured; no refund or dispute indicated by Stripe",paymentId};
}

async function mutation(env,id,action,token,hold=false){
 if(!env.SHIPPING_NOTIFICATIONS)return false;
 try{
  const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName(id));
  const res=await stub.fetch("https://shipping.internal/mutation",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,token,hold})});
  return res.ok&&(await res.json()).ok===true;
 }catch{return false;}
}
const refundKey=env=>typeof env.STRIPE_REFUND_KEY==="string"&&(sandbox?/^rk_test_[A-Za-z0-9]+$/:/^rk_live_[A-Za-z0-9]+$/).test(env.STRIPE_REFUND_KEY.trim())?env.STRIPE_REFUND_KEY.trim():null;
async function cancelOrder(input,env,stripeFetch,key,customer=false){
 if(!validSessionId(input.id)||input.confirm!==true||typeof input.reference!=="string")return json({error:"Verified cancellation and order reference required."},400);
 const rk=refundKey(env);if(env.LIVE_REFUNDS_ENABLED!=="true"||!rk)return json({error:"Refund automation is not enabled."},503);
 const token=crypto.randomUUID();
 let resumed=false;
 if(!await mutation(env,input.id,"begin",token)){
  // Only the explicitly confirmed sandbox cancellation may reclaim a held test order.
  if(customer||!sandbox||!await mutation(env,input.id,"resume_sandbox",token))return json({error:"Order locked for another operation or manual reconciliation."},409);
  resumed=true;
 }
 let hold=resumed;
 try{
  const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id)),order=adminOrder(session,env.ORDER_ACCESS_EMAIL);
  if(!order||session.id!==input.id||order.reference!==input.reference)return json({error:"Order not verified."},404);
  if(order.state!=="paid"||!["ready_to_pack","packed"].includes(order.fulfillment)||order.tracking||order.carrier)return json({error:"Order not eligible for automatic pre-dispatch refund; review manually."},409);
  const review=await paymentReview(session,stripeFetch,key,true);
  let refund,reconciled=false;
  if(review.state==="refunded"&&review.fullyRefunded){
   hold=true;
   // Reconcile only a single, successful full refund explicitly linked to this order.
   const list=await stripeRead(stripeFetch,rk,"refunds?payment_intent="+encodeURIComponent(review.paymentId)+"&limit=100");
   if(list.has_more!==false||!Array.isArray(list.data)||list.data.length!==1)return json({error:"Refund history requires manual review; order locked."},409);
   refund=list.data[0];
   if(refund?.status!=="succeeded"||refund.metadata?.brick_order_reference!==order.reference)return json({error:"Existing refund cannot be automatically linked to this order; order locked."},409);
   reconciled=true;
  }else{
   if(review.state!=="clear")return json({error:"Refund blocked: "+review.reason},409);
   hold=true;
   const response=await stripeFetch("https://api.stripe.com/v1/refunds",{method:"POST",redirect:"manual",headers:{...stripeHeaders(rk),"content-type":"application/x-www-form-urlencoded","idempotency-key":"brick-cancel-"+input.id},body:new URLSearchParams({payment_intent:review.paymentId,amount:String(order.total),reason:"requested_by_customer","metadata[brick_order_reference]":order.reference}),signal:AbortSignal.timeout(15000)});
  if(!response.ok){
   let detail;try{detail=(await response.json())?.error;}catch{}
   const safe=v=>typeof v==="string"&&/^[a-zA-Z0-9_.\[\]-]{1,100}$/.test(v)?v:null;
   const requestId=safe(response.headers.get("request-id"));
   const code=safe(detail?.code)||safe(detail?.type),param=safe(detail?.param);
   const info=["Stripe HTTP "+response.status,code,param?"parameter "+param:null,requestId?"request "+requestId:null].filter(Boolean).join(" | ");
   return json({error:"Refund rejected or unconfirmed ("+info+"). Order locked."+(code==="approval_required"?" Stripe approval is pending; do not submit another refund while it is unresolved.":response.status===403?" Check the restricted key's refund write permission.":"")+(sandbox?" After correcting the issue, retry this sandbox order; payment is reverified and the same idempotency key reused.":" Review Stripe before reconciliation."),stripeStatus:response.status},502);
  }
   refund=await response.json();
  }
  if(!/^re_[A-Za-z0-9]+$/.test(refund?.id||"")||refund.amount!==order.total||refund.currency!=="cad"||refund.payment_intent!==review.paymentId||!["pending","succeeded"].includes(refund.status))return json({error:"Refund outcome requires manual review; order locked."},502);
  const updated=await stripeFetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(input.id),{method:"POST",redirect:"manual",headers:{...stripeHeaders(key),"content-type":"application/x-www-form-urlencoded","idempotency-key":"brick-cancel-record-"+input.id},body:new URLSearchParams({"metadata[brick_fulfillment]":"cancelled","metadata[brick_refund_id]":refund.id,"metadata[brick_refund_status]":refund.status}),signal:AbortSignal.timeout(15000)});
  if(!updated.ok)return json({error:"Refund submitted but order record update failed. Order locked; reconcile in Stripe."},502);
  const result=adminOrder(await updated.json(),env.ORDER_ACCESS_EMAIL);if(!result||result.id!==input.id||result.fulfillment!=="cancelled")return json({error:"Refund submitted; order record requires reconciliation."},502);
  hold=false; // Persisted cancellation prevents any future dispatch or refund.
  const [owner,customer]=await Promise.all([notifyRefundOwner(result,env),notifyRefundCustomer(result,env)]);
  return json({test:!providerLive,order:result,refundStatus:refund.status,reconciled,notifications:{owner,customer}});
 }catch{return json({error:hold?"Refund outcome uncertain; order locked. Review Stripe.":"Unable to verify order; no refund submitted."},502);}
 finally{await mutation(env,input.id,"finish",token,hold);}
}
// Per-order random bearer credentials are stored in the existing durable object.
// Public customer routes never expose the owner API, address, email, payment ID or notification diagnostics.
async function manageToken(env,id,action,token){
 if(!env.SHIPPING_NOTIFICATIONS)return null;
 try{
  const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName(id));
  const result=await stub.fetch("https://shipping.internal/manage-token",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,token})});
  if(!result.ok)return null;
  return await result.json();
 }catch{return null;}
}
async function customerConfirmation(order,env){
 if(!live||!gmailConfigured(env))return notifyConfirmation(order,env);
 const issued=await manageToken(env,order.id,"issue");
 if(!/^[a-f0-9]{64}$/.test(issued?.token||""))return {state:"unavailable"};
 const manageUrl="https://brickecu.com/manage-order"+(sandbox?"-test":"")+"#"+order.id+"."+issued.token;
 return notifyConfirmation({...order,manageUrl},env);
}
function customerView(order,eligible,locked=false,review=""){
 return {test:!providerLive,reference:order.reference,product:order.product,items:order.items,quantity:order.quantity,total:order.total,currency:order.currency,fulfillment:order.fulfillment,carrier:order.carrier,tracking:order.tracking,refundStatus:order.refundStatus||"",canCancel:eligible,underReview:locked,review};
}
async function customerManage(request,env,stripeFetch){
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 if(new URL(request.url).origin!=="https://brickecu.com"||request.headers.get("origin")!=="https://brickecu.com")return json({error:"Origin not allowed"},403);
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return json({error:"JSON required"},415);
 // Use the existing rate-limit binding with a separate key namespace.
 const limiter=env.CHECKOUT_QUOTE_LIMIT;
 if(typeof limiter?.limit!=="function")return json({error:"Order portal temporarily unavailable."},503);
 try{const result=await limiter.limit({key:"manage:"+ (request.headers.get("cf-connecting-ip")||"unknown")});if(result?.success!==true)return json({error:"Too many requests or service unavailable. Try again shortly."},result?.success===false?429:503);}catch{return json({error:"Order portal temporarily unavailable."},503);}
 let input;try{input=await readSmallJson(request);}catch{return json({error:"Invalid request"},400);}
 if(!input||!["view","cancel"].includes(input.action)||!validSessionId(input.id)||typeof input.token!=="string"||!/^[a-f0-9]{64}$/.test(input.token)||input.action==="cancel"&&input.confirm!==true)return json({error:"Invalid order link or request."},400);
 const access=await manageToken(env,input.id,"verify",input.token);
 if(access?.ok!==true)return json({error:"This order link is invalid or unavailable."},403);
 const key=keyFor(env);if(!key)return json({error:"Order portal temporarily unavailable."},503);
 try{
  const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
  const order=adminOrder(session,env.ORDER_ACCESS_EMAIL);
  if(!order||session.id!==input.id)return json({error:"Order unavailable."},404);
  const review=order.fulfillment==="cancelled"?null:await paymentReview(session,stripeFetch,key,true);
  const eligible=order.state==="paid"&&["ready_to_pack","packed"].includes(order.fulfillment)&&!order.carrier&&!order.tracking&&!access.locked&&review?.state==="clear"&&env.LIVE_REFUNDS_ENABLED==="true"&&!!refundKey(env);
  if(input.action==="view")return json(customerView(order,eligible,!!access.locked,review?.state==="refunded"?"A refund has been detected; contact Brick ECU if the order status has not updated.":""));
  if(!eligible)return json({error:"This order cannot be cancelled online. It may be shipped, already refunded, or under review. Contact Brick ECU."},409);
  const response=await cancelOrder({id:input.id,reference:order.reference,confirm:true},env,stripeFetch,key,true);
  if(!response.ok)return json({error:"Cancellation could not be confirmed. Do not submit another refund; contact Brick ECU if the order is under review."},response.status);
  const result=await response.json();
  if(!result.order||result.order.fulfillment!=="cancelled")return json({error:"Cancellation status unavailable. Contact Brick ECU."},502);
  return json(customerView(result.order,false));
 }catch{return json({error:"Order service unavailable. Try again or contact Brick ECU."},502);}
}
async function adminOrders(request,env,stripeFetch){
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 const origin=new URL(request.url).origin;
 if(origin!==ORDER_ORIGIN||request.headers.get("origin")!==origin)return json({error:"Origin not allowed"},403);
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return json({error:"JSON required"},415);
 let input;try{input=await readSmallJson(request);}catch{return json({error:"Invalid request"},400);}
 if(input?.action==="gmail_status")return json({test:!providerLive,configured:gmailConfigured(env)&&!!env.SHIPPING_NOTIFICATIONS,storage:!!env.SHIPPING_NOTIFICATIONS,health:await gmailHealth(env)});
 if(live&&input?.action==="preflight")return json({test:!providerLive,refundKeyConfigured:!!refundKey(env),refundEnabled:env.LIVE_REFUNDS_ENABLED==="true",refundReady:env.LIVE_REFUNDS_ENABLED==="true"&&!!refundKey(env),checks:launchChecks(env),available:available(env),shippingDraft:approvedRates(env),build:LIVE_BUILD,deployment:env.CF_VERSION_METADATA?.id??null});
 if(live&&input?.action==="canadapost_check")return json({test:!providerLive,canadaPost:await canadaPostHealth(env)});
 if(live&&input?.action==="canadapost_rate_preview")return json({test:!providerLive,preview:await storeShippingQuote(input,env)});
 if(live&&input?.action==="connection_check"){
   const stripeKey=keyFor(env),secret=webhookSecret(env);
   const checkStripe=async()=>{if(!stripeKey)return "missing";try{const list=await stripeRead(stripeFetch,stripeKey,"checkout/sessions?limit=1");return Array.isArray(list.data)?"connected":"unexpected_response";}catch{return "failed";}};
   const checkSignature=async()=>{if(typeof secret!=="string"||!secret.startsWith("whsec_"))return "missing";try{
     const body=JSON.stringify({livemode:providerLive,type:"brick.internal.signature_check"}),ts=String(Math.floor(Date.now()/1000)),enc=new TextEncoder();
     const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
     const signature=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",k,enc.encode(ts+"."+body))),b=>b.toString(16).padStart(2,"0")).join("");
     const req=s=>new Request("https://brickecu.com/api/checkout-live/webhook",{method:"POST",headers:{"stripe-signature":"t="+ts+",v1="+s},body});
     const good=await signedEvent(req(signature),secret),bad=await signedEvent(req("0".repeat(64)),secret);
     return good?.type==="brick.internal.signature_check"&&!bad?"local_signature_ok":"failed";
   }catch{return "failed";}};
   const [stripe,gmail,webhookSignature]=await Promise.all([checkStripe(),gmailHealth(env),checkSignature()]);
   return json({test:!providerLive,build:LIVE_BUILD,stripe,gmail,webhookSignature,notificationStorage:!!env.SHIPPING_NOTIFICATIONS,providerDeliveryVerified:env.LIVE_WEBHOOK_VERIFIED==="true"});
 }
 const key=keyFor(env);if(!key)return json({error:live?"Live Stripe is not connected yet. No live orders can be retrieved.":"Test key missing"},503);
 try{
  if(live&&input?.action==="cancel_order")return cancelOrder(input,env,stripeFetch,key);
  if(input?.action==="list"){
   if(input.cursor&&!validSessionId(input.cursor))return json({error:"Invalid cursor"},400);
   const query=new URLSearchParams({limit:"50",status:"complete"});
   if(input.cursor)query.set("starting_after",input.cursor);
   const list=await stripeRead(stripeFetch,key,"checkout/sessions?"+query);
   if(!Array.isArray(list.data))throw Error("list");
   return json({test:!providerLive,webhookConfigured:typeof webhookSecret(env)==="string"&&webhookSecret(env).startsWith("whsec_"),orders:list.data.map(s=>adminOrder(s,env.ORDER_ACCESS_EMAIL)).filter(Boolean),next:list.has_more&&list.data.length?list.data.at(-1).id:null});
  }
  if(input?.action==="notification_status"){
   if(!validSessionId(input.id))return json({error:"Invalid order reference"},400);
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   if(session.id!==input.id||!adminOrder(session,env.ORDER_ACCESS_EMAIL))return json({error:"No paid order"},404);
   return json({test:!providerLive,notifications:await notificationStatus(input.id,env)});
  }
  if(input?.action==="confirmation_email"){
   if(!validSessionId(input.id))return json({error:"Invalid order reference"},400);
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   const order=adminOrder(session,env.ORDER_ACCESS_EMAIL);
   if(session.id!==input.id||!order)return json({error:"A paid order is required"},409);
   const review=await paymentReview(session,stripeFetch,key);if(review.state!=="clear")return json({error:"Notification blocked: "+review.reason},409);
   return json({test:!providerLive,notification:await customerConfirmation(order,env),...(live?{merchantNotification:await notifyMerchantOrder(order,env)}:{})});
  }
  if(input?.action==="packing_email"){
   if(!validSessionId(input.id))return json({error:"Invalid order reference"},400);
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   const order=adminOrder(session,env.ORDER_ACCESS_EMAIL);
   if(session.id!==input.id||!order||order.fulfillment!=="packed")return json({error:"A packed order awaiting shipment is required"},409);
   const review=await paymentReview(session,stripeFetch,key);if(review.state!=="clear")return json({error:"Notification blocked: "+review.reason},409);
   return json({test:!providerLive,notification:await notifyPacking(order,env)});
  }
  if(input?.action==="shipping_email"){
   if(!validSessionId(input.id))return json({error:"Invalid order reference"},400);
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   const order=adminOrder(session,env.ORDER_ACCESS_EMAIL);
   if(session.id!==input.id||!order||order.fulfillment!=="shipped"||!order.carrier||!order.tracking)return json({error:"A shipped order with tracking is required"},409);
   const review=await paymentReview(session,stripeFetch,key);if(review.state!=="clear")return json({error:"Notification blocked: "+review.reason},409);
   return json({test:!providerLive,notification:await notifyShipping(order,env)});
  }
  if(input?.action==="review"){
   if(!validSessionId(input.id))return json({error:"Invalid order reference"},400);
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   if(session.id!==input.id||!adminOrder(session,env.ORDER_ACCESS_EMAIL))return json({error:live?"No paid order":"No paid test order"},404);
   return json({test:!providerLive,review:await paymentReview(session,stripeFetch,key)});
  }
  if(input?.action==="update"){
   if(!validSessionId(input.id)||!["ready_to_pack","packed","shipped"].includes(input.fulfillment)||typeof input.carrier!=="string"||typeof input.tracking!=="string"||input.carrier.length>80||input.tracking.length>480||/[\r\n]/.test(input.carrier+input.tracking))return json({error:"Invalid shipping details"},400);
   if(input.fulfillment==="shipped"&&(!input.carrier.trim()||!input.tracking.trim()))return json({error:"Carrier and tracking number required"},400);
   const token=live?crypto.randomUUID():null;
   if(live&&!await mutation(env,input.id,"begin",token))return json({error:"Order locked; reconcile before fulfillment."},409);
   let hold=false;try{
   const session=await stripeRead(stripeFetch,key,"checkout/sessions/"+encodeURIComponent(input.id));
   const current=adminOrder(session,env.ORDER_ACCESS_EMAIL);
   if(session.id!==input.id||!current)return json({error:live?"No verified paid order":"No verified paid test order"},404);
   if(live&&(current.state!=="paid"||current.fulfillment==="cancelled"||current.fulfillment==="shipped"&&input.fulfillment!=="shipped"))return json({error:"Cancelled or shipped orders cannot be reopened."},409);
   if(live&&current.quantity>1&&input.fulfillment==="shipped"){const tracking=input.tracking.split(",").map(x=>x.trim());if(tracking.length!==current.quantity||new Set(tracking).size!==tracking.length||tracking.some(x=>!x||x.length>45||!/^[A-Za-z0-9-]+$/.test(x)))return json({error:"Enter one unique tracking number per parcel, separated by commas."},400);}
   if(input.fulfillment==="packed"||input.fulfillment==="shipped"){const review=await paymentReview(session,stripeFetch,key);if(review.state!=="clear")return json({error:"Fulfillment blocked: "+review.reason},409);}
   hold=live;
   const response=await stripeFetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(input.id),{method:"POST",redirect:"manual",headers:{...stripeHeaders(key),"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({"metadata[brick_fulfillment]":input.fulfillment,"metadata[brick_carrier]":input.carrier.trim(),"metadata[brick_tracking]":input.tracking.trim()}),signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error("update");
   const updated=adminOrder(await response.json(),env.ORDER_ACCESS_EMAIL);if(!updated||updated.id!==input.id||updated.fulfillment!==input.fulfillment)throw Error("update response");
   hold=false;
   const notification=updated.fulfillment==="shipped"?await notifyShipping(updated,env):updated.fulfillment==="packed"?await notifyPacking(updated,env):null;
   return json({test:!providerLive,order:updated,notification});
   }finally{if(live)await mutation(env,input.id,"finish",token,hold);}
  }
  return json({error:"Invalid action"},400);
 }catch{return json({error:"Stripe order service unavailable. Check permissions and try again."},502);}
}

async function handleRequest(request,env,stripeFetch=(url,init)=>globalThis.fetch(url,init),accessFetch=(url,init)=>globalThis.fetch(url,init),carrierFetch=(url,init)=>globalThis.fetch(url,init)) {
  const url=new URL(request.url);
  if(live&&url.pathname===prefix+"/manage")return customerManage(request,env,stripeFetch);
  if(sandbox){
   const p=url.pathname;
   if(p===prefix+"/webhook"&&url.origin==="https://brickecu.com")return orderWebhook(request,env,stripeFetch);
   if(url.origin!==ORDER_ORIGIN)return json({error:"Not found"},404);
   if(await orderAccessResult(request,env,accessFetch)!=="OK")return json({error:"Access denied"},403);
   if(p===prefix+"/admin"){
    let body;try{body=await readSmallJson(request.clone());}catch{return json({error:"Invalid request"},400);}
    if(["canadapost_check","canadapost_rate_preview"].includes(body?.action))return json({error:"Sandbox cannot access carrier APIs"},403);
    return adminOrders(request,env,stripeFetch);
   }
   if(p===prefix+"/confirmation")return confirmation(request,env,stripeFetch);
   if(p===prefix+"/options"&&request.method==="GET")return json(sandboxOptions(env));
   if(p===prefix+"/session"||p===prefix+"/quote"){ /* use shared checkout creation below */ }
   else if(request.method==="GET"&&["/sandbox","/sandbox-cart","/cart-sandbox.js",page,"/checkout-sandbox.js","/order-desk-sandbox","/order-desk-sandbox.js"].includes(p)){
    const isDesk=p.startsWith("/order-desk-sandbox"),isJs=p.endsWith(".js"),isCart=["/sandbox","/sandbox-cart","/cart-sandbox.js"].includes(p);
    let body;
    if(isDesk){
     body=isJs?liveDeskJs:liveDeskHtml;
     body=body.replaceAll("/api/checkout-live/","/api/checkout-sandbox/").replaceAll("/order-desk-live","/order-desk-sandbox").replaceAll("data.test!==false","data.test!==true").replaceAll("d.test!==false","d.test!==true");
     if(!isJs)body=body.replace("Order management","SANDBOX — Order management").replace("</main>",'<p>TEST ONLY — no real payment or shipment. <a href="/sandbox">Open sandbox cart</a></p></main>');
    }else{
     const asset=await env.ASSETS.fetch(new Request(ORDER_ORIGIN+(isCart?(isJs?"/cart.js":"/cart.html"):(isJs?"/checkout-live.js":"/checkout-live.html"))));
     if(!asset.ok)return json({error:"Sandbox asset unavailable"},502);
     body=(await asset.text()).replaceAll("/api/checkout-live/","/api/checkout-sandbox/").replaceAll("/checkout-live.js","/checkout-sandbox.js").replaceAll("/cart.js","/cart-sandbox.js").replaceAll("/checkout-live.html","/checkout-sandbox.html").replaceAll("/cart.html","/sandbox-cart").replaceAll("brick-cart-live-v1","brick-cart-sandbox-v1").replaceAll("order.test!==false","order.test!==true").replaceAll("data.test!==false","data.test!==true").replaceAll("d.test!==false","d.test!==true").replaceAll("reply.test!==false","reply.test!==true").replaceAll("q.test!==false","q.test!==true").replace('status.textContent="Online orders are not open yet.";','status.textContent="Sandbox not ready: "+(data.missing?.join("; ")||"check sandbox configuration");');
     if(!isJs)body=body.replace("<body class=\"brick-hub\">",'<body class="brick-hub" data-checkout-options="'+encodeURIComponent(JSON.stringify(sandboxOptions(env)))+'">').replace('href="https://brickecu.com/">Continue shopping</a>','href="/sandbox-cart#cart-catalog">Add more test products</a>').replace('href="https://brickecu.com/index.html">Back to store</a>','href="/sandbox-cart">Back to sandbox cart</a>').replace("<h1>Checkout</h1>","<h1>Sandbox checkout</h1>").replace("Order Brick ECU","SANDBOX — TEST ONLY").replace("Shopping cart","Sandbox shopping cart").replace("Brick ECU · Store","TEST ONLY — No real money").replace("Brick ECU · Preorder","TEST ONLY — No real money").replace("Brick ECU · Order","TEST ONLY — Sandbox order").replace("</main>",'<p><a href="/order-desk-sandbox">Sandbox order dashboard</a></p></main>');
    }
    return new Response(body,{headers:{"content-type":isJs?"text/javascript; charset=utf-8":"text/html; charset=utf-8","cache-control":"private, no-store","x-robots-tag":"noindex, nofollow","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"}});
   }else return json({error:"Not found"},404);
  }
  const deskPath=url.pathname==="/order-desk-"+mode+".html"||url.pathname==="/order-desk-"+mode||url.pathname==="/order-desk-"+mode+".js"||url.pathname==="/order-desk.css"||url.pathname===prefix+"/admin"||url.pathname==="/live"||url.pathname==="/test";
  if(!sandbox&&(deskPath||url.origin===ORDER_ORIGIN)){
    if(url.origin!==ORDER_ORIGIN)return json({error:"Not found"},404);
    const access=await orderAccessResult(request,env,accessFetch);
    if(access!=="OK")return json({error:"Access denied",code:access,build:"private-order-desk-v20"},403);
    if(url.pathname===prefix+"/admin")return adminOrders(request,env,stripeFetch);
    if(request.method!=="GET"&&request.method!=="HEAD")return json({error:"Method not allowed"},405);
    const headers={"cache-control":"private, no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"};
    if((live?["/","/live"].includes(url.pathname):url.pathname==="/test")||url.pathname==="/order-desk-"+mode+".html"||url.pathname==="/order-desk-"+mode)return new Response(request.method==="HEAD"?null:(live?liveDeskHtml:deskHtml),{headers:{...headers,"content-type":"text/html; charset=utf-8"}});
    if(url.pathname==="/order-desk.css")return new Response(request.method==="HEAD"?null:deskCss,{headers:{...headers,"content-type":"text/css; charset=utf-8"}});
    if(url.pathname==="/order-desk-"+mode+".js")return new Response(request.method==="HEAD"?null:(live?liveDeskJs:deskJs),{headers:{...headers,"content-type":"text/javascript; charset=utf-8"}});
    if(["/site.css","/guide-theme.css","/brick-products.css","/checkout.css","/assets/brickos-approved.webp","/assets/big-brick-approved.webp"].includes(url.pathname))return env.ASSETS.fetch(request);
    return json({error:"Not found"},404);
  }
  if(!url.pathname.startsWith(prefix+"/")) return env.ASSETS.fetch(request);
  if(url.pathname===prefix+"/options"&&request.method==="GET") return json(options(env));
  if(url.pathname===prefix+"/status"&&request.method==="GET") {
    if(live)return json({available:available(env),testOnly:false,build:LIVE_BUILD});
    const value=env.STRIPE_TEST_KEY;
    const state=typeof value!=="string"||!value.trim()?"missing":/^rk_test_[A-Za-z0-9]+$/.test(value.trim())?"present":"invalid_format";
    return json({build:"private-order-desk-v20",deployment:env.CF_VERSION_METADATA?.id??null,testKeyBinding:state,testOnly:true});
  }
  if(url.pathname===prefix+"/confirmation")return confirmation(request,env,stripeFetch);
  if(url.pathname===prefix+"/webhook")return orderWebhook(request,env,stripeFetch);
  if(live&&url.pathname===prefix+"/quote"){
   if(request.method!=="POST")return json({error:"Method not allowed"},405);
   if(!ORIGINS.has(url.origin)||request.headers.get("origin")!==url.origin)return json({error:"Origin not allowed"},403);
   if(!available(env))return json({error:"Online orders are not open yet."},503);
   const limit=await checkoutRateLimit(request,env,"quote");if(limit)return limit;
   if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))return json({error:"JSON required"},415);
   let input;try{input=await readSmallJson(request);}catch{return json({error:"Invalid request"},400);}
   if(!input||!["country,postal,product","country,items,postal"].includes(Object.keys(input).sort().join(",")))return json({error:"Invalid request fields"},400);
   const items=Object.hasOwn(input,"items")?cartItems(input.items):null;
   if(Object.hasOwn(input,"items")&&(!items||items.some(x=>!sellable(x.id))))return json({error:"Invalid cart; maximum 10 units."},400);
   const q=items?await cartQuote(items,input.country,input.postal,env,carrierFetch):await currentQuote(input,env,carrierFetch);return q?json({test:!providerLive,...q}):json({error:"No tracked shipping quote available for this destination."},422);
  }
  if(url.pathname!==prefix+"/session") return json({error:"Not found"},404);
  if(request.method!=="POST") return json({error:"Method not allowed"},405);
  if(!ORIGINS.has(url.origin)||request.headers.get("origin")!==url.origin) return json({error:"Origin not allowed"},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")) return json({error:"JSON required"},415);
  if(live&&!available(env))return json({error:"Online orders are not open yet."},503);
  if(live){const limit=await checkoutRateLimit(request,env,"session");if(limit)return limit;}
  const rawKey=live?env.STRIPE_LIVE_KEY:env.STRIPE_TEST_KEY;
  if(typeof rawKey!=="string"||!rawKey.trim()) return json({error:live?"Live payment configuration missing. No payment created.":"STRIPE_TEST_KEY binding missing or empty in the active Worker deployment. No payment created."},503);
  const key=rawKey.trim();
  if(!(providerLive?/^(?:rk|sk)_live_[A-Za-z0-9]+$/:/^rk_test_[A-Za-z0-9]+$/).test(key)) return json({error:live?"Live payment configuration invalid. No payment created.":"STRIPE_TEST_KEY binding exists but is not a valid restricted test key format. No payment created."},503);
  let input;
  try {input=await readSmallJson(request);} catch {return json({error:"Invalid request"},400);}
  if(!input||Array.isArray(input)||typeof input!=="object")return json({error:"Invalid request fields"},400);
  const isCart=live&&Object.hasOwn(input,"items"),items=isCart?cartItems(input.items):null;
  if(isCart?items?.some(x=>!sellable(x.id)):!sellable(input.product))return json({error:"Product unavailable."},400);
   const expected=live&&input.country!=="CA"?(isCart?"country,items,postal,requestId,service,shipping":"country,postal,product,requestId,service,shipping"):(isCart?"country,items,requestId":"country,product,requestId");
  if(Object.keys(input).sort().join(",")!==expected||isCart&&!items)return json({error:"Invalid request fields or cart (maximum 10 units)"},400);
  if(typeof input.requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId)) return json({error:"Invalid request ID"},400);
  let verified=null;
  if(isCart)verified=await cartQuote(items,input.country,input.postal,env,carrierFetch);
  if(isCart&&!verified)return json({error:"No tracked shipping quote available. No payment created."},422);
  if(live&&input.country!=="CA"){
   if(!isCart)verified=await currentQuote(input,env,carrierFetch);
   if(!verified)return json({error:"No tracked shipping quote available. No payment created."},422);
   if(verified.shipping!==input.shipping||verified.service!==input.service)return json({error:"Shipping price changed. Request a fresh quote before continuing.",code:"quote_changed"},409);
  }
  const params=isCart?cartParams(items,input.country,url.origin,env,verified):checkoutParams(input.product,input.country,url.origin,env,verified);
  if(!params) return json({error:"Unsupported product or destination; other destinations require an individual quote."},400);
  try {
    const response=await stripeFetch("https://api.stripe.com/v1/checkout/sessions",{
      method:"POST",redirect:"manual",
      headers:{authorization:"Bearer "+key,"stripe-version":STRIPE_VERSION,"content-type":"application/x-www-form-urlencoded",
        "idempotency-key":"brickecu-"+channel+"-"+(isCart?items.map(x=>x.id+x.quantity).join("-"):input.product)+"-"+input.country+"-"+input.requestId},
      body:params,signal:AbortSignal.timeout(15000)
    });
    if(response.status>=300&&response.status<400) return json({error:"Stripe returned an unexpected redirect; blocked without forwarding credentials.",stripeStatus:response.status},502);
    let session;
    try {session=await response.json();} catch {return json({error:"Stripe returned a non-JSON response (HTTP "+response.status+").",stripeStatus:response.status},502);}
    if(!response.ok) {
      const code=session?.error?.code;
      const safeCode=typeof code==="string"&&/^[a-z0-9_]{1,64}$/.test(code)?code:null;
      return json({error:"Stripe rejected checkout (HTTP "+response.status+(safeCode?", "+safeCode:"")+"). Check Stripe Workbench logs.",stripeStatus:response.status},502);
    }
    if(session.livemode!==providerLive||typeof session.id!=="string"||!session.id.startsWith("cs_"+mode+"_")||typeof session.url!=="string") return json({error:"Unexpected checkout response; no redirect."},502);
    const destination=new URL(session.url);
    if(destination.protocol!=="https:"||destination.hostname!=="checkout.stripe.com"||destination.port||destination.username||destination.password) return json({error:"Unexpected checkout host"},502);
    return json({url:session.url,test:!providerLive});
  } catch(e) {
    const kind=e?.name==="TimeoutError"||e?.name==="AbortError"?"timeout":e?.name==="TypeError"?"transport type error":"transport failure";
    return json({error:"Stripe request failed: "+kind+". Retry with the same request."},502);
  }
}

return {handleRequest,checkoutParams};
}
const testCheckout=makeCheckout(false),liveCheckout=makeCheckout(true),sandboxCheckout=makeCheckout(true,true);
export const checkoutParams=testCheckout.checkoutParams;
export const liveCheckoutParams=liveCheckout.checkoutParams;
export async function handleRequest(request,env,stripeFetch,accessFetch,carrierFetch){const url=new URL(request.url),path=url.pathname;const live=(url.origin===ORDER_ORIGIN&&path==="/")||path.startsWith('/api/checkout-live/')||['/live','/order-desk-live','/order-desk-live.html','/order-desk-live.js'].includes(path);return (live?liveCheckout:testCheckout).handleRequest(request,env,stripeFetch,accessFetch,carrierFetch);}
// Production entry point never dispatches to test checkout or test order management.
export async function productionRequest(request,env,stripeFetch,accessFetch,carrierFetch){
 const url=new URL(request.url),path=url.pathname;
 if(path.startsWith("/api/account/")||path==="/api/account")return customerAccountRequest(request,env);
 if(["/account","/account/","/account.html"].includes(path))return customerAccountPage(request,env);
 // Retired storefront pages remain in source control, not in the public deployment.
 if(["/ecu.html","/ecu","/products/big-brick.html","/products/big-brick","/docs/big-brick.html","/docs/big-brick","/docs/big-brick-pinout.html","/docs/big-brick-pinout","/docs/engine-setup.html","/docs/engine-setup","/docs/compatibility.html","/docs/compatibility","/docs/downloads.html","/docs/downloads","/docs/software.html","/docs/software","/docs/planning.html","/docs/planning","/docs/research-status.html","/docs/research-status","/docs/visual-library.html","/docs/visual-library","/docs/wiring-examples.html","/docs/wiring-examples"].includes(path.replace(/\/$/,""))&&["GET","HEAD"].includes(request.method))return new Response(null,{status:302,headers:{location:"/products/brickos.html","cache-control":"no-store"}});
 if(url.origin!==ORDER_ORIGIN&&/^\/assets\/big-brick/i.test(path))return json({error:"Not found"},404);
 if(path==="/api/compatibility/share")return compatibilityShare(request,env);
 if(["/playground/","/playground/index.html","/playground"].includes(path)&&["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)&&["GET","HEAD"].includes(request.method)){
  const asset=await env.ASSETS.fetch(request);if(!asset.ok)return asset;
  const h=new Headers(asset.headers);
  h.set("cross-origin-opener-policy","same-origin");h.set("cross-origin-embedder-policy","require-corp");h.set("cross-origin-resource-policy","same-origin");
  h.set("permissions-policy","cross-origin-isolated=(self), camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()");
  h.set("referrer-policy","no-referrer");h.set("x-content-type-options","nosniff");
  return new Response(asset.body,{status:asset.status,headers:h});
 }
 if(path.startsWith("/downloads/handhelds/")&&["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)){
  if(!["GET","HEAD"].includes(request.method))return json({error:"Not found"},404);
  const filename=path.slice("/downloads/handhelds/".length);
  if(!["Brick-Tuner-Suite-DSi.nds","BrickECU-3DS-Probe.3dsx","BrickECU-3DS-Probe.cia","manifest.json"].includes(filename))return json({error:"Not found"},404);
  const asset=await env.ASSETS.fetch(request);if(!asset.ok)return asset;
  const h=new Headers(asset.headers);h.set("cross-origin-resource-policy","same-origin");h.set("x-content-type-options","nosniff");
  if(filename==="manifest.json")h.set("content-type","application/json; charset=utf-8");
  else {h.set("content-type","application/octet-stream");h.set("content-disposition",'attachment; filename="'+filename+'"');}
  return new Response(asset.body,{status:asset.status,headers:h});
 }
 if(path.startsWith("/playground/dsi/")){
  if(!["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)||!["GET","HEAD"].includes(request.method))return json({error:"Not found"},404);
  const asset=await env.ASSETS.fetch(request);if(!asset.ok)return asset;
  const h=new Headers(asset.headers);h.set("cross-origin-opener-policy","same-origin");h.set("cross-origin-embedder-policy","require-corp");h.set("cross-origin-resource-policy","same-origin");h.set("referrer-policy","no-referrer");h.set("x-content-type-options","nosniff");h.set("permissions-policy","camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()");
  h.set("content-security-policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
  if(path.endsWith(".wasm"))h.set("content-type","application/wasm");
  return new Response(asset.body,{status:asset.status,headers:h});
 }
 if(path.startsWith("/playground/native/")){
  if(!["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)||!["GET","HEAD"].includes(request.method))return json({error:"Not found"},404);
  const relative=path.slice("/playground/native/".length);
  if(relative.includes("..")||relative.includes("\\")||relative.startsWith("."))return json({error:"Not found"},404);
  const asset=await env.ASSETS.fetch(request);
  if(!asset.ok)return asset;
  const h=new Headers(asset.headers);
  h.set("cross-origin-opener-policy","same-origin");
  h.set("cross-origin-embedder-policy","require-corp");
  h.set("cross-origin-resource-policy","same-origin");
  h.set("referrer-policy","no-referrer");h.set("x-content-type-options","nosniff");
  h.set("permissions-policy","camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()");
  h.set("content-security-policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
  if(relative.endsWith(".wasm"))h.set("content-type","application/wasm");
  return new Response(asset.body,{status:asset.status,headers:h});
 }

 if(path==="/playground/audit-worker.mjs"&&["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)&&["GET","HEAD"].includes(request.method)){
  const asset=await env.ASSETS.fetch(request);if(!asset.ok)return asset;
  const headers=new Headers(asset.headers);headers.set("cross-origin-embedder-policy","require-corp");headers.set("cross-origin-resource-policy","same-origin");
  return new Response(asset.body,{status:asset.status,headers});
 }
 if(path.startsWith("/playground/browser/")&&["https://brickecu.com","https://www.brickecu.com"].includes(url.origin)){
  if(!["GET","HEAD"].includes(request.method))return json({error:"Method not allowed"},405);
  const filename=path.slice("/playground/browser/".length)||"index.html";
  if(!["index.html","app.js","app.css","core.mjs","ini-fast-cache.mjs","map-layout.mjs","workspace.css"].includes(filename))return json({error:"Not found"},404);
  const asset=await env.ASSETS.fetch(new Request(url.origin+"/playground/browser/"+(filename==="index.html"?"":filename),{method:request.method}));
  if(!asset.ok)return asset;
  const hdr=new Headers(asset.headers);hdr.set("access-control-allow-origin","*");hdr.set("cross-origin-resource-policy","cross-origin");hdr.set("cross-origin-embedder-policy","require-corp");hdr.set("referrer-policy","no-referrer");hdr.set("x-content-type-options","nosniff");
  hdr.set("content-type",filename.endsWith(".mjs")||filename.endsWith(".js")?"text/javascript; charset=utf-8":filename.endsWith(".css")?"text/css; charset=utf-8":"text/html; charset=utf-8");
  hdr.set("content-security-policy","default-src 'none'; script-src https://brickecu.com https://www.brickecu.com; style-src https://brickecu.com https://www.brickecu.com 'unsafe-inline'; img-src https://brickecu.com https://www.brickecu.com data: blob:; font-src https://brickecu.com https://www.brickecu.com data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors https://brickecu.com https://www.brickecu.com");
  return new Response(asset.body,{status:asset.status,headers:hdr});
 }
 if(["/manage-order","/manage-order-test","/manage-order.js"].includes(path)){
  if(url.origin!=="https://brickecu.com"||!["GET","HEAD"].includes(request.method)||path==="/manage-order-test"&&env.SANDBOX_ENABLED!=="true")return json({error:"Not found"},404);
  const script=path.endsWith(".js");
  return new Response(request.method==="HEAD"?null:script?customerOrderScript:customerOrderPage,{headers:{"content-type":script?"text/javascript; charset=utf-8":"text/html; charset=utf-8","cache-control":"private, no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"}});
 }
 if(url.origin===ORDER_ORIGIN&&path==="/sandbox/"){
  return new Response(null,{status:307,headers:{location:ORDER_ORIGIN+"/sandbox","cache-control":"no-store"}});
 }
 if(path==="/sandbox-status"){
  if(url.origin!==ORDER_ORIGIN)return json({error:"Not found"},404);
  if(await orderAccessResult(request,env,accessFetch)!=="OK")return json({error:"Access denied"},403);
  if(request.method!=="GET")return json({error:"Method not allowed"},405);
  return json({build:LIVE_BUILD,enabled:env.SANDBOX_ENABLED==="true",keyConfigured:typeof env.STRIPE_SANDBOX_KEY==="string"&&/^rk_test_[A-Za-z0-9]+$/.test(env.STRIPE_SANDBOX_KEY.trim()),webhookConfigured:typeof env.STRIPE_SANDBOX_WEBHOOK_SECRET==="string"&&env.STRIPE_SANDBOX_WEBHOOK_SECRET.startsWith("whsec_"),rateLimitReady:typeof env.CHECKOUT_QUOTE_LIMIT?.limit==="function"&&typeof env.CHECKOUT_SESSION_LIMIT?.limit==="function",deployment:env.CF_VERSION_METADATA?.id??null});
 }
 if(/^\/api\/checkout-sandbox(?:\/|$)/i.test(path)||["/sandbox","/sandbox-cart","/cart-sandbox.js","/checkout-sandbox.html","/checkout-sandbox.js","/order-desk-sandbox","/order-desk-sandbox.js"].includes(path)){
  if(env.SANDBOX_ENABLED!=="true"){
   if(url.origin===ORDER_ORIGIN&&path==="/sandbox"&&await orderAccessResult(request,env,accessFetch)==="OK")return json({error:"Sandbox disabled in active Worker",build:LIVE_BUILD,statusURL:ORDER_ORIGIN+"/sandbox-status"},503);
   return json({error:"Not found"},404);
  }
  const isolated={...env,CHECKOUT_QUOTE_LIMIT:env.CHECKOUT_QUOTE_LIMIT,CHECKOUT_SESSION_LIMIT:env.CHECKOUT_SESSION_LIMIT,ASSETS:env.ASSETS,SHIPPING_NOTIFICATIONS:env.SHIPPING_NOTIFICATIONS,STRIPE_LIVE_KEY:env.STRIPE_SANDBOX_KEY,STRIPE_LIVE_WEBHOOK_SECRET:env.STRIPE_SANDBOX_WEBHOOK_SECRET,STRIPE_REFUND_KEY:env.STRIPE_SANDBOX_KEY,LIVE_REFUNDS_ENABLED:"true",LIVE_CHECKOUT_ENABLED:"true",LIVE_ALLOWED_COUNTRIES:"CA",LIVE_TAX_MODE:"no_collection_confirmed",LIVE_SHIPPING_RATES_VERIFIED:"true",LIVE_TERMS_APPROVED:"true",LIVE_WEBHOOK_VERIFIED:"true"};
  return sandboxCheckout.handleRequest(request,isolated,stripeFetch,accessFetch,carrierFetch);
 }
 if(/^\/api\/checkout-test(?:\/|$)/i.test(path)||/^\/checkout-test(?:[./]|$)/i.test(path)||/^\/order-desk-test(?:[./]|$)/i.test(path)||/^\/test(?:\/|$)/i.test(path))return json({error:"Not found"},404);
 return liveCheckout.handleRequest(request,env,stripeFetch,accessFetch,carrierFetch);
}
export default {fetch(request,env){return productionRequest(request,env);}};
