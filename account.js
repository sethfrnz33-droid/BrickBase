(()=>{"use strict";
 const $=id=>document.getElementById(id),status=$("account-status"),auth=$("account-auth"),dash=$("account-dashboard"),user=$("account-user");
 let clerk=null,generation=0,lastIdentity=undefined;
 function message(text){status.textContent=text;status.hidden=!text}
 function clearDashboard(){dash.hidden=true;$("flash-count").textContent="—";$("license-status").textContent="Checking";$("license-status").removeAttribute("data-active");for(const i of $("flash-meter").children)i.removeAttribute("data-remaining")}
 function loadScript(src,key){return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=src;s.crossOrigin="anonymous";if(key)s.setAttribute("data-clerk-publishable-key",key);s.onload=resolve;s.onerror=()=>reject(Error("Authentication service failed to load"));document.head.append(s)})}
 async function refresh(){
  const id=++generation;clearDashboard();if(!clerk?.session){message("Sign in to view your license.");return}
  message("Checking your license…");
  try{const token=await clerk.session.getToken();if(!token)throw Error("Sign in again");const response=await fetch("/api/account/me",{headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"same-origin"});if(id!==generation)return;
   if(!response.ok)throw Error(response.status===401?"Please sign in again.":"Account data is temporarily unavailable.");
   const data=await response.json();if(id!==generation)return;const license=data.firmware;if(!license||!["active","inactive","not_purchased"].includes(license.status)||license.limit!==5||!Number.isInteger(license.remaining)||license.remaining<0||license.remaining>5)throw Error("Invalid account response");
   const active=license.status==="active";$("license-status").textContent=active?"Activated":license.status==="inactive"?"Inactive":"Not purchased";$("license-status").dataset.active=String(active);$("flash-count").textContent=active?license.remaining+" / 5":"—";Array.from($("flash-meter").children).forEach((node,i)=>node.dataset.remaining=String(active&&i<license.remaining));dash.hidden=false;message("");
  }catch(error){if(id===generation){clearDashboard();message(error.message==="Please sign in again."?error.message:"Account data is temporarily unavailable. Reload to try again.");}}
 }
 function synchronize(){
  const identity=clerk.user&&clerk.session?clerk.user.id+":"+clerk.session.id:null;
  if(identity===lastIdentity)return;
  lastIdentity=identity;++generation;clearDashboard();
  if(identity){auth.hidden=true;clerk.unmountSignIn($("clerk-sign-in"));user.replaceChildren();clerk.mountUserButton(user,{afterSignOutUrl:"/account"});refresh();}
  else{clerk.unmountUserButton(user);user.replaceChildren();auth.hidden=false;$("clerk-sign-in").replaceChildren();clerk.mountSignIn($("clerk-sign-in"),{routing:"hash",signInFallbackRedirectUrl:"/account",signUpFallbackRedirectUrl:"/account"});message("Sign in or create your Brick ECU account.");}
 }
 $("refresh-account").addEventListener("click",refresh);
 async function start(){
  try{const response=await fetch("/api/account/config",{cache:"no-store",credentials:"same-origin"});if(!response.ok)throw Error("Unavailable");const config=await response.json();if(!config.enabled){message("Customer accounts are coming soon. Registration is not open yet.");return}
   if(config.frontendApi!=="https://clerk.brickecu.com"||typeof config.publishableKey!=="string"||!/^pk_live_[A-Za-z0-9_-]+={0,2}$/.test(config.publishableKey))throw Error("Invalid account configuration");
   await loadScript(config.frontendApi+"/npm/@clerk/ui@1/dist/ui.browser.js");await loadScript(config.frontendApi+"/npm/@clerk/clerk-js@6/dist/clerk.browser.js",config.publishableKey);
   clerk=window.Clerk;if(!clerk)throw Error("Unavailable");await clerk.load({telemetry:{disabled:true}});synchronize();clerk.addListener(synchronize);
  }catch{++generation;clearDashboard();auth.hidden=true;message("Customer accounts are temporarily unavailable. Please reload or contact support.")}
 }
 start();
})();
