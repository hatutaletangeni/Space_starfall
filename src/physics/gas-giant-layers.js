// Remote sounding model. Heights reference the cloud deck, never solid terrain.
// Pressure and thermal profiles use the same SI model as engineering flight.
(function(root){
 'use strict';
 function sounding(body,seed,latitude,timeS){
  if(body?.type!=='Gas Giant'||body.landable||body.kind!=='planet'||
     !Number.isFinite(latitude)||Math.abs(latitude)>Math.PI/2||!Number.isFinite(timeS))
   throw Error('Invalid gas giant observation');
  const P=root.StarfallPhysics,profile=P.bodyProfile(body);
  const gas=root.StarfallCompositionCW01.bodyFor(body,seed).atmosphereMoleFractions;
  const phase=P.random01(body.id,37)*2*Math.PI+timeS/7200;
  const storm=(1+Math.sin(phase+latitude*11))/2;
  const layers=[120000,52000,0].map(heightM=>{
   const air=root.StarfallFlightPhysics.atmosphere(profile,heightM);
   // Illustrative zonal jets. Wind is signed eastward, in m/s.
   const windMS=(105+95*storm)*Math.cos(latitude*8)*(1+heightM/240000);
   return {heightM,...air,windMS};
  });
  return {bodyId:body.id,seed,latitude,timeS,gas,storm,layers};
 }
 root.StarfallGiantLayers={sounding};
 if(typeof module!=='undefined')module.exports=root.StarfallGiantLayers;
})(globalThis);
