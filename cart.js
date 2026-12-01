"use strict";
(async()=>{
 const $=id=>document.getElementById(id),status=$("cart-status"),lines=$("cart-lines"),total=$("cart-total"),catalog=$("cart-products"),checkout=$("cart-checkout"),key="brick-cart-live-v1";
 const fmt=n=>new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",currencyDisplay:"code"}).format(n/100);
 const images={brickos:"/assets/brickos-approved.webp",bigbrick:"/assets/big-brick-approved.webp"};
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 let products=[],items={},ready=false;
 const count=()=>Object.values(items).reduce((n,x)=>n+x,0);
 function save(){try{localStorage.setItem(key,JSON.stringify(items));return true;}catch{status.textContent="Cart storage unavailable.";return false;}}
 function render(){
  lines.replaceChildren();catalog.replaceChildren();let sum=0;
  for(const p of products){const quantity=items[p.id]||0;if(quantity){sum+=quantity*p.amount;const row=node("article");row.className="cart-row";const image=node("img");image.src=images[p.id];image.alt=p.name;const info=node("div"),title=node("h2",p.name),price=node("p",fmt(p.amount)+" each"),controls=node("div");controls.className="cart-controls";
   const minus=node("button","−"),input=node("input"),plus=node("button","+"),remove=node("button","Remove");input.type="number";input.min="1";input.max=String(10-count()+quantity);input.value=String(quantity);input.setAttribute("aria-label",p.name+" quantity");minus.type=plus.type=remove.type="button";plus.disabled=count()>=10;
   const change=n=>{if(!Number.isSafeInteger(n)||n<0||count()-quantity+n>10){render();return;}if(n===0)delete items[p.id];else items[p.id]=n;save();render();};
   minus.addEventListener("click",()=>change(quantity-1));plus.addEventListener("click",()=>change(quantity+1));remove.addEventListener("click",()=>change(0));input.addEventListener("change",()=>change(Number(input.value)));
   controls.append(minus,input,plus,remove);info.append(title,price,controls);row.append(image,info,node("strong",fmt(p.amount*quantity)));lines.append(row);
  }
  const add=node("button","Add "+p.name+" · "+fmt(p.amount));add.className="action cart-add";add.type="button";add.disabled=!ready||count()>=10;add.addEventListener("click",()=>{if(count()>=10)return;items[p.id]=(items[p.id]||0)+1;save();render();});catalog.append(add,node("div"));
  }
  total.textContent="Subtotal: "+fmt(sum);checkout.hidden=!ready||!count();$("cart-catalog").hidden=!ready;status.textContent=ready?(count()?count()+" item(s) in your cart":"Your cart is empty. Add a product below."):"Online orders are not open yet.";
 }
 try{const response=await fetch("/api/checkout-live/options",{cache:"no-store"});if(!response.ok)throw Error();const d=await response.json();if(d.test!==false||!Array.isArray(d.products))throw Error();products=d.products;ready=d.available===true;let stored={};try{stored=JSON.parse(localStorage.getItem(key)||"{}");}catch{}for(const p of products){const q=stored?.[p.id];if(Number.isSafeInteger(q)&&q>0&&q<=10)items[p.id]=q;}if(count()>10)items={};render();}catch{status.textContent="Cart temporarily unavailable.";}
 checkout.addEventListener("click",e=>{if(!ready||!count()||!save())e.preventDefault();});
})();