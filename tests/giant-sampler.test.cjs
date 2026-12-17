'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../src/physics/material-ledger8a.js');
const D=require('../src/physics/mining-hauling8d.js');
const S=require('../src/physics/starter-manifest8k.js');
require('../src/physics/ship-service-t13.js');
require('../src/physics/foundation.js');
require('../src/physics/celestial-composition-cw01.js');
require('../src/physics/flight-model.js');
require('../src/physics/gas-giant-layers.js');
const P=require('../src/physics/giant-sampler.js');
const empty=D.prepareContainers(M.create()).snapshot();
const stock=S.prepare(empty,{schema:1,seed:742,startedAt:1762510000000},null,D.SHIP).materials;
const b={id:'star-2-p1',kind:'planet',type:'Gas Giant',radius:7200,landable:false};
const c={seed:742,bodyId:b.id,giant:true,speed:20,height:150000,link:true,energyJ:4e6,
 read:d=>P.environment(b,742,.21,22,150000-d,20)};
const launch=()=>P.deploy(P.initial(742),stock,c);
test('Deployment fails closed outside envelope, without hardware, power or radio',()=>{
 for(const change of [{height:110000},{speed:220},{speed:NaN},{link:false},{giant:false},{energyJ:2449999}])
  assert.throws(()=>P.deploy(P.initial(742),stock,{...c,...change}));
 assert.throws(()=>P.deploy(P.initial(742),empty,c));
 const q=launch();
 assert.throws(()=>P.deploy(q.state,q.stock,c));
 assert.equal(q.energyJ,c.energyJ-450000);
 assert.equal(M.create(q.stock).used(P.RIG).massKg,3.15);
});
test('Signal loss, departure and overload never credit a sample',()=>{
 for(const change of [{bodyId:'another'},{link:false},{speed:500},{height:220000},
   {read:d=>({...c.read(d),dynamicPa:2000})}]){
  const q=P.advance(launch().state,1,{...c,...change});
  assert.equal(q.active,null);assert.equal(q.records.length,0);
 }
});
test('Reloaded winch recovers a single sealed cell, then reuses the same hardware',()=>{
 const q=launch();
 let s=q.state;
 for(let i=0;i<3;i++)s=P.advance(JSON.parse(JSON.stringify(s)),4,c);
 assert.equal(s.active,null);assert.equal(s.records.length,1);
 const r=s.records[0],next=P.seal(q.stock,r);
 assert.equal(r.massKg,r.reading.densityKgM3*.001);
 assert.throws(()=>P.seal(next,r));
 const second=P.deploy(s,next,c);
 assert.deepEqual(second.stock,next);assert.equal(second.state.active.id,'sonde-2');
 assert.throws(()=>P.validate(second.state,100));
});
const Drop=require('../src/physics/drop-probe.js');
const carrier={...c,body:b,time:0,r:[0,7350000,0],v:[0,0,0],rangeM:45000};
test('Independent drop spends stock and power, transmits only in range and resumes after reload',()=>{
 const q=Drop.launch([],stock,carrier);
 const ledger=M.create(q.stock),h=Drop.validate(q.history,ledger,742);
 assert.equal(q.energyJ,c.energyJ-250000);
 assert.ok(Math.abs(ledger.used('drop-1').massKg-3)<1e-6);
 assert.throws(()=>Drop.launch(h,q.stock,carrier));
 assert.throws(()=>Drop.validate(h,M.create(stock),742));
 const a=h[0];Drop.tick(a,2,carrier);
 assert.equal(a.received,1);assert.ok(a.latest.heightM<150000);
 const saved=structuredClone(a);
 Drop.tick(a,2,{...carrier,rangeM:0});
 for(let i=0;i<20;i++)Drop.tick(saved,.1,{...carrier,rangeM:0});
 assert.equal(a.received,1);assert.deepEqual(saved.r,a.r);
 for(let i=0;i<160;i++)Drop.tick(a,4,{...carrier,link:false});
 assert.notEqual(a.phase,'DESCENT');assert.equal(a.received,1);
});
