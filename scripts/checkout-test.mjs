import test from "node:test";
import assert from "node:assert/strict";
import {handleRequest,productionRequest,checkoutParams,liveCheckoutParams} from "../checkout/worker.mjs";
import {ORDER_ORIGIN} from "../checkout/order-access.mjs";
const origin="https://brickecu.com";
const requestId="12345678-1234-4123-8123-123456789abc";
const env={STRIPE_TEST_KEY:"rk_"+"test_mock",ASSETS:{fetch:()=>new Response("asset")}};
const req=(input,headers={})=>new Request(origin+"/api/checkout-test/session",{method:"POST",headers:{origin,"content-type":"application/json",...headers},body:JSON.stringify(input)});
test("all eight rates, fixed CAD, destination locked",()=>{
 for(const [country,small,big] of [["CA",2000,3000],["US",2500,4500],["GB",4000,7500],["AU",5000,9000]])for(const [product,amount,shipping] of [["brickos",12900,small],["bigbrick",84900,big]]){
 const p=checkoutParams(product,country,origin);assert.equal(p.get("line_items[0][price_data][unit_amount]"),String(amount));assert.equal(p.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),String(shipping));assert.equal(p.get("shipping_address_collection[allowed_countries][0]"),country);assert.equal(p.get("shipping_options[0][shipping_rate_data][fixed_amount][currency]"),"cad");assert.equal(p.get("automatic_tax[enabled]"),"false");
 }
 assert.equal(checkoutParams("brickos","JP",origin),null);assert.equal(checkoutParams("__proto__","CA",origin),null);assert.equal(checkoutParams("brickos","CA","https://attacker.example"),null);
});
test("test session checks server-side and redirects only to Stripe",async()=>{
 let calls=0;const stripe=async(url,init)=>{calls++;assert.equal(url,"https://api.stripe.com/v1/checkout/sessions");assert.equal(init.redirect,"manual");assert.equal(init.body.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),"4500");return Response.json({id:"cs_test_example",livemode:false,url:"https://checkout.stripe.com/c/pay/cs_test_example"});};
 const body={product:"bigbrick",country:"US",requestId};
 assert.equal((await handleRequest(req({...body,amount:1}),env,stripe)).status,400);
 assert.equal((await handleRequest(req(body,{origin:"https://attacker.example"}),env,stripe)).status,403);
 assert.equal((await handleRequest(req(body),{...env,STRIPE_TEST_KEY:"rk_"+"live_mock"},stripe)).status,503);
 assert.equal((await handleRequest(req({...body,country:"JP"}),env,stripe)).status,400);
 const response=await handleRequest(req(body),env,stripe);assert.equal(response.status,200);assert.equal((await response.json()).test,true);assert.equal(calls,1);
 for(const s of [{id:"cs_live_fake",livemode:true,url:"https://checkout.stripe.com/x"},{id:"cs_test_fake",livemode:false,url:"https://attacker.example/x"}])assert.equal((await handleRequest(req(body),env,async()=>Response.json(s))).status,502);
 assert.equal(await (await handleRequest(new Request(origin+"/index.html"),env)).text(),"asset");
});

test("missing binding and malformed key are distinguished; surrounding whitespace is normalized",async()=>{
 const body={product:"brickos",country:"CA",requestId};
 let calls=0;
 const stripe=async(url,init)=>{calls++;assert.equal(init.headers.authorization,"Bearer rk_"+"test_mock");return Response.json({id:"cs_test_example",livemode:false,url:"https://checkout.stripe.com/c/pay/cs_test_example"});};
 for(const value of [undefined,"  "]){const r=await handleRequest(req(body),{...env,STRIPE_TEST_KEY:value},stripe);assert.equal(r.status,503);assert.match((await r.json()).error,/missing or empty/);}
 for(const value of ["rk_"+"live_mock","rk_"+"test_","\"rk_"+"test_mock\""]){const r=await handleRequest(req(body),{...env,STRIPE_TEST_KEY:value},stripe);assert.equal(r.status,503);assert.match((await r.json()).error,/not a valid restricted test key format/);}
 assert.equal((await handleRequest(req(body),{...env,STRIPE_TEST_KEY:" \n"+"rk_"+"test_mock"+"\r\n "},stripe)).status,200);assert.equal(calls,1);
});

test("status identifies deployment and binding state without exposing credentials",async()=>{
 const request=new Request(origin+"/api/checkout-test/status");
 for(const [value,state] of [[undefined,"missing"],["rk_"+"test_mock","present"],["invalid","invalid_format"]]){
 const response=await handleRequest(request,{...env,STRIPE_TEST_KEY:value,CF_VERSION_METADATA:{id:"mock-version"}});
 assert.deepEqual(await response.json(),{build:"private-order-desk-v20",deployment:"mock-version",testKeyBinding:state,testOnly:true});
 }
});


test("production checkout is limited to the canonical Brick ECU domains",()=>{
 assert.ok(checkoutParams("brickos","CA","https://brickecu.com"));
 assert.ok(checkoutParams("brickos","CA","https://www.brickecu.com"));
 assert.equal(checkoutParams("brickos","CA","https://brick-ecu.sethfrnz33.workers.dev"),null);
});


test("Stripe redirects, non-JSON failures and transport errors are safely distinguished",async()=>{
 const body={product:"brickos",country:"CA",requestId};
 const redirect=await handleRequest(req(body),env,async()=>new Response(null,{status:302,headers:{location:"https://attacker.example"}}));
 assert.equal(redirect.status,502);assert.match((await redirect.json()).error,/unexpected redirect/);
 const nonJson=await handleRequest(req(body),env,async()=>new Response("bad gateway",{status:502}));
 assert.match((await nonJson.json()).error,/non-JSON/);
 const denied=await handleRequest(req(body),env,async()=>Response.json({error:{code:"permission_denied",message:"secret must not be echoed"}},{status:403}));
 assert.match((await denied.json()).error,/HTTP 403, permission_denied/);
 const transport=await handleRequest(req(body),env,async()=>{throw new TypeError("secret must not be echoed");});
 assert.match((await transport.json()).error,/transport type error/);
});

test("return page only confirms an actually paid test session and never exposes customer data",async()=>{
 const id="cs_test_1234567890123456";
 const session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"test",product:"brickos",shipping_country:"CA"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000},status:"complete",payment_status:"paid",customer_details:{email:"private@example.com"}};
 const request=()=>new Request(origin+"/api/checkout-test/confirmation",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({sessionId:id})});
 const paid=await handleRequest(request(),env,async()=>Response.json(session));
 assert.equal(paid.status,200);const value=await paid.json();assert.equal(value.state,"paid");assert.equal(value.total,14900);assert.equal(value.customer_details,undefined);
 const pending=await handleRequest(request(),env,async()=>Response.json({...session,payment_status:"unpaid"}));assert.equal((await pending.json()).state,"pending");
 const wrong=await handleRequest(request(),env,async()=>Response.json({...session,livemode:true}));assert.equal(wrong.status,404);
 assert.match(checkoutParams("brickos","CA",origin).get("success_url"),/session_id=\{CHECKOUT_SESSION_ID\}/);
});
test("webhook fails closed without a signing secret or valid signature",async()=>{
 const request=()=>new Request(origin+"/api/checkout-test/webhook",{method:"POST",body:"{}"});
 assert.equal((await handleRequest(request(),env)).status,503);
 assert.equal((await handleRequest(request(),{...env,STRIPE_TEST_WEBHOOK_SECRET:"whsec_mock"})).status,400);
});

test("owner order list is private and includes directly reconciled paid test orders even before webhook receipt",async()=>{
 const id="cs_test_1234567890123456";
 const paid={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"test",product:"brickos",shipping_country:"CA",brick_verified_paid:"1"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000},status:"complete",payment_status:"paid"};
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const request=(headers={})=>new Request(ORDER_ORIGIN+"/api/checkout-test/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"cf-access-jwt-assertion":accessHeader,"content-type":"application/json",...headers},body:JSON.stringify({action:"list"})});
 let calls=0;const stripe=async()=>{calls++;return Response.json({data:[paid,{...paid,payment_status:"unpaid"},{...paid,metadata:{...paid.metadata,brick_verified_paid:""}}],has_more:false});};
 const missing=await handleRequest(request({"cf-access-jwt-assertion":""}),{...env,...accessEnv},stripe,accessFetch);assert.equal(missing.status,403);
 assert.equal((await handleRequest(request({origin:"https://attacker.example"}),{...env,...accessEnv},stripe,accessFetch)).status,403);
 assert.equal((await handleRequest(request({"content-type":"text/plain"}),{...env,...accessEnv},stripe,accessFetch)).status,415);
 assert.equal((await handleRequest(request(),{...env,...accessEnv,ORDER_ACCESS_EMAIL:"other@example.com"},stripe,accessFetch)).status,403);assert.equal(calls,0);
 const response=await handleRequest(request(),{...env,...accessEnv},stripe,accessFetch);assert.equal(response.status,200);const result=await response.json();assert.equal(result.orders.length,2);assert.deepEqual(result.orders.map(o=>o.webhookVerified),[true,false]);assert.equal(result.webhookConfigured,false);
});

