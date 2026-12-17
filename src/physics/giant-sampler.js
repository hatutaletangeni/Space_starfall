/* Short, ship-mounted winch. One deployment at a time, a finite rack of
 * 12 sealed one-litre science cells. Never expose mixed samples as pure gas. */
(function(root){
 'use strict';
 const RIG='giant:winch',RACK='giant:sealed',COST=450000;
 const parts={aluminum:2,copper:.25,insulation_polymer:.5,discrete_components:.15,glass:.25};
 const copy=x=>JSON.parse(JSON.stringify(x));
 function initial(seed){return {schema:1,seed,serial:0,active:null,records:[]};}
 function validate(s,seed){
  if(!s||s.schema!==1||s.seed!==seed||!Number.isSafeInteger(s.serial)||s.serial<0||
    !Array.isArray(s.records)||s.records.length>12||new Set(s.records.map(r=>r.id)).size!==s.records.length)
   throw Error('Invalid probe archive');
  if(s.active&&(!Number.isFinite(s.active.elapsed)||s.active.elapsed<0||s.active.elapsed>=12||
    !Number.isFinite(s.active.health)||s.active.health<=0||s.active.health>1||
    s.active.id!=='sonde-'+s.serial||s.records.some(r=>r.id===s.active.id)))throw Error('Invalid active winch');
  const validReading=d=>d&&Number.isFinite(d.densityKgM3)&&d.densityKgM3>0&&
    Number.isFinite(d.temperatureK)&&Number.isFinite(d.pressurePa)&&Number.isFinite(d.timeS)&&
    d.gas&&['H2','He','CH4'].every(k=>Number.isFinite(d.gas[k]));
  if(s.records.some(r=>!validReading(r.reading)||r.massKg!==r.reading.densityKgM3*.001||
      r.volumeM3!==.001||typeof r.bodyId!=='string')||
     (s.active&&s.active.elapsed>=6&&!validReading(s.active.reading)))throw Error('Invalid sample receipt');
  return s;
 }
 function reconcile(s,ledger){
  const cells=ledger.inventory(RACK);
  if(cells.length!==s.records.length||s.records.some(r=>!cells.some(l=>l.id==='cell:'+r.id&&
    l.massKg===r.massKg&&l.provenance===r.bodyId+':'+r.id&&l.materialId==='sealed_giant_sample')))
   throw Error('Sample archive and ship inventory disagree');
  if(s.active||s.records.length||ledger.containers().some(x=>x.id===RIG)){
   for(const [key,kg] of Object.entries(parts)){
    const held=ledger.inventory(RIG).filter(x=>x.materialId===key).reduce((a,x)=>a+x.massKg,0);
    if(Math.abs(held-kg)>1e-8)throw Error('Incomplete winch assembly');
   }
  }
 }
 function environment(body,seed,latitude,timeS,altitudeM,speedMS){
  if(![altitudeM,speedMS].every(Number.isFinite)||speedMS<0||altitudeM<0)throw Error('Invalid flight envelope');
  const d=root.StarfallGiantLayers.sounding(body,seed,latitude,timeS);
  const air=root.StarfallFlightPhysics.atmosphere(root.StarfallPhysics.bodyProfile(body),altitudeM);
  const windMS=d.layers[2].windMS*(1+Math.min(altitudeM,240000)/240000);
  // Crosswind approximation for the load on the deployed cable.
  const v=Math.hypot(speedMS,windMS),dynamicPa=.5*air.densityKgM3*v*v;
  const heatFlux=1.83e-4*Math.sqrt(air.densityKgM3/.1)*v**3;
  return {...air,altitudeM,windMS,storm:d.storm,gas:d.gas,latitude,timeS,dynamicPa,heatFlux};
 }
 function deploy(state,stock,c){
  const s=copy(validate(state,c.seed)),ledger=root.StarfallMaterials8A.create(stock);
  if(s.active)throw Error('Winch already deployed');
  if(s.records.length>=12)throw Error('All twelve science cells are sealed');
  if(!c.giant||!c.bodyId||!Number.isFinite(c.height)||c.height<120000||c.height>200000||
     !Number.isFinite(c.speed)||c.speed<0||c.speed>200)throw Error('Hold at 120–200 km and below 200 m/s');
  if(!c.link)throw Error('Ship radio and instrument bus required');
  if(!Number.isFinite(c.energyJ)||c.energyJ<COST+root.StarfallShipT13.SHIP_RESERVE_J)throw Error('Preserve the 2 MJ emergency reserve');
  if(!ledger.containers().some(x=>x.id===RIG)){
   ledger.registerContainer({id:RIG,ownerId:'ship-main',kind:'instrument',maxMassKg:4,maxVolumeM3:.02});
   ledger.registerContainer({id:RACK,ownerId:'ship-main',kind:'sealed-science',maxMassKg:1,maxVolumeM3:.012});
   let n=0;
   for(const [material,mass] of Object.entries(parts)){
    let need=mass;
    for(const lot of ledger.inventory(root.StarfallMining8D.SHIP)){
     if(lot.materialId!==material||/creative|debug/i.test(lot.provenance))continue;
     const held=ledger.operations().filter(o=>o.lotId===lot.id&&o.status==='RESERVED').reduce((a,o)=>a+o.massKg,0);
     const take=Math.min(need,lot.massKg-held);
     if(take<=0)continue;
     const id='sonde-build-'+(++n);
     ledger.reserve(id,lot.id,RIG,take);ledger.commit(id);need-=take;
     if(need<1e-8)break;
    }
    if(need>=1e-8)throw Error('Ship hold needs '+need.toFixed(3)+' kg more '+material);
   }
  }
  reconcile(s,ledger);
  s.active={id:'sonde-'+(++s.serial),bodyId:c.bodyId,elapsed:0,health:1,energyJ:COST,reading:null};
  return {state:s,stock:ledger.snapshot(),energyJ:c.energyJ-COST};
 }
 function advance(state,dt,c){
  if(!Number.isFinite(dt)||dt<0||dt>5)throw Error('Invalid winch interval');
  const s=copy(validate(state,c.seed)),a=s.active;
  if(!a)return s;
  if(!Number.isFinite(c.height)||!Number.isFinite(c.speed)||!c.link||c.bodyId!==a.bodyId||c.height<115000||c.height>210000||c.speed>350){
   s.active=null;s.notice='Emergency retract · signal or flight envelope lost';return s;
  }
  a.elapsed=Math.min(12,a.elapsed+dt);
  a.depthM=Math.min(4,a.elapsed,12-a.elapsed)*25;
  a.energyJ=Math.max(0,COST-35000*a.elapsed);
  const air=c.read(a.depthM);
  if(![air.dynamicPa,air.pressurePa,air.densityKgM3,air.heatFlux,air.storm].every(Number.isFinite))throw Error('Invalid sensor telemetry');
  a.health-=dt*(Math.max(0,air.dynamicPa-220)/100+Math.max(0,air.heatFlux-1200)/1200+Math.max(0,air.storm-.85)*.25);
  if(a.health<=0){s.active=null;s.notice='Safety release · sensor overload, no sample';return s;}
  if(a.elapsed>=6&&!a.reading)a.reading=air;
  if(a.elapsed===12){
   const massKg=a.reading.densityKgM3*.001;
   if(!(massKg>0&&massKg<.01))throw Error('Cell outside rated range');
   s.records.push({id:a.id,bodyId:a.bodyId,reading:a.reading,health:a.health,massKg,volumeM3:.001});
   s.active=null;s.notice='Sealed sample recovered · '+(massKg*1e6).toFixed(3)+' mg';
  }
  return s;
 }
 function seal(stock,record){
  const ledger=root.StarfallMaterials8A.create(stock);
  ledger.importLot({id:'cell:'+record.id,containerId:RACK,materialId:'sealed_giant_sample',
   provenance:record.bodyId+':'+record.id,massKg:record.massKg,volumeM3:record.volumeM3});
  return ledger.snapshot();
 }
 const api={RIG,RACK,COST,parts,initial,validate,reconcile,environment,deploy,advance,seal};
 root.StarfallSampler=api;
 if(typeof module!=='undefined')module.exports=api;
})(globalThis);
