// Comets share the small-body surface adapter. They retain their own catalog
// identities, volatile budget, eccentric orbit and rotation, outside allWorlds.
(function(root){
 'use strict';
 const TAU=2*Math.PI;
 function hash(id){
  let h=2166136261;
  for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);
  return h>>>0;
 }
 function describe(c,sys){
  const seed=hash(c.id),u=k=>hash(c.id+':'+k)/4294967296;
  // Large nuclei are scaled to the existing ship and EVA clearances.
  const radius=56+u('r')*38,axes=[radius*1.15,radius*.86,radius];
  const density=380+u('density')*310,massKg=4*Math.PI/3*axes.reduce((a,b)=>a*b,1)*1e9*density;
  const gravity=6.6743e-11*massKg/(radius*1000)**2;
  Object.assign(c,{seed,radius,axes,density,massKg,gravity:gravity/9.80665,
   isComet:true,kind:'asteroid',type:'Ice',system:sys.name,systemId:sys.id,landable:true,
   atmosphere:'Vacuum · transient coma',water:'Exposed ice',life:false,moons:[],ring:false,
   orbitRadius:c.a,orbitPeriod:c.period,tilt:c.inclination,spinPeriod:26000+u('spin')*60000,
   spinAxis:[0,Math.cos(c.inclination),Math.sin(c.inclination)],spinPhase:u('pole')*TAU,
   sky:[.09,.14,.22],iceFraction:.3+.4*u('ice'),sites:[['Sunward ridge',74,19,38],['Frost hollow',81,-34,82],['Polar shelf',77,68,-60]]});
 }
 function update(c,sys,t){
  if(!c.isComet)describe(c,sys);
  const e=c.eccentricity;
  if(!Number.isFinite(t)||!(e>=0&&e<1&&c.a>0&&c.period>0))throw Error('Invalid comet orbit');
  const m=(c.phase+(t%c.period)*TAU/c.period)%TAU;
  let E=e<.8?m:Math.PI;
  for(let i=0;i<14;i++){
   const d=(E-e*Math.sin(E)-m)/(1-e*Math.cos(E));
   E-=d;if(Math.abs(d)<1e-12)break;
  }
  const x=c.a*(Math.cos(E)-e),z=c.a*Math.sqrt(1-e*e)*Math.sin(E);
  const ci=Math.cos(c.inclination),si=Math.sin(c.inclination),r=Math.hypot(x,z);
  c.position=[sys.position[0]+x,sys.position[1]+z*si,sys.position[2]+z*ci];
  c.tail=[x/r,z*si/r,z*ci/r];
  const lag=.28;
  c.dustTail=[(x+lag*z)/r,(z-lag*x)*si/r,(z-lag*x)*ci/r];
  c.spinAngle=c.spinPhase+(t%c.spinPeriod)*TAU/c.spinPeriod;
  // Distinct, non-mineable surface frost reservoir. A fixed loss per radian
  // of true anomaly makes the instantaneous loss scale as 1/r², even at 100x.
  const turns=Math.floor((c.phase+TAU*t/c.period)/TAU);
  const anomaly=(Math.atan2(z,x)+TAU)%TAU;
  const elapsed=Math.max(0,turns+anomaly/TAU);
  const frostKg=1e-8*c.massKg*c.iceFraction;
  c.frostKg=Math.max(0,frostKg-elapsed*50000*c.iceFraction);
  c.activity=c.frostKg>0?Math.min(1,c.iceFraction*(c.a/r)**2):0;
  return c;
 }
 function relief(c,n){
  const [a,b,d]=c.axes;
  return 1/Math.hypot(n[0]/a,n[1]/b,n[2]/d)-c.radius;
 }
 function safeSpeed(c){
  const escape=Math.sqrt(2*6.6743e-11*c.massKg/(c.radius*1000));
  return Math.max(1,Math.min(6,escape*.16-TAU*c.radius*1000/c.spinPeriod*.1));
 }
 const api={update,relief,safeSpeed};
 root.StarfallComets=api;
 if(typeof module!=='undefined')module.exports=api;
})(globalThis);
