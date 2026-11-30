// Order-only Gmail transport and persistent duplicate protection.
const mailbox="brickecu@gmail.com";
const enc=new TextEncoder();
function base64(s){const bytes=enc.encode(s);let bin="";for(const byte of bytes)bin+=String.fromCharCode(byte);return btoa(bin);}
export function gmailConfigured(env){return ["GMAIL_CLIENT_ID","GMAIL_CLIENT_SECRET","GMAIL_REFRESH_TOKEN"].every(k=>typeof env[k]==="string"&&env[k].trim().length>0);}
export async function sendShippingEmail(order,env,fetcher=(url,init)=>globalThis.fetch(url,init)){
 if(!gmailConfigured(env))throw Error("Gmail is not configured.");
 if(typeof order?.test!=="boolean"||order.fulfillment!=="shipped"||!order.carrier||!order.tracking||typeof order.email!=="string"||order.email.length>254||!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(order.email))throw Error("A shipped order with a valid email and tracking is required.");
 const recipient=order.email;

 let token;try{const tokenResponse=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",redirect:"error",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,refresh_token:env.GMAIL_REFRESH_TOKEN,grant_type:"refresh_token"}),signal:AbortSignal.timeout(10000)});
 if(!tokenResponse.ok)throw Error("Google authorization failed. Check Gmail credentials.");
 token=await tokenResponse.json();if(typeof token.access_token!=="string"||!token.access_token||/[\r\n]/.test(token.access_token))throw Error("Invalid Google token response.");}catch{throw Object.assign(Error("Google authorization failed before sending."),{safeRetry:true});}
 const body=[order.test?"This is a Brick ECU TEST shipping notification. No real parcel was dispatched.":"Your Brick ECU order has shipped.","","Order: "+order.reference,"Product: "+order.product,"Carrier: "+order.carrier,"Tracking: "+order.tracking,"","Questions? Reply to "+mailbox].join("\r\n");
 const mime=["From: Brick ECU <"+mailbox+">","To: "+recipient,"Reply-To: "+mailbox,"Subject: "+(order.test?"[TEST] ":"")+"Brick ECU shipping confirmation","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",base64(body).match(/.{1,76}/g).join("\r\n")].join("\r\n");
 const response=await fetcher("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{method:"POST",redirect:"error",headers:{authorization:"Bearer "+token.access_token,"content-type":"application/json"},body:JSON.stringify({raw:base64(mime).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Object.assign(Error("Gmail rejected the message."),{safeRetry:[400,401,403,429].includes(response.status)});
 const result=await response.json();if(typeof result.id!=="string"||!result.id)throw Error("Gmail send outcome uncertain. Check Sent mail before retrying.");
 return {accepted:true,id:result.id};
}

// One durable object per Stripe session. Persist the claim before calling Gmail.
export class ShippingNotification {
 constructor(ctx,env){this.ctx=ctx;this.env=env;}
 async fetch(request){
  if(request.method!=="POST")return Response.json({state:"unavailable"},{status:405});
  const order=await request.json();
  if(!gmailConfigured(this.env))return Response.json({state:"not_configured"});
  if(typeof order.email!=="string"||order.email.length>254||!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(order.email)||order.fulfillment!=="shipped"||!order.carrier||!order.tracking)return Response.json({state:"invalid_order"});
  const claim=await this.ctx.storage.transaction(async tx=>{
    const prior=await tx.get("shipping");
    if(prior?.state==="sent")return "already_sent";
    if(prior?.state==="sending"||prior?.state==="uncertain")return "uncertain";
    await tx.put("shipping",{state:"sending"});return "claimed";
  });
  if(claim!=="claimed")return Response.json({state:claim});
  try{
   const sent=await sendShippingEmail(order,this.env);
   await this.ctx.storage.put("shipping",{state:"sent",id:sent.id});
   return Response.json({state:"sent"});
  }catch(e){
   const state=e?.safeRetry?"retryable":"uncertain";
   await this.ctx.storage.put("shipping",{state});
   return Response.json({state});
  }
 }
}
export async function notifyShipping(order,env){
 if(!gmailConfigured(env))return {state:"not_configured"};
 if(!env.SHIPPING_NOTIFICATIONS)return {state:"unavailable"};
 try{
  const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName(order.id));
  const result=await stub.fetch("https://shipping.internal/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:order.id,test:order.test,email:order.email,fulfillment:order.fulfillment,carrier:order.carrier,tracking:order.tracking,reference:order.reference,product:order.product})});
  if(!result.ok)return {state:"unavailable"};
  const data=await result.json();
  return {state:["sent","already_sent","uncertain","retryable","not_configured","invalid_order"].includes(data.state)?data.state:"unavailable"};
 }catch{return {state:"uncertain"};}
}
