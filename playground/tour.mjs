const $=id=>document.getElementById(id),card=$('demo-tour'),spot=$('tour-spotlight'),key='brick-playground-tour-v3';
const steps=[
 ['stations','Welcome to BrickOS','Choose the 3DS, DSi or browser station. A matching rusEFI demo project is included. The 3DS and browser share the project; DSi is a native boot preview only.','Station selector'],
 ['engine-build','Build your engine','Open Engine setup and choose aspiration, boost, fuel and engine settings. You can use the actual controls while this guide is open.','Engine setup'],
 ['drive-profile','Drive the simulated engine','Choose a driving profile and press Play drive. Supported gauges and table traces respond to the simulator.','Driving simulation'],
 ['engine-presets','Change engine conditions','Try Idle, Cruise, Full load or Engine off to change the simulated operating conditions.','Engine presets'],
 ['project-files','Try your own files','Choose your TunerStudio INI and its matching MSQ now, or keep the supplied demo files. Analysis happens locally unless you explicitly submit an INI for review.','INI and MSQ file selectors'],
 ['included-project','Check project status','Wait for analysis to finish. Reset to demo project returns to the included matching INI and tune.','Project status / reset'],
 ['compatibility-stats','Check INI compatibility','Inspect decoded channels, expressions, fields, tables, commands and unresolved items. Expand diagnostics or download the report. This is parser evidence, not physical ECU certification.','INI compatibility statistics']
];
let step=0,target=null,frame=0,minimized=false;
const find=name=>document.querySelector('[data-tour="'+name+'"]');
function chooseTarget(){
 const name=steps[step][0];
 if(name==='compatibility-stats'){
  const stats=find(name);return stats?.children.length&&stats.getBoundingClientRect().height>0?stats:find('compatibility-heading');
 }
 return find(name);
}
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(Math.max(lo,hi),n)),px=n=>Math.round(n)+'px';
const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
function layout(){
 if(card.hidden)return;
 const next=chooseTarget();if(!next)return;
 if(target!==next){target?.classList.remove('tour-highlight');target=next;target.classList.add('tour-highlight');}
 const v=window.visualViewport,vl=v?.offsetLeft||0,vt=v?.offsetTop||0,vw=v?.width||document.documentElement.clientWidth,vh=v?.height||innerHeight;
 const gap=8,vr=vl+vw,vb=vt+vh;
 card.style.maxWidth=px(Math.max(100,vw-2*gap));card.style.maxHeight=px(Math.max(70,Math.min(vh-2*gap,vh*.52)));
 const r=target.getBoundingClientRect(),clip=target.closest('.workspace-scroll')?.getBoundingClientRect();
 const l=Math.max(vl+2,r.left-4,clip?clip.left:vl),t=Math.max(vt+2,r.top-4,clip?clip.top:vt),rr=Math.min(vr-2,r.right+4,clip?clip.right:vr),bb=Math.min(vb-2,r.bottom+4,clip?clip.bottom:vb);
 const visible=rr>l&&bb>t;
 const label=steps[step][3];let direction='';
 if(!visible){if(r.bottom<=vt)direction='Scroll up ↑';else if(r.top>=vb)direction='Scroll down ↓';else if(r.right<=Math.max(vl,clip?.left??vl))direction='Scroll left ←';else if(r.left>=Math.min(vr,clip?.right??vr))direction='Scroll right →';else direction='Scroll to this control';}
 const hint=visible?label+' · try it now':direction+' · '+label;
 if($('tour-target').textContent!==hint)$('tour-target').textContent=hint;
 spot.hidden=!visible;if(visible)Object.assign(spot.style,{left:px(l),top:px(t),width:px(rr-l),height:px(bb-t)});
 const {width:cw,height:ch}=card.getBoundingClientRect();
 const box=(x,y)=>{const left=clamp(x,vl+gap,vr-cw-gap),top=clamp(y,vt+gap,vb-ch-gap);return {left,top,right:left+cw,bottom:top+ch};};
 let chosen;
 if(visible){
  const a={left:l,top:t,right:rr,bottom:bb},cx=(l+rr-cw)/2,cy=(t+bb-ch)/2;
  const candidates=[box(rr+gap,cy),box(l-cw-gap,cy),box(cx,bb+gap),box(cx,t-ch-gap),box(vl+gap,vt+gap),box(vr-cw-gap,vb-ch-gap)];
  candidates.sort((x,y)=>overlap(x,a)-overlap(y,a)||Math.hypot(x.left+cw/2-(l+rr)/2,x.top+ch/2-(t+bb)/2)-Math.hypot(y.left+cw/2-(l+rr)/2,y.top+ch/2-(t+bb)/2));chosen=candidates[0];
 }else chosen=box(vr-cw-gap,r.bottom<=vt?vt+gap:vb-ch-gap);
 Object.assign(card.style,{left:px(chosen.left),top:px(chosen.top)});
}
function schedule(){if(frame||card.hidden)return;frame=requestAnimationFrame(()=>{frame=0;layout();});}
function draw(){const [,title,copy,label]=steps[step];$('tour-step').textContent='QUICK START / '+(step+1)+' OF '+steps.length;$('tour-title').textContent=title;$('tour-copy').textContent=copy;$('tour-target').textContent=label;$('tour-back').disabled=step===0;$('tour-next').textContent=step===steps.length-1?'Finish':'Next →';schedule();}
function finish(){try{localStorage.setItem(key,'1')}catch{}if(frame)cancelAnimationFrame(frame);frame=0;target?.classList.remove('tour-highlight');target=null;spot.hidden=true;card.hidden=true;}
function setMinimized(value){minimized=value;card.classList.toggle('tour-minimized',value);$('tour-minimize').textContent=value?'Expand':'Minimize';$('tour-minimize').setAttribute('aria-expanded',String(!value));schedule();}
function open(){if(!card.hidden)return;step=0;card.hidden=false;setMinimized(false);draw();}
$('tour-open').addEventListener('click',open);
$('tour-next').addEventListener('click',()=>{if(step===steps.length-1)finish();else{step++;draw();}});
$('tour-back').addEventListener('click',()=>{if(step>0){step--;draw();}});
$('tour-minimize').addEventListener('click',()=>setMinimized(!minimized));
$('tour-skip').addEventListener('click',finish);$('tour-close').addEventListener('click',finish);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!card.hidden&&!document.querySelector('dialog[open]')&&!e.defaultPrevented){finish();}});
window.addEventListener('scroll',schedule,{passive:true,capture:true});window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);window.visualViewport?.addEventListener('scroll',schedule);
const observer=new ResizeObserver(schedule);observer.observe($('main'));observer.observe(card);observer.observe($('stats'));
document.addEventListener('brick-view-mode',schedule);
$('report-jump').addEventListener('click',()=>{const details=$('report').querySelector('details');if(details)details.open=true;});
let seen=false;try{seen=localStorage.getItem(key)==='1'}catch{}
if(!seen&&!new URLSearchParams(location.search).has('manual'))open();
