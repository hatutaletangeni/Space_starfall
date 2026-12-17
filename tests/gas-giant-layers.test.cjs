const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../src/physics/foundation.js');
require('../src/physics/flight-model.js');
require('../src/physics/celestial-composition-cw01.js');
const {sounding}=require('../src/physics/gas-giant-layers.js');
const body=Object.freeze({id:'star-5-p1',kind:'planet',type:'Gas Giant',radius:8500,orbitRadius:1e6,landable:false});
test('Orbital soundings reproduce the seed and engineering pressure reference',()=>{
 const a=sounding(body,742,.3,55);
 assert.deepEqual(a,sounding(body,742,.3,55));
 assert.ok(Math.abs(Object.values(a.gas).reduce((s,x)=>s+x,0)-1)<1e-9);
 assert.ok(Math.abs(a.layers[2].pressurePa-P.bodyProfile(body).atmospherePressurePa)<1e-8);
 for(const [i,l] of a.layers.entries()){
  assert.ok(Object.values(l).every(Number.isFinite));
  if(i)assert.ok(l.pressurePa>a.layers[i-1].pressurePa&&l.densityKgM3>a.layers[i-1].densityKgM3);
 }
 assert.notEqual(a.storm,sounding(body,742,.3,8000).storm);
});
test('Reject invalid observations and solid bodies',()=>{
 for(const x of [Infinity,NaN,2])assert.throws(()=>sounding(body,742,x,0));
 assert.throws(()=>sounding({...body,landable:true},742,0,0));
 assert.throws(()=>sounding({...body,type:'Shattered'},742,0,0));
});
