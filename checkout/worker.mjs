// Test checkout only. Never accept live Stripe credentials.
const PRODUCTS = Object.freeze({
  brickos: { name: "BrickOS Wireless ECU Tuning Adapter", amount: 12000, shipping: [2000,2500,4000,5000] },
  bigbrick: { name: "Big Brick ECU", amount: 79900, shipping: [3000,4500,7500,9000] }
});
const REGIONS = [
  { label: "Canada", codes: ["CA"] },
  { label: "United States", codes: ["US"] },
  { label: "Europe / UK", codes: "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB IS LI NO CH".split(" ") },
  { label: "Australia / New Zealand", codes: ["AU","NZ"] }
];
const ORIGINS = new Set(["https://brickecu.com","https://www.brickecu.com"]);
const STRIPE_VERSION = "2026-11-18.endive";
const JSON_HEADERS = {"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex"};
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});
function quote(product,country) {
  if(typeof product!=="string"||!Object.hasOwn(PRODUCTS,product)||typeof country!=="string") return null;
  const index=REGIONS.findIndex(r=>r.codes.includes(country));
  if(index<0) return null;
  const p=PRODUCTS[product];
  return {name:p.name,amount:p.amount,shipping:p.shipping[index],region:REGIONS[index].label};
}
function options() {
  return {test:true,products:Object.entries(PRODUCTS).map(([id,p])=>({id,name:p.name,amount:p.amount})),
    regions:REGIONS.map((r,index)=>({label:r.label,codes:r.codes,shipping:Object.fromEntries(Object.entries(PRODUCTS).map(([id,p])=>[id,p.shipping[index]]))}))};
}
export function checkoutParams(product,country,origin) {
  const q=quote(product,country);
  if(!q||!ORIGINS.has(origin)) return null;
  return new URLSearchParams({
    mode:"payment",
    integration_identifier:"brickecu-test-zjrwknpa",
    "line_items[0][price_data][currency]":"cad",
    "line_items[0][price_data][unit_amount]":String(q.amount),
    "line_items[0][price_data][product_data][name]":"TEST ONLY - "+q.name,
    "line_items[0][quantity]":"1",
    "shipping_address_collection[allowed_countries][0]":country,
    "shipping_options[0][shipping_rate_data][type]":"fixed_amount",
    "shipping_options[0][shipping_rate_data][display_name]":"Tracked shipping - "+q.region,
    "shipping_options[0][shipping_rate_data][fixed_amount][amount]":String(q.shipping),
    "shipping_options[0][shipping_rate_data][fixed_amount][currency]":"cad",
    "adaptive_pricing[enabled]":"false",
    "automatic_tax[enabled]":"false",
    "metadata[environment]":"test",
    "metadata[product]":product,
    "metadata[shipping_country]":country,
    success_url:origin+"/checkout-test.html?result=returned",
    cancel_url:origin+"/checkout-test.html?result=cancelled"
  });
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
export async function handleRequest(request,env,stripeFetch=(url,init)=>globalThis.fetch(url,init)) {
  const url=new URL(request.url);
  if(!url.pathname.startsWith("/api/checkout-test/")) return env.ASSETS.fetch(request);
  if(url.pathname==="/api/checkout-test/options"&&request.method==="GET") return json(options());
  if(url.pathname==="/api/checkout-test/status"&&request.method==="GET") {
    const value=env.STRIPE_TEST_KEY;
    const state=typeof value!=="string"||!value.trim()?"missing":/^rk_test_[A-Za-z0-9]+$/.test(value.trim())?"present":"invalid_format";
    return json({build:"stripe-transport-v4",deployment:env.CF_VERSION_METADATA?.id??null,testKeyBinding:state,testOnly:true});
  }
  if(url.pathname!=="/api/checkout-test/session") return json({error:"Not found"},404);
  if(request.method!=="POST") return json({error:"Method not allowed"},405);
  if(!ORIGINS.has(url.origin)||request.headers.get("origin")!==url.origin) return json({error:"Origin not allowed"},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")) return json({error:"JSON required"},415);
  const rawKey=env.STRIPE_TEST_KEY;
  if(typeof rawKey!=="string"||!rawKey.trim()) return json({error:"STRIPE_TEST_KEY binding missing or empty in the active Worker deployment. No payment created."},503);
  const key=rawKey.trim();
  if(!/^rk_test_[A-Za-z0-9]+$/.test(key)) return json({error:"STRIPE_TEST_KEY binding exists but is not a valid restricted test key format. No payment created."},503);
  let input;
  try {input=await readSmallJson(request);} catch {return json({error:"Invalid request"},400);}
  if(!input||Array.isArray(input)||typeof input!=="object"||Object.keys(input).sort().join(",")!=="country,product,requestId") return json({error:"Invalid request fields"},400);
  if(typeof input.requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId)) return json({error:"Invalid request ID"},400);
  const params=checkoutParams(input.product,input.country,url.origin);
  if(!params) return json({error:"Unsupported product or destination; other destinations require an individual quote."},400);
  try {
    const response=await stripeFetch("https://api.stripe.com/v1/checkout/sessions",{
      method:"POST",redirect:"manual",
      headers:{authorization:"Bearer "+key,"stripe-version":STRIPE_VERSION,"content-type":"application/x-www-form-urlencoded",
        "idempotency-key":"brickecu-test-"+input.product+"-"+input.country+"-"+input.requestId},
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
    if(session.livemode!==false||typeof session.id!=="string"||!session.id.startsWith("cs_test_")||typeof session.url!=="string") return json({error:"Unexpected checkout response; no redirect."},502);
    const destination=new URL(session.url);
    if(destination.protocol!=="https:"||destination.hostname!=="checkout.stripe.com"||destination.port||destination.username||destination.password) return json({error:"Unexpected checkout host"},502);
    return json({url:session.url,test:true});
  } catch(e) {
    const kind=e?.name==="TimeoutError"||e?.name==="AbortError"?"timeout":e?.name==="TypeError"?"transport type error":"transport failure";
    return json({error:"Stripe request failed: "+kind+". Retry with the same request."},502);
  }
}
export default {fetch(request,env){return handleRequest(request,env);}};
