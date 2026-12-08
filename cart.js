"use strict";
(async()=>{
 const $=id=>document.getElementById(id),status=$("cart-status"),lines=$("cart-lines"),total=$("cart-total"),catalog=$("cart-products"),checkout=$("cart-checkout"),key="brick-cart-live-v1";
 const fmt=n=>new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",currencyDisplay:"code"}).format(n/100);
 const images={brickos:"/assets/brickos-approved.webp",bigbrick:"/assets/big-brick-approved.webp"};
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 let products=[{id:"brickos",name:"BrickOS Wireless ECU Tuning Adapter",amount:12900}],items={},ready=false,availability="Checking checkout availability…",storageError=false;
 const count=()=>Object.values(items).reduce((n,x)=>n+x,0);
 function save(){try{localStorage.setItem(key,JSON.stringify(items));storageError=false;return true;}catch{storageError=true;return false;}}
 function render(){
  lines.replaceChildren();catalog.replaceChildren();let sum=0;
  for(const p of products){const quantity=items[p.id]||0;if(quantity){sum+=quantity*p.amount;const row=node("article");row.className="cart-row";const image=node("img");image.src=images[p.id];image.alt=p.name;const info=node("div"),title=node("h2",p.name),price=node("p",fmt(p.amount)+" each"),controls=node("div");controls.className="cart-controls";
   const minus=node("button","−"),input=node("input"),plus=node("button","+"),remove=node("button","Remove");input.type="number";input.min="1";input.max=String(10-count()+quantity);input.value=String(quantity);input.setAttribute("aria-label",p.name+" quantity");minus.type=plus.type=remove.type="button";plus.disabled=count()>=10;
   const change=n=>{if(!Number.isSafeInteger(n)||n<0||count()-quantity+n>10){render();return;}if(n===0)delete items[p.id];else items[p.id]=n;save();render();};
   minus.addEventListener("click",()=>change(quantity-1));plus.addEventListener("click",()=>change(quantity+1));remove.addEventListener("click",()=>change(0));input.addEventListener("change",()=>change(Number(input.value)));
   controls.append(minus,input,plus,remove);info.append(title,price,controls);row.append(image,info,node("strong",fmt(p.amount*quantity)));lines.append(row);
  }
  const add=node("button","Add "+p.name+" · "+fmt(p.amount));add.className="action cart-add";add.type="button";add.disabled=count()>=10;add.addEventListener("click",()=>{if(count()>=10)return;items[p.id]=(items[p.id]||0)+1;save();render();});catalog.append(add,node("div"));
  }
  total.textContent="Subtotal: "+fmt(sum);checkout.hidden=!count();$("cart-catalog").hidden=false;status.textContent=(count()?count()+" item(s) in your cart.":"Your cart is empty. Add a product below.")+(ready?"":" "+availability)+(storageError?" Cart storage unavailable; checkout requires working browser storage.":"");
 }
 if(document.body?.dataset?.checkoutOptions){try{const embedded=JSON.parse(decodeURIComponent(document.body.dataset.checkoutOptions));if(embedded.test===true&&Array.isArray(embedded.products))products=embedded.products;}catch{}}
 let stored={};try{stored=JSON.parse(localStorage.getItem(key)||"{}");}catch{storageError=true;}for(const p of products){const q=stored?.[p.id];if(Number.isSafeInteger(q)&&q>0&&q<=10)items[p.id]=q;}if(count()>10)items={};
 const current=new URL(location.href),addId=current.searchParams.get("add");
 if(addId&&products.some(p=>p.id===addId)&&count()<10){items[addId]=(items[addId]||0)+1;save();}
 if(current.searchParams.has("add")){current.searchParams.delete("add");history.replaceState(null,"",current.pathname+current.search+current.hash);}
 render();
 try{const embedded=document.body?.dataset?.checkoutOptions;let d;if(embedded){d=JSON.parse(decodeURIComponent(embedded));}else{const response=await fetch("/api/checkout-live/options",{cache:"no-store"});if(!response.ok)throw Error("HTTP "+response.status);d=await response.json();}if(d.test!==false||!Array.isArray(d.products))throw Error("Unexpected checkout response");products=d.products.filter(p=>p.id==="brickos"||d.test===true);for(const id of Object.keys(items))if(!products.some(p=>p.id===id))delete items[id];ready=d.available===true;availability=d.missing?.length?"Checkout not ready: "+d.missing.join("; "):"Checkout is not open yet.";render();}catch(err){availability="Checkout availability could not be verified ("+err.message+"). Your cart can still be edited.";render();}
 checkout.addEventListener("click",e=>{if(!count()||!save())e.preventDefault();});
})();