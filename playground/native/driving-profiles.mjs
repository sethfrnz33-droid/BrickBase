// Offline synthetic vehicle profiles. Illustrative telemetry only; not an engine or calibration model.
export const defaultBuild=Object.freeze({aspiration:'turbo',boostPsi:16.25,spoolRpm:1800,fullBoostRpm:4700,idleRpm:850,redline:7350,ambientKpa:100,idleMap:35,displacement:2.5,mass:1420});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function normalizeBuild(input={}){const v={...defaultBuild,...input};const num=(k,a,b)=>Number.isFinite(Number(v[k]))?clamp(Number(v[k]),a,b):defaultBuild[k];const aspiration=['na','turbo','roots','centrifugal'].includes(v.aspiration)?v.aspiration:'turbo';const ambientKpa=num('ambientKpa',70,105),idleRpm=num('idleRpm',600,1500),redline=num('redline',4000,9000),spoolRpm=Math.min(num('spoolRpm',1000,6500),redline-500),fullBoostRpm=Math.max(spoolRpm+300,Math.min(num('fullBoostRpm',1500,9000),redline));return {aspiration,boostPsi:aspiration==='na'?0:Math.min(num('boostPsi',0,28),(300-ambientKpa)/6.894757),spoolRpm,fullBoostRpm,idleRpm,redline,ambientKpa,idleMap:Math.min(num('idleMap',20,85),ambientKpa-5),displacement:num('displacement',.6,8),mass:num('mass',600,3000)};}
export function boostTarget(build,rpm,opening){const b=normalizeBuild(build),o=clamp(opening,0,1),load=clamp((o-.32)/.68,0,1),speed=clamp((rpm-b.spoolRpm)/(b.fullBoostRpm-b.spoolRpm),0,1);let fraction=0;if(b.aspiration==='turbo')fraction=speed*load;else if(b.aspiration==='roots')fraction=clamp((rpm-b.idleRpm)/(1500-b.idleRpm+300),0,1)*load;else if(b.aspiration==='centrifugal')fraction=Math.pow(clamp((rpm-b.idleRpm)/(b.redline-b.idleRpm),0,1),2)*load;return b.boostPsi*6.894757*fraction;}
export function buildPreset(build,id){const b=normalizeBuild(build);if(id==='idle')return [b.idleRpm,b.idleMap,3,14.7,1,87,29,13.8,b.idleMap*.85];if(id==='stop')return [0,b.ambientKpa,0,14.7,1,87,29,12.5,0];if(id==='cruise')return [Math.min(2800,b.redline),b.ambientKpa*.65,25,14.7,1,87,31,13.8,55];const rpm=Math.round(b.redline*.90),boost=boostTarget(b,rpm,1),map=b.ambientKpa+boost,lambda=b.aspiration==='na'?.88:.82;return [rpm,map,100,lambda*14.7,lambda,92,35+boost*.12,13.6,Math.min(200,map*.93)];}
function modelFactory(build){
 const b=normalizeBuild(build);
 const dt=.01,ratios=[0,3.45,2.05,1.4,1.05,.84,.69],k=60*3.9/(2*Math.PI*.31),modes=['street','highway','track'],states=new Map();
 const clip=(x,a,b)=>Math.max(a,Math.min(b,x)),lag=(x,y,t)=>x+(y-x)*(1-Math.exp(-dt/t));
 function initial(mode){const gear=mode==='street'?1:mode==='highway'?5:2,rpm=mode==='street'?b.idleRpm:mode==='track'?Math.min(3200,b.redline*.55):Math.min(2350,b.redline*.5);return {time:0,gear,rpm,v:mode==='street'?0:rpm/(k*ratios[gear]),clutch:mode==='street'?0:1,shift:null,cooldown:0,tps:mode==='street'?3:18,map:mode==='street'?b.idleMap:b.ambientKpa*.52,boost:0,lambda:1,clt:mode==='track'?94:87,iat:mode==='track'?37:29,batt:13.8,load:20,cut:0};}
 function step(s,mode){
 const track=mode==='track',highway=mode==='highway',t=s.time%(track?25:highway?50:40);
 const target=track?(t<10?60:t<13?17:t<22?55:18):highway?(t<8?27:t<22?36:t<34?28:26):(t<3?0:t<14?16:t<19?12:t<25?0:t<35?20:0);
 const error=target-s.v,brake=clip(-error*(track?.46:.24),0,1);
 let pedal=target===0?0:clip(.08+error*(track?.32:.12),0,track?1:highway?.85:.62);
 if(track&&brake>.1)pedal=0;
 const locked=s.v*k*ratios[s.gear],up=b.redline*(track?.884:highway?.571:.463),down=Math.max(b.idleRpm+250,b.redline*(track?.395:highway?.238:.17));
 s.cooldown=Math.max(0,s.cooldown-dt);
 if(!s.shift&&!s.cooldown&&s.clutch>.8&&s.v>2){
 let next=s.gear;
 if(s.rpm>up&&pedal>.25&&s.gear<6)next++;
 else if(s.gear>1&&((locked<down&&(pedal>.17||brake>.15||s.v<5))||(highway&&pedal>.65&&locked<2900))&&s.v*k*ratios[s.gear-1]<up-450)next--;
 if(next!==s.gear)s.shift={from:s.gear,to:next,age:0,down:next<s.gear,duration:track?.52:highway?.72:.88};
 }
 if(!s.shift&&s.v<.4&&target===0)s.gear=1;
 let engagement=1,throttle=pedal;
 if(s.shift){
 const sh=s.shift;sh.age+=dt;const p=sh.age/sh.duration;
 if(p<.16){engagement=1-p/.16;throttle=0;}
 else if(p<.50){engagement=0;throttle=sh.down&&p>.26?clip((s.v*k*ratios[sh.to]-s.rpm)/2500,0,.75):0;if(p>.32)s.gear=sh.to;}
 else{engagement=clip((p-.50)/.50,0,1);throttle=pedal*clip((p-.70)/.30,0,1);}
 if(p>=1){s.shift=null;s.cooldown=.7;}
 }else if(s.v<3.2&&s.gear===1){engagement=target>0?clip(.18+s.v/3.2+(s.rpm-(b.idleRpm+500))/3500,0,1):0;if(target>0)throttle=Math.min(pedal,.38);}
 else if(brake>.1&&locked<b.idleRpm+200)engagement=0;
 s.clutch=lag(s.clutch,engagement,.025);
 s.tps=lag(s.tps,3+97*throttle,throttle*100>s.tps?.105:.06);
 const opening=clip((s.tps-3)/97,0,1),targetBoost=boostTarget(b,s.rpm,opening);
 s.boost=lag(s.boost,targetBoost,targetBoost>s.boost?(b.aspiration==='turbo'?.65:.10):.24);
 const vacuum=b.idleMap-(s.rpm>b.idleRpm+250?12:0);
 s.map=lag(s.map,clip(vacuum+(b.ambientKpa-vacuum)*Math.sqrt(opening)+s.boost*opening,15,b.ambientKpa+b.boostPsi*6.894757),opening>.15?.11:.075);
 const idle=clip((b.idleRpm-s.rpm)*.25+18,0,65),friction=15+.01*s.rpm,torque=opening*(185+80*Math.sin(Math.PI*clip((s.rpm-b.idleRpm)/b.redline,0,1)))*(b.displacement/2.5)*(s.map/100)+idle-friction;
 const driveRPM=s.v*k*ratios[s.gear],cap=370*s.clutch,transmitted=clip((s.rpm-driveRPM)*.22,-cap,cap);
 s.rpm=clip(s.rpm+(torque-transmitted)/.24*60/(2*Math.PI)*dt,Math.max(450,b.idleRpm-200),b.redline);
 s.v=clip(s.v+(transmitted*ratios[s.gear]*3.9*.91/.31-150-.38*s.v*s.v-brake*b.mass*8.2)/b.mass*dt,0,65);
 if(opening<.025&&s.rpm>b.idleRpm+650&&s.clutch>.65)s.cut+=dt;else s.cut=0;
 s.lambda=lag(s.lambda,s.cut>.12?1.38:1-.16*clip((s.map-b.ambientKpa*.85)/90,0,1)-.08*clip((opening-.5)/.5,0,1),s.cut>.12?.20:.16);
 s.clt=lag(s.clt,(track?93:86)+opening*6,20);s.iat=lag(s.iat,28+(track?7:0)+s.boost*.12,5);s.batt=lag(s.batt,13.9-.23*opening,.4);s.load=lag(s.load,clip(s.map*(.73+.2*opening),0,200),.08);s.time+=dt;
 }
 function sample(mode,seconds){if(!modes.includes(mode)||!Number.isFinite(seconds)||seconds<0)throw Error('Invalid driving profile');let s=states.get(mode);if(!s||seconds+1e-7<s.time||seconds-s.time>180){s=initial(mode);if(seconds>180)s.time=seconds-120;states.set(mode,s);}while(s.time+dt<=seconds+1e-7)step(s,mode);return {values:[s.rpm,s.map,s.tps,s.lambda*14.7,s.lambda,s.clt,s.iat,s.batt,s.load],speed:s.v,gear:s.gear,clutch:s.clutch,shift:s.shift?{...s.shift}:null};}
 return {modes,sample};
}
let model=modelFactory(defaultBuild),buildKey=JSON.stringify(normalizeBuild(defaultBuild));
export const drivingModes=Object.freeze(model.modes);
export function configureDrivingBuild(build){const b=normalizeBuild(build),key=JSON.stringify(b);if(key!==buildKey){model=modelFactory(b);buildKey=key;}return b;}
export const drivingState=(mode,seconds)=>model.sample(mode,seconds);
export const drivingSample=(mode,seconds)=>drivingState(mode,seconds).values;
