// Order-only Gmail transport and persistent duplicate protection.
const mailbox="brickecu@gmail.com";
const enc=new TextEncoder();
function base64(s){const bytes=enc.encode(s);let bin="";for(const byte of bytes)bin+=String.fromCharCode(byte);return btoa(bin);}
export function gmailConfigured(env){return ["GMAIL_CLIENT_ID","GMAIL_CLIENT_SECRET","GMAIL_REFRESH_TOKEN"].every(k=>typeof env[k]==="string"&&env[k].trim().length>0);}
const safeCodes=new Set(["invalid_grant","invalid_client","unauthorized_client","invalid_scope","invalid_request","access_denied","unsupported_grant_type","authError","insufficientPermissions","accessNotConfigured","forbidden","rateLimitExceeded","userRateLimitExceeded","dailyLimitExceeded","badRequest","failedPrecondition","mailRateLimitExceeded","PERMISSION_DENIED","UNAUTHENTICATED","RESOURCE_EXHAUSTED","INVALID_ARGUMENT"]);
function diagnostic(stage,status,code){return {stage,status:Number.isInteger(status)?status:0,code:safeCodes.has(code)?code:"unknown"};}
async function accessToken(env,fetcher){
 let response;try{response=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",redirect:"manual",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID.trim(),client_secret:env.GMAIL_CLIENT_SECRET.trim(),refresh_token:env.GMAIL_REFRESH_TOKEN.trim(),grant_type:"refresh_token"}),signal:AbortSignal.timeout(10000)});}catch{throw Object.assign(Error("Google token request failed"),{safeRetry:true,diagnostic:diagnostic("oauth",0,"unknown")});}
 let data;try{data=await response.json();}catch{data={};}
 if(!response.ok||typeof data.access_token!=="string"||!data.access_token||/[\r\n]/.test(data.access_token))throw Object.assign(Error("Google authorization failed"),{safeRetry:true,diagnostic:diagnostic("oauth",response.status,data.error)});
 if(typeof data.scope==="string"&&!data.scope.split(/\s+/).some(s=>["https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/gmail.compose","https://mail.google.com/","https://www.googleapis.com/auth/gmail.modify"].includes(s)))throw Object.assign(Error("Gmail permission missing"),{safeRetry:true,diagnostic:diagnostic("oauth",response.status,"invalid_scope")});
 return data.access_token;
}
export async function gmailHealth(env,fetcher=(url,init)=>globalThis.fetch(url,init)){
 const missing=["GMAIL_CLIENT_ID","GMAIL_CLIENT_SECRET","GMAIL_REFRESH_TOKEN"].filter(k=>typeof env[k]!=="string"||!env[k].trim());
 if(missing.length)return {state:"not_configured",missing};
 try{await accessToken(env,fetcher);return {state:"authorized"};}catch(e){return {state:"retryable",diagnostic:e?.diagnostic||diagnostic("oauth",0,"unknown")};}
}
function validOrder(order,kind){return typeof order?.test==="boolean"&&typeof order.email==="string"&&order.email.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(order.email)&&(kind==="shipping"?order.fulfillment==="shipped"&&!!order.carrier&&!!order.tracking:kind==="packing"?order.fulfillment==="packed":(["confirmation","merchant_order"].includes(kind)&&order.state==="paid"||["refund_owner","refund_customer"].includes(kind)&&order.state==="cancelled"&&["pending","succeeded"].includes(order.refundStatus))&&order.currency==="cad"&&[order.subtotal,order.shipping,order.tax??0,order.total].every(n=>Number.isSafeInteger(n)&&n>=0)&&order.total===order.subtotal+order.shipping+(order.tax??0));}
export function sendShippingEmail(order,env,fetcher){return sendOrderEmail(order,env,"shipping",fetcher);}
export function sendPackingEmail(order,env,fetcher){return sendOrderEmail(order,env,"packing",fetcher);}
export function sendConfirmationEmail(order,env,fetcher){return sendOrderEmail(order,env,"confirmation",fetcher);}
async function sendOrderEmail(order,env,kind,fetcher=(url,init)=>globalThis.fetch(url,init)){
 if(!gmailConfigured(env))throw Error("Gmail is not configured.");
 if(!validOrder(order,kind))throw Error("Invalid order for notification.");
 const recipient=kind==="merchant_order"?mailbox:kind==="refund_owner"?env.ORDER_ACCESS_EMAIL:order.email;
 if(typeof recipient!=="string"||!/^[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(recipient))throw Error("Invalid recipient.");

 const token=await accessToken(env,fetcher);
 const money=n=>"CAD $"+(n/100).toFixed(2);
 const lines=kind==="merchant_order"?[order.test?"TEST ORDER — no real payment or shipment.":"A new paid Brick ECU order has arrived.","","Order: "+order.reference,"Product: "+order.product,"Quantity: "+(order.quantity||1),"Subtotal: "+money(order.subtotal),"Shipping: "+money(order.shipping),"Tax: "+money(order.tax??0),"Total: "+money(order.total),"",order.shippingReview?"HOLD: shipping address differs from the quote. Resolve before dispatch.":"Review the order before packing or dispatch.","Order dashboard: https://orders.brickecu.com/"+(order.test?"order-desk-sandbox":"")]:kind==="refund_owner"||kind==="refund_customer"?["Order cancelled; do not dispatch.","","Order: "+order.reference,"Product: "+order.product,"Refund amount: "+money(order.total),"Stripe refund status: "+order.refundStatus,"The refund is returned to the original payment method; pending refunds are not final."]:kind==="shipping"?[order.test?"This is a Brick ECU TEST shipping notification. No real parcel was dispatched.":"Your Brick ECU order has shipped.","","Order: "+order.reference,"Product: "+order.product,"Carrier: "+order.carrier,"Tracking: "+order.tracking]:kind==="packing"?[order.test?"This is a Brick ECU TEST packing notification. No real parcel was packed.":"Your Brick ECU order has been packed and is awaiting dispatch.","","Order: "+order.reference,"Product: "+order.product,"","We will email your carrier and tracking details when your order ships."]:[order.test?"This is a Brick ECU TEST order confirmation. No real payment was taken.":"Thank you for your Brick ECU order. Your payment has been received.","","Order: "+order.reference,"Product: "+order.product,"Quantity: "+(order.quantity||1),"Subtotal: "+money(order.subtotal),"Shipping: "+money(order.shipping),"Tax: "+money(order.tax??0),"Total: "+money(order.total),"","We will send shipping details when your order is dispatched."];
 const manage=kind==="confirmation"&&typeof order.manageUrl==="string"&&/^https:\/\/brickecu\.com\/manage-order(?:-test)?#cs_(?:live|test)_[A-Za-z0-9]{8,250}\.[a-f0-9]{64}$/.test(order.manageUrl)?["","Manage your order (private link — do not share):",order.manageUrl]:[];
 const body=[...lines,...manage,"","Questions? Reply to "+mailbox].join("\r\n");
 const mime=["From: Brick ECU <"+mailbox+">","To: "+recipient,"Reply-To: "+mailbox,"Subject: "+(order.test?"[TEST] ":"")+"Brick ECU "+(kind==="merchant_order"?"new paid order - "+order.reference:kind==="refund_owner"?"owner cancellation notice":kind==="refund_customer"?"cancellation confirmation":kind==="shipping"?"shipping confirmation":kind==="packing"?"order packed":"order confirmation"),"MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",base64(body).match(/.{1,76}/g).join("\r\n")].join("\r\n");
 const response=await fetcher("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{method:"POST",redirect:"manual",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({raw:base64(mime).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}),signal:AbortSignal.timeout(15000)});
 if(!response.ok){let error;try{error=(await response.json()).error;}catch{}throw Object.assign(Error("Gmail rejected the message."),{safeRetry:[400,401,403,404,429].includes(response.status),diagnostic:diagnostic("gmail",response.status,error?.errors?.[0]?.reason||error?.status)});}
 const result=await response.json();if(typeof result.id!=="string"||!result.id)throw Error("Gmail send outcome uncertain. Check Sent mail before retrying.");
 return {accepted:true,id:result.id};
}


export async function sendCompatibilityEmail({name,contact,bytes},env,fetcher=(url,init)=>globalThis.fetch(url,init)){
 if(!gmailConfigured(env)||!(bytes instanceof Uint8Array)||bytes.length>2097152||!name.toLowerCase().endsWith('.ini'))throw Error('Invalid compatibility submission');
 const token=await accessToken(env,fetcher),boundary='brick-compat-'+crypto.randomUUID(),safeName=name.replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,180)||'definition.ini';
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const attachment=btoa(binary).match(/.{1,76}/g).join('\r\n');
 const body=base64('Consented website INI submission for compatibility review.\nOriginal filename: '+name+'\nOptional contact: '+(contact||'Not supplied')+'\nNo capture file was included.').match(/.{1,76}/g).join('\r\n');
 const mime=['From: Brick ECU <'+mailbox+'>','To: '+mailbox,'Subject: BrickOS INI compatibility submission','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',body,'--'+boundary,'Content-Type: application/octet-stream; name="'+safeName+'"','Content-Disposition: attachment; filename="'+safeName+'"','Content-Transfer-Encoding: base64','',attachment,'--'+boundary+'--',''].join('\r\n');
 const res=await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',redirect:'manual',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({raw:base64(mime).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}),signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('Gmail submission rejected');
 const result=await res.json();return {accepted:typeof result.id==='string'&&!!result.id};
}
// One durable object per Stripe session. Persist the claim before calling Gmail.
export class ShippingNotification {
 constructor(ctx,env){this.ctx=ctx;this.env=env;}
 async fetch(request){
  if(request.method!=="POST")return Response.json({state:"unavailable"},{status:405});
  const order=await request.json();
  if(new URL(request.url).pathname==="/compatibility-budget"){
   const ok=await this.ctx.storage.transaction(async tx=>{const now=Date.now(),prior=await tx.get('compatibility_budget'),window=prior&&now-prior.started<3600000?prior:{started:now,count:0};if(window.count>=10)return false;await tx.put('compatibility_budget',{started:window.started,count:window.count+1});return true;});return Response.json({ok});
  }
  if(new URL(request.url).pathname==="/manage-token"){
   if(!["issue","verify"].includes(order.action))return Response.json({ok:false},{status:400});
   const result=await this.ctx.storage.transaction(async tx=>{
    let token=await tx.get("customer_manage_token_v1");
    if(order.action==="issue"){
     if(!token){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");await tx.put("customer_manage_token_v1",token);}
     return {token};
    }
    if(typeof token!=="string"||typeof order.token!=="string"||token.length!==64||order.token.length!==64)return {ok:false};
    let diff=0;for(let i=0;i<64;i++)diff|=token.charCodeAt(i)^order.token.charCodeAt(i);
    if(diff!==0)return {ok:false};
    return {ok:true,locked:!!await tx.get("order_mutation")};
   });
   return Response.json(result);
  }
  if(new URL(request.url).pathname==="/mutation"){
   if(!["begin","finish","resume_sandbox"].includes(order.action)||typeof order.token!=="string"||!/^[0-9a-f-]{36}$/i.test(order.token))return Response.json({ok:false});
   const ok=await this.ctx.storage.transaction(async tx=>{
    const prior=await tx.get("order_mutation");
    if(order.action==="begin"){if(prior)return false;await tx.put("order_mutation",{token:order.token});return true;}
    if(order.action==="resume_sandbox"){if(prior?.hold!==true)return false;await tx.put("order_mutation",{token:order.token});return true;}
    if(prior?.token!==order.token)return false;
    if(order.hold===true)await tx.put("order_mutation",{token:order.token,hold:true});else await tx.delete("order_mutation");
    return true;
   });return Response.json({ok});
  }
  const kind=order.kind??"shipping";
  if(!["shipping","packing","confirmation","merchant_order","refund_owner","refund_customer"].includes(kind))return Response.json({state:"invalid_order"});
  if(new URL(request.url).pathname==="/status"){const record=await this.ctx.storage.get(kind);return Response.json({state:record?.state||"not_sent",diagnostic:record?.diagnostic||null});}
  if(!gmailConfigured(this.env))return Response.json({state:"not_configured"});
  if(!validOrder(order,kind))return Response.json({state:"invalid_order"});
  const claim=await this.ctx.storage.transaction(async tx=>{
    const prior=await tx.get(kind);
    if(prior?.state==="sent")return "already_sent";
    if(prior?.state==="sending"||prior?.state==="uncertain")return "uncertain";
    await tx.put(kind,{state:"sending"});return "claimed";
  });
  if(claim!=="claimed")return Response.json({state:claim});
  try{
   const sent=await sendOrderEmail(order,this.env,kind);
   await this.ctx.storage.put(kind,{state:"sent",id:sent.id});
   return Response.json({state:"sent"});
  }catch(e){
   const state=e?.safeRetry?"retryable":"uncertain";
   const detail=e?.diagnostic||diagnostic("gmail",0,"unknown");
   await this.ctx.storage.put(kind,{state,diagnostic:detail});
   return Response.json({state,diagnostic:detail});
  }
 }
}
export function notifyShipping(order,env){return notifyOrder(order,env,"shipping");}
export function notifyPacking(order,env){return notifyOrder(order,env,"packing");}
export function notifyConfirmation(order,env){return notifyOrder(order,env,"confirmation");}
export function sendMerchantOrderEmail(order,env,fetcher){return sendOrderEmail(order,env,"merchant_order",fetcher);}
export function notifyMerchantOrder(order,env){return notifyOrder({...order,email:mailbox},env,"merchant_order");}
export function notifyRefundOwner(order,env){return notifyOrder(order,env,"refund_owner");}
export function notifyRefundCustomer(order,env){return notifyOrder(order,env,"refund_customer");}
async function notifyOrder(order,env,kind){
 if(!gmailConfigured(env))return {state:"not_configured"};
 if(!env.SHIPPING_NOTIFICATIONS)return {state:"unavailable"};
 try{
  const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName(order.id));
  const result=await stub.fetch("https://shipping.internal/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind,id:order.id,test:order.test,email:order.email,fulfillment:order.fulfillment,carrier:order.carrier,tracking:order.tracking,reference:order.reference,product:order.product,quantity:order.quantity,items:order.items,state:order.state,currency:order.currency,subtotal:order.subtotal,shipping:order.shipping,tax:order.tax??0,total:order.total,refundStatus:order.refundStatus,shippingReview:order.shippingReview,manageUrl:order.manageUrl})});
  if(!result.ok)return {state:"unavailable"};
  const data=await result.json();
  return {state:["sent","already_sent","uncertain","retryable","not_configured","invalid_order"].includes(data.state)?data.state:"unavailable",...(data.diagnostic?{diagnostic:data.diagnostic}:{})};
 }catch{return {state:"uncertain"};}
}

export async function notificationStatus(id,env){if(!env.SHIPPING_NOTIFICATIONS)return {confirmation:{state:"unavailable"},merchant:{state:"unavailable"},packing:{state:"unavailable"},shipping:{state:"unavailable"}};try{const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName(id));const result=await Promise.all(["confirmation","packing","shipping","merchant_order"].map(async kind=>{const response=await stub.fetch("https://shipping.internal/status",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind})});if(!response.ok)return {state:"unavailable"};return response.json();}));return {confirmation:result[0],packing:result[1],shipping:result[2],merchant:result[3]};}catch{return {confirmation:{state:"unavailable"},merchant:{state:"unavailable"},packing:{state:"unavailable"},shipping:{state:"unavailable"}};}}