test("signed paid webhook updates durable metadata without touching shipping status",async()=>{
 const id="cs_test_1234567890123456",secret="whsec_mock",now=Math.floor(Date.now()/1000);
 const session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"test",product:"brickos",shipping_country:"CA",brick_fulfillment:"shipped"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000},status:"complete",payment_status:"paid"};
 const raw=JSON.stringify({type:"checkout.session.completed",livemode:false,data:{object:session}});
 const enc=new TextEncoder(),key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(now+"."+raw))),b=>b.toString(16).padStart(2,"0")).join("");
 const request=()=>new Request(origin+"/api/checkout-test/webhook",{method:"POST",headers:{"stripe-signature":"t="+now+",v1="+signature},body:raw});
 let writes=0;
 const stripe=async(url,init)=>{if(init.method==="GET")return Response.json(session);writes++;assert.equal(init.body.get("metadata[brick_verified_paid]"),"1");assert.equal(init.body.has("metadata[brick_fulfillment]"),false);assert.equal(init.headers["idempotency-key"],"brick-paid-"+id);return Response.json(session);};
 const response=await handleRequest(request(),{...env,STRIPE_TEST_WEBHOOK_SECRET:secret},stripe);assert.equal(response.status,200);assert.equal(writes,1);
 let notifications=0;session.customer_details={email:"customer@example.com"};const bindings={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh",SHIPPING_NOTIFICATIONS:{idFromName(name){assert.equal(name,id);return name;},get(){return {fetch:async(url,init)=>{const data=JSON.parse(init.body);assert.equal(data.kind,"confirmation");assert.equal(data.email,"customer@example.com");assert.equal(data.total,14900);assert.equal(data.state,"paid");notifications++;return Response.json({state:"sent"});}};}}};const configured=await handleRequest(request(),{...env,...bindings,STRIPE_TEST_WEBHOOK_SECRET:secret},stripe);assert.equal(configured.status,200);assert.equal((await configured.json()).notification,"sent");assert.equal(notifications,1);
});

async function accessFixture(){
 const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const jwk=await crypto.subtle.exportKey("jwk",key.publicKey);jwk.kid="test-kid";jwk.alg="RS256";
 const accessEnv={ORDER_ACCESS_TEAM_DOMAIN:"https://example.cloudflareaccess.com",ORDER_ACCESS_AUD:"test-audience",ORDER_ACCESS_EMAIL:"owner@example.com"};
 const b64=value=>Buffer.from(value).toString("base64url");
 const body=b64(JSON.stringify({alg:"RS256",kid:"test-kid"}))+"."+b64(JSON.stringify({iss:accessEnv.ORDER_ACCESS_TEAM_DOMAIN,aud:[accessEnv.ORDER_ACCESS_AUD],email:accessEnv.ORDER_ACCESS_EMAIL,type:"app",exp:Math.floor(Date.now()/1000)+300}));
 const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key.privateKey,new TextEncoder().encode(body));
 return {accessEnv,accessHeader:body+"."+b64(signature),accessFetch:async()=>Response.json({keys:[jwk]})};
}
test("order desk is inaccessible on public origins and requires a valid owner Access JWT",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const headers={"cf-access-jwt-assertion":accessHeader};
 const get=(url,h=headers)=>new Request(url,{headers:h});
 for(const path of ["/order-desk-test.html","/order-desk-test","/order-desk-test.js","/order-desk.css","/api/checkout-test/admin"]){
  assert.equal((await handleRequest(get(origin+path),{...env,...accessEnv},undefined,accessFetch)).status,404);
  assert.equal((await handleRequest(get("https://brickbase.example.workers.dev"+path),{...env,...accessEnv},undefined,accessFetch)).status,404);
 }
 assert.equal((await handleRequest(get(ORDER_ORIGIN+"/",{}),{...env,...accessEnv},undefined,accessFetch)).status,403);
 assert.equal((await handleRequest(get(ORDER_ORIGIN+"/"),env,undefined,accessFetch)).status,403);
 assert.equal((await handleRequest(get(ORDER_ORIGIN+"/"),{...env,...accessEnv,ORDER_ACCESS_EMAIL:"other@example.com"},undefined,accessFetch)).status,403);
 assert.equal((await handleRequest(get(ORDER_ORIGIN+"/"),{...env,...accessEnv,ORDER_ACCESS_AUD:"wrong"},undefined,accessFetch)).status,403);
 const bad=accessHeader.split(".");bad[2]=(bad[2][0]==="A"?"B":"A")+bad[2].slice(1);
 assert.equal((await handleRequest(get(ORDER_ORIGIN+"/",{"cf-access-jwt-assertion":bad.join(".")}),{...env,...accessEnv},undefined,accessFetch)).status,403);
 const ok=await handleRequest(get(ORDER_ORIGIN+"/"),{...env,...accessEnv},undefined,accessFetch);assert.equal(ok.status,200);assert.match(await ok.text(),/Order management/);assert.match(ok.headers.get("cache-control"),/no-store/);
});

test("private access failure reports configuration issue without exposing sensitive values",async()=>{
 const response=await handleRequest(new Request(ORDER_ORIGIN+"/"),{...env,ORDER_ACCESS_TEAM_DOMAIN:"https://example.cloudflareaccess.com",ORDER_ACCESS_AUD:"aud"});
 assert.equal(response.status,403);assert.deepEqual(await response.json(),{error:"Access denied",code:"EMAIL_CONFIG",build:"private-order-desk-v20"});
});

test("dashboard serves its private stylesheet only after authenticated access",async()=>{const {accessEnv,accessHeader,accessFetch}=await accessFixture();const url=ORDER_ORIGIN+"/order-desk.css";assert.equal((await handleRequest(new Request(url),{...env,...accessEnv},undefined,accessFetch)).status,403);const response=await handleRequest(new Request(url,{headers:{"cf-access-jwt-assertion":accessHeader}}),{...env,...accessEnv},undefined,accessFetch);assert.equal(response.status,200);assert.match(response.headers.get("content-type"),/text\/css/);assert.match(await response.text(),/\.metrics/);});

test("fulfillment refuses refunds and disputes and verifies the charge before updating",async()=>{
 const id="cs_test_1234567890123456",pi="pi_mock123";const session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"test",product:"brickos",shipping_country:"CA"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000},status:"complete",payment_status:"paid",payment_intent:pi};
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const request=()=>new Request(ORDER_ORIGIN+"/api/checkout-test/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify({action:"update",id,fulfillment:"shipped",carrier:"Canada Post",tracking:"TEST123"})});
 for(const extra of [{amount_refunded:1},{disputed:true},{paid:false},{}]){let writes=0;const stripe=async(url,init)=>{if(init.method==="POST"){writes++;return Response.json({...session,metadata:{...session.metadata,brick_fulfillment:"shipped"}});}if(url.includes("payment_intents/"))return Response.json({id:pi,livemode:false,status:"succeeded",currency:"cad",amount_received:14900,latest_charge:{livemode:false,payment_intent:pi,currency:"cad",amount:14900,paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false,...extra}});return Response.json(session);};const response=await handleRequest(request(),{...env,...accessEnv},stripe,accessFetch);assert.equal(response.status,Object.keys(extra).length?409:200);assert.equal(writes,Object.keys(extra).length?0:1);}
});

test("live checkout is disabled by default and requires independent credentials, terms, taxes and launch checks",async()=>{const body={product:"brickos",country:"CA",requestId};const liveReq=()=>new Request(origin+"/api/checkout-live/session",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});let calls=0;const stripe=async(url,init)=>{calls++;assert.equal(init.headers.authorization,"Bearer rk_live_mock");assert.equal(init.body.get("metadata[environment]"),"live");assert.equal(init.body.get("consent_collection[terms_of_service]"),"required");assert.equal(init.body.get("automatic_tax[enabled]"),"true");assert.equal(init.body.get("metadata[brick_subtotal]"),"12900");assert.equal(init.body.get("metadata[brick_shipping]"),"2000");assert.equal(init.body.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),"2000");return Response.json({id:"cs_live_example",livemode:true,url:"https://checkout.stripe.com/c/pay/cs_live_example"});};const ready={...env,STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TAX_MODE:"stripe_tax",LIVE_TERMS_APPROVED:"true",LIVE_ALLOWED_COUNTRIES:"CA",LIVE_SHIPPING_RATES_JSON:JSON.stringify({CA:{brickos:2150,bigbrick:3400}}),LIVE_SHIPPING_RATES_VERIFIED:"true",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},LIVE_CHECKOUT_ENABLED:"true"};for(const field of ["STRIPE_LIVE_KEY","STRIPE_LIVE_WEBHOOK_SECRET","LIVE_WEBHOOK_VERIFIED","LIVE_TAX_MODE","LIVE_TERMS_APPROVED","LIVE_ALLOWED_COUNTRIES","LIVE_SHIPPING_RATES_VERIFIED","CHECKOUT_QUOTE_LIMIT","CHECKOUT_SESSION_LIMIT","LIVE_CHECKOUT_ENABLED"]){assert.equal((await handleRequest(liveReq(),{...ready,[field]:undefined},stripe)).status,503);}assert.equal(calls,0);assert.equal(liveCheckoutParams("brickos","US",origin,ready),null);const result=await handleRequest(liveReq(),ready,stripe);assert.equal(result.status,200);assert.equal((await result.json()).test,false);assert.equal(calls,1);assert.equal((await handleRequest(liveReq(),{...ready,STRIPE_LIVE_KEY:"rk_test_mock"},stripe)).status,503);});
test("live admin and preflight cannot be accessed on the public host or without owner JWT",async()=>{const {accessEnv,accessHeader,accessFetch}=await accessFixture();const request=(host,header)=>new Request(host+"/api/checkout-live/admin",{method:"POST",headers:{origin:host,"content-type":"application/json","cf-access-jwt-assertion":header},body:JSON.stringify({action:"preflight"})});assert.equal((await handleRequest(request(origin,accessHeader),{...env,...accessEnv},undefined,accessFetch)).status,404);assert.equal((await handleRequest(request(ORDER_ORIGIN,""),{...env,...accessEnv},undefined,accessFetch)).status,403);const response=await handleRequest(request(ORDER_ORIGIN,accessHeader),{...env,...accessEnv},undefined,accessFetch);assert.equal(response.status,200);assert.equal((await response.json()).available,false);});

