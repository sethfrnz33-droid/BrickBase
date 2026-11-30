// Test-only Gmail transport. No arbitrary recipient, message, or public send route.
const mailbox="brickecu@gmail.com";
const enc=new TextEncoder();
function base64(s){const bytes=enc.encode(s);let bin="";for(const byte of bytes)bin+=String.fromCharCode(byte);return btoa(bin);}
export function gmailConfigured(env){return ["GMAIL_CLIENT_ID","GMAIL_CLIENT_SECRET","GMAIL_REFRESH_TOKEN"].every(k=>typeof env[k]==="string"&&env[k].trim().length>0);}
export async function sendTestShippingEmail(order,env,fetcher=(url,init)=>globalThis.fetch(url,init)){
 if(!gmailConfigured(env))throw Error("Gmail is not configured.");
 if(order?.test!==true||order.fulfillment!=="shipped"||!order.carrier||!order.tracking)throw Error("A shipped test order with tracking is required.");
 const tokenResponse=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",redirect:"error",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,refresh_token:env.GMAIL_REFRESH_TOKEN,grant_type:"refresh_token"}),signal:AbortSignal.timeout(10000)});
 if(!tokenResponse.ok)throw Error("Google authorization failed. Check Gmail credentials.");
 const token=await tokenResponse.json();if(typeof token.access_token!=="string"||!token.access_token||/[\r\n]/.test(token.access_token))throw Error("Invalid Google token response.");
 const body=["This is a Brick ECU TEST shipping notification. No real parcel was dispatched.","","Order: "+order.reference,"Product: "+order.product,"Carrier: "+order.carrier,"Tracking: "+order.tracking,"","Questions? Reply to "+mailbox].join("\r\n");
 const mime=["From: Brick ECU <"+mailbox+">","To: "+mailbox,"Reply-To: "+mailbox,"Subject: [TEST] Brick ECU shipping confirmation","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",base64(body).match(/.{1,76}/g).join("\r\n")].join("\r\n");
 const response=await fetcher("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{method:"POST",redirect:"error",headers:{authorization:"Bearer "+token.access_token,"content-type":"application/json"},body:JSON.stringify({raw:base64(mime).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error("Gmail rejected the message. Check authorization and quota.");
 const result=await response.json();if(typeof result.id!=="string"||!result.id)throw Error("Gmail send outcome uncertain. Check Sent mail before retrying.");
 return {accepted:true};
}
