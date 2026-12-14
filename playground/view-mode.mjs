const $=id=>document.getElementById(id),key='brick-playground-display-v1',small=matchMedia('(max-width: 760px), (max-width: 1000px) and (pointer: coarse)');
let preference='auto';try{const p=localStorage.getItem(key);if(['auto','desktop'].includes(p))preference=p;}catch{}
let mode='';
function notify(){for(const id of ['ds-frame','dsi-frame']){const f=$(id);if(f?.getAttribute('src'))f.contentWindow?.postMessage({type:'brick-playground-display',mode},location.origin);}}
function apply(){mode=preference==='desktop'?'desktop':small.matches?'phone':'desktop';document.body.classList.toggle('phone-mode',mode==='phone');document.body.classList.toggle('desktop-forced',preference==='desktop');$('view-mode-label').textContent=mode==='phone'?'PHONE MODE':preference==='desktop'?'DESKTOP VIEW · FORCED':'DESKTOP VIEW';$('view-mode-help').textContent=mode==='phone'?'Touch layout · full-width screens and controls underneath':preference==='desktop'?'Original desktop layout · swipe sideways if needed':'Automatically sized for your display';$('view-mode-toggle').textContent=preference==='desktop'?'Return to automatic view':mode==='phone'?'Force desktop view':'Keep desktop view';$('view-mode-toggle').setAttribute('aria-pressed',String(preference==='desktop'));notify();document.dispatchEvent(new Event('brick-view-mode'));}
$('view-mode-toggle').addEventListener('click',()=>{preference=preference==='desktop'?'auto':'desktop';try{localStorage.setItem(key,preference)}catch{}apply();});
for(const id of ['ds-frame','dsi-frame'])$(id).addEventListener('load',notify);
window.addEventListener('message',e=>{
 if(mode!=='phone'||e.origin!==location.origin||e.data?.type!=='brick-playground-height')return;
 const f=['ds-frame','dsi-frame'].map($).find(frame=>frame?.contentWindow===e.source);
 const h=e.data.height;
 if(f&&Number.isFinite(h)&&h>=200&&h<=2400)f.style.setProperty('--phone-frame-height',Math.ceil(h)+'px');
});
small.addEventListener('change',apply);apply();