test("live domestic prices are fixed and international requires an independently verified quote",async()=>{const ready={STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TAX_MODE:"no_collection_confirmed",LIVE_TERMS_APPROVED:"true",LIVE_ALLOWED_COUNTRIES:"CA,JP",LIVE_SHIPPING_RATES_VERIFIED:"true",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},LIVE_CHECKOUT_ENABLED:"true"};assert.equal(liveCheckoutParams("bigbrick","JP",origin,ready),null);assert.equal(liveCheckoutParams("brickos","US",origin,ready),null);assert.equal(liveCheckoutParams("brickos","CA",origin,ready).get("metadata[brick_shipping]"),"2000");assert.equal(liveCheckoutParams("bigbrick","CA",origin,ready),null);const d=await(await handleRequest(new Request(origin+"/api/checkout-live/options"),ready)).json();assert.deepEqual(d.regions.map(r=>r.codes[0]),["CA","JP"]);assert.equal(d.regions[1].liveQuote,true);});

import {gmailConfigured,gmailHealth,sendShippingEmail,sendPackingEmail,sendConfirmationEmail,ShippingNotification,notifyShipping,notifyConfirmation} from "../checkout/gmail-notifications.mjs";
test("Gmail shipping sends to the order email with test labeling",async()=>{const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};const order={test:true,fulfillment:"shipped",carrier:"Canada Post",tracking:"TEST123",reference:"BE-TEST",product:"BrickOS",email:"customer@example.com"};let calls=0;const mock=async(url,init)=>{calls++;if(url.includes("oauth2.googleapis.com")){assert.equal(init.body.get("grant_type"),"refresh_token");return Response.json({access_token:"mocktoken"});}assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");assert.equal(init.headers.authorization,"Bearer mocktoken");const mime=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();assert.match(mime,/To: customer@example\.com/);assert.match(mime,/Subject: \[TEST\]/);const body=Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString();assert.match(body,/TEST123/);return Response.json({id:"mockmessage"});};assert.equal(gmailConfigured({}),false);await assert.rejects(sendShippingEmail({...order,email:"bad\r\nBcc: victim@example.com"},cfg,mock));assert.equal(calls,0);assert.deepEqual(await sendShippingEmail(order,cfg,mock),{accepted:true,id:"mockmessage"});assert.equal(calls,2);});

test("notification persistent claims prevent repeat sends, and uncertain outcomes never auto retry",async()=>{const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};const order={test:true,fulfillment:"shipped",carrier:"Canada Post",tracking:"TEST",reference:"BE-TEST",product:"BrickOS",email:"customer@example.com"};for(const prior of ["sent","sending","uncertain"]){const storage={transaction:async fn=>fn({get:async()=>({state:prior}),put:async()=>{throw Error("duplicate claim");}})};const obj=new ShippingNotification({storage},cfg);const res=await obj.fetch(new Request("https://internal",{method:"POST",body:JSON.stringify(order)}));assert.equal((await res.json()).state,prior==="sent"?"already_sent":"uncertain");}assert.deepEqual(await notifyShipping(order,{}),{state:"not_configured"});});

test("paid confirmation email includes checkout total and uses order recipient, never sends pending payment",async()=>{const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};const order={test:true,state:"paid",currency:"cad",subtotal:12900,shipping:2000,tax:0,total:14900,reference:"BE-TEST",product:"BrickOS",email:"customer@example.com"};let calls=0;const mock=async(url,init)=>{calls++;if(url.includes("oauth2.googleapis.com"))return Response.json({access_token:"mocktoken"});const mime=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();assert.match(mime,/To: customer@example\.com/);assert.match(mime,/Subject: \[TEST\] Brick ECU order confirmation/);const body=Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString();assert.match(body,/Total: CAD \$149\.00/);assert.match(body,/No real payment was taken/);return Response.json({id:"confirmation"});};await assert.rejects(sendConfirmationEmail({...order,state:"pending"},cfg,mock));assert.equal(calls,0);assert.deepEqual(await sendConfirmationEmail(order,cfg,mock),{accepted:true,id:"confirmation"});assert.equal(calls,2);const storage={transaction:async fn=>fn({get:async key=>{assert.equal(key,"confirmation");return {state:"sent"};},put:async()=>{throw Error("duplicate");}})};const obj=new ShippingNotification({storage},cfg);const resp=await obj.fetch(new Request("https://internal",{method:"POST",body:JSON.stringify({...order,kind:"confirmation"})}));assert.equal((await resp.json()).state,"already_sent");});

test("Gmail authorization diagnostics expose only safe codes and never tokens or provider error descriptions",async()=>{const cfg={GMAIL_CLIENT_ID:" client ",GMAIL_CLIENT_SECRET:" secret ",GMAIL_REFRESH_TOKEN:" refresh "};const failure=await gmailHealth(cfg,async(url,init)=>{assert.equal(init.body.get("refresh_token"),"refresh");return Response.json({error:"invalid_grant",error_description:"secret hidden"},{status:400});});assert.deepEqual(failure,{state:"retryable",diagnostic:{stage:"oauth",status:400,code:"invalid_grant"}});assert.deepEqual(await gmailHealth(cfg,async()=>Response.json({access_token:"secret",scope:"https://www.googleapis.com/auth/gmail.send"})),{state:"authorized"});assert.equal((await gmailHealth(cfg,async()=>Response.json({access_token:"secret",scope:"openid"}))).diagnostic.code,"invalid_scope");});
test("main private order desk is live and sandbox is separately routed",async()=>{const {accessEnv,accessHeader,accessFetch}=await accessFixture();const req=path=>new Request(ORDER_ORIGIN+path,{headers:{"cf-access-jwt-assertion":accessHeader}});const live=await handleRequest(req("/"),{...env,...accessEnv},undefined,accessFetch);assert.match(await live.text(),/order-desk-live\.js/);const sandbox=await handleRequest(req("/test"),{...env,...accessEnv},undefined,accessFetch);assert.match(await sandbox.text(),/order-desk-test\.js/);});

test("Gmail requests work without fetch_redirect_error compatibility flag and never follow redirects",async()=>{const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};const order={test:true,state:"paid",currency:"cad",subtotal:12900,shipping:2000,tax:0,total:14900,reference:"BE-TEST",product:"BrickOS",email:"customer@example.com"};let requests=0;const legacyFetch=async(url,init)=>{assert.equal(init.redirect,"manual");requests++;return url.includes("oauth2.googleapis.com")?Response.json({access_token:"mocktoken"}):Response.json({id:"message"});};assert.deepEqual(await sendConfirmationEmail(order,cfg,legacyFetch),{accepted:true,id:"message"});assert.equal(requests,2);requests=0;await assert.rejects(sendConfirmationEmail(order,cfg,async(url,init)=>{assert.equal(init.redirect,"manual");requests++;return new Response(null,{status:302,headers:{Location:"https://example.com/"}});}),e=>e.safeRetry===true);assert.equal(requests,1);requests=0;await assert.rejects(sendConfirmationEmail(order,cfg,async(url,init)=>{assert.equal(init.redirect,"manual");requests++;return url.includes("oauth2.googleapis.com")?Response.json({access_token:"mocktoken"}):new Response(null,{status:302,headers:{Location:"https://example.com/"}});}));assert.equal(requests,2);});

test("packing notification describes awaiting dispatch, uses separate claim and refuses wrong fulfillment",async()=>{const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};const order={test:false,fulfillment:"packed",reference:"BE-TEST",product:"BrickOS",email:"customer@example.com"};let calls=0;const mock=async(url,init)=>{calls++;if(url.includes("oauth2.googleapis.com"))return Response.json({access_token:"token"});const mime=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();assert.match(mime,/Subject: Brick ECU order packed/);assert.match(mime,/To: customer@example\.com/);const body=Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString();assert.match(body,/awaiting dispatch/);assert.doesNotMatch(body,/has shipped/);return Response.json({id:"packing"});};await assert.rejects(sendPackingEmail({...order,fulfillment:"ready_to_pack"},cfg,mock));assert.equal(calls,0);assert.deepEqual(await sendPackingEmail(order,cfg,mock),{accepted:true,id:"packing"});assert.equal(calls,2);const storage={transaction:async fn=>fn({get:async key=>{assert.equal(key,"packing");return {state:"sent"};},put:async()=>{throw Error("duplicate");}})};const resp=await new ShippingNotification({storage},cfg).fetch(new Request("https://internal",{method:"POST",body:JSON.stringify({...order,kind:"packing"})}));assert.equal((await resp.json()).state,"already_sent");});

