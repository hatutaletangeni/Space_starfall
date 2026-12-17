// Independent, expendable carrier-launched sonde. Relative SI coordinates
// follow the host body. No surface, propellant, sample credit or free return.
(function(root){
 'use strict';
 const MAX=12,COST=250000,STEP=.1,POWER=400,UNIT=1000;
 const parts={aluminum:2,glass:.2,copper:.25,discrete_components:.1,insulation_polymer:.2,electrode_active:.25};
 const mass=Object.values(parts).reduce((a,b)=>a+b,0);
 const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
 const length=v=>Math.hypot(...v);
 const mul=(v,s)=>v.map(x=>x*s);
 const add=(a,b)=>a.map((x,i)=>x+b[i]);
 function launch(history,stock,c){
  if(history.length>=MAX||history.some(x=>x.phase==='DESCENT'))throw Error('One active drop, twelve records per expedition');
  if(!c.giant||!c.link||!vector(c.r)||!vector(c.v)||!(c.height>=120000&&c.height<=400000&&c.speed<12000))
   throw Error('Approach a giant at 120–400 km with powered radio and speed below 12 km/s');
  if(!(c.energyJ>=COST+root.StarfallShipT13.SHIP_RESERVE_J))throw Error('Preserve 2 MJ ship reserve');
  const ledger=root.StarfallMaterials8A.create(stock),id='drop-'+(history.length+1);
  ledger.registerContainer({id,ownerId:id,kind:'expended-probe',maxMassKg:mass,maxVolumeM3:.02});
  let seq=0;
  for(const [key,kg] of Object.entries(parts)){
   let left=kg;
   for(const l of ledger.inventory(root.StarfallMining8D.SHIP)){
    if(l.materialId!==key||/creative|debug/i.test(l.provenance))continue;
    const held=ledger.operations().filter(x=>x.status==='RESERVED'&&x.lotId===l.id).reduce((a,x)=>a+x.massKg,0);
    const take=Math.min(left,l.massKg-held);
    if(take<=0)continue;
    const op=id+'-part-'+(++seq);
    ledger.reserve(op,l.id,id,take);ledger.commit(op);left-=take;
    if(left<1e-8)break;
   }
   if(left>1e-8)throw Error('Missing '+left.toFixed(3)+' kg '+key+' in ship hold');
  }
  const body=c.body;
  const a={id,seed:c.seed,bodyId:body.id,host:{id:body.id,kind:'planet',type:'Gas Giant',landable:false,
   radius:body.radius,orbitRadius:body.orbitRadius,spinAxis:body.spinAxis||[0,1,0],spinPeriod:body.spinPeriod},
   launchTime:c.time,phase:'DESCENT',r:c.r.slice(),v:add(c.v,mul(c.r,-12/length(c.r))),
   energyJ:240000,age:0,carry:0,health:1,received:0,latest:null,linked:false};
  return {history:[...history,a],stock:ledger.snapshot(),energyJ:c.energyJ-COST};
 }
 function validate(history,ledger,seed){
  if(!Array.isArray(history)||history.length>MAX)throw Error('Invalid probe archive');
  history.forEach((a,i)=>{
   if(a.id!=='drop-'+(i+1)||a.seed!==seed||a.host?.id!==a.bodyId||a.host.type!=='Gas Giant'||
      !vector(a.r)||!vector(a.v)||!vector(a.host.spinAxis)||!(a.host.radius>0)||
      !(a.age>=0&&a.age<=601&&a.carry>=0&&a.carry<STEP+.00001&&a.energyJ>=0&&a.energyJ<=240000)||
      !Number.isFinite(a.launchTime)||!Number.isFinite(a.health)||
      !['DESCENT','PRESSURE LIMIT','POWER DEPLETED','THERMAL FAILURE','CLOUD DECK'].includes(a.phase)||
      (a.phase==='DESCENT'&&i!==history.length-1)||Math.abs(ledger.used(a.id).massKg-mass)>1e-7)
    throw Error('Invalid drop record or missing materials');
  });
  return history;
 }
 function tick(a,dt,c){
  if(!a||a.phase!=='DESCENT')return;
  if(!Number.isFinite(dt)||dt<0||dt>4.0001)throw Error('Invalid drop step');
  const b=a.host,P=root.StarfallPhysics,p=P.bodyProfile(b),radius=b.radius*UNIT;
  a.carry+=dt;
  while(a.carry+1e-9>=STEP&&a.phase==='DESCENT'){
   a.carry=Math.max(0,a.carry-STEP);
   const distance=length(a.r),up=mul(a.r,1/distance),h=Math.max(0,distance-radius);
   const axis=b.spinAxis,latitude=Math.asin(Math.max(-1,Math.min(1,axis.reduce((s,x,i)=>s+x*up[i],0))));
   const east=[axis[1]*up[2]-axis[2]*up[1],axis[2]*up[0]-axis[0]*up[2],axis[0]*up[1]-axis[1]*up[0]];
   const air=root.StarfallSampler.environment(b,a.seed,latitude,a.launchTime+a.age,h,0);
   const wind=mul(east,air.windMS/Math.max(.001,length(east))),rel=add(a.v,mul(wind,-1)),speed=length(rel);
   const heat=1.83e-4*Math.sqrt(air.densityKgM3/.08)*speed**3;
   // Stable quadratic drag substep for a 3 kg shield with 0.025 m² frontal area.
   const drag=.5*air.densityKgM3*.025*1.25*speed/mass;
   a.v=add(add(wind,mul(rel,1/(1+STEP*drag))),mul(up,-STEP*p.mu/(distance*distance)));
   a.r=add(a.r,mul(a.v,STEP));a.age+=STEP;a.energyJ=Math.max(0,a.energyJ-POWER*STEP);
   a.health=Math.max(0,a.health-STEP*Math.max(0,heat-70000)/2e6);
   const range=c.bodyId===a.bodyId&&vector(c.r)?length(add(a.r,mul(c.r,-1))):Infinity;
   const pathClear=range<Math.sqrt(Math.max(0,distance**2-radius**2))+Math.sqrt(Math.max(0,(radius+c.height)**2-radius**2));
   a.linked=!!(c.link&&pathClear&&range<=c.rangeM&&air.pressurePa<90000&&heat<1e6);
   if(a.linked&&Math.round(a.age/STEP)%20===0){
    a.received++;
    a.latest={time:a.launchTime+a.age,heightM:h,temperatureK:air.temperatureK,pressurePa:air.pressurePa,
     windMS:air.windMS,storm:air.storm,gas:air.gas,heatFlux:heat,rangeM:range};
   }
   if(!a.health)a.phase='THERMAL FAILURE';
   else if(air.pressurePa>120000)a.phase='PRESSURE LIMIT';
   else if(length(a.r)<=radius)a.phase='CLOUD DECK';
   else if(!a.energyJ)a.phase='POWER DEPLETED';
  }
  if(a.phase!=='DESCENT')a.carry=0;
 }
 const api={launch,tick,validate,parts};
 root.StarfallDropProbe=api;
 if(typeof module!=='undefined')module.exports=api;
})(globalThis);
