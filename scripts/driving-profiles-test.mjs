import assert from 'node:assert/strict';
import {drivingModes,drivingState,configureDrivingBuild,normalizeBuild,boostTarget,buildPreset} from '../playground/native/driving-profiles.mjs';
for(const mode of drivingModes){let prev=null,start=0,open=1,shifts=0,rpm=[],map=[];for(let i=0;i<2400;i++){const t=i/30,s=drivingState(mode,t),v=s.values;assert.equal(v.length,9);assert.ok(v.every(Number.isFinite));assert.ok(v[0]>=650&&v[0]<=7350&&v[1]>=15&&v[1]<=215&&v[2]>=0&&v[2]<=100);assert.ok(Math.abs(v[4]-v[3]/14.7)<1e-9);rpm.push(v[0]);map.push(v[1]);if(s.shift&&!prev?.shift){start=t;open=1;}if(s.shift)open=Math.min(open,s.clutch);if(!s.shift&&prev?.shift){assert.ok(t-start>=.4&&t-start<=1&&open<.15);shifts++;}prev=s;}assert.ok(shifts>0);assert.ok(Math.max(...rpm)-Math.min(...rpm)>500);assert.ok(Math.max(...map)-Math.min(...map)>15);console.log(mode,shifts,'completed clutch-delayed shifts');}

const profiles=['na','turbo','roots','centrifugal'];
for(const aspiration of profiles){
 const b=configureDrivingBuild({aspiration,boostPsi:14,redline:6500,ambientKpa:95,idleRpm:950,idleMap:42});
 const cap=b.ambientKpa+b.boostPsi*6.894757;
 assert.equal(buildPreset(b,'idle')[0],950);assert.equal(buildPreset(b,'idle')[1],42);
 assert.equal(buildPreset(b,'stop')[1],95);
 assert.ok(buildPreset(b,'pull')[1]<=cap+1e-8);
 for(let i=0;i<1200;i++){const v=drivingState('track',i/30).values;assert.ok(v.every(Number.isFinite));assert.ok(v[1]<=cap+1e-8);assert.ok(v[0]<=6500);assert.ok(Math.abs(v[4]-v[3]/14.7)<1e-9);}
 if(aspiration==='na')assert.equal(boostTarget(b,6500,1),0);else assert.ok(Math.abs(boostTarget(b,6500,1)-14*6.894757)<1e-8);
 console.log(aspiration,'passed configured engine limits and presets');
}
assert.ok(boostTarget({aspiration:'roots'},2500,1)>boostTarget({aspiration:'turbo'},2500,1));
assert.ok(boostTarget({aspiration:'turbo'},2500,1)>boostTarget({aspiration:'centrifugal'},2500,1));
assert.equal(boostTarget({aspiration:'turbo'},6500,0),0);
assert.ok(normalizeBuild({boostPsi:100,ambientKpa:105}).boostPsi*6.894757+105<=300.00000001);
