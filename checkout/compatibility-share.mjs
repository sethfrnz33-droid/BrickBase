import {gmailConfigured,sendCompatibilityEmail} from './gmail-notifications.mjs';
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
const MAX=2097152;
export async function compatibilityShare(request,env,send=sendCompatibilityEmail){
 const origin=new URL(request.url).origin;
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(!['https://brickecu.com','https://www.brickecu.com'].includes(origin)||request.headers.get('origin')!==origin||request.headers.get('x-ini-consent')!=='yes')return json({error:'Explicit same-origin consent required'},403);
 if(request.headers.get('content-type')!=='application/octet-stream'||!request.body)return json({error:'Original INI file required'},400);
 if(!gmailConfigured(env)||typeof env.CHECKOUT_SESSION_LIMIT?.limit!=='function'||!env.SHIPPING_NOTIFICATIONS)return json({error:'Compatibility submission temporarily unavailable'},503);
 let name,contact=request.headers.get('x-contact-email')||'';
 try{name=decodeURIComponent(request.headers.get('x-ini-name')||'');}catch{return json({error:'Invalid filename'},400);}
 if(name.length>180||!name.toLowerCase().endsWith('.ini')||/[\x00-\x1f\x7f/\\]/.test(name)||contact.length>254||contact&&!/^[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(contact))return json({error:'Invalid INI filename or contact email'},400);
 if(Number(request.headers.get('content-length')||0)>MAX)return json({error:'INI exceeds 2 MiB'},413);
 try{const r=await env.CHECKOUT_SESSION_LIMIT.limit({key:'compatibility:'+ (request.headers.get('cf-connecting-ip')||'unknown')});if(r?.success!==true)return json({error:'Submission limit reached'},429);}catch{return json({error:'Submission protection unavailable'},503);}
 const reader=request.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return json({error:'INI exceeds 2 MiB'},413);}parts.push(value);}}catch{return json({error:'Unable to read INI'},400);}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return json({error:'INI must be valid UTF-8 text; email other encodings manually'},400);}
 if(size<20||text.includes('\0')||!/\[(?:Constants|OutputChannels|MegaTune|TunerStudio)\]/i.test(text))return json({error:'File does not resemble a TunerStudio definition'},400);
 try{
  const stub=env.SHIPPING_NOTIFICATIONS.get(env.SHIPPING_NOTIFICATIONS.idFromName('compatibility-email-budget-v1'));
  const response=await stub.fetch('https://shipping.internal/compatibility-budget',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  if(!response.ok)return json({error:'Submission protection unavailable'},503);
  if((await response.json()).ok!==true)return json({error:'Compatibility inbox submission limit reached; email manually instead'},429);
  const result=await send({name,contact,bytes},env);
  return result?.accepted===true?json({accepted:true}):json({error:'Submission could not be confirmed'},502);
 }catch{return json({error:'Submission could not be confirmed; contact Brick ECU before retrying'},502);}
}
