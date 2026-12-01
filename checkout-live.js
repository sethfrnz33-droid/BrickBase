"use strict";
(async function(){
 const form=document.querySelector("#checkout-form"),product=document.querySelector("#checkout-product"),country=document.querySelector("#checkout-country"),total=document.querySelector("#checkout-total"),status=document.querySelector("#checkout-status"),submit=document.querySelector("#checkout-submit");
 const money=new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",currencyDisplay:"code"});
 const names=new Intl.DisplayNames(["en"],{type:"region"});
 let data,requestId=null,busy=false,quote=null,quoteVersion=0;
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
   }catch(e){heading.textContent="Payment verification unavailable";message.textContent=e.message;retry.hidden=false;}
  }
  retry.addEventListener("click",verify);await verify();return;
 }
 if(result==="cancelled")status.textContent="Checkout cancelled.";
 function display(p,shipping,service){total.textContent="Product "+money.format(p.amount/100)+" + "+service+" "+money.format(shipping/100)+" = "+money.format((p.amount+shipping)/100)+" (before applicable tax)";}
 function update(){
  requestId=null;quote=null;quoteVersion++;const p=data.products.find(x=>x.id===product.value),region=data.regions.find(x=>x.codes.includes(country.value));postalRow.hidden=country.value!=="US";postal.required=country.value==="US";quoteButton.hidden=country.value==="CA";quoteButton.disabled=busy;submit.disabled=true;
  if(!p||!region){total.textContent="Choose a destination";return;}
  if(country.value==="CA"){const shipping=region.shipping[p.id];if(!Number.isSafeInteger(shipping)||shipping<=0){total.textContent="Shipping unavailable.";return;}display(p,shipping,"flat-rate shipping");submit.disabled=busy;return;}
  total.textContent="Product "+money.format(p.amount/100)+" — request a live tracked shipping quote.";
 }
 async function getQuote(){
  if(busy||country.value==="CA")return;
  if(country.value==="US"&&!/^\d{5}(?:-\d{4})?$/.test(postal.value.trim())){status.textContent="Enter a valid US ZIP code.";return;}
  const version=++quoteVersion;quote=null;requestId=null;submit.disabled=true;quoteButton.disabled=true;status.textContent="Requesting live Canada Post rates…";
  try{
   const response=await fetch("/api/checkout-live/quote",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({product:product.value,country:country.value,postal:country.value==="US"?postal.value.trim():""}),cache:"no-store"});
   const q=await response.json();if(version!==quoteVersion)return;if(!response.ok||q.test!==false||!Number.isSafeInteger(q.shipping)||q.shipping<=0)throw Error(q.error||"Shipping quote unavailable.");
   quote=q;const p=data.products.find(x=>x.id===product.value);display(p,q.shipping,q.serviceName);status.textContent=country.value==="US"?"Use the same ZIP code in Stripe. A changed ZIP will hold shipment for review.":"Tracked shipping quote ready; import duties or taxes may apply.";submit.disabled=false;
  }catch(e){if(version===quoteVersion)status.textContent=e.message;}finally{if(version===quoteVersion)quoteButton.disabled=false;}
 }

 try {
  const response=await fetch("/api/checkout-live/options",{cache:"no-store"});if(!response.ok)throw Error();data=await response.json();if(data.test!==false)throw Error();if(!data.available){status.textContent="Online orders are not open yet.";return;}
  for(const p of data.products)product.add(new Option(p.name,p.id));
  const requested=new URL(location.href).searchParams.get("product");if(data.products.some(p=>p.id===requested))product.value=requested;
  for(const r of data.regions){if(!r.codes.length)continue;const group=document.createElement("optgroup");group.label=r.codes.length===1?names.of(r.codes[0]):r.label;for(const code of r.codes.slice().sort((a,b)=>names.of(a).localeCompare(names.of(b))))group.append(new Option(names.of(code),code));country.append(group);}
  product.disabled=country.disabled=false;update();
 }catch{status.textContent="Checkout is temporarily unavailable.";return;}
 product.addEventListener("change",update);country.addEventListener("change",update);postal.addEventListener("input",update);quoteButton.addEventListener("click",getQuote);
 form.addEventListener("submit",async e=>{e.preventDefault();if(busy||submit.disabled||country.value!=="CA"&&!quote)return;busy=true;submit.disabled=true;product.disabled=country.disabled=postal.disabled=quoteButton.disabled=true;status.textContent="Opening secure Stripe checkout…";requestId=requestId||crypto.randomUUID();
 try {const response=await fetch("/api/checkout-live/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({product:product.value,country:country.value,requestId,...(country.value==="CA"?{}:{postal:country.value==="US"?postal.value.trim():"",service:quote.service,shipping:quote.shipping})})});const reply=await response.json();if(!response.ok||reply.test!==false){if(reply.code==="quote_changed"){quote=null;requestId=null;}throw Error(reply.error||"Checkout unavailable");}const url=new URL(reply.url);if(url.protocol!=="https:"||url.hostname!=="checkout.stripe.com"||url.port||url.username||url.password)throw Error("Unexpected checkout destination");location.assign(url.href);}
 catch(e){status.textContent=e.message;busy=false;submit.disabled=country.value!=="CA"&&!quote;product.disabled=country.disabled=postal.disabled=quoteButton.disabled=false;}
 });
})();