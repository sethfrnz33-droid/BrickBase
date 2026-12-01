"use strict";
(async function(){
 const form=document.querySelector("#checkout-form"),summary=document.querySelector("#checkout-items"),country=document.querySelector("#checkout-country"),total=document.querySelector("#checkout-total"),status=document.querySelector("#checkout-status"),submit=document.querySelector("#checkout-submit");
 const money=new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",currencyDisplay:"code"});
 const names=new Intl.DisplayNames(["en"],{type:"region"});
 let data,requestId=null,busy=false,quote=null,quoteVersion=0,items={},directProduct=null,shippingReady=false;
 const acceptance=document.querySelector("#purchase-accept");
 const syncSubmit=()=>{submit.disabled=busy||!shippingReady||!acceptance.checked;};
 const cartKey="brick-cart-live-v1";
 const loadCart=()=>{try{const raw=JSON.parse(localStorage.getItem(cartKey)||"{}");return raw&&typeof raw==="object"&&!Array.isArray(raw)?raw:{};}catch{return {};}};
 const postal=document.querySelector("#checkout-postal"),postalRow=document.querySelector("#checkout-postal-row"),quoteButton=document.querySelector("#checkout-quote");
 const result=new URL(location.href).searchParams.get("result");
 if(result==="returned"){
  document.querySelector("#checkout-panel").hidden=true;
  const panel=document.querySelector("#confirmation-panel"),heading=document.querySelector("#confirmation-heading"),message=document.querySelector("#confirmation-message"),details=document.querySelector("#confirmation-details"),retry=document.querySelector("#confirmation-retry");
  panel.hidden=false;
  const sessionId=new URL(location.href).searchParams.get("session_id");
  async function verify(){
   retry.hidden=true;details.hidden=true;heading.textContent="Verifying your payment";message.textContent="Checking your order with Stripe.";
   try{
    if(!sessionId)throw Error("This checkout link has no order reference. Contact Brick ECU before paying again.");
    const response=await fetch("/api/checkout-live/confirmation",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({sessionId}),cache:"no-store"});
    const order=await response.json();if(!response.ok||order.test!==false)throw Error(order.error||"Payment could not be verified.");
    heading.textContent=order.state==="cancelled"?"Order cancelled":order.state==="paid"?"Thank you for your order!":order.state==="pending"?"Payment pending":"Payment not completed";
    message.textContent=order.state==="cancelled"?"This order was cancelled. Check your refund status with Brick ECU or Stripe; do not pay again.":order.state==="paid"?(order.shippingReview?"Payment received, but your shipping ZIP differs from the quote. Shipment is on hold; contact Brick ECU before paying again.":"Your payment was verified successfully. Keep this reference for your preorder."):order.state==="pending"?"Stripe is still processing your payment. Do not pay again.":"Stripe has not confirmed payment for this order.";
    details.replaceChildren();
    for(const [label,value] of [["Order reference",order.reference],["Product",order.product],["Destination",names.of(order.country)],["Product price",money.format(order.subtotal/100)],["Shipping",money.format(order.shipping/100)],["Tax",money.format((order.tax||0)/100)],["Total",money.format(order.total/100)],["Payment",order.state==="paid"?"Verified":order.state==="cancelled"?"Cancelled":order.state]]){
     const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value;details.append(dt,dd);
    }
    details.hidden=false;retry.hidden=order.state==="paid"||order.state==="cancelled";
    if(order.state==="paid"){try{const submitted=JSON.parse(sessionStorage.getItem(cartKey+"-submitted")||"null");const signature=x=>JSON.stringify(Object.keys(x||{}).sort().map(k=>[k,x[k]]));const purchased=Object.fromEntries((order.items||[]).map(x=>[x.id,x.quantity]));if(submitted&&signature(submitted)===signature(purchased)&&signature(loadCart())===signature(submitted))localStorage.removeItem(cartKey);sessionStorage.removeItem(cartKey+"-submitted");sessionStorage.removeItem(cartKey+"-direct");}catch{}}
   }catch(e){heading.textContent="Payment verification unavailable";message.textContent=e.message;retry.hidden=false;}
  }
  retry.addEventListener("click",verify);await verify();return;
 }
 if(result==="cancelled")status.textContent="Checkout cancelled. No new payment was made by this page.";
 const itemRows=()=>data.products.filter(p=>items[p.id]).map(p=>({...p,quantity:items[p.id]}));
 const subtotal=()=>itemRows().reduce((n,p)=>n+p.amount*p.quantity,0);
 function display(shipping,service){total.textContent="Subtotal "+money.format(subtotal()/100)+" + "+service+" "+money.format(shipping/100)+" = "+money.format((subtotal()+shipping)/100)+" (before applicable tax)";}
 function update(){
  requestId=null;quote=null;shippingReady=false;quoteVersion++;const region=data.regions.find(x=>x.codes.includes(country.value));postalRow.hidden=country.value!=="US";postal.required=country.value==="US";quoteButton.hidden=country.value==="CA";quoteButton.disabled=busy;submit.disabled=true;
  if(!itemRows().length||!region){total.textContent="Add products to your cart and choose a destination.";return;}
  if(country.value==="CA"){const rows=itemRows();if(rows.some(p=>!Number.isSafeInteger(region.shipping[p.id])||region.shipping[p.id]<=0)){total.textContent="Shipping unavailable.";return;}display(rows.reduce((n,p)=>n+region.shipping[p.id]*p.quantity,0),"per-unit flat-rate shipping");shippingReady=true;syncSubmit();return;}
  total.textContent="Subtotal "+money.format(subtotal()/100)+" — request a live tracked shipping quote.";
 }
 async function getQuote(){
  if(busy||country.value==="CA")return;
  if(country.value==="US"&&!/^\d{5}(?:-\d{4})?$/.test(postal.value.trim())){status.textContent="Enter a valid US ZIP code.";return;}
  const version=++quoteVersion;quote=null;shippingReady=false;requestId=null;syncSubmit();quoteButton.disabled=true;status.textContent="Requesting live Canada Post rates…";
  try{
   const response=await fetch("/api/checkout-live/quote",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items,country:country.value,postal:country.value==="US"?postal.value.trim():""}),cache:"no-store"});
   const q=await response.json();if(version!==quoteVersion)return;if(!response.ok||q.test!==false||!Number.isSafeInteger(q.shipping)||q.shipping<=0)throw Error(q.error||"Shipping quote unavailable.");
   quote=q;display(q.shipping,q.serviceName);status.textContent=country.value==="US"?"Use the same ZIP code in Stripe. A changed ZIP will hold shipment for review.":"Tracked shipping quote ready; import duties or taxes may apply.";shippingReady=true;syncSubmit();
  }catch(e){if(version===quoteVersion)status.textContent=e.message;}finally{if(version===quoteVersion)quoteButton.disabled=false;}
 }

 try {
  const embedded=document.body?.dataset?.checkoutOptions;if(embedded){data=JSON.parse(decodeURIComponent(embedded));}else{const response=await fetch("/api/checkout-live/options",{cache:"no-store"});if(!response.ok)throw Error("HTTP "+response.status);data=await response.json();}if(data.test!==false)throw Error("Unexpected payment environment.");
  const saved=loadCart(),requested=new URL(location.href).searchParams.get("product");
  let retryProduct=null;if(result==="cancelled")try{retryProduct=sessionStorage.getItem(cartKey+"-direct");}catch{}
  directProduct=[requested,retryProduct].find(id=>data.products.some(p=>p.id===id))||null;
  if(directProduct){items[directProduct]=1;document.querySelector("#edit-cart").textContent="Shop with cart instead";}
  else if(!requested){for(const p of data.products){const n=saved[p.id];if(Number.isSafeInteger(n)&&n>0&&n<=10)items[p.id]=n;}}
  if(Object.values(items).reduce((n,x)=>n+x,0)>10)items={};
  summary.replaceChildren();for(const p of itemRows()){const row=document.createElement("div");row.className="cart-summary-row";const name=document.createElement("span"),price=document.createElement("strong");name.textContent=p.quantity+" × "+p.name;price.textContent=money.format(p.amount*p.quantity/100);row.append(name,price);summary.append(row);}
  if(!Object.keys(items).length)summary.textContent="Your cart is empty.";
  for(const r of data.regions){if(!r.codes.length)continue;const group=document.createElement("optgroup");group.label=r.codes.length===1?names.of(r.codes[0]):r.label;for(const code of r.codes.slice().sort((a,b)=>names.of(a).localeCompare(names.of(b))))group.append(new Option(names.of(code),code));country.append(group);}
  if(!data.available){total.textContent="Subtotal "+money.format(subtotal()/100)+" (shipping calculated when checkout opens)";status.textContent=data.missing?.length?"Checkout not ready: "+data.missing.join("; "):"Online orders are not open yet.";country.disabled=submit.disabled=true;return;}
  country.disabled=false;update();
 }catch(e){status.textContent="Checkout is temporarily unavailable: "+e.message;return;}
 acceptance.addEventListener("change",syncSubmit);country.addEventListener("change",update);postal.addEventListener("input",update);quoteButton.addEventListener("click",getQuote);
 form.addEventListener("submit",async e=>{e.preventDefault();if(busy||submit.disabled||!acceptance.checked||!shippingReady||country.value!=="CA"&&!quote)return;busy=true;submit.disabled=true;country.disabled=postal.disabled=quoteButton.disabled=true;status.textContent="Opening secure Stripe checkout…";requestId=requestId||crypto.randomUUID();
 try {const response=await fetch("/api/checkout-live/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items,country:country.value,requestId,...(country.value==="CA"?{}:{postal:country.value==="US"?postal.value.trim():"",service:quote.service,shipping:quote.shipping})})});const reply=await response.json();if(!response.ok||reply.test!==false){if(reply.code==="quote_changed"){quote=null;shippingReady=false;requestId=null;}throw Error(reply.error||"Checkout unavailable");}const url=new URL(reply.url);if(url.protocol!=="https:"||url.hostname!=="checkout.stripe.com"||url.port||url.username||url.password)throw Error("Unexpected checkout destination");try{if(directProduct){sessionStorage.removeItem(cartKey+"-submitted");sessionStorage.setItem(cartKey+"-direct",directProduct);}else{sessionStorage.removeItem(cartKey+"-direct");sessionStorage.setItem(cartKey+"-submitted",JSON.stringify(items));}}catch{}location.assign(url.href);}
 catch(e){status.textContent=e.message;busy=false;syncSubmit();country.disabled=postal.disabled=quoteButton.disabled=false;}
 });
})();