"use strict";
(()=>{
 const $=id=>document.getElementById(id),login=$("order-login"),input=$("order-token"),status=$("order-status"),queue=$("order-queue"),list=$("order-list"),more=$("order-more");let token="",cursor=null,generation=0;
 const money=new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD"});
 const elem=(tag,value)=>{const x=document.createElement(tag);if(value!==undefined)x.textContent=value;return x;};
 async function api(body){const response=await fetch("/api/checkout-test/admin",{method:"POST",headers:{"content-type":"application/json","x-brick-admin-token":token},body:JSON.stringify(body),cache:"no-store"});const data=await response.json();if(!response.ok||data.test!==true)throw Error((data.error||"Order service unavailable")+(data.code?" ("+data.code+")":""));return data;}
 function lock(){generation++;token="";input.value="";queue.hidden=true;list.replaceChildren();login.hidden=false;status.textContent="Locked.";}
 function render(order){
  const card=elem("article");card.className="order-desk-card";card.append(elem("h2",order.reference+" — "+order.product),elem("p",money.format(order.total/100)+" · "+order.fulfillment.replaceAll("_"," ")),elem("p",order.customer+" · "+order.email));
  const a=order.address;card.append(elem("p",[a.line1,a.line2,a.city,a.state,a.postal_code,a.country].filter(Boolean).join(", ")||"No shipping address available"));
  const form=elem("form"),select=elem("select");select.setAttribute("aria-label","Fulfillment status");for(const s of ["ready_to_pack","packed","shipped"])select.add(new Option(s.replaceAll("_"," "),s));select.value=order.fulfillment;
  const carrier=elem("input"),tracking=elem("input");carrier.placeholder="Carrier";carrier.setAttribute("aria-label","Carrier");carrier.maxLength=80;carrier.value=order.carrier;tracking.placeholder="Tracking number";tracking.setAttribute("aria-label","Tracking number");tracking.maxLength=120;tracking.value=order.tracking;
  const button=elem("button","Save status");button.className="action";button.type="submit";form.append(select,carrier,tracking,button);card.append(form);
  form.addEventListener("submit",async e=>{e.preventDefault();button.disabled=true;const g=generation;try{const data=await api({action:"update",id:order.id,fulfillment:select.value,carrier:carrier.value,tracking:tracking.value});if(g!==generation)return;card.replaceWith(render(data.order));status.textContent="Test order updated.";}catch(e){if(g===generation)status.textContent=e.message;}finally{button.disabled=false;}});
  return card;
 }
 async function load(reset){const g=++generation;more.disabled=true;status.textContent="Loading verified test orders…";try{const data=await api({action:"list",cursor:reset?null:cursor});if(g!==generation)return;if(reset)list.replaceChildren();for(const order of data.orders)list.append(render(order));cursor=data.next;more.hidden=!cursor;queue.hidden=false;login.hidden=true;status.textContent=list.children.length+" verified test orders loaded. No live orders shown.";}catch(e){if(g===generation)status.textContent=e.message;}finally{more.disabled=false;}}
 login.addEventListener("submit",e=>{e.preventDefault();token=input.value;input.value="";load(true);});$("order-refresh").addEventListener("click",()=>load(true));$("order-logout").addEventListener("click",lock);more.addEventListener("click",()=>load(false));
})();