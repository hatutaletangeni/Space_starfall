'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const C=require('../src/physics/comet-nucleus.js'),P=require('../src/physics/foundation.js');
const F=require('../src/physics/flight-model.js'),G=require('../src/galaxy.js');
require('../src/physics/celestial-composition-cw01.js');
const R=require('../src/physics/planetary-resources8c.js');
test('Eccentric orbit, mass, vacuum and rotation are reproducible',()=>{
 const c={id:'test-comet',a:100000,eccentricity:.8,inclination:.23,period:900,phase:0};
 const sys={id:'test',name:'Test',position:[0,0,0]};
 C.update(c,sys,0);
 assert.ok(Math.abs(Math.hypot(...c.position)-20000)<1e-6);
 const initial=c.position.slice(),activity=c.activity,ice=c.frostKg;
 C.update(c,sys,450);
 assert.ok(Math.abs(Math.hypot(...c.position)-180000)<1e-6);
 assert.ok(c.activity<activity);
 C.update(c,sys,900);
 assert.deepEqual(c.position,initial);assert.ok(c.frostKg<ice);
 assert.ok(Math.abs(P.bodyProfile(c).massKg/c.massKg-1)<1e-10);
 assert.equal(F.atmosphere(P.bodyProfile(c),0).pressurePa,0);
 assert.ok(C.safeSpeed(c)>0);
});
test('Comet remains separate from planets and has stable finite ice',()=>{
 const g=G.generateGalaxy(742),c=g.systems.flatMap(s=>s.comets)[0];
 assert.ok(!g.allWorlds.includes(c));
 const d=R.site(c,[1,0,0],742);
 assert.equal(d.type,'water_ice');assert.ok(d.accessibleMassKg>=2&&d.accessibleMassKg<=48);
 g.update(1500);assert.equal(g.byId.get(c.id),c);
 assert.deepEqual(R.site(c,[1,0,0],742),d);
});