test("production rejects all retired test routes without consulting Stripe or assets",async()=>{let calls=0;const mock=async()=>{calls++;throw Error("unexpected");};for(const host of [origin,ORDER_ORIGIN])for(const path of ["/test","/test/","/checkout-test.html","/checkout-test.js","/checkout-test.css","/order-desk-test","/order-desk-test.html","/order-desk-test.js","/api/checkout-test/options","/api/checkout-test/session","/api/checkout-test/admin","/api/checkout-test/webhook","/api/checkout-test/status"]){const res=await productionRequest(new Request(host+path),{...env,ASSETS:{fetch:mock}},mock,mock);assert.equal(res.status,404,path);}assert.equal(calls,0);const {accessEnv,accessHeader,accessFetch}=await accessFixture();const desk=await productionRequest(new Request(ORDER_ORIGIN+"/",{headers:{"cf-access-jwt-assertion":accessHeader}}),{...env,...accessEnv},mock,accessFetch);assert.equal(desk.status,200);const page=await desk.text();assert.doesNotMatch(page,/Sandbox|TEST MODE|\/test"/);assert.match(page,/Order management/);const opts=await productionRequest(new Request(origin+"/api/checkout-live/options"),env,mock);assert.equal((await opts.json()).available,false);});

test("unified live secret keys work with limited permissions configured at Stripe; test and publishable keys rejected",async()=>{const {accessEnv,accessHeader,accessFetch}=await accessFixture();const request=()=>new Request(ORDER_ORIGIN+"/api/checkout-live/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify({action:"list"})});let calls=0;const stripe=async(url,init)=>{calls++;assert.equal(init.headers.authorization,"Bearer sk_live_mock");return Response.json({data:[],has_more:false});};const cfg={...env,...accessEnv,STRIPE_LIVE_KEY:" sk_live_mock "};assert.equal((await productionRequest(request(),cfg,stripe,accessFetch)).status,200);assert.equal(calls,1);for(const key of ["sk_test_mock","rk_test_mock","pk_live_mock","sk_live_"]){assert.equal((await productionRequest(request(),{...cfg,STRIPE_LIVE_KEY:key},stripe,accessFetch)).status,503);}assert.equal(calls,1);const opts=await productionRequest(new Request(origin+"/api/checkout-live/options"),cfg,stripe,accessFetch);assert.equal((await opts.json()).available,false);});

test("live order desk includes product-specific shipping guidance",async()=>{const {liveDeskHtml,liveDeskJs}=await import('../checkout/order-desk-assets.mjs');assert.match(liveDeskHtml,/id="shipping-policy"/);assert.match(liveDeskJs,/medium prepaid flat-rate box/);assert.match(liveDeskJs,/CAD \$100/);assert.match(liveDeskJs,/5 kg/);});

test("Canadian flat-rate policy never overrides launch gates",async()=>{const draft={...env,STRIPE_LIVE_KEY:"sk_live_mock",LIVE_ALLOWED_COUNTRIES:"CA",LIVE_SHIPPING_RATES_VERIFIED:"false"};const d=await(await productionRequest(new Request(origin+"/api/checkout-live/options"),draft)).json();assert.equal(d.available,false);assert.deepEqual(d.products.map(p=>p.id),["brickos"]);assert.equal(d.regions[0].shipping.brickos,2000);assert.equal(d.regions[0].shipping.bigbrick,undefined);assert.equal(liveCheckoutParams("bigbrick","CA",origin,draft),null);});
test("private connection check reads Stripe without writes and performs local signature verification without claiming provider delivery",async()=>{const {accessEnv,accessHeader,accessFetch}=await accessFixture();const req=new Request(ORDER_ORIGIN+"/api/checkout-live/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify({action:"connection_check"})});let reads=0;const mock=async(url,init)=>{assert.equal(init.method,"GET");assert.match(url,/checkout\/sessions\?limit=1$/);reads++;return Response.json({data:[]});};const res=await productionRequest(req,{...env,...accessEnv,STRIPE_LIVE_KEY:"sk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock"},mock,accessFetch);assert.equal(res.status,200);const data=await res.json();assert.equal(data.test,false,"live order desk requires test:false in successful API replies");assert.equal(data.build,"shopping-cart-v3");assert.equal(data.stripe,"connected");assert.equal(data.webhookSignature,"local_signature_ok");assert.equal(data.providerDeliveryVerified,false);assert.equal(data.gmail.state,"not_configured");assert.equal(reads,1);});

test("public status reports only safe build information",async()=>{const res=await productionRequest(new Request(origin+"/api/checkout-live/status"),env);assert.deepEqual(await res.json(),{available:false,testOnly:false,build:"shopping-cart-v3"});});

test("Canada Post shared credentials use one OAuth request and non-billing service lookup; never expose tokens",async()=>{const {canadaPostHealth}=await import("../checkout/canadapost-health.mjs");let calls=[];const result=await canadaPostHealth({CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"},async(url,init)=>{calls.push([url,init.method]);assert.equal(init.redirect,"manual");if(init.method==="POST"){assert.match(url,/oauth2\/token$/);assert.equal(init.headers.authorization,"Basic "+btoa("id:secret"));assert.equal(init.body.get("grant_type"),"client_credentials");assert.equal(init.body.get("scope"),"merchant");assert.equal(init.body.has("client_secret"),false);assert.equal(init.body.has("client_id"),false);return Response.json({token_type:"Bearer",access_token:"private-token",scope:"merchant"});}assert.match(url,/rating\/v1\/services$/);assert.equal(init.headers.authorization,"Bearer private-token");return Response.json({services:[]});});assert.equal(result.sharedCredentials,true);assert.equal(result.rating.oauth.state,"authorized");assert.equal(result.rating.oauth.method,"basic");assert.equal(result.rating.oauth.merchantScope,true);assert.equal(result.rating.services.state,"services_response_received");assert.equal(result.shipping.api.state,"not_verified_no_shipment_created");assert.equal(calls.length,2);assert.doesNotMatch(JSON.stringify(result),/private-token|secret/);});
test("Canada Post incomplete independent shipping credentials do not fall back to rating; failed service is reported",async()=>{const {canadaPostHealth}=await import("../checkout/canadapost-health.mjs");const result=await canadaPostHealth({CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret",CANADAPOST_SHIPPING_CLIENT_ID:"other"},async(url,init)=>init.method==="POST"?Response.json({token_type:"Bearer",access_token:"private"}):new Response(null,{status:401}));assert.equal(result.sharedCredentials,false);assert.equal(result.shipping.oauth.state,"incomplete_credentials");assert.equal(result.rating.services.http,401);});

test("Canada Post gateway rejection classifies subscription errors without returning raw payload or secrets",async()=>{const {canadaPostHealth}=await import("../checkout/canadapost-health.mjs");const result=await canadaPostHealth({CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"},async(url,init)=>init.method==="POST"?Response.json({token_type:"Bearer",access_token:"private-token"}):new Response('{"message":"Cannot find valid subscription for the incoming API request","untrusted":"private-token"}',{status:401,headers:{"x-global-transaction-id":"65587a596ab611363aa5a8e0"}}));assert.equal(result.rating.services.reason,"subscription_not_found");assert.equal(result.rating.services.transactionId,"65587a596ab611363aa5a8e0");assert.equal(result.rating.services.platformHeaderSent,false);assert.doesNotMatch(JSON.stringify(result),/private-token|untrusted|secret/);});

test("live rate preview requests actual carrier pricing with fixed product package and full Big Brick coverage",async()=>{const {canadaPostRatePreview}=await import("../checkout/canadapost-health.mjs");let calls=0;const d=await canadaPostRatePreview({product:"bigbrick",country:"CA",postal:"M5V 2T6"},{CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"},async(url,init)=>{calls++;if(url.endsWith("/oauth2/token"))return Response.json({token_type:"Bearer",access_token:"private"});assert.match(url,/rating\/v1\/prices$/);assert.equal(init.redirect,"manual");const s=JSON.parse(init.body);assert.equal(Object.hasOwn(s,"mailingScenario"),false);assert.equal(s.originPostalCode,"V0H1Z0");assert.equal(s.destination.domestic.postalCode,"M5V2T6");assert.equal(s.parcelCharacteristics.weight,1);assert.deepEqual(s.options,[{optionCode:"COV",optionAmount:800},{optionCode:"SO"}]);return Response.json({quotes:[{serviceCode:"DOM.EP",priceDetails:{due:"43.21",options:[{optionCode:"COV",optionAmount:"800.00"},{optionCode:"SO"}]}},{serviceCode:"DOM.RP",priceDetails:{due:"15.10"}},{serviceCode:"DOM.XP",priceDetails:{base:"10.00"}}]});});assert.equal(calls,2);assert.equal(d.state,"prices_received");assert.deepEqual(d.rates.map(x=>[x.cents,x.eligible]),[[1510,false],[4321,true]]);assert.equal(d.estimatedPackaging,true);assert.doesNotMatch(JSON.stringify(d),/private|secret/);});
test("invalid destination never calls carrier; failed rate never invents a price",async()=>{const {canadaPostRatePreview}=await import("../checkout/canadapost-health.mjs");const cfg={CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"};assert.equal((await canadaPostRatePreview({product:"bigbrick",country:"CA",postal:"invalid"},cfg,()=>{throw Error("unexpected");})).state,"invalid_destination");const d=await canadaPostRatePreview({product:"brickos",country:"CA",postal:"M5V2T6"},cfg,async(url)=>url.endsWith("/oauth2/token")?Response.json({token_type:"Bearer",access_token:"private"}):new Response(null,{status:400}));assert.equal(d.state,"price_request_rejected");assert.equal(d.rates,undefined);});

test("Canada Post preview accepts a direct quote array and reports unknown response structure",async()=>{
 const {canadaPostRatePreview}=await import("../checkout/canadapost-health.mjs");
 const cfg={CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"};
 const preview=body=>canadaPostRatePreview({product:"brickos",country:"CA",postal:"M5V2T6"},cfg,async url=>url.endsWith("/oauth2/token")?Response.json({token_type:"Bearer",access_token:"mock-token"}):Response.json(body));
 const rate=await preview([{serviceCode:"DOM.EP",priceDetails:{due:23.45}}]);
 assert.equal(rate.state,"prices_received");
 assert.equal(rate.rates[0].cents,2345);
 const unknown=await preview({unexpected:{field:"sample-value"}});
 assert.equal(unknown.state,"unrecognized_price_response");
 assert.match(unknown.reason,/unexpected.*field:string/);
 assert.doesNotMatch(unknown.reason,/sample-value/);
});

test("coverage verification uses included amount plus paid coverage increments, not maximum alone",async()=>{
 const {canadaPostRatePreview}=await import("../checkout/canadapost-health.mjs");
 const cfg={CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"};
 const quote=(serviceCode,fee,signature=true)=>({serviceCode,priceDetails:{due:59.57,options:[{optionCode:"COV",optionPrice:fee,qualifier:{includedAmount:100,stepSize:100,stepCost:2.75,maxValue:5000}},...(signature?[{optionCode:"SO",optionPrice:2}]:[])]}});
 const result=await canadaPostRatePreview({product:"bigbrick",country:"CA",postal:"M5V2T6"},cfg,async url=>url.endsWith("/oauth2/token")?Response.json({token_type:"Bearer",access_token:"mock-token"}):Response.json([quote("DOM.RP",19.25),quote("DOM.XP",16.50),quote("DOM.PC",19.25,false)]));
 assert.deepEqual(result.rates.map(q=>[q.coverageCents,q.eligible]),[[80000,true],[70000,false],[80000,false]]);
});

test("store quotes use fixed Canadian charges and international matching cartons with no additional options",async()=>{
 const {storeShippingQuote}=await import("../checkout/canadapost-health.mjs");
 const ca=await storeShippingQuote({product:"bigbrick",country:"CA"},{},()=>{throw Error("No carrier call");});assert.equal(ca.rates[0].cents,2500);
 const d=await storeShippingQuote({product:"bigbrick",country:"US",postal:"90210"},{CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"},async(url,init)=>{if(url.endsWith("/oauth2/token"))return Response.json({token_type:"Bearer",access_token:"mock"});const body=JSON.parse(init.body);assert.equal(body.destination.unitedStates.zipCode,"90210");assert.equal(body.parcelCharacteristics.dimensions.length,37.9);assert.equal(body.options,undefined);return Response.json([{serviceCode:"USA.TP",priceDetails:{due:30}},{serviceCode:"USA.SP.AIR",priceDetails:{due:5}},{serviceCode:"USA.XP",priceDetails:{due:50}}]);});
 assert.deepEqual(d.rates.map(q=>q.cents),[3000,5000]);
});
test("international checkout rejects stale client prices and creates Stripe session only with revalidated carrier amount",async()=>{
 const ready={STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TAX_MODE:"no_collection_confirmed",LIVE_TERMS_APPROVED:"true",LIVE_ALLOWED_COUNTRIES:"CA,US",LIVE_SHIPPING_RATES_VERIFIED:"true",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},LIVE_CHECKOUT_ENABLED:"true",CANADAPOST_RATING_CLIENT_ID:"id",CANADAPOST_RATING_CLIENT_SECRET:"secret"};
 const carrier=async(url)=>url.endsWith("/oauth2/token")?Response.json({token_type:"Bearer",access_token:"mock"}):Response.json([{serviceCode:"USA.TP",priceDetails:{due:30}}]);
 const req=(path,body)=>new Request(origin+"/api/checkout-live/"+path,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 let writes=0;const stripe=async(url,init)=>{writes++;assert.equal(init.body.get("metadata[brick_shipping]"),"3000");assert.equal(init.body.get("metadata[brick_quote_zip]"),"90210");return Response.json({id:"cs_live_example",livemode:true,url:"https://checkout.stripe.com/c/pay/cs_live_example"});};
 const input={product:"brickos",country:"US",postal:"90210"};
 const q=await(await productionRequest(req("quote",input),ready,stripe,undefined,carrier)).json();assert.equal(q.shipping,3000);
 const stale=await productionRequest(req("session",{...input,requestId,shipping:1,service:"USA.TP"}),ready,stripe,undefined,carrier);assert.equal(stale.status,409);assert.equal(writes,0);
 const accepted=await productionRequest(req("session",{...input,requestId,shipping:q.shipping,service:q.service}),ready,stripe,undefined,carrier);assert.equal(accepted.status,200);assert.equal(writes,1);
});

test("public quote and session routes enforce runtime rate limiters before provider calls",async()=>{
 const ready={STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TAX_MODE:"no_collection_confirmed",LIVE_TERMS_APPROVED:"true",LIVE_ALLOWED_COUNTRIES:"CA,US",LIVE_SHIPPING_RATES_VERIFIED:"true",LIVE_CHECKOUT_ENABLED:"true"};
 let checks=0,providers=0;
 const deny={limit:async({key})=>{assert.equal(key,"192.0.2.42");checks++;return {success:false};}};
 const req=(path,body)=>new Request(origin+"/api/checkout-live/"+path,{method:"POST",headers:{origin,"content-type":"application/json","cf-connecting-ip":"192.0.2.42"},body:JSON.stringify(body)});
 const provider=async()=>{providers++;throw Error("provider must not be called");};
 for(const [path,body] of [["quote",{product:"bigbrick",country:"US",postal:"90210"}],["session",{product:"bigbrick",country:"CA",requestId}]]){
  const response=await productionRequest(req(path,body),{...ready,CHECKOUT_QUOTE_LIMIT:deny,CHECKOUT_SESSION_LIMIT:deny},provider,undefined,provider);
  assert.equal(response.status,429);assert.equal(response.headers.get("retry-after"),"60");
  const broken={limit:async()=>{throw Error("unavailable");}};
  assert.equal((await productionRequest(req(path,body),{...ready,CHECKOUT_QUOTE_LIMIT:broken,CHECKOUT_SESSION_LIMIT:broken},provider,undefined,provider)).status,503);
 }
 assert.equal(checks,2);assert.equal(providers,0);
});

test("owner cancellation is gated, refunds full amount once and blocks fulfillment",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const id="cs_live_1234567890123456",pi="pi_mock123",reference="BE-"+id.slice(-12).toUpperCase();
 let session={id,livemode:true,mode:"payment",currency:"cad",metadata:{environment:"live",product:"brickos",shipping_country:"CA",brick_checkout_version:"1",brick_subtotal:"12900",brick_shipping:"2000",brick_tax_mode:"no_collection_confirmed"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000,amount_tax:0,amount_discount:0},automatic_tax:{enabled:false},status:"complete",payment_status:"paid",payment_intent:pi,customer_details:{email:"customer@example.com"},shipping_details:{address:{country:"CA",line1:"Test"}},consent:{terms_of_service:"accepted"}};
 let refunds=0;
 const map=new Map(),storage={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k)})};
 const obj=new ShippingNotification({storage},{});
 const cfg={...accessEnv,STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_REFUND_KEY:"rk_live_refundmock",LIVE_REFUNDS_ENABLED:"true",SHIPPING_NOTIFICATIONS:{idFromName:()=>id,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})}};
 const stripe=async(url,init)=>{
  if(url.endsWith("/v1/refunds")){refunds++;assert.equal(init.body.get("amount"),"14900");assert.equal(init.body.get("payment_intent"),pi);assert.equal(init.headers["idempotency-key"],"brick-cancel-"+id);return Response.json({id:"re_mock",amount:14900,currency:"cad",payment_intent:pi,status:"pending"});}
  if(url.includes("payment_intents/"))return Response.json({id:pi,livemode:true,status:"succeeded",currency:"cad",amount_received:14900,latest_charge:{livemode:true,payment_intent:pi,currency:"cad",amount:14900,paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}});
  if(init.method==="POST"){session={...session,metadata:{...session.metadata,brick_fulfillment:init.body.get("metadata[brick_fulfillment]"),brick_refund_status:init.body.get("metadata[brick_refund_status]")}};}
  return Response.json(session);
 };
 const req=body=>new Request(ORDER_ORIGIN+"/api/checkout-live/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify(body)});
 const cancel={action:"cancel_order",id,reference,confirm:true};
 assert.equal((await productionRequest(req(cancel),{...cfg,LIVE_REFUNDS_ENABLED:"false"},stripe,accessFetch)).status,503);
 assert.equal((await productionRequest(req({...cancel,confirm:false}),cfg,stripe,accessFetch)).status,400);
 session.metadata.brick_fulfillment="shipped";
 assert.equal((await productionRequest(req(cancel),cfg,stripe,accessFetch)).status,409);
 session.metadata.brick_fulfillment="packed";
 const result=await productionRequest(req(cancel),cfg,stripe,accessFetch);assert.equal(result.status,200);const data=await result.json();assert.equal(data.order.fulfillment,"cancelled");assert.equal(data.refundStatus,"pending");
 assert.equal((await productionRequest(req(cancel),cfg,stripe,accessFetch)).status,409);
 assert.equal((await productionRequest(req({action:"update",id,fulfillment:"shipped",carrier:"Canada Post",tracking:"TEST"}),cfg,stripe,accessFetch)).status,409);
 assert.equal(refunds,1);
});

test("generated private order desk JavaScript parses",async()=>{const {liveDeskJs}=await import("../checkout/order-desk-assets.mjs");assert.doesNotThrow(()=>new Function(liveDeskJs));});

test("private preflight separates refund key presence and enable switch without contacting Stripe",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const req=()=>new Request(ORDER_ORIGIN+"/api/checkout-live/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify({action:"preflight"})});
 for(const [key,enabled,configured,ready] of [["rk_live_mock",false,true,false],["rk_test_mock",false,false,false],["rk_live_mock",true,true,true],["",true,false,false]]){
  const res=await productionRequest(req(),{...accessEnv,STRIPE_REFUND_KEY:key,LIVE_REFUNDS_ENABLED:String(enabled)},async()=>{throw Error("unexpected Stripe request")},accessFetch);
  assert.equal(res.status,200);const data=await res.json();assert.equal(data.refundKeyConfigured,configured);assert.equal(data.refundEnabled,enabled);assert.equal(data.refundReady,ready);assert.equal(Object.hasOwn(data,"STRIPE_REFUND_KEY"),false);
 }
});

test("store prices match live checkout and Canadian shipping remains unchanged",async()=>{
 const cfg={LIVE_ALLOWED_COUNTRIES:"CA",LIVE_TAX_MODE:"no_collection_confirmed",STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TERMS_APPROVED:"true",LIVE_SHIPPING_RATES_VERIFIED:"true",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},LIVE_CHECKOUT_ENABLED:"true"};
 const res=await productionRequest(new Request(origin+"/api/checkout-live/options"),cfg);
 const data=await res.json();
 assert.equal(data.products.find(p=>p.id==="brickos").amount,12900);
 assert.equal(data.products.find(p=>p.id==="bigbrick"),undefined);
 assert.equal(liveCheckoutParams("bigbrick","CA",origin,cfg),null);
 for(const [id,amount,shipping] of [["brickos",12900,2000]]){
  const p=liveCheckoutParams(id,"CA",origin,cfg);
  assert.equal(p.get("line_items[0][price_data][unit_amount]"),String(amount));
  assert.equal(p.get("metadata[brick_subtotal]"),String(amount));
  assert.equal(p.get("metadata[brick_shipping]"),String(shipping));
 }
});

test("private sandbox isolates test keys and does not enable public checkout",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_sandbox",STRIPE_LIVE_KEY:"rk_live_mock",LIVE_CHECKOUT_ENABLED:"false",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})}};
 const req=(host,path,body,auth=true)=>new Request(host+path,{method:body?"POST":"GET",headers:{origin:host,"content-type":"application/json",...(auth?{"cf-access-jwt-assertion":accessHeader}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let calls=0;
 const stripe=async(url,init)=>{calls++;assert.equal(init.headers.authorization,"Bearer rk_test_mock");assert.equal(init.body.get("metadata[environment]"),"sandbox");assert.equal(init.body.get("line_items[0][price_data][unit_amount]"),"12900");assert.equal(init.body.get("metadata[brick_shipping]"),"2000");assert.equal(init.body.get("success_url"),ORDER_ORIGIN+"/checkout-sandbox.html?result=returned&session_id={CHECKOUT_SESSION_ID}");return Response.json({id:"cs_test_123456789",livemode:false,url:"https://checkout.stripe.com/c/pay/cs_test_123456789"});};
 const body={product:"brickos",country:"CA",requestId};
 const path="/api/checkout-sandbox/session";
 assert.equal((await productionRequest(req(origin,path,body),cfg,stripe,accessFetch)).status,404);
 assert.equal((await productionRequest(req(ORDER_ORIGIN,path,body,false),cfg,stripe,accessFetch)).status,403);
 assert.equal((await productionRequest(req(ORDER_ORIGIN,path,body),{...cfg,SANDBOX_ENABLED:"false"},stripe,accessFetch)).status,404);
 assert.equal((await productionRequest(req(ORDER_ORIGIN,path,body),{...cfg,STRIPE_SANDBOX_KEY:"rk_live_wrong"},stripe,accessFetch)).status,503);
 const r=await productionRequest(req(ORDER_ORIGIN,path,body),cfg,stripe,accessFetch);assert.equal(r.status,200);assert.equal((await r.json()).test,true);
 assert.equal((await productionRequest(req(origin,"/api/checkout-live/session",body),cfg,stripe,accessFetch)).status,503);
 assert.equal(calls,1);
});

test("sandbox diagnostics are owner-only and reveal no secrets",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock"};
 const make=(host,path,auth=true)=>new Request(host+path,{headers:auth?{"cf-access-jwt-assertion":accessHeader}:{}});
 assert.equal((await productionRequest(make(origin,"/sandbox-status"),cfg,undefined,accessFetch)).status,404);
 assert.equal((await productionRequest(make(ORDER_ORIGIN,"/sandbox-status",false),cfg,undefined,accessFetch)).status,403);
 const r=await productionRequest(make(ORDER_ORIGIN,"/sandbox-status"),cfg,undefined,accessFetch);
 assert.equal(r.status,200);const d=await r.json();assert.equal(d.enabled,true);assert.equal(d.keyConfigured,true);assert.equal(d.webhookConfigured,true);assert.equal(JSON.stringify(d).includes("rk_test_mock"),false);
 assert.equal((await productionRequest(make(ORDER_ORIGIN,"/sandbox"),{...cfg,SANDBOX_ENABLED:"false"},undefined,accessFetch)).status,503);
 assert.equal((await productionRequest(make(ORDER_ORIGIN,"/sandbox/"),cfg,undefined,accessFetch)).status,307);
});

test("merchant paid-order notice goes to Brick ECU mailbox, not the customer, with separate duplicate protection",async()=>{
 const {sendMerchantOrderEmail}=await import("../checkout/gmail-notifications.mjs");
 const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};
 const order={test:true,state:"paid",currency:"cad",subtotal:12900,shipping:2000,tax:0,total:14900,reference:"BE-TEST",product:"BrickOS",email:"customer@example.com",shippingReview:true};
 const mock=async(url,init)=>{if(url.includes("oauth2.googleapis.com"))return Response.json({access_token:"mocktoken"});const mime=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();assert.match(mime,/To: brickecu@gmail\.com/);assert.match(mime,/Subject: \[TEST\] Brick ECU new paid order - BE-TEST/);const body=Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString();assert.match(body,/Total: CAD \$149\.00/);assert.match(body,/HOLD:/);assert.match(body,/order-desk-sandbox/);return Response.json({id:"merchant"});};
 await assert.rejects(sendMerchantOrderEmail({...order,state:"pending"},cfg,mock));assert.equal((await sendMerchantOrderEmail(order,cfg,mock)).id,"merchant");
 const storage={transaction:async fn=>fn({get:async key=>{assert.equal(key,"merchant_order");return {state:"sent"};},put:async()=>{throw Error("duplicate");}})};
 const res=await new ShippingNotification({storage},cfg).fetch(new Request("https://internal/send",{method:"POST",body:JSON.stringify({...order,kind:"merchant_order"})}));assert.equal((await res.json()).state,"already_sent");
});

test("sandbox refund failure reports provider status and permits only safe held test retry with same idempotency key",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const id="cs_test_1234567890123456",pi="pi_mock123",reference="BE-"+id.slice(-12).toUpperCase();
 let session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"sandbox",product:"brickos",shipping_country:"CA",brick_checkout_version:"1",brick_subtotal:"12900",brick_shipping:"2000",brick_tax_mode:"no_collection_confirmed"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000,amount_tax:0,amount_discount:0},automatic_tax:{enabled:false},status:"complete",payment_status:"paid",payment_intent:pi,customer_details:{email:"customer@example.com"},shipping_details:{address:{country:"CA",line1:"Test"}},consent:{terms_of_service:"accepted"}};
 let refunds=0,reads=0;
 const map=new Map(),storage={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k)})};
 const obj=new ShippingNotification({storage},{});
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock",SHIPPING_NOTIFICATIONS:{idFromName:()=>id,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})}};
 const stripe=async(url,init)=>{
  assert.equal(init.headers.authorization,"Bearer rk_test_mock");
  if(url.endsWith("/v1/refunds")){refunds++;assert.equal(init.headers["idempotency-key"],"brick-cancel-"+id);assert.equal(init.body.get("amount"),"14900");if(refunds===1)return Response.json({error:{type:"invalid_request_error",code:"permission_denied"}},{status:403,headers:{"request-id":"req_test123"}});return Response.json({id:"re_mock",amount:14900,currency:"cad",payment_intent:pi,status:"succeeded"});}
  if(url.includes("payment_intents/")){reads++;return Response.json({id:pi,livemode:false,status:"succeeded",currency:"cad",amount_received:14900,latest_charge:{livemode:false,payment_intent:pi,currency:"cad",amount:14900,paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}});}
  if(init.method==="POST"){session={...session,metadata:{...session.metadata,brick_fulfillment:init.body.get("metadata[brick_fulfillment]"),brick_refund_status:init.body.get("metadata[brick_refund_status]")}};}
  return Response.json(session);
 };
 const req=body=>new Request(ORDER_ORIGIN+"/api/checkout-sandbox/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify(body)});
 const cancel={action:"cancel_order",id,reference,confirm:true};
 const first=await productionRequest(req(cancel),cfg,stripe,accessFetch);assert.equal(first.status,502);assert.match((await first.json()).error,/Stripe HTTP 403.*permission_denied.*req_test123/);assert.equal(map.get("order_mutation").hold,true);
 assert.equal((await productionRequest(req({action:"update",id,fulfillment:"shipped",carrier:"Canada Post",tracking:"TEST"}),cfg,stripe,accessFetch)).status,409);
 const second=await productionRequest(req(cancel),cfg,stripe,accessFetch);assert.equal(second.status,200);const data=await second.json();assert.equal(data.order.fulfillment,"cancelled");assert.equal(data.refundStatus,"succeeded");assert.equal(map.has("order_mutation"),false);
 assert.equal((await productionRequest(req(cancel),cfg,stripe,accessFetch)).status,409);assert.equal(refunds,2);assert.equal(reads,2);
});

test("already succeeded full sandbox refund is reconciled without a second refund POST",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const id="cs_test_1234567890123456",pi="pi_mock123",reference="BE-"+id.slice(-12).toUpperCase();
 let session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"sandbox",product:"brickos",shipping_country:"CA",brick_checkout_version:"1",brick_subtotal:"12900",brick_shipping:"2000",brick_tax_mode:"no_collection_confirmed"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000,amount_tax:0,amount_discount:0},automatic_tax:{enabled:false},status:"complete",payment_status:"paid",payment_intent:pi,customer_details:{email:"customer@example.com"},shipping_details:{address:{country:"CA",line1:"Test"}},consent:{terms_of_service:"accepted"}};
 let refunds=0,reads=0;
 const map=new Map([["order_mutation",{token:"previous-token",hold:true}]]),storage={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k)})};
 const obj=new ShippingNotification({storage},{});
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock",SHIPPING_NOTIFICATIONS:{idFromName:()=>id,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})}};
 const stripe=async(url,init)=>{
  assert.equal(init.headers.authorization,"Bearer rk_test_mock");
  if(url.endsWith("/v1/refunds")){refunds++;throw Error("duplicate refund POST");} if(url.includes("/v1/refunds?")){assert.equal(init.method,"GET");return Response.json({has_more:false,data:[{id:"re_mock",amount:14900,currency:"cad",payment_intent:pi,status:"succeeded",metadata:{brick_order_reference:reference}}]});}
  if(url.includes("payment_intents/")){reads++;return Response.json({id:pi,livemode:false,status:"succeeded",currency:"cad",amount_received:14900,latest_charge:{livemode:false,payment_intent:pi,currency:"cad",amount:14900,paid:true,captured:true,refunded:true,amount_refunded:14900,disputed:false}});}
  if(init.method==="POST"){session={...session,metadata:{...session.metadata,brick_fulfillment:init.body.get("metadata[brick_fulfillment]"),brick_refund_status:init.body.get("metadata[brick_refund_status]")}};}
  return Response.json(session);
 };
 const req=body=>new Request(ORDER_ORIGIN+"/api/checkout-sandbox/admin",{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify(body)});
 const cancel={action:"cancel_order",id,reference,confirm:true};
 const result=await productionRequest(req(cancel),cfg,stripe,accessFetch);assert.equal(result.status,200);const data=await result.json();assert.equal(data.order.fulfillment,"cancelled");assert.equal(data.refundStatus,"succeeded");assert.equal(data.reconciled,true);assert.equal(refunds,0);assert.equal(reads,1);assert.equal(map.has("order_mutation"),false);
 assert.equal((await productionRequest(req(cancel),cfg,stripe,accessFetch)).status,409);assert.equal(refunds,0);
});

test("customer order token is stable, random, per-order and rejects incorrect tokens",async()=>{
 const map=new Map(),storage={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)})};
 const obj=new ShippingNotification({storage},{});
 const call=async body=>(await obj.fetch(new Request("https://internal/manage-token",{method:"POST",body:JSON.stringify(body)}))).json();
 assert.deepEqual(await call({action:"verify",token:"0".repeat(64)}),{ok:false});
 const a=await call({action:"issue"}),b=await call({action:"issue"});assert.match(a.token,/^[a-f0-9]{64}$/);assert.equal(a.token,b.token);
 assert.deepEqual(await call({action:"verify",token:a.token}),{ok:true,locked:false});
 const wrong=(a.token[0]==="0"?"1":"0")+a.token.slice(1);assert.deepEqual(await call({action:"verify",token:wrong}),{ok:false});
 map.set("order_mutation",{hold:true});assert.deepEqual(await call({action:"verify",token:a.token}),{ok:true,locked:true});
});
test("customer portal sandbox allows private token view and predispatch cancellation, rejects unauthorized and shipped orders, hides private owner data",async()=>{
 const id="cs_test_1234567890123456",pi="pi_mock123",reference="BE-"+id.slice(-12).toUpperCase();
 let session={id,livemode:false,mode:"payment",currency:"cad",metadata:{environment:"sandbox",product:"brickos",shipping_country:"CA",brick_checkout_version:"1",brick_subtotal:"12900",brick_shipping:"2000",brick_tax_mode:"no_collection_confirmed"},amount_subtotal:12900,amount_total:14900,total_details:{amount_shipping:2000,amount_tax:0,amount_discount:0},automatic_tax:{enabled:false},status:"complete",payment_status:"paid",payment_intent:pi,customer_details:{email:"customer@example.com"},shipping_details:{address:{country:"CA",line1:"Private"}},consent:{terms_of_service:"accepted"}};
 const map=new Map(),storage={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k)})},obj=new ShippingNotification({storage},{});
 const issued=await (await obj.fetch(new Request("https://internal/manage-token",{method:"POST",body:JSON.stringify({action:"issue"})}))).json();
 let reads=0,refunds=0;
 const cfg={SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock",ORDER_ACCESS_EMAIL:"owner@example.com",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},SHIPPING_NOTIFICATIONS:{idFromName:()=>id,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})}};
 const stripe=async(url,init)=>{
  assert.equal(init.headers.authorization,"Bearer rk_test_mock");reads++;
  if(url.endsWith("/v1/refunds")){refunds++;return Response.json({id:"re_mock",amount:14900,currency:"cad",payment_intent:pi,status:"succeeded"});}
  if(url.includes("payment_intents/"))return Response.json({id:pi,livemode:false,status:"succeeded",currency:"cad",amount_received:14900,latest_charge:{livemode:false,payment_intent:pi,currency:"cad",amount:14900,paid:true,captured:true,refunded:false,amount_refunded:0,disputed:false}});
  if(init.method==="POST"){session={...session,metadata:{...session.metadata,brick_fulfillment:init.body.get("metadata[brick_fulfillment]"),brick_refund_status:init.body.get("metadata[brick_refund_status]")}};}
  return Response.json(session);
 };
 const call=(body,host=origin,header=origin,path="/api/checkout-sandbox/manage")=>productionRequest(new Request(host+path,{method:"POST",headers:{origin:header,"content-type":"application/json"},body:JSON.stringify(body)}),cfg,stripe,()=>{throw Error("owner access must not be called");});
 const view={id,token:issued.token,action:"view"},cancel={...view,action:"cancel",confirm:true};
 assert.equal((await call({...view,token:"0".repeat(64)})).status,403);assert.equal((await call(view,origin,"https://evil.example")).status,403);assert.equal(reads,0);
 const result=await call(view);assert.equal(result.status,200);const d=await result.json();assert.equal(d.canCancel,true);assert.equal(d.total,14900);assert.equal(d.reference,reference);assert.equal(Object.hasOwn(d,"address"),false);assert.equal(Object.hasOwn(d,"email"),false);assert.equal(Object.hasOwn(d,"id"),false);
 session.metadata.brick_fulfillment="shipped";assert.equal((await call(cancel)).status,409);assert.equal(refunds,0);
 session.metadata.brick_fulfillment="packed";const done=await call(cancel);assert.equal(done.status,200);const cancelled=await done.json();assert.equal(cancelled.fulfillment,"cancelled");assert.equal(cancelled.refundStatus,"succeeded");assert.equal(cancelled.canCancel,false);
 assert.equal((await call(cancel)).status,409);assert.equal(refunds,1);
 const page=await productionRequest(new Request(origin+"/manage-order-test"),cfg,stripe);assert.equal(page.status,200);assert.match(await page.text(),/Manage your order/);assert.equal(page.headers.get("referrer-policy"),"no-referrer");
 const {customerOrderScript}=await import("../checkout/customer-order.mjs");assert.doesNotThrow(()=>new Function(customerOrderScript));
});
test("confirmation includes the private order link, not the owner domain",async()=>{
 const cfg={GMAIL_CLIENT_ID:"client",GMAIL_CLIENT_SECRET:"secret",GMAIL_REFRESH_TOKEN:"refresh"};
 const link="https://brickecu.com/manage-order-test#cs_test_1234567890123456."+"a".repeat(64);
 const order={test:true,state:"paid",currency:"cad",subtotal:12900,shipping:2000,tax:0,total:14900,reference:"BE-TEST",product:"BrickOS",email:"customer@example.com",manageUrl:link};
 const mock=async(url,init)=>{if(url.includes("oauth2.googleapis.com"))return Response.json({access_token:"mocktoken"});const mime=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();const body=Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString();assert.ok(body.includes(link));return Response.json({id:"confirmation"});};
 assert.equal((await sendConfirmationEmail(order,cfg,mock)).id,"confirmation");
});

test("mixed cart validates quantities, server prices and separate parcel shipping; old order APIs remain compatible",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})}};
 let writes=0,session;
 const id="cs_test_1234567890123456";
 const stripe=async(url,init)=>{
  assert.equal(init.headers.authorization,"Bearer rk_test_mock");
  if(init.method==="POST"){writes++;const p=init.body;assert.equal(p.get("line_items[0][quantity]"),"2");assert.equal(p.get("line_items[1][quantity]"),"1");assert.equal(p.get("line_items[0][price_data][unit_amount]"),"12900");assert.equal(p.get("line_items[1][price_data][unit_amount]"),"84900");assert.equal(p.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),"6500");assert.equal(p.get("metadata[brick_subtotal]"),"110700");assert.equal(p.get("metadata[brick_checkout_version]"),"2");
   const metadata=Object.fromEntries([...p].filter(([k])=>k.startsWith("metadata[")).map(([k,v])=>[k.slice(9,-1),v]));
   session={id,livemode:false,mode:"payment",currency:"cad",metadata,amount_subtotal:110700,amount_total:117200,total_details:{amount_shipping:6500,amount_tax:0,amount_discount:0},automatic_tax:{enabled:false},status:"complete",payment_status:"paid",customer_details:{email:"customer@example.com"},shipping_details:{address:{country:"CA",line1:"Test"}},consent:{terms_of_service:"accepted"}};
   return Response.json({id,livemode:false,url:"https://checkout.stripe.com/c/pay/"+id});
  }
  return Response.json(session);
 };
 const req=(path,body)=>new Request(ORDER_ORIGIN+"/api/checkout-sandbox/"+path,{method:"POST",headers:{origin:ORDER_ORIGIN,"content-type":"application/json","cf-access-jwt-assertion":accessHeader},body:JSON.stringify(body)});
 for(const items of [{brickos:0},{brickos:1.5},{brickos:10,bigbrick:1},{fake:1},{brickos:-1},[]])assert.equal((await productionRequest(req("session",{items,country:"CA",requestId}),cfg,stripe,accessFetch)).status,400);
 const input={items:{bigbrick:1,brickos:2},country:"CA",requestId};
 assert.equal((await productionRequest(req("session",{...input,amount:1}),cfg,stripe,accessFetch)).status,400);
 assert.equal(writes,0);
 assert.equal((await productionRequest(req("session",input),cfg,stripe,accessFetch)).status,200);
 const res=await productionRequest(req("confirmation",{sessionId:id}),cfg,stripe,accessFetch);assert.equal(res.status,200);const order=await res.json();assert.equal(order.quantity,3);assert.equal(order.items[0].quantity,2);assert.equal(order.items[1].id,"bigbrick");assert.equal(order.total,117200);
 session.metadata.brick_shipping="1";assert.equal((await productionRequest(req("confirmation",{sessionId:id}),cfg,stripe,accessFetch)).status,404);assert.equal(writes,1);
});

test("sandbox cart routes use isolated storage and test markers and link to sandbox checkout",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture();
 const fs=await import("node:fs/promises");
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",ASSETS:{fetch:async request=>new Response(await fs.readFile("."+new URL(request.url).pathname,"utf8"))}};
 const req=path=>new Request(ORDER_ORIGIN+path,{headers:{"cf-access-jwt-assertion":accessHeader}});
 const page=await productionRequest(req("/sandbox"),cfg,undefined,accessFetch);assert.equal(page.status,200);const html=await page.text();assert.match(html,/Sandbox shopping cart/);assert.match(html,/href="\/checkout-sandbox.html"/);assert.match(html,/src="\/cart-sandbox\.js\?v=3"/);
 const js=await(await productionRequest(req("/cart-sandbox.js"),cfg,undefined,accessFetch)).text();assert.match(js,/d.test!==true/);assert.match(js,/brick-cart-sandbox-v1/);assert.match(js,/\/api\/checkout-sandbox\/options/);assert.doesNotThrow(()=>new Function(js));
 const checkout=await(await productionRequest(req("/checkout-sandbox.html"),cfg,undefined,accessFetch)).text();assert.match(checkout,/href="\/sandbox-cart"/);assert.match(checkout,/Sandbox checkout/);assert.doesNotMatch(checkout,/id="checkout-product"/);
 const script=await(await productionRequest(req("/checkout-sandbox.js"),cfg,undefined,accessFetch)).text();assert.match(script,/brick-cart-sandbox-v1/);assert.doesNotThrow(()=>new Function(script));
});

test("cart buttons work before payment activation and on an unavailable checkout API",async()=>{
 const fs=await import("node:fs/promises"),vm=await import("node:vm");
 const script=await fs.readFile("cart.js","utf8");
 const node=()=>({children:[],hidden:false,disabled:false,textContent:"",append(...x){this.children.push(...x);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(type,fn){this[type]=fn;}});
 for(const fail of [false,true]){
  const ids=Object.fromEntries(["cart-status","cart-lines","cart-total","cart-products","cart-checkout","cart-catalog"].map(x=>[x,node()]));
  const storage=new Map();
  await vm.runInNewContext(script,{document:{getElementById:id=>ids[id],createElement:node},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},location:{href:"https://brickecu.com/cart.html"},history:{replaceState(){}},URL,Intl,fetch:async()=>{if(fail)throw Error("network");return {ok:true,json:async()=>({test:false,available:false,products:[{id:"brickos",name:"BrickOS",amount:12900},{id:"bigbrick",name:"Big Brick",amount:84900}]})};}});
  assert.equal(ids["cart-catalog"].hidden,false);assert.equal(ids["cart-checkout"].hidden,true);
  const add=ids["cart-products"].children[0];assert.equal(add.disabled,false);add.click();assert.deepEqual(JSON.parse(storage.get("brick-cart-live-v1")),{brickos:1});assert.match(ids["cart-total"].textContent,/129/);assert.equal(ids["cart-checkout"].hidden,false);
 }
});

test("authenticated sandbox cart embeds sandbox availability and enables checkout navigation for populated carts",async()=>{
 const {accessEnv,accessHeader,accessFetch}=await accessFixture(),fs=await import("node:fs/promises"),vm=await import("node:vm");
 const cfg={...accessEnv,SANDBOX_ENABLED:"true",STRIPE_SANDBOX_KEY:"rk_test_mock",STRIPE_SANDBOX_WEBHOOK_SECRET:"whsec_mock",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},ASSETS:{fetch:async req=>new Response(await fs.readFile("."+new URL(req.url).pathname,"utf8"))}};
 const req=path=>new Request(ORDER_ORIGIN+path,{headers:{"cf-access-jwt-assertion":accessHeader}});
 const html=await(await productionRequest(req("/sandbox"),cfg,undefined,accessFetch)).text(),embedded=html.match(/data-checkout-options="([^"]+)"/)[1];
 const options=JSON.parse(decodeURIComponent(embedded));assert.equal(options.available,true);assert.equal(options.test,true);assert.deepEqual(options.missing,[]);assert.match(html,/href="\/sandbox-cart#cart-catalog"/);
 const js=await(await productionRequest(req("/cart-sandbox.js?v=3"),cfg,undefined,accessFetch)).text();
 const node=()=>({children:[],hidden:false,disabled:false,textContent:"",append(...x){this.children.push(...x);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(type,fn){this[type]=fn;}});
 const ids=Object.fromEntries(["cart-status","cart-lines","cart-total","cart-products","cart-checkout","cart-catalog"].map(x=>[x,node()]));
 const storage=new Map();
 await vm.runInNewContext(js,{document:{body:{dataset:{checkoutOptions:embedded}},getElementById:id=>ids[id],createElement:node},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},location:{href:ORDER_ORIGIN+"/sandbox"},history:{replaceState(){}},URL,Intl,fetch:async()=>{throw Error("unexpected network fetch");}});
 ids["cart-products"].children[0].click();assert.equal(ids["cart-checkout"].hidden,false);assert.equal(JSON.parse(storage.get("brick-cart-sandbox-v1")).brickos,1);
 let prevented=false;ids["cart-checkout"].click({preventDefault(){prevented=true;}});assert.equal(prevented,false);
 const checkout=await(await productionRequest(req("/checkout-sandbox.html"),cfg,undefined,accessFetch)).text();assert.match(checkout,/data-checkout-options="/);assert.match(checkout,/Back to sandbox cart/);
 const disabled=await(await productionRequest(new Request(origin+"/api/checkout-live/options"),cfg)).json();assert.equal(disabled.available,false);
});


test("retired ECU cannot be quoted or purchased through public checkout",async()=>{
 const cfg={LIVE_ALLOWED_COUNTRIES:"CA,US",LIVE_TAX_MODE:"no_collection_confirmed",STRIPE_LIVE_KEY:"rk_live_mock",STRIPE_LIVE_WEBHOOK_SECRET:"whsec_mock",LIVE_WEBHOOK_VERIFIED:"true",LIVE_TERMS_APPROVED:"true",LIVE_SHIPPING_RATES_VERIFIED:"true",CHECKOUT_QUOTE_LIMIT:{limit:async()=>({success:true})},CHECKOUT_SESSION_LIMIT:{limit:async()=>({success:true})},LIVE_CHECKOUT_ENABLED:"true"};
 let calls=0;const provider=async()=>{calls++;throw Error("retired item must not reach provider");};
 const req=(path,body)=>new Request(origin+"/api/checkout-live/"+path,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 for(const items of [{bigbrick:1},{brickos:1,bigbrick:1}]){
  assert.equal((await productionRequest(req("session",{items,country:"CA",requestId}),cfg,provider,undefined,provider)).status,400);
  assert.equal((await productionRequest(req("quote",{items,country:"US",postal:"90210"}),cfg,provider,undefined,provider)).status,400);
 }
 assert.equal((await productionRequest(req("session",{product:"bigbrick",country:"CA",requestId}),cfg,provider,undefined,provider)).status,400);
 assert.equal((await productionRequest(req("quote",{product:"bigbrick",country:"US",postal:"90210"}),cfg,provider,undefined,provider)).status,422);
 assert.equal(calls,0);
});
