import assert from 'node:assert/strict';
import {drivingModes,drivingSample} from '../playground/native/driving-profiles.mjs';
for(const mode of drivingModes){const samples=Array.from({length:900},(_,i)=>drivingSample(mode,i/30));for(const s of samples){assert.equal(s.length,9);assert.ok(s.every(Number.isFinite));assert.ok(s[0]>=0&&s[0]<=9000&&s[1]>=15&&s[1]<=300&&s[2]>=0&&s[2]<=100);assert.ok(Math.abs(s[4]-s[3]/14.7)<.001);}assert.ok(Math.max(...samples.map(s=>s[0]))-Math.min(...samples.map(s=>s[0]))>500);}
assert.ok(drivingSample('track',4)[0]>drivingSample('track',4.25)[0]);assert.equal(drivingSample('street',0)[0],850);assert.equal(drivingSample('street',24)[0],850);console.log('All synthetic driving cycles verified');
