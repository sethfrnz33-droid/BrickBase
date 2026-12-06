const $=id=>document.getElementById(id),dialog=$('demo-tour'),spotlight=$('tour-spotlight'),key='brick-playground-tour-v2';
const steps=[
 ['included-project','Welcome to BrickOS','The included rusEFI Proteus F7 INI and matching tune load automatically. This status shows when the project is ready; reset here to return to the demo.','Included project / reset'],
 ['stations','Pick your tuning station','Choose the Nintendo 3DS, DSi or BrickOS browser station. The 3DS and browser share your selected project; the DSi is a native boot preview without ECU simulation yet.','Station selector'],
 ['engine-build','Build your engine','Choose aspiration, boost, fuel and engine settings for the synthetic simulator. No actual ECU is connected.','Engine setup'],
 ['drive-profile','Drive the simulated engine','Select a street, highway or track profile and press Play drive. The supported gauges and table traces respond to the shared simulator.','Driving simulation / Play drive'],
 ['engine-presets','Change engine conditions','Use Idle, Cruise, Full load or Engine off to instantly change the simulated operating conditions.','Engine presets'],
 ['project-files','Try your own ECU definition','Upload your TunerStudio INI and optionally its matching MSQ. Analysis runs locally; your files are not shared unless you explicitly submit an INI for review.','INI and MSQ file selectors'],
 ['compatibility-stats','Check INI compatibility','These statistics show decoded channels, expressions, fields, tables, commands and unresolved items. Expand the report for diagnostics and downloads. This is not physical ECU certification.','INI compatibility statistics']
];
let step=0,target=null,opener=null,frame=0,revealPending=false;
const find=name=>document.querySelector('[data-tour="'+name+'"]');
function chooseTarget(){
 const name=steps[step][0];
 if(name==='compatibility-stats'){
  const details=$('report').querySelector('details');if(details)details.open=true;
  const stats=find(name);return stats?.children.length&&stats.getBoundingClientRect().height>0?stats:find('compatibility-heading');
 }
 return find(name);
}
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(Math.max(lo,hi),n));
const px=n=>Math.round(n)+'px';
function layout(reveal=false){
 if(!dialog.open)return;
 const next=chooseTarget();if(!next)return;
 if(target!==next){target?.classList.remove('tour-highlight');target=next;target.classList.add('tour-highlight');reveal=true;}
 const w=document.documentElement.clientWidth,h=window.innerHeight,gap=14,pad=7;
 dialog.style.maxHeight=px(Math.max(120,Math.min(h-2*gap,h<650?h*.61:h*.5)));
 const card=dialog.getBoundingClientRect(),cw=card.width,ch=card.height;
 let r=target.getBoundingClientRect();
 const rightRoom=w-r.right,leftRoom=r.left;
 const side=w>=760&&(rightRoom>=cw+gap*2||leftRoom>=cw+gap*2);
 const available=side?h-2*gap:Math.max(40,h-ch-3*gap);
 if(reveal){
  const desired=gap+Math.max(0,(available-Math.min(available,r.height))/2);
  window.scrollBy({top:r.top-desired,behavior:'instant'});
  r=target.getBoundingClientRect();
 }
 let x,y,limit=h-gap;
 if(side){
  x=rightRoom>=cw+gap*2?r.right+gap:r.left-cw-gap;
  y=clamp(r.top+(r.height-ch)/2,gap,h-ch-gap);
 }else{
  x=clamp((w-cw)/2,gap,w-cw-gap);y=h-ch-gap;
  // At the bottom of the document, place the card above the target when possible.
  if(r.top>=ch+2*gap&&r.bottom>y-gap){y=gap;}
  else limit=y-gap;
 }
 const minTop=!side&&y===gap?y+ch+gap:gap;
 const left=clamp(r.left-pad,4,w-4),right=clamp(r.right+pad,left+1,w-4);
 const top=clamp(r.top-pad,minTop,limit-1),bottom=clamp(r.bottom+pad,top+1,limit);
 Object.assign(spotlight.style,{left:px(left),top:px(top),width:px(right-left),height:px(bottom-top)});
 spotlight.hidden=false;
 Object.assign(dialog.style,{left:px(clamp(x,gap,w-cw-gap)),top:px(clamp(y,gap,h-ch-gap))});
}
function schedule(reveal=false){
 revealPending=revealPending||reveal;if(frame)return;
 frame=requestAnimationFrame(()=>{frame=0;const value=revealPending;revealPending=false;layout(value);});
}
function draw(){
 const [,title,copy,label]=steps[step];
 $('tour-step').textContent='QUICK START / '+(step+1)+' OF '+steps.length;
 $('tour-title').textContent=title;$('tour-copy').textContent=copy;$('tour-target').textContent=label;
 $('tour-back').disabled=step===0;$('tour-next').textContent=step===steps.length-1?'Start exploring':'Next →';
 schedule(true);
}
function cleanup(){
 if(frame)cancelAnimationFrame(frame);frame=0;revealPending=false;target?.classList.remove('tour-highlight');target=null;spotlight.hidden=true;
}
function finish(){
 try{localStorage.setItem(key,'1')}catch{}cleanup();if(dialog.open)dialog.close();
}
function open(){
 if(dialog.open)return;opener=document.activeElement;step=0;draw();dialog.showModal();$('tour-next').focus({preventScroll:true});schedule(true);
}
$('tour-open').addEventListener('click',open);
$('tour-next').addEventListener('click',()=>{if(step===steps.length-1)finish();else{step++;draw();}});
$('tour-back').addEventListener('click',()=>{if(step>0){step--;draw();}});
$('tour-skip').addEventListener('click',finish);$('tour-close').addEventListener('click',finish);
dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
dialog.addEventListener('close',()=>{cleanup();if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});});
window.addEventListener('scroll',()=>{if(dialog.open)schedule();},{passive:true});
window.addEventListener('resize',()=>{if(dialog.open)schedule(true);});
const observer=new ResizeObserver(()=>{if(dialog.open)schedule();});observer.observe($('main'));observer.observe(dialog);
$('report-jump').addEventListener('click',()=>{const details=$('report').querySelector('details');if(details)details.open=true;});
let seen=false;try{seen=localStorage.getItem(key)==='1'}catch{}
if(!seen&&!new URLSearchParams(location.search).has('manual'))open();
