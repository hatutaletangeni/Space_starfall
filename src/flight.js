/* STARFALL — single-scene, procedural multi-system navigation and physical landing.
 * All celestial positions are updated deterministically, and neither warp nor
 * surface contact changes HTML pages, cameras or rendering engines. */
(function(){'use strict';
const $=id=>document.getElementById(id),{Renderer,V,groundHeight}=Starfall3D;
const P=StarfallPhysics, FP=StarfallFlightPhysics;
const BIOMES=StarfallBiomes;
const SEED_QUERY=new URLSearchParams(location.search).get('seed'),GALAXY_SEED=SEED_QUERY!==null?(Number(SEED_QUERY)>>>0):742,galaxy=StarfallGalaxy.generateGalaxy(GALAXY_SEED,64);
for(const sys of galaxy.systems){StarfallAsteroidImpactsLW07.attachSystem(sys,GALAXY_SEED);sys.__lw07ImpactsAttached=true;}
const activateSystemLW07=galaxy.activate.bind(galaxy);
galaxy.activate=function(sys){const result=activateSystemLW07(sys);if(result&&!result.__lw07ImpactsAttached){StarfallAsteroidImpactsLW07.attachSystem(result,GALAXY_SEED);result.__lw07ImpactsAttached=true;}return result;};
const first=galaxy.systems[0].planets[0];
let target=first,nearest=first,renderer,asteroidActors=[],asteroidActorsAt=0,currentImpactEvent=null,lastAsteroidMiningError='',lastAsteroidMiningSaveMS=0;
try{renderer=new Renderer($('universe'),galaxy);}catch(error){console.error('STARFALL initialization:',error);$('fatal').hidden=false;$('boot').hidden=true;return;}
let simTime=0,pos=V.add(first.position,[0,300,-(first.radius+3550)]),vel=[0,0,0],forward=V.norm(V.sub(first.position,pos)),up=[0,1,0];
let shipThrusting=false,graphicsLost=false;
let landed=false,warp=false,camMode=0,camEye=null,camDistance=145,orbitYaw=0,orbitPitch=0,heat=0,solarWarning=false,timeScale=1,altitude=3500,vertical=0,fps=60,lastPlanetId='',nearPhase='DEEP SPACE',hudClock=0,frames=0,frameClock=0,lastTime=performance.now(),lastSave=0,toastTimer=0,landingTimer=0;
let siteWaypoint=null,scan=null,landingCapture=null,groundLocal=null,headlights=true;
let interiorState=null;
let eva=false,evaLocal=null,evaForward=[...forward],shipLocal=null,shipForwardVec=[...forward],shipUpVec=[...up],shipBody=null;
let swimming=false,swimDepthScene=.01,swimVerticalSceneS=0;
let roverLocal=null,roverForwardVec=[...forward],roverBody=null,truckOccupied=false;
let truckShoreCrawl8ER=false,lastShoreBlockedToast8ER=0;
let truckLocal=null,truckForwardVec=[...forward],truckBody=null,truckBatteryJ=44e6,truckLights=true,truckCargo=0,winch7d=null,truckChargeReadyAtS=0,localRoverChargeReadyAtS=0,localRoverPortTemperatureK=290,localServiceT12=null;
let hatchCooldown=0,walkedSinceExit=0,shipExitProgress=0,roverEntryCooldown=0,roverExitMove=null,shipIdleElapsed=0,rampTransition=null,rampLift=0;
let engEnabled=false,engState=null,engBody=null,engAttitude='Manual',engLast={dragN:0,heatingW:0,temperatureK:290},engSteps=0;
const physicsClock=new P.SimulationClock(0);
galaxy.physicsOrbits=StarfallOrbitBridge.attach(galaxy);
const SHIP_CLEARANCE=7.5,EVA_HEIGHT=2.6,EVA_BOARD_DISTANCE=32,ROVER_CLEARANCE=2.1,TRUCK_CLEARANCE=4.2,TRUCK_BOARD_DISTANCE=19;
const scans=['Hydrology','Biosignatures','Geology'],keys=new Set();
const originalSession=SF.load();
const recoveryRequested=document.body.classList.contains('sfmobile-edition')||
 new URLSearchParams(location.search).get('recoverTruck')==='1';
const recovery=recoveryRequested?StarfallTruckCustody8B.recoverStrandedTruckForMobile(originalSession):null;
let recoveryPersisted=false;
if(recovery?.recovered&&SF.storageStatus().durable){
 recoveryPersisted=SF.save(recovery.session)===true;
 if(!recoveryPersisted)SF.save(originalSession);
}
const session=recoveryPersisted?recovery.session:originalSession,saved=session.flightGalaxy;
const impactsLW07=StarfallAsteroidImpactsLW07.create(session.asteroidImpactsLW07);
truckShoreCrawl8ER=!!saved?.truckPose?.shoreCrawl8er;
if(recoveryPersisted)setTimeout(()=>showToast('8B · Assisted rescue: ORIGINAL truck and untouched battery/cargo secured in ship. This is not physical 8H delivery.'),1600);
let physical8a=StarfallPhysical8A.create(session.physical8a,{truckPose:saved?.truckPose,roverPose:saved?.roverPose});
const START_TRUCK='truck-expedition-001',START_ROVER='rover-science-001';
const BAY8B=StarfallCargo8B;
const originalTruckCargo8B=StarfallTruckCustody8B.restore(saved?.shipCargo8b,physical8a.get(START_TRUCK),saved?.attached||null);
let cargo8b=originalTruckCargo8B.cargo;
// The truck's original 8A battery/cargo state remains authoritative in the bay.
const storedTruck8b=physical8a.get(START_TRUCK);
if(storedTruck8b?.location.kind==='ship'){
 const state=storedTruck8b.state||{};
 if(Number.isFinite(state.batteryJ))truckBatteryJ=V.clamp(state.batteryJ,0,44e6);
 if(Number.isFinite(state.cargoKg))truckCargo=V.clamp(state.cargoKg,0,800);
 if(typeof state.lights==='boolean')truckLights=state.lights;
 if(Array.isArray(state.forward)&&state.forward.length===3&&state.forward.every(Number.isFinite))
  truckForwardVec=V.norm(state.forward);
}
if(originalTruckCargo8B.issue)console.warn('8B physical truck custody restored safely:',originalTruckCargo8B.issue);
let materials8a=StarfallMining8D.prepareContainers(StarfallMaterials8A.create(session.materials8a));
// Preserve main's inspectable legacy preflight model, but never implicitly
// populate a default legacy/free-roam game with 3050.9 kg or 15.88 m³ of
// imported hardware. It blocks original mining tests and leaves no cargo
// capacity. Only an EXPLICIT optional preflight request may apply it here.
// New Industrial expeditions use the separate one-time 8K starter receipt.
if(session.legacyPreflight8KOptIn===true && session.freshExpedition?.schema!==1){
 const originalPreflight=StarfallExpeditionManifest8K.initialize(session,materials8a);
 materials8a=originalPreflight.materials;
}

// 8K: a finite, inspectable PRE-EXISTING starter load belongs only to an
// explicit new expedition, never an old save, reload, landing or debug retry.
// Save FIRST, then swap the authoritative 8A owner; no double inventory.
if(session.freshExpedition?.schema===1&&!session.initialIndustrialManifest8k){
 try{
  const starter=StarfallStarterManifest8K.prepare(materials8a.snapshot(),
   session.freshExpedition,null,StarfallMining8D.SHIP);
  if(starter.applied){
   if(!SF.storageStatus().durable||
      !SF.save({materials8a:starter.materials,initialIndustrialManifest8k:starter.receipt}))
    throw Error('8K prelaunch materials require durable original expedition save');
   const read=SF.load();
   if(JSON.stringify(read.materials8a)!==JSON.stringify(starter.materials)||
      read.initialIndustrialManifest8k?.id!==starter.receipt.id)
    throw Error('8K actual prelaunch inventory save readback mismatch');
   materials8a=StarfallMaterials8A.create(starter.materials);
  }
 }catch(error){console.warn('8K prelaunch starter not installed: '+String(error.message||error));}
}

let terraformWorlds8j=(()=>{const x=session.terraformWorlds8j;return x&&typeof x==='object'&&!Array.isArray(x)?JSON.parse(JSON.stringify(x)):{}})();
let logisticsOrders8h=StarfallLogisticsOrders8H.create(session.logisticsOrders8h);
let logisticsRoutes8h=StarfallPhysicalRoutes8H.create(session.logisticsRoutes8h);
let offworldManifests8h=StarfallOffworldManifest8H.create(session.logisticsOffworldManifests8h);
let conveyorPackets8h=StarfallConveyorPackets8H.create(session.logisticsConveyorPackets8h);
let pressureGasPackets8h=StarfallPressureGasPackets8H.create(session.logisticsPressureGasPackets8h);
let chemicalGasOutput8h=StarfallChemicalGasOutput8H.create(session.chemicalGasOutput8h);
let chemicalGasInput8h=StarfallChemicalGasInput8H.create(session.chemicalGasInput8h);
let logisticsPickupReceipts8h=(()=>{
 const rows=session.logisticsPickupReceipts8h;
 if(rows==null)return [];
 if(!Array.isArray(rows)||rows.length>500||rows.some(x=>!x||
  typeof x.id!=='string'||x.status!=='COMMITTED'||typeof x.sourceLotId!=='string')||
  new Set(rows.map(x=>x.id)).size!==rows.length)
  throw Error('8H corrupt original depot pickup receipts — restore saved game');
 return JSON.parse(JSON.stringify(rows));
})();
let logisticsEnergyReceipts8h=(()=>{
 const r=session.logisticsEnergyReceipts8h;
 if(r==null)return [];
 if(!Array.isArray(r)||r.length>500||r.some(x=>!x||typeof x.operationId!=='string'||x.status!=='COMMITTED'))
  throw Error('8H corrupt authoritative energy receipts — restore the original save');
 return JSON.parse(JSON.stringify(r));
})();
let vehicleAssembly8g=StarfallVehicleAssemblyContract8G.create(session.vehicleAssembly8g);
let manufacturedOccupied8G=null;
let resources8c=StarfallResources8C.create(session.resources8c);
materials8a=StarfallAsteroidMiningLW07.prepareContainers(materials8a);
const asteroidMiningLW07=StarfallAsteroidMiningLW07.create(session.asteroidMiningLW07,StarfallMaterials8A,StarfallResources8C);
let atmosphere8g=StarfallAirFractionation8G.create(session.atmosphere8g);
const mining8d=StarfallMining8D.create(session.mining8d,StarfallMaterials8A,StarfallResources8C);
let transformation8e=StarfallTransformation8E.create(session.transformations8e);
const refinery8e=StarfallRefinery8E.create(session.refinery8e);
let industrialPlant8e=StarfallIndustrialPlant8E.create(session.industrialPlant8e);
const industrialJob8e=(()=>{
 const v=session.industrialJob8e;
 if(v==null)return {schema:1,serial:0,active:null};
 if(v.schema!==1||!Number.isSafeInteger(v.serial)||v.serial<0||
  (v.active&&(!v.active.id||!v.active.reactionId||!Number.isFinite(v.active.elapsedS)||!Number.isFinite(v.active.energyJ))))
  throw Error('Corrupt surface industrial job — restore original save');
 return JSON.parse(JSON.stringify(v));
})();
let industrialSaveSeconds8E=0;
const factory8f=StarfallFactory8F.create(session.factory8f);
/* Original 8I solar/battery installation clock: persist one job and never
 * award parts, charge or a physical T02 node merely by starting it. */
let t02Paid8I=(()=>{
 const v=session.t02Paid8I;
 if(v==null)return{schema:1,serial:0,active:null,lastReceipt:null};
 if(v.schema!==1||!Number.isSafeInteger(v.serial)||v.serial<0||
   v.serial>100000||v.active&&(
     typeof v.active.id!=='string'||!['solar','battery'].includes(v.active.kind)||
     !Number.isFinite(v.active.startedAtS)||v.active.startedAtS<0||
     !Array.isArray(v.active.lotIds)||!Array.isArray(v.active.local)))
  throw Error('Corrupt original paid T02 construction state; restore a valid save');
 return JSON.parse(JSON.stringify(v));
})();
let t02PaidHold8I='';

let factorySaveSeconds8F=0;
let refinerySaveSeconds8E=0;
const modularShip8e=StarfallModularShip8E.restore(session.modularShip8e);
let lifeSupport8e=StarfallLifeSupport8E.restore(session.lifeSupport8e);
let shipWalking8e=false,shipWalkAt8e=StarfallShipWalk8E.restore(saved?.shipWalk8e);
let shipDockT13=StarfallShipT13.repair(saved?.shipDockT13);
localServiceT12=StarfallFieldServiceT12.createService(saved?.truckPose?.fieldServiceT12);
localRoverChargeReadyAtS=Number.isFinite(saved?.truckPose?.roverChargeReadyAtS)?saved.truckPose.roverChargeReadyAtS:0;
localRoverPortTemperatureK=Number.isFinite(saved?.truckPose?.roverPortTemperatureK)?saved.truckPose.roverPortTemperatureK:290;
const controls=StarfallControls.create(session.controlSettings,keys);
controls.onChange=settings=>SF.save({controlSettings:settings});
window.StarfallInput=controls;
const science4Settings={roverPhysics:!!session.science4Settings?.roverPhysics};
let roverPhysicsReport=null;
const Vehicles=StarfallVehicles, Power=StarfallPower,vehicleStore=Vehicles.createStore(session.engineeringVehicles);
let equipmentT15=StarfallEquipmentT15.restore(session.equipmentT15);
let engineeringSystemReport={ship:null,rover:null},engineeringSystemSeconds=0;
function persistVehicles(){SF.save({engineeringVehicles:vehicleStore.serialize()});}
function rootSpaceWeather(){return window.StarfallSpaceWeatherLW06;}
function shipCargoMass8A(){return materials8a.used(StarfallSampler.RIG).massKg+materials8a.used(StarfallSampler.RACK).massKg+physical8a.list().filter(a=>a.type!=='ship'&&a.location.kind==='ship'&&a.location.parentId==='ship-main').reduce((sum,a)=>sum+a.massKg+
 (a.type==='industrial_vessel'&&a.state?.containerId?
  materials8a.used(a.state.containerId).massKg:0),0);}
function shipConfiguredState(){const x=vehicleStore.get('ship'),s=x.stats;return FP.shipState({dryMassKg:s.dryMassKg+shipCargoMass8A()+materials8a.used(StarfallMining8D.SHIP).massKg+(physical8a.get(START_TRUCK)?.location.kind==='ship'?materials8a.used(StarfallMining8D.TRUCK).massKg:0),fuelKg:x.state.fuelKg,thrustN:s.thrustN,ispS:s.ispS,radiatorAreaM2:s.radiatorAreaM2,emissivity:s.emissivity,temperatureK:x.state.temperatureK});}
function updateVehicleSystems(dt){
 const elapsed=dt*timeScale;
 if(!(elapsed>0))return;
 const sys=galaxy.byId.get((nearest||target).systemId),star=sys?.star;
 for(const kind of ['ship','rover']){
  const v=vehicleStore.get(kind),st=v.state,stats=v.stats;
  if(!st.powerEnabled){
    if(kind==='ship')lifeSupport8e=StarfallLifeSupport8E.step(lifeSupport8e,elapsed,
     {powered:false,level:modularShip8e.describe('life').level});
    engineeringSystemReport[kind]=null;continue;
   }
  const craftPos=kind==='ship'?shipWorldState().position:(roverWorldState()?.position||pos);
  const direction=star?P.vec.sub(sys.position,craftPos):[0,1,0],distanceScene=P.vec.len(direction);
  const sunDir=V.norm(direction),normal=kind==='ship'?(landed?shipWorldState().up:up):(roverWorldState()?.up||up);
  const atmo=nearest?FP.atmosphere(nearest,Math.max(0,altitude)*P.SCENE_METERS_PER_UNIT):{densityKgM3:0};
  // Radiation storm mitigation consumes actual owner-managed electrical energy;
  // no fabricated ACKs, generator power, or save migrations.
  const stellar=rootSpaceWeather()?.exposure(sys,craftPos,simTime,GALAXY_SEED);
  const mitigationW=stellar?Math.round(stellar.ionizationIndex*850):0;
  const light={luminosityW:star?P.starProfile(star).luminosityW:0,distanceM:Math.max(1,distanceScene*P.SCENE_METERS_PER_UNIT),incidence:Math.max(0,V.dot(normal,sunDir)),transmission:Math.exp(-Math.min(9,atmo.densityKgM3*.1))*(landed&&nearest=== (kind==='ship'?shipBody:roverBody)?StarfallEvents.skyTransmission(nearest,V.rot(V.norm(V.sub(craftPos,nearest.position)),nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0)),simTime,GALAXY_SEED):1)*(stellar?.solarTransmissionFactor??1),occluded:!!(nearest&&star&&!Power.visibleSun(P.vec.mul(craftPos,P.SCENE_METERS_PER_UNIT),P.vec.mul(sys.position,P.SCENE_METERS_PER_UNIT),{positionM:P.vec.mul(nearest.position,P.SCENE_METERS_PER_UNIT),radiusM:nearest.radius*P.SCENE_METERS_PER_UNIT})),ambientK:190};
  const shipThrust=kind==='ship'&&engEnabled&&!eva&&!landed&&(keys.has('KeyW')||keys.has('KeyS'));
  const driven=kind==='rover'&&!!window.StarfallScienceUI?.autoDriving;
  const result=Power.step(stats,st,elapsed,light,{engineActive:shipThrust,driveW:driven?stats.drivePowerW:0,lightsW:headlights?(kind==='ship'?1200:180):0,protectionW:mitigationW,lifeSupportW:kind==='ship'?StarfallLifeSupport8E.demandW(modularShip8e.describe('life').level):0,heatW:shipThrust?stats.engineHeatW:driven?stats.drivePowerW*.13:0});
  vehicleStore.update(kind,result.state);engineeringSystemReport[kind]=result;
   if(kind==='ship')lifeSupport8e=StarfallLifeSupport8E.step(lifeSupport8e,elapsed,
    {powered:result.draws.lifeSupport>=StarfallLifeSupport8E.demandW(modularShip8e.describe('life').level)-1e-8,
     level:modularShip8e.describe('life').level});
 }
 engineeringSystemSeconds+=elapsed;
 miningAdvance8D(elapsed);
 refineryAdvance8E(elapsed);
 industrialAdvance8E(elapsed);
 factoryAdvance8F(elapsed);
 t02PaidInstallTick8I();
  shipDockT13.connectorK=Math.max(290,shipDockT13.connectorK-elapsed*.04);
 updateWinch7D(elapsed);
 localServiceT12.portTemperatureK=Math.max(290,localServiceT12.portTemperatureK-elapsed*.025);
 localRoverPortTemperatureK=Math.max(290,localRoverPortTemperatureK-elapsed*.025);
}
function safeToReconfigure(kind){
 if(!landed||!nearest?.landable||!['ship','rover'].includes(kind))return false;
 if(kind==='ship')return shipDockT13.state==='UNDOCKED';
 return roverBody===nearest&&!!roverLocal&&!window.StarfallScienceUI?.autoDriving&&
  !truckOccupied&&(!winch7d||winch7d.state!=='CONNECTED');
}
function equipmentSnapshotT15(kind){
 const v=vehicleStore.get(kind),report=engineeringSystemReport[kind];
 return{assetId:v.definition.id,kind,components:StarfallEquipmentT15.inspect(v,report,equipmentT15,kind),
  faults:StarfallEquipmentT15.faults(v,report),serviceEvents:equipmentT15.events.filter(e=>e.assetId===v.definition.id).slice(-12),
  backup:equipmentT15.backup[kind]?.definition||null,stats:v.stats,state:v.state};
}
function validateBlueprintT15(provenance,kind,definition){
 if(!provenance)return;
 const store=window.StarfallResearchUI7E?.store,run=store?.runs.find(x=>x.id===provenance.runId),
  bp=store?.blueprints.find(x=>x.id===provenance.blueprintId);
 if(!run?.success||!bp||bp.sourceRunId!==run.id||bp.imported||bp.benchOnly||
  bp.sourceAssetId!==vehicleStore.get(kind).definition.id||run.sourceAssetId!==bp.sourceAssetId||
  JSON.stringify(bp.definition)!==JSON.stringify(definition)||JSON.stringify(run.sourceDefinition)!==JSON.stringify(definition)||
  JSON.stringify(run.observationRefs)!==JSON.stringify(bp.observationRefs)||
  JSON.stringify(run.photoRefs)!==JSON.stringify(bp.photoRefs))
  throw Error('T15 original 7E experiment/run/blueprint/source asset or photo/measurement references do not match');
}
function configureVehicle(kind,definition,provenance=null){
 const original=vehicleStore.get(kind);
 validateBlueprintT15(provenance,kind,definition);
 StarfallEquipmentT15.validateChange(kind,original,definition,safeToReconfigure(kind),provenance);
 const prior=vehicleStore.serialize(),trial=Vehicles.createStore(prior);
 trial.apply(kind,definition);const predicted=trial.get(kind);
 if(!StarfallEquipmentT15.changedLive(original,predicted))throw Error('T15 proposed design would not change live machinery');
 const staged=StarfallEquipmentT15.append(equipmentT15,'CONFIG_APPLIED',{
  assetId:original.definition.id,kind,timeS:simTime,
  before:{...original.stats,energyJ:original.state.energyJ},after:{...predicted.stats,energyJ:predicted.state.energyJ},
  partBefore:original.definition.slots,partAfter:predicted.definition.slots,
  source:provenance?{type:'7E',...provenance}:{type:'WORKBENCH',model:'Original installed component changes'}});
 try{
  const applied=vehicleStore.apply(kind,definition),real=vehicleStore.get(kind);
  if(!StarfallEquipmentT15.changedLive(original,real)||
    JSON.stringify(real.definition)!==JSON.stringify(predicted.definition)||
    Math.abs(real.state.energyJ-predicted.state.energyJ)>1e-6)
    throw Error('T15 installed state mismatched verified assembly; rolled back');
  equipmentT15=staged.state;
  equipmentT15.backup[kind]={definition:original.definition,eventId:staged.event.id};
  if(kind==='ship'&&engState){const next=shipConfiguredState();engState.craft={...engState.craft,...next};}
  SF.save({engineeringVehicles:vehicleStore.serialize(),equipmentT15});
  window.StarfallEngineering7AUI?.registry?.event('DESIGN_APPLIED',real.definition.id,simTime,
   {kind,t15EventId:staged.event.id,sourceRunId:provenance?.runId||null});
  window.StarfallEngineering7AUI?.refreshRegistry(true);
  return{...applied,serviceId:staged.event.id};
 }catch(e){vehicleStore.replaceAll(prior);throw e;}
}
function restoreVehicleT15(kind){
 const b=equipmentT15.backup[kind],original=vehicleStore.get(kind);
 if(!b?.definition)throw Error('T15 no prior installed assembly to restore');
 StarfallEquipmentT15.validateChange(kind,original,b.definition,safeToReconfigure(kind));
 const beforeStore=vehicleStore.serialize(),trial=Vehicles.createStore(beforeStore);
 trial.apply(kind,b.definition);const predicted=trial.get(kind);
 const staged=StarfallEquipmentT15.append(equipmentT15,'CONFIG_RESTORED',{
  assetId:original.definition.id,kind,timeS:simTime,
  before:{...original.stats,energyJ:original.state.energyJ},after:{...predicted.stats,energyJ:predicted.state.energyJ},
  partBefore:original.definition.slots,partAfter:predicted.definition.slots,
  source:{type:'ROLLBACK',originalEventId:b.eventId}});
 try{
  vehicleStore.apply(kind,b.definition);const actual=vehicleStore.get(kind);
  if(!StarfallEquipmentT15.changedLive(original,actual)||actual.state.energyJ>original.state.energyJ+1e-6)
    throw Error('T15 rollback did not change parts or incorrectly increased battery energy');
  equipmentT15=staged.state;equipmentT15.backup[kind]=null;
  if(kind==='ship'&&engState){const next=shipConfiguredState();engState.craft={...engState.craft,...next};}
  SF.save({engineeringVehicles:vehicleStore.serialize(),equipmentT15});
  window.StarfallEngineering7AUI?.registry?.event('DESIGN_RESTORED',actual.definition.id,simTime,{kind,t15EventId:staged.event.id});
  window.StarfallEngineering7AUI?.refreshRegistry(true);
  return{before:original.stats,after:actual.stats,serviceId:staged.event.id};
 }catch(e){vehicleStore.replaceAll(beforeStore);throw e;}
}

engEnabled=session.scienceSettings?.flightMode==='Engineering';
engAttitude=['Manual','Hold','Prograde','Retrograde'].includes(session.scienceSettings?.sas)?session.scienceSettings.sas:'Manual';
if(saved&&saved.seed===GALAXY_SEED&&Array.isArray(saved.position)&&saved.position.length===3&&saved.position.every(Number.isFinite)){
 try{simTime=Number.isFinite(saved.time)&&saved.time>=0&&saved.time<1e13?saved.time:0;galaxy.update(simTime);for(const id of [saved.attached,saved.target]){
   if(id?.startsWith('catalog-')&&id.endsWith('-comet'))galaxy.activate(galaxy.byId.get(id.slice(0,-6)));
  }
  if(saved.target?.startsWith('catalog-')){const sid=saved.target.replace(/-p\d+(?:-m\d+)?$|\-sun$/,'');const ss=galaxy.byId.get(sid);if(ss)galaxy.activate(ss);}target=(saved.target?.includes(':rock:')?window.StarfallDebrisLW05?.resolveBody(galaxy,saved.target,simTime):galaxy.byId.get(saved.target))||first;galaxy.pinnedSystemId=target.systemId;nearest=(saved.attached?.includes(':rock:')?window.StarfallDebrisLW05?.resolveBody(galaxy,saved.attached,simTime):galaxy.byId.get(saved.attached))||first;
  pos=saved.position.slice();forward=V.norm(saved.forward||forward);up=V.norm(saved.up||up);landed=!!saved.landed&&nearest.landable;
  if(engEnabled&&saved.engineering?.bodyId===nearest.id&&saved.engineering.rM?.length===3&&saved.engineering.vMS?.length===3){const current=shipConfiguredState(),legacyCraft=saved.engineering.craft||{};
   engState={rM:[...saved.engineering.rM],vMS:[...saved.engineering.vMS],craft:FP.shipState({...current,fuelKg:Number.isFinite(legacyCraft.fuelKg)?Math.min(Math.max(0,legacyCraft.fuelKg),vehicleStore.get('ship').stats.fuelCapacityKg):current.fuelKg,temperatureK:Number.isFinite(legacyCraft.temperatureK)?legacyCraft.temperatureK:current.temperatureK})};engBody=nearest.id;
   vehicleStore.update('ship',{...vehicleStore.get('ship').state,fuelKg:engState.craft.fuelKg,temperatureK:engState.craft.temperatureK});}
  if(landed&&Array.isArray(saved.groundDirection)){const dir=V.norm(saved.groundDirection);
   groundLocal=V.rot(dir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
   pos=V.add(nearest.position,V.mul(dir,nearest.radius+groundHeight(groundLocal,nearest)+SHIP_CLEARANCE));up=dir;
   shipBody=nearest;shipLocal=groundLocal?[...groundLocal]:null;shipForwardVec=[...forward];shipUpVec=[...up];}
 }catch(e){console.warn('Saved flight could not be restored:',e);}}
physicsClock.set(simTime);

// In-world archaeological interiors: no rewriting of flight or surface terrain.
// Body-fixed site coordinates preserve placement through orbit and axial spin.
function interiorWorld(at){const state=interiorState;if(!state)return null;
 const body=galaxy.byId.get(state.site.bodyId),local=StarfallInteriors.direction(state.site.local,state.basis,at.x,at.z,body.radius),axis=body.spinAxis||[0,1,0],upWorld=V.norm(V.rot(local,axis,body.spinAngle||0));
 return{body,local,up:upWorld,position:V.add(body.position,V.mul(upWorld,body.radius+state.site.height+state.layout.floorY+(state.kind==='cave'?state.layout.floorHeightAt(at.z):0)+EVA_HEIGHT))};
}
function enterInterior(site){
 if(interiorState)throw Error('Already inside a ruin.');
 if(!landed||!eva||truckOccupied||rampTransition||roverExitMove||!nearest||site?.bodyId!==nearest.id)throw Error('Exit the ship or rover and stand beside the ruin.');
 const local=evaLocal||V.rot(V.norm(V.sub(pos,nearest.position)),nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
 const dist=StarfallArchaeology.arc(local,site.local,nearest.radius);
 if(dist>30)throw Error('Approach within 30 units of the ruin.');
 if(!StarfallRuinsUI.records.some(r=>r.id===site.id&&r.bodyId===site.bodyId&&r.level>=2))throw Error('First perform a field examination using ANCIENT RUINS.');
 if((site.slopeDeg||0)>20)throw Error('Unsafe entrance: steep terrain or collapsed foundation; survey another ruin.');
 const layout=StarfallInteriors.layout(site),basis=StarfallInteriors.basis(site.local);
 interiorState={site,layout,basis,at:{...layout.entry}};
 const initial=interiorWorld(interiorState.at);evaLocal=initial.local;pos=initial.position;up=initial.up;
 evaForward=V.rot(basis.forward,nearest.spinAxis||[0,1,0],nearest.spinAngle||0);camEye=null;orbitYaw=0;orbitPitch=0;vel=[0,0,0];
 showToast('ANCIENT INTERIOR · X inspect relics · ESC exit');return interiorState;
}
function enterCave(requested){
 const GEO=window.StarfallGeologyLW02;
 if(!GEO||!requested?.id||interiorState||!landed||!eva||truckOccupied||rampTransition||!nearest?.landable)throw Error('Approach a cave on foot in EVA.');
 const site=GEO.sites(nearest,GALAXY_SEED).find(x=>x.id===requested.id);
 if(!site)throw Error('Cave belongs to another world.');
 const local=evaLocal||V.rot(V.norm(V.sub(pos,nearest.position)),nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
 if(GEO.arc(local,site.local,nearest.radius)>7)throw Error('Walk within 7 scene units of the cave entrance.');
 const anchored={...site,height:groundHeight(site.local,nearest)},layout=GEO.caveLayout(site),
  basis=StarfallInteriors.basis(site.local);
 interiorState={kind:'cave',site:anchored,layout,basis,at:{...layout.entry}};
 const q=interiorWorld(interiorState.at);evaLocal=q.local;pos=q.position;up=q.up;
 evaForward=V.rot(basis.forward,nearest.spinAxis||[0,1,0],nearest.spinAngle||0);
 camEye=null;orbitYaw=0;orbitPitch=0;vel=[0,0,0];
 showToast('CAVE ENTRANCE · W/S walk · A/D turn · ESC surface exit');
 return interiorState;
}
function leaveInterior(){if(!interiorState)return false;if(interiorState.kind==='cave')window.StarfallInteriorsUI?.checkpointCave?.(interiorState,true);const site=interiorState.site,body=nearest,b=interiorState.basis;
 // Safe exit onto deterministic original terrain, not through generated walls.
 const dir=StarfallInteriors.direction(site.local,b,0,-interiorState.layout.length-4,body.radius),axis=body.spinAxis||[0,1,0];
 evaLocal=dir;const radial=V.rot(dir,axis,body.spinAngle||0);pos=V.add(body.position,V.mul(radial,body.radius+groundHeight(dir,body)+EVA_HEIGHT));up=radial;
 evaForward=V.rot(V.mul(b.forward,-1),axis,body.spinAngle||0);interiorState=null;camEye=null;orbitYaw=0;orbitPitch=0;vel=[0,0,0];hatchCooldown=1;roverEntryCooldown=1;
 showToast('Returned to planetary surface');return true;
}
function shipWorldState(){
 if(eva&&shipBody&&shipLocal){
  const axis=shipBody.spinAxis||[0,1,0],radial=V.norm(V.rot(shipLocal,axis,shipBody.spinAngle||0));
  const height=groundHeight(shipLocal,shipBody);
  return{body:shipBody,position:V.add(shipBody.position,V.mul(radial,shipBody.radius+height+SHIP_CLEARANCE)),forward:shipForwardVec||forward,up:shipUpVec||radial};
 }
 return{body:nearest,position:pos,forward,up};
}
function roverWorldState(){
 if(!(roverBody&&roverLocal))return null;
 const axis=roverBody.spinAxis||[0,1,0],radial=V.norm(V.rot(roverLocal,axis,roverBody.spinAngle||0));
 const height=groundHeight(roverLocal,roverBody);
 return{body:roverBody,position:V.add(roverBody.position,V.mul(radial,roverBody.radius+height+ROVER_CLEARANCE)),forward:roverForwardVec||evaForward,up:radial};
}
function shipWalkWorld8E(y=-1.0){
 const ship=shipWorldState(),right=V.norm(V.cross(ship.forward,ship.up));
 return V.add(ship.position,V.add(V.mul(right,shipWalkAt8e.x),
  V.add(V.mul(ship.up,y),V.mul(ship.forward,-shipWalkAt8e.z))));
}
function shipWalkHeading8E(){
 const ship=shipWorldState(),r=V.norm(V.cross(ship.forward,ship.up)),theta=shipWalkAt8e.heading;
 return V.norm(V.add(V.mul(ship.forward,Math.cos(theta)),V.mul(r,-Math.sin(theta))));
}
function boardVehicleBayTruck8B(){
 if(!landed||!shipWalking8e||StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z)!=='cargo')return false;
 const a=physical8a.get(START_TRUCK);
 if(!StarfallShipWalk8E.nearVehicleBayTruck(shipWalkAt8e.x,shipWalkAt8e.z,cargo8b.pose.x,cargo8b.pose.z)){
  showToast('VEHICLE BAY · Walk closer to the parked expedition truck before pressing X');return true;
 }
 if(!a){showToast('VEHICLE BAY · No original expedition truck in physical inventory');return true;}
 if(cargo8b.mode==='secured'){
  // The visible vehicle is still tied down. Release must update physical 8A custody,
  // not merely change the 3D prop or bypass the ramp clearance check.
  if(!cargoInteract8B()){
   showToast('VEHICLE BAY · Cannot release tie-downs: ship must be landed, stationary and cargo ramp accessible');return true;
  }
 }
 if(cargo8b.mode!=='ramp'){
  showToast('VEHICLE BAY · Truck is still '+cargo8b.mode.toUpperCase()+'. Check the cargo ramp terrain and tie-down status.');return true;
 }
 const actualTruck=physical8a.get(START_TRUCK);
 if(!actualTruck||actualTruck.location?.kind!=='surface'||actualTruck.location.bodyId!==shipBody?.id){
  showToast('VEHICLE BAY · Physical truck custody does not match this planet; boarding blocked to prevent duplication');return true;
 }
 // Older restored saves may have the correct 8A surface custody and 8B ramp pose
 // without a hydrated runtime truck anchor. Rebuild it from the actual ramp pose.
 if((!truckBody||truckBody!==shipBody||!truckLocal)&&shipBody&&
    Number.isFinite(cargo8b.pose?.x)&&Number.isFinite(cargo8b.pose?.z)&&
    cargo8b.pose.z<=BAY8B.BAY.rampEndZ+3){
  const rampTruck=shipCargoWorld8B();
  if(rampTruck?.position){
   truckBody=shipBody;
   truckLocal=cargoSurfaceLocal8B(rampTruck.position);
   truckForwardVec=[...shipForwardVec];
  }
 }
 if(!truckBody||truckBody!==shipBody||!truckLocal){
  showToast('VEHICLE BAY · Truck ramp position unavailable; check physical cargo custody and land on level ground');return true;
 }
 if(winch7d){showToast('VEHICLE BAY · Release the powered winch first');return true;}
 // Keep original 8A physical truck and battery. Use the same driving state as EVA boarding.
 shipWalking8e=false;truckOccupied=true;eva=true;
 const truck=truckWorldState();pos=[...truck.position];evaForward=[...truck.forward];up=[...truck.up];
 camMode=0;camEye=null;roverEntryCooldown=1.2;
 showToast('VEHICLE BAY · TRUCK BOARDED · Hold S / ▼ to reverse down the wide starboard ramp · X to exit');
 saveFlight();return true;
}
function interactShip8E(){
 const room=StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z);
 if(room==='bridge'){
  if(!StarfallShipHatch8ER.canPilot({landed,shipWalking:shipWalking8e,room,truckOccupied,rampTransition})){showToast('BRIDGE · Physical helm station is not available');return true;}
  shipWalking8e=false;camMode=1;camEye=null;
  showToast('BRIDGE · pilot controls engaged · I to walk interior · SPACE launch');
  saveFlight();return true;
 }
 const target=room==='science'?'field-open':room==='fabrication'?'workbench-open':
  room==='cargo'?'physical8a-dialog':room==='power'?'systems-toggle':
  room==='life'?'systems-toggle':room==='habitat'?'discovery-open':null;
 if(room==='cargo'){if(boardVehicleBayTruck8B())return true;window.StarfallInventoryUI8A?.open?.();return true;}
 if(target){document.getElementById(target)?.click();showToast('8E · '+room.toUpperCase()+' TERMINAL · existing system');return true;}
 showToast('8E · Walk through connected rooms, return to bridge and X to pilot');return true;
}
function shipCargoWorld8B(){
 const ship=shipWorldState(),right=V.norm(V.cross(ship.forward,ship.up)),p=cargo8b.pose;
 return {body:ship.body,position:V.add(ship.position,V.add(V.mul(right,p.x),V.add(V.mul(ship.up,p.y),V.mul(ship.forward,-p.z)))),forward:ship.forward,up:ship.up};
}
function cargoRelative8B(world){
 const ship=shipWorldState(),rel=V.sub(world,ship.position);
 return {x:V.dot(rel,V.norm(V.cross(ship.forward,ship.up))),z:-V.dot(rel,ship.forward),y:V.dot(rel,ship.up)};
}
function cargoSurfaceLocal8B(world){
 const body=shipBody||nearest,rad=V.norm(V.sub(world,body.position));
 return V.rot(rad,body.spinAxis||[0,1,0],-(body.spinAngle||0));
}
function cargoRampReady8B(){
 if(!landed||!shipBody||shipBody!==nearest)return false;
 const prior=cargo8b.pose;
 cargo8b.pose={x:BAY8B.BAY.centerX,z:BAY8B.BAY.rampEndZ,y:BAY8B.height(BAY8B.BAY.rampEndZ)};
 const tip=shipCargoWorld8B().position;cargo8b.pose=prior;
 const local=cargoSurfaceLocal8B(tip);
 const groundClearance=V.len(V.sub(tip,nearest.position))-nearest.radius-groundHeight(local,nearest);
 if(Math.abs(groundClearance)<3.25)return true;
 const Hydro=window.StarfallHydrosphereLW04;
 const ocean=Hydro?.sample(nearest,local,groundHeight(local,nearest),simTime,GALAXY_SEED);
 // A floating/wet ramp can meet the waterline, but may not cut through a cliff
 // or deep submerged terrain. Keep the original single truck physically tracked.
 return !!(ocean?.hasWater&&groundClearance>=-.5&&groundClearance<=5&&
  Math.abs((V.len(V.sub(tip,nearest.position))-nearest.radius)-ocean.surfaceHeightScene)<2.75);
}
function cargoInteract8B(){
 const fromInterior=shipWalking8e&&StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z)==='cargo'&&
  StarfallShipWalk8E.nearVehicleBayTruck(shipWalkAt8e.x,shipWalkAt8e.z,cargo8b.pose.x,cargo8b.pose.z);
 if(!landed||(!eva&&!fromInterior)||truckOccupied||!shipBody||shipBody!==nearest||rampTransition)return false;
 const ship=shipWorldState(),access=V.add(ship.position,V.add(V.mul(V.norm(V.cross(ship.forward,ship.up)),BAY8B.BAY.centerX),V.mul(ship.forward,-27)));
 if(!fromInterior&&V.len(V.sub(pos,access))>35)return false;
 if(!cargoRampReady8B()){showToast('8B · CARGO RAMP TERRAIN BLOCKED — reland on flatter ground');return true;}
 const a=physical8a.get(START_TRUCK);
 const reconciled=StarfallTruckCustody8B.restore(cargo8b,a,shipBody?.id||null);
 if(reconciled.issue==='MISSING'||reconciled.issue==='UNSUPPORTED'){
  showToast('8B · '+StarfallTruckCustody8B.description(a,cargo8b,shipBody?.id||null));return true;
 }
 if(reconciled.issue){
  cargo8b=reconciled.cargo;
  showToast('8B · '+StarfallTruckCustody8B.description(a,cargo8b,shipBody?.id||null));
  saveFlight();return true;
 }
 if(a.location.kind==='surface'&&a.location.bodyId!==shipBody.id){
  showToast('8B · '+StarfallTruckCustody8B.description(a,cargo8b,shipBody.id));return true;
 }
 if(cargo8b.mode==='secured'&&a?.location.kind==='ship'){
  if(Number.isFinite(a.state?.batteryJ))truckBatteryJ=V.clamp(a.state.batteryJ,0,44e6);
  cargo8b.mode='ramp';cargo8b.pose={x:BAY8B.BAY.centerX,z:11.2,y:BAY8B.height(11.2)};cargo8b.counter++;
  truckBody=shipBody;truckLocal=cargoSurfaceLocal8B(shipCargoWorld8B().position);truckForwardVec=[...shipForwardVec];
  physical8a.move(START_TRUCK,{kind:'surface',bodyId:shipBody.id,local:truckLocal},'8b-release:'+cargo8b.counter,{expected:a.location});
  showToast(fromInterior?'8B · TIE-DOWNS RELEASED · Boarding truck from interior bay':'8B · TRUCK RELEASED · Walk to starboard ramp, press X at truck and reverse down.');saveFlight();return true;
 }
 if(cargo8b.mode==='ramp'&&cargo8b.pose.z<=11.6&&a?.location.kind==='surface'){
  if(!BAY8B.fit(a).ok){showToast('8B · TRUCK EXCEEDS CARGO BAY CAPACITY');return true;}
  if(!truckBody||!truckLocal||truckBody.id!==a.location.bodyId){
   showToast('8B · Truck position missing; cannot secure or invent battery charge');return true;
  }
  // Source-owned energy must be written BEFORE moving the actual truck to ship.
  physical8a.setSurface(START_TRUCK,truckBody.id,truckLocal,{batteryJ:truckBatteryJ,
   lights:truckLights,cargoKg:truckCargo,forward:truckForwardVec});
  const updatedBeforeLock=physical8a.get(START_TRUCK);
  cargo8b.counter++;
  physical8a.move(START_TRUCK,{kind:'ship',slot:'starboard-hangar'},'8b-lock:'+cargo8b.counter,
   {expected:updatedBeforeLock.location,maxMassKg:BAY8B.BAY.maxCargoMassKg,maxVolumeM3:BAY8B.BAY.maxCargoVolumeM3});
  cargo8b.mode='secured';cargo8b.pose={x:BAY8B.BAY.centerX,z:5.7,y:BAY8B.BAY.floorY};
  truckBody=null;truckLocal=null;roverExitMove=null;
  showToast('8B · TRUCK SECURED · tie-downs locked · flight mass updated');saveFlight();return true;
 }
 const truckState=truckWorldState();
 const rel=truckState?.position?cargoRelative8B(truckState.position):null;
 const heading=truckState?.forward?-V.dot(truckState.forward,ship.forward):NaN;
 const cargoPos=cargo8b.mode==='ramp'?cargo8b.pose:rel;
 showToast('8B · '+BAY8B.loadingAdvice(cargo8b.mode,cargoPos,heading));return true;
}
function truckWorldState(){
 if((cargo8b.mode==='secured'&&physical8a.get(START_TRUCK)?.location.kind==='ship')||cargo8b.mode==='ramp')return shipCargoWorld8B();
 if(!(truckBody&&truckLocal))return null;
 const axis=truckBody.spinAxis||[0,1,0],radial=V.norm(V.rot(truckLocal,axis,truckBody.spinAngle||0));
 return{body:truckBody,position:V.add(truckBody.position,V.mul(radial,truckBody.radius+groundHeight(truckLocal,truckBody)+TRUCK_CLEARANCE)),forward:truckForwardVec,up:radial};
}
function tangentOffsetLocal(body,localRadial,worldForward,forwardMeters,rightMeters){
 const axis=body.spinAxis||[0,1,0],worldRadial=V.norm(V.rot(localRadial,axis,body.spinAngle||0));
 let tangent=V.norm(V.sub(worldForward,V.mul(worldRadial,V.dot(worldForward,worldRadial))));
 if(V.len(tangent)<.05)tangent=V.norm(V.cross(Math.abs(worldRadial[1])>.92?[0,0,1]:[0,1,0],worldRadial));
 const right=V.norm(V.cross(tangent,worldRadial));
 let d=[...worldRadial];
 const baseRadius=body.radius+groundHeight(localRadial,body)+Math.max(EVA_HEIGHT,ROVER_CLEARANCE);
 if(Math.abs(forwardMeters)>.001)d=V.norm(V.rot(d,right,-forwardMeters/Math.max(1,baseRadius)));
 if(Math.abs(rightMeters)>.001)d=V.norm(V.rot(d,tangent,rightMeters/Math.max(1,baseRadius)));
 return V.rot(d,axis,-(body.spinAngle||0));
}
function placeRoverNearShip(){
 if(!shipBody||!shipLocal||shipBody.kind==='asteroid')return;
 const deploy=(id,front,right)=>{const a=physical8a.get(id);if(!a)return null;
  if(a.location.kind==='ship'){const local=tangentOffsetLocal(shipBody,shipLocal,shipForwardVec,front,right);
   physical8a.move(id,{kind:'surface',bodyId:shipBody.id,local},'initial-deploy:'+id,{expected:a.location});return local;}
  return a.location.kind==='surface'&&a.location.bodyId===shipBody.id?a.location.local:null;};
 const r=deploy(START_ROVER,-9.5,10.5);
 const t=physical8a.get(START_TRUCK)?.location;
 const surface=t?.kind==='surface'&&t.bodyId===shipBody.id?t.local:null;
 roverBody=r?shipBody:null;roverLocal=r?[...r]:null;
 if(r){const rf=physical8a.get(START_ROVER)?.state?.forward;roverForwardVec=Array.isArray(rf)&&rf.length===3?V.norm(rf):V.norm(shipForwardVec||forward);}
 truckBody=surface?shipBody:null;truckLocal=surface?[...surface]:null;
 if(surface){const st=physical8a.get(START_TRUCK)?.state;
  truckForwardVec=Array.isArray(st?.forward)&&st.forward.length===3?V.norm(st.forward):[...shipForwardVec];
  if(Number.isFinite(st?.batteryJ))truckBatteryJ=V.clamp(st.batteryJ,0,44e6);}
}
let safetyLine=null;
function lineDistance(dir){
 return nearest.radius*Math.acos(V.clamp(V.dot(dir,shipLocal),-1,1));
}
$('eva-tether').onclick=()=>{
 if(!eva||nearest?.kind!=='asteroid'||shipBody!==nearest||!shipLocal||!evaLocal)return;
 if(safetyLine){safetyLine=null;showToast('Safety line released');return;}
 if(lineDistance(evaLocal)>45){showToast('Return within 45 units of the ship to attach');return;}
 safetyLine={bodyId:nearest.id,length:60};showToast('Safety line attached · 60 scene units');
};
function exitShip(){
 if(!landed||eva||!nearest?.landable)return;
 shipWalking8e=false;
 const ns=surfaceData(nearest,pos),axis=nearest.spinAxis||[0,1,0],radial=ns.dir;
 shipBody=nearest;shipLocal=V.rot(radial,axis,-(nearest.spinAngle||0));shipForwardVec=[...forward];shipUpVec=[...up];
 if(nearest.kind!=='asteroid'&&(!roverBody||roverBody!==nearest||!roverLocal))placeRoverNearShip();
 const hatchLocal=tangentOffsetLocal(nearest,shipLocal,shipForwardVec,-30,0);
 const groundLocalEVA=tangentOffsetLocal(nearest,shipLocal,shipForwardVec,-37,0);
 const evacDir=V.norm(V.rot(hatchLocal,axis,nearest.spinAngle||0));
 evaLocal=hatchLocal;
 rampTransition={kind:'out',elapsed:0,duration:1.35,from:[...hatchLocal],to:[...groundLocalEVA]};rampLift=5.0;
 evaForward=V.norm(V.sub(forward,V.mul(evacDir,V.dot(forward,evacDir))));
 if(V.len(evaForward)<.05)evaForward=V.norm(V.cross(Math.abs(evacDir[1])>.92?[0,0,1]:[0,1,0],evacDir));
 pos=V.add(nearest.position,V.mul(evacDir,nearest.radius+groundHeight(evaLocal,nearest)+EVA_HEIGHT+rampLift));
 up=evacDir;vel=[0,0,0];eva=true;truckOccupied=false;camMode=0;camEye=null;
 hatchCooldown=2;walkedSinceExit=0;roverEntryCooldown=2;shipIdleElapsed=0;
 showToast('EVA · science rover is AUTONOMOUS ONLY · approach truck and press X to drive');
}
function boardShip(transitionKind){
 if(!eva||!shipBody||!shipLocal)return false;
 const ship=shipWorldState();
 const check=StarfallShipHatch8ER.boardComplete({landed,eva,truckOccupied,shipBodyPresent:!!shipBody,
  nearShip:V.len(V.sub(pos,ship.position))<=EVA_BOARD_DISTANCE,transitionKind});
 if(!check.ok){showToast(check.reason);return false;}
 safetyLine=null;eva=false;swimming=false;swimDepthScene=.01;swimVerticalSceneS=0;truckOccupied=false;rampTransition=null;rampLift=0;landed=true;nearest=shipBody;groundLocal=[...shipLocal];pos=[...ship.position];forward=V.norm(ship.forward);up=V.norm(ship.up);vel=[0,0,0];camEye=null;
 hatchCooldown=1.0;walkedSinceExit=0;shipIdleElapsed=0;
 shipWalking8e=true;shipWalkAt8e={x:0,z:29.25,heading:0};
 camMode=0;showToast('8E · Inside expedition vessel · WASD walk through ship · X near bridge to pilot · S to exit aft');
 return true;
}
function enterTruck(){
 if(!eva||truckOccupied||!truckBody||truckBody!==nearest||!truckLocal||interiorState||rampTransition)return false;
 const truck=truckWorldState();
 if(!truck||V.len(V.sub(pos,truck.position))>TRUCK_BOARD_DISTANCE)return false;
 if(winch7d){showToast('Cancel the powered winch before driving the truck');return false;}
  truckOccupied=true;eva=true;pos=[...truck.position];evaForward=[...truck.forward];up=[...truck.up];camEye=null;
 roverEntryCooldown=1.2;showToast('EXPEDITION TRUCK · WASD drive · X or ground click to exit · L lights');return true;
}
function exitTruck(){
 if(!truckOccupied||!truckBody||!truckLocal)return false;
 const onCargoDeck=cargo8b.mode==='ramp'&&cargo8b.pose.z<=BAY8B.BAY.rearZ-BAY8B.BAY.vehicleLength/2+.01;
 if(cargo8b.mode==='ramp'&&!onCargoDeck){showToast('TRUCK · Drive fully inside the cargo deck or reverse off the ramp before exiting');return false;}
 if(keys.has('KeyW')||keys.has('KeyS')||keys.has('ArrowUp')||keys.has('ArrowDown')){showToast('TRUCK · Release throttle before exiting');return false;}
 if(onCargoDeck){
  // Exit into the actual ship interior, never the planetary terrain beneath the cargo bay.
  truckOccupied=false;eva=false;shipWalking8e=true;
  shipWalkAt8e={x:6.2,z:Math.max(2,Math.min(12,cargo8b.pose.z)),heading:0};
  camMode=0;camEye=null;vel=[0,0,0];roverEntryCooldown=1.2;
  showToast('VEHICLE BAY · Exited truck onto ship deck · X near truck to re-enter');
  saveFlight();return true;
 }
 truckOccupied=false;eva=true;const prev=truckLocal.slice(),dis=tangentOffsetLocal(truckBody,truckLocal,truckForwardVec,-4,-13);
 evaLocal=dis;const axis=truckBody.spinAxis||[0,1,0],dir=V.norm(V.rot(dis,axis,truckBody.spinAngle||0));
 evaForward=[...truckForwardVec];pos=V.add(truckBody.position,V.mul(dir,truckBody.radius+groundHeight(dis,truckBody)+EVA_HEIGHT));up=dir;camEye=null;
 roverEntryCooldown=2.4;roverExitMove={from:prev,to:dis,progress:0};evaLocal=prev;
 const truck=truckWorldState();pos=[...truck.position];showToast('Stepping away from expedition truck · move freely, X to re-enter');return true;
}
function projectToScreen(point,camera){
 const rel=V.sub(point,camera.eye),view=M.look([0,0,0],V.sub(camera.target,camera.eye),camera.up),proj=M.perspective(renderer.fov,renderer.aspect,.35,2e8),vp=M.mul(proj,view),x=rel[0],y=rel[1],z=rel[2];
 const clipX=vp[0]*x+vp[4]*y+vp[8]*z+vp[12],clipY=vp[1]*x+vp[5]*y+vp[9]*z+vp[13],clipW=vp[3]*x+vp[7]*y+vp[11]*z+vp[15];
 if(clipW<=0)return null;const ndcX=clipX/clipW,ndcY=clipY/clipW;
 return{visible:Math.abs(ndcX)<=1.2&&Math.abs(ndcY)<=1.2,x:(ndcX*.5+.5)*renderer.canvas.clientWidth,y:(1-(ndcY*.5+.5))*renderer.canvas.clientHeight,distance:V.len(rel)};
}
function updateAstronautSprite(camera){/* Removed: real 3D avatar renders directly with other WebGL geometry. */}

function setFlightPhysicsMode(mode){
 engEnabled=mode==='Engineering';if(engState){vehicleStore.update('ship',{...vehicleStore.get('ship').state,fuelKg:engState.craft.fuelKg,temperatureK:engState.craft.temperatureK});}engState=null;engBody=null;
 SF.save({scienceSettings:{schema:1,flightMode:engEnabled?'Engineering':'Assisted',sas:engAttitude}});
 showToast((engEnabled?'ENGINEERING':'ASSISTED')+' FLIGHT · '+(engEnabled?'real gravity and fuel active':'legacy controls restored'));
}
function engineeringInfo(){
 const b=nearest||target;if(!b||b.kind==='star')return null;
 const sys=galaxy.byId.get(b.systemId),parent=b.kind==='moon'?galaxy.byId.get(b.parentId):null;
 const physical=P.bodyProfile(b,parent?P.bodyProfile(parent,P.starProfile(sys.star)):P.starProfile(sys.star));
 const r=engState&&engBody===b.id?engState.rM:P.vec.mul(P.vec.sub(pos,b.position),P.SCENE_METERS_PER_UNIT);
 const v=engState&&engBody===b.id?engState.vMS:P.vec.mul(vel,P.SCENE_METERS_PER_UNIT);
 let elements=null;
 try{if(P.vec.len(r)>physical.radiusM*.9)elements=P.orbitalObservables(r,v,physical.mu);}catch(_){/* Undefined orbit: degenerate state, not a crash. */}
 const craft=engState?.craft||shipConfiguredState(),m=craft.dryMassKg+craft.fuelKg;
 const dv=craft.fuelKg>0?craft.ispS*P.G0*Math.log(m/craft.dryMassKg):0;
 const omega=2*Math.PI/Math.max(1,b.spinPeriod),groundWind=P.vec.cross(P.vec.mul(b.spinAxis||[0,1,0],omega),r);
 return{body:b,physical,elements,craft,vehicle:vehicleStore.get('ship').stats,power:engineeringSystemReport.ship,deltaVMS:dv,inertialVelocityMS:P.vec.len(v),groundVelocityMS:P.vec.len(P.vec.sub(v,groundWind)),rM:r,vMS:v,dragN:engLast.dragN||0,heatingW:engLast.heatingW||0,temperatureK:craft.temperatureK,steps:engSteps};
}
function engineeringTouchdown(ns){
 groundLocal=V.rot(ns.dir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
 pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+ns.height+SHIP_CLEARANCE));
 landed=true;vel=[0,0,0];warp=false;if(engState)vehicleStore.update('ship',{...vehicleStore.get('ship').state,fuelKg:engState.craft.fuelKg,temperatureK:engState.craft.temperatureK});engState=null;engBody=null;up=ns.dir;
 let tangent=V.sub(forward,V.mul(up,V.dot(forward,up)));if(V.len(tangent)<.05)tangent=V.cross([0,1,0],up);forward=V.norm(tangent);
 shipBody=nearest;shipLocal=[...groundLocal];shipForwardVec=[...forward];shipUpVec=[...up];eva=false;evaLocal=null;truckOccupied=false;if(nearest.kind!=='asteroid')placeRoverNearShip();
 SF.recordDiscovery({id:'seamless-land:'+nearest.id,type:'landing',name:'Landed on '+nearest.name,detail:'Engineering physics touchdown',planet:nearest.name,system:nearest.system});
 showToast('ENGINEERING TOUCHDOWN · EVA descent underway');saveFlight();exitShip();
}
function engineeringFlight(dt){
 // Keep fictional warp separate; entering/exiting warp resets local inertial state.
 const body=nearest;if(!body||!body.radius)return;
 const sys=galaxy.byId.get(body.systemId),parent=body.kind==='moon'?galaxy.byId.get(body.parentId):null;
 const physical=P.bodyProfile(body,parent?P.bodyProfile(parent,P.starProfile(sys.star)):P.starProfile(sys.star));
 if(!engState||engBody!==body.id){
  engBody=body.id;
  engState={rM:P.vec.mul(P.vec.sub(pos,body.position),P.SCENE_METERS_PER_UNIT),vMS:P.vec.mul(vel,P.SCENE_METERS_PER_UNIT),craft:shipConfiguredState()};
 }
 const thr=keys.has('KeyW')?1:keys.has('KeyS')?.42:0,back=keys.has('KeyS')&&!keys.has('KeyW');
 const enginePowered=vehicleStore.get('ship').state.health>.05&&(!vehicleStore.get('ship').state.powerEnabled||engineeringSystemReport.ship?.enginePowered!==false);
 if(engAttitude==='Prograde'||engAttitude==='Retrograde'){
  const speed=P.vec.len(engState.vMS);
  if(speed>1){const wanted=V.mul(V.norm(engState.vMS),engAttitude==='Prograde'?1:-1);forward=V.norm(V.mix(forward,wanted,Math.min(1,dt*1.2)));}
 }
 const controlDirection=back?V.mul(forward,-1):forward,rotationRate=2*Math.PI/Math.max(1,body.spinPeriod);
 // Fixed 60 Hz near planets. At >1x in a vacuum, analytically coast through
 // the extra time. In atmosphere we cap physical time rather than tunnel.
 const total=dt*timeScale,atmos=FP.atmosphere(body,(P.vec.len(engState.rM)-physical.radiusM));
 const deepVacuum=atmos.densityKgM3<1e-8&&P.vec.len(engState.rM)>physical.radiusM+1000;
 const activeDt=timeScale>1&&deepVacuum&&!thr?0:Math.min(total,.3);
 let steps=0;
 if(activeDt){const n=Math.min(36,Math.max(1,Math.ceil(activeDt/(1/90)))),step=activeDt/n;
  for(let i=0;i<n;i++){
   const d=FP.integrateFixed(engState,{...physical,kind:body.kind,landable:body.landable,type:body.type,axis:body.spinAxis},step,{throttle:enginePowered?thr:0,engineHeatW:vehicleStore.get('ship').stats.engineHeatW,powerAvailable:enginePowered,forward:controlDirection,rotationRateRadS:rotationRate,groundHeightM:body.landable?Math.max(0,groundHeight(V.rot(V.norm(engState.rM),body.spinAxis||[0,1,0],-(body.spinAngle||0)),body)*P.SCENE_METERS_PER_UNIT):0});
   if(!back&&d.craft.fuelKg<engState.craft.fuelKg)shipThrusting=true;
   engState={rM:d.rM,vMS:d.vMS,craft:d.craft};engLast=d;steps++;
   if(d.impact&&body.landable&&!body.isComet){pos=V.add(body.position,P.vec.mul(d.rM,1/P.SCENE_METERS_PER_UNIT));const ns=surfaceData(body,pos);engineeringTouchdown(ns);return;}
  }
 }
 if(total>activeDt&&deepVacuum&&!thr){try{const d=FP.coast(engState.rM,engState.vMS,physical.mu,total-activeDt);engState.rM=d.rM;engState.vMS=d.vMS;}catch(e){/* If coast is ill-conditioned, bounded integration is safer than corrupting the ship. */}}
 engSteps=steps;
 if(engState)vehicleStore.update('ship',{...vehicleStore.get('ship').state,fuelKg:engState.craft.fuelKg,temperatureK:engState.craft.temperatureK});
 const next=P.vec.add(body.position,P.vec.mul(engState.rM,1/P.SCENE_METERS_PER_UNIT));
 if(!next.every(Number.isFinite))throw Error('Engineering position lost precision');
 const sunHit=checkStarCollision(pos,next);if(sunHit){engState=null;engBody=null;pos=V.add(sunHit.sys.position,V.mul(V.norm(V.sub(pos,sunHit.sys.position)),sunHit.sys.star.radius*1.008));vel=[0,0,0];return;}
 pos=next;vel=P.vec.mul(engState.vMS,1/P.SCENE_METERS_PER_UNIT);
 const ns=surfaceData(body,pos);altitude=ns.distance-body.radius-ns.height;vertical=V.dot(vel,ns.dir);
 if(body.type==='Gas Giant'&&altitude<120){
  // Same recovery envelope in both modes. Synchronize SI state on correction.
  altitude=120;pos=V.add(body.position,V.mul(ns.dir,body.radius+altitude));
  vertical=V.dot(vel,ns.dir);
  vel=V.add(vel,V.mul(ns.dir,Math.max(0,.04-vertical)));vertical=Math.max(.04,vertical);
  engState.rM=V.mul(V.sub(pos,body.position),P.SCENE_METERS_PER_UNIT);
  engState.vMS=V.mul(vel,P.SCENE_METERS_PER_UNIT);return;
 }
 if(body.isComet&&altitude<=SHIP_CLEARANCE&&V.len(engState.vMS)>StarfallComets.safeSpeed(body)){
  engState.vMS=V.mul(ns.dir,2);vel=V.mul(ns.dir,2/P.SCENE_METERS_PER_UNIT);
  engState.rM=V.mul(ns.dir,(body.radius+ns.height+SHIP_CLEARANCE+.01)*P.SCENE_METERS_PER_UNIT);
  pos=V.add(body.position,V.mul(engState.rM,1/P.SCENE_METERS_PER_UNIT));showToast('Comet approach too fast · arrest descent');return;
 }
 if(body.landable&&altitude<=SHIP_CLEARANCE){engineeringTouchdown(ns);return;}
 // No fake atmosphere forces on vacuum moons; existing surface model handles collisions.
}
function formatDistance(n){if(n>=1e9)return(n/1e9).toFixed(2)+' Gu';if(n>=1e6)return(n/1e6).toFixed(2)+' Mu';if(n>=1000)return(n/1000).toFixed(1)+' ku';return Math.round(n)+' u';}
function showToast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}
// The hardware and sealed cells are dedicated 8A ship containers. The flight
// snapshot holds the winch position and time-stamped measurement receipts.
const Sampler=StarfallSampler;
let winch=Sampler.initial(GALAXY_SEED),winchError='',lastWinchPaint=-1;
if(saved?.sampler&&saved.seed===GALAXY_SEED){
 try{winch=Sampler.validate(saved.sampler,GALAXY_SEED);Sampler.reconcile(winch,materials8a);}
 catch(e){winchError=e.message;console.warn(winchError);}
}
let drops=[],dropFault='';
if(saved?.drops&&saved.seed===GALAXY_SEED){
 try{drops=StarfallDropProbe.validate(saved.drops,materials8a,GALAXY_SEED);}
 catch(e){dropFault=e.message;}
}
function probeContext(){
 const ship=vehicleStore.get('ship'),radio=StarfallShipT13.radio({ship,report:engineeringSystemReport.ship});
 const giant=nearest?.type==='Gas Giant'&&!nearest.landable&&!warp&&!landed&&!eva;
 const speed=V.len(vel)*P.SCENE_METERS_PER_UNIT,height=altitude*P.SCENE_METERS_PER_UNIT;
 const link=radio.ready&&radio.rangeScene>=.1&&radio.bandwidthBps>=256&&
  !!ship.definition.slots.instruments&&ship.state.loads.instruments!==false&&
  (!ship.state.powerEnabled||engineeringSystemReport.ship?.draws?.instruments>=ship.stats.instrumentsW);
 const latitude=giant?Math.asin(V.clamp(V.dot(V.norm(V.sub(pos,nearest.position)),V.norm(nearest.spinAxis||[0,1,0])),-1,1)):0;
 return {seed:GALAXY_SEED,bodyId:giant?nearest.id:null,giant,speed,height,link,energyJ:ship.state.energyJ,
  time:simTime,body:nearest,rangeM:radio.rangeScene*P.SCENE_METERS_PER_UNIT,
  r:giant?V.mul(V.sub(pos,nearest.position),P.SCENE_METERS_PER_UNIT):null,
  v:V.mul(vel,P.SCENE_METERS_PER_UNIT),
  read:depth=>Sampler.environment(nearest,GALAXY_SEED,latitude,simTime,Math.max(0,height-depth),speed)};
}
function commitProbe(next,stock,energyJ){
 const ledger=stock?StarfallMaterials8A.create(stock):materials8a;
 Sampler.reconcile(next,ledger);
 const craft=StarfallVehicles.createStore(vehicleStore.serialize());
 if(energyJ!==undefined)craft.update('ship',{...craft.get('ship').state,energyJ});
 const previous=winch;
 winch=next;
 try{
  if(!SF.storageStatus().durable||!saveFlight({materials8a:ledger.snapshot(),engineeringVehicles:craft.serialize()}))
   throw Error('Storage unavailable. Free space before retrying.');
 }catch(e){winch=previous;throw e;}
 materials8a=ledger;
 if(energyJ!==undefined)vehicleStore.replaceAll(craft.serialize());
 if(engState)engState.craft.dryMassKg=shipConfiguredState().dryMassKg;
}
$('drop-launch').onclick=()=>{
 const prior=drops;
 try{
  if(dropFault)throw Error(dropFault);
  const q=StarfallDropProbe.launch(drops,materials8a.snapshot(),probeContext());
  drops=q.history;commitProbe(winch,q.stock,q.energyJ);
  $('drop-message').textContent='Probe released';
 }catch(e){drops=prior;$('drop-message').textContent=e.message;}
 paintProbe();
};
function probeTick(dt){
 const probe=drops.at(-1);
 if(probe?.phase==='DESCENT'&&!dropFault){
  const count=probe.received;
  StarfallDropProbe.tick(probe,dt,probeContext());
  if(!count&&probe.received){
   SF.recordDiscovery({id:'probe:'+probe.id+':'+probe.bodyId,name:'Atmospheric descent · '+probe.bodyId,
    type:'survey',detail:'First telemetry · '+probe.latest.pressurePa.toFixed(2)+' Pa at '+probe.latest.heightM.toFixed(0)+' m'});
  }
  if((!count&&probe.received)||probe.phase!=='DESCENT'){
   if(!saveFlight())showToast('Probe telemetry held in memory · storage unavailable');
   if(probe.phase!=='DESCENT')showToast(probe.id+' · '+probe.phase+' · '+probe.received+' packets received');
  }
 }
 if(winch.active&&!winchError){
  try{
   const next=Sampler.advance(winch,dt,probeContext());
   if(next.active)winch=next;
   else{
    const stock=next.records.length>winch.records.length?Sampler.seal(materials8a.snapshot(),next.records.at(-1)):null;
    commitProbe(next,stock);showToast(next.notice);
   }
  }catch(e){winchError=e.message;showToast(winchError);}
 }
 if($('sonde-panel').open&&performance.now()-lastWinchPaint>180)paintProbe();
}
function paintProbe(){
 lastWinchPaint=performance.now();
 const c=probeContext(),a=winch.active,near=c.giant&&c.height<400000;
 const air=near?c.read(a?.depthM||0):null;
 const lines=[c.giant?nearest.name+' · '+(c.height/1000).toFixed(1)+' km above clouds · '+c.speed.toFixed(0)+' m/s':'Approach a gas giant to deploy.',
  (c.link?'Radio linked':'Check radio and instruments')+' · '+(c.energyJ/1e6).toFixed(2)+' MJ aboard'];
 if(air)lines.push(air.pressurePa.toFixed(1)+' Pa · '+air.temperatureK.toFixed(0)+' K · '+air.windMS.toFixed(0)+' m/s zonal wind',
  'Dynamic pressure '+air.dynamicPa.toFixed(1)+' Pa · Heating '+air.heatFlux.toFixed(1)+' W/m²');
 if(a)lines.push((a.elapsed<4?'Lowering':a.elapsed<8?'Sampling':'Retrieving')+' · '+Math.round(a.depthM||0)+' m · '+Math.round(a.health*100)+'% health · '+Math.ceil(a.energyJ/1000)+' kJ');
 else lines.push(winch.notice||'Winch stowed');
 $('drop-launch').disabled=!!dropFault||drops.at(-1)?.phase==='DESCENT'||drops.length>=12;
 $('drop-log').textContent=dropFault||drops.slice().reverse().map(d=>{
  const r=d.latest,head=d.id+' · '+d.bodyId+' · '+d.phase+' · '+d.received+' packets';
  const live=d.phase==='DESCENT'?' · '+(d.linked?'linked':'out of contact')+' · '+Math.round(d.energyJ/1000)+' kJ':'';
  return head+live+(r?'\nLast signal · '+(r.heightM/1000).toFixed(1)+' km · '+r.pressurePa.toFixed(1)+' Pa · '+r.temperatureK.toFixed(0)+' K · '+r.windMS.toFixed(0)+' m/s wind':'');
 }).join('\n\n')||'No descent records';
 $('sonde-depth').value=a?.depthM||0;
 $('sonde-live').textContent=lines.join('\n');
 $('sonde-deploy').disabled=!!a||!!winchError;
 $('sonde-message').textContent=winchError||winch.message||'';
 $('sonde-log').textContent=winch.records.slice().reverse().map(r=>{
  const d=r.reading;
  return r.id+' · '+r.bodyId+' · '+(r.massKg*1e6).toFixed(3)+' mg sealed at '+d.timeS.toFixed(1)+' s\n'+
   d.pressurePa.toFixed(1)+' Pa · '+d.temperatureK.toFixed(0)+' K · '+Object.entries(d.gas).map(([gas,x])=>gas+' '+(100*x).toFixed(2)+'%').join(' / ');
 }).join('\n\n')||'No samples yet';
}
$('sonde-open').onclick=()=>{controls.clear();paintProbe();$('sonde-panel').showModal();};
$('sonde-close').onclick=()=>$('sonde-panel').close();
$('sonde-deploy').onclick=()=>{
 try{
  const q=Sampler.deploy(winch,materials8a.snapshot(),probeContext());
  q.state.message='';commitProbe(q.state,q.stock,q.energyJ);
 }catch(e){winch.message=e.message;}
 paintProbe();
};

function surveyKey(b){return b.system+':'+b.name+':'+b.seed;}
function survey(b){return SF.load().surveys?.[surveyKey(b)]||{scans:{},selected:null};}
function saveSurvey(b,s){const data=SF.load();data.surveys=data.surveys||{};data.surveys[surveyKey(b)]=s;SF.save(data);}
function latitudeVector(lat,lon){lat*=Math.PI/180;lon*=Math.PI/180;return[Math.sin(lon)*Math.cos(lat),Math.sin(lat),Math.cos(lon)*Math.cos(lat)];}
const giantScans=['Gas spectrum','Pressure profile','Storm tracking'];
function scanNames(body){return body.type==='Gas Giant'?giantScans:scans;}
function giantReport(list,b,s){
 const line=text=>{
  const el=document.createElement('p');el.className='panel-note giant-reading';
  el.textContent=text;list.appendChild(el);
 };
 line('No solid surface. Survey from orbit or visit a moon. Results are model estimates.');
 for(let i=0;i<3;i++){
  if(!s.scans?.[i])continue;
  const saved=s.soundings?.[i];
  // Old saves only stored completion flags. Show a labeled model preview.
  const recorded=saved?.bodyId===b.id&&saved.seed===GALAXY_SEED&&Number.isFinite(saved.timeS)&&Number.isFinite(saved.latitude)&&Math.abs(saved.latitude)<=Math.PI/2;
  const data=StarfallGiantLayers.sounding(b,GALAXY_SEED,recorded?saved.latitude:0,recorded?saved.timeS:0);
  const {gas,layers,storm}=data;
  const label=recorded?'T+'+Math.round(data.timeS)+' s':'Legacy scan · model preview';
  if(i===0)line(label+' · '+Object.entries(gas).map(([name,x])=>name+' '+(100*x).toFixed(2)+'%').join(' / '));
  if(i===1){
   line(label+' · Height above cloud deck');
   for(const a of layers)line(a.heightM/1000+' km · '+(a.pressurePa/1000).toFixed(2)+' kPa · '+a.temperatureK.toFixed(0)+' K · '+a.densityKgM3.toPrecision(3)+' kg/m³');
  }
  if(i===2)line(label+' · '+(data.latitude*180/Math.PI).toFixed(1)+'° latitude · '+Math.abs(layers[2].windMS).toFixed(0)+' m/s '+(layers[2].windMS<0?'west':'east')+' · '+(storm>.75?'Severe storms':storm>.35?'Unsettled':'Calm'));
 }
}
function updateSurveyUI(){const b=nearest||target,s=survey(b),done=scans.filter((_,i)=>s.scans?.[i]).length;$('scan-count').textContent=done+' / 3';
 document.querySelectorAll('.scan').forEach((el,i)=>{el.querySelector('.scan-label').textContent=scanNames(b)[i];const d=!!s.scans?.[i];el.classList.toggle('done',d);el.disabled=d||!!scan;el.querySelector('.scan-state').textContent=d?'COMPLETE':scan?.index===i?'SCANNING':'SCAN →';});
 const list=$('site-list');list.replaceChildren();$('site-count').textContent=done===3?'03 AVAILABLE':'UNSURVEYED';
 const giant=b.type==='Gas Giant';
 $('scan-count').parentElement.firstChild.textContent=giant?'ATMOSPHERIC SCANS ':'SURFACE SCANS ';
 $('site-count').parentElement.firstChild.textContent=giant?'ATMOSPHERE ':'LANDING SITES ';
 if(!b.landable){
  $('site-count').textContent='NO SURFACE';
  if(giant)giantReport(list,b,s);
  else list.textContent='Debris field · no safe landing terrain.';
  return;
 }
 if(done!==3){const msg=document.createElement('p');msg.className='panel-note';msg.textContent=b.landable?'Any surface can be landed on without a button. Scan to identify recommended sites.':'Gas giants have no solid landing terrain; their moons may be explored.';list.append(msg);return;}
 for(const entry of b.sites){const [name,score,lat,lon]=entry,btn=document.createElement('button');btn.type='button';btn.className='site'+(siteWaypoint?.name===name?' active':'');btn.innerHTML='<span class="site-name"></span><span class="site-score"></span><span class="site-coords"></span>';
 btn.querySelector('.site-name').textContent=name;btn.querySelector('.site-score').textContent=score+'% SAFE';btn.querySelector('.site-coords').textContent=lat.toFixed(1)+'° / '+lon.toFixed(1)+'°';btn.onclick=()=>{siteWaypoint={planet:b,name,dir:latitudeVector(lat,lon)};target=b;updateSurveyUI();showToast('Waypoint plotted: '+name+' — fly there manually.');};list.append(btn);}
}
function startScan(index){if(scan||!nearest||warp)return;const s=survey(nearest);if(s.scans?.[index])return;if(altitude<Math.min(240,nearest.radius*.5)){showToast('Start the survey from a higher altitude.');return;}scan={index,planet:nearest,progress:0};$('scan-note').textContent='Scanning '+scanNames(nearest)[index].toLowerCase()+'…';updateSurveyUI();}
function finishScan(){const {index,planet}=scan,s=survey(planet);s.scans=s.scans||{};s.scans[index]=true;
 if(planet.type==='Gas Giant'){
  const radial=V.norm(V.sub(pos,planet.position));
  const latitude=Math.asin(V.clamp(V.dot(radial,V.norm(planet.spinAxis||[0,1,0])),-1,1));
  s.soundings={...s.soundings,[index]:{latitude,timeS:simTime,bodyId:planet.id,seed:GALAXY_SEED}};
 }
 const name=scanNames(planet)[index];
 saveSurvey(planet,s);scan=null;$('scan-fill').style.width='0%';const reward=SF.awardOnce('flight:scan:'+surveyKey(planet)+':'+index,25);$('credits').textContent=SF.getCredits().toLocaleString()+' CR';$('scan-note').textContent=name+' acquired.'+(reward?' +25 CR.':'');showToast(name+' survey complete');updateSurveyUI();if(scans.every((_,i)=>s.scans[i]))SF.recordDiscovery({id:'survey:'+surveyKey(planet),type:'survey',name:planet.name,detail:'Complete orbital survey',planet:planet.name,system:planet.system});}
function updateBodyUI(){const b=nearest||target;
 $('scan-note').textContent=b.landable?'Survey from orbit. Landing requires no scan or confirmation.':'Remote survey only. No landing possible.';$('planet-name').textContent=b.name;$('planet-description').textContent=b.type+' '+b.kind+' / '+b.system+' / '+b.gravity.toFixed(2)+' g';$('system-name').textContent=b.system;$('planet-type').textContent=b.isComet?'Comet · ice nucleus':b.type+(b.kind==='moon'?' moon':'');$('planet-gravity').textContent=b.gravity.toFixed(2)+' g';$('planet-atmosphere').textContent=b.atmosphere;$('day-length').textContent=Math.round(b.spinPeriod)+' s';$('credits').textContent=SF.getCredits().toLocaleString()+' CR';updateSurveyUI();}
let expandedSystemId=null;function drawChart(){const area=$('destinations'),term=($('chart-search')?.value||'').toLowerCase().trim();area.replaceChildren();let shown=0,matched=0;
 const ranked=[...galaxy.systems].sort((a,b)=>V.len(V.sub(a.position,pos))-V.len(V.sub(b.position,pos)));
 for(const sys of ranked){if(term&&!sys.name.toLowerCase().includes(term)&&!sys.star.type.toLowerCase().includes(term)&&!(sys.phenomenon||'').includes(term)&&!sys.comets.some(c=>c.name.toLowerCase().includes(term))&&!sys.planets.some(p=>p.id.toLowerCase().includes(term)||p.name.toLowerCase().includes(term)||p.type.toLowerCase().includes(term)))continue;
  matched++;if(shown>=55)continue;const group=document.createElement('div');group.className='star-system';const header=document.createElement('button');header.className='destination system-head';header.type='button';const dist=V.len(V.sub(pos,sys.position));header.innerHTML='<div class="dest-top"><b></b><span class="distance"></span></div><small></small>';
  header.querySelector('b').textContent='✦ '+sys.name;header.querySelector('.distance').textContent=formatDistance(dist);header.querySelector('small').textContent=sys.star.type+' · '+sys.star.rarity.toUpperCase()+' · '+(sys.dormant?'UNSURVEYED':sys.planets.length+' PLANETS · '+sys.belts.length+' BELTS')+(sys.phenomenon?' · '+sys.phenomenon.toUpperCase():'');group.append(header);
  const sunBtn=document.createElement('button');sunBtn.type='button';sunBtn.className='sun-destination';sunBtn.textContent='◉ PLOT COURSE TO STAR · APPROACH CORONA';sunBtn.onclick=()=>{target=sys.star;galaxy.pinnedSystemId=sys.id;siteWaypoint=null;closeChart();showToast('Stellar approach plotted. The corona is accessible, but dangerous.');};group.append(sunBtn);
  const children=document.createElement('div');children.className='system-children';children.hidden=!(expandedSystemId===sys.id||(!sys.dormant&&target.systemId===sys.id));
  header.onclick=()=>{const open=children.hidden;expandedSystemId=open?sys.id:null;if(open&&sys.dormant)galaxy.activate(sys);drawChart();};
  for(const body of sys.planets){const b=document.createElement('button');b.className='destination body-dest'+(target===body?' active':'');b.type='button';b.innerHTML='<div class="dest-top"><b></b><span class="distance"></span></div><small></small>';
   b.querySelector('b').textContent=body.name;b.querySelector('.distance').textContent=formatDistance(V.len(V.sub(pos,body.position)));
   b.querySelector('small').textContent=body.type.toUpperCase()+' · DAY '+Math.round(body.spinPeriod)+' s · '+Math.round(body.radius*2).toLocaleString()+' DIAMETER · '+body.moons.length+' MOONS'+(body.ring?' · RINGS':'');
   b.onclick=()=>{target=body;galaxy.pinnedSystemId=body.systemId;siteWaypoint=null;closeChart();showToast('Course plotted to '+body.name+' · G aligns · SHIFT+W enables warp.');};children.append(b);
   for(const moon of body.moons){const m=document.createElement('button');m.className='destination moon-dest'+(target===moon?' active':'');m.type='button';m.innerHTML='<div class="dest-top"><b></b><span class="distance"></span></div><small></small>';
    m.querySelector('b').textContent='◦ '+moon.name;m.querySelector('.distance').textContent=formatDistance(V.len(V.sub(pos,moon.position)));m.querySelector('small').textContent=moon.type.toUpperCase()+' MOON · DAY '+Math.round(moon.spinPeriod)+' s · '+Math.round(moon.radius*2)+' DIAMETER';m.onclick=()=>{target=moon;galaxy.pinnedSystemId=moon.systemId;siteWaypoint=null;closeChart();showToast('Moon waypoint: '+moon.name+'. G to align.');};children.append(m);}
  }
  for(const c of sys.comets){
   const btn=document.createElement('button');btn.type='button';btn.className='destination body-dest';
   btn.textContent=c.name+' · COMET · '+formatDistance(V.len(V.sub(pos,c.position)))+' · EVA ICE';
   btn.onclick=()=>{target=c;galaxy.pinnedSystemId=sys.id;siteWaypoint=null;closeChart();showToast('Comet tracked · G to align · Shift+W to approach · C to descend');};
   children.append(btn);
  }
  group.append(children);area.append(group);shown++;
 }
 $('systems-shown').textContent=(term?matched+' MATCHES · ':'')+shown+' SHOWN / '+galaxy.systems.length+' REAL SYSTEMS';
}
function truckDestination8B(){
 return StarfallTruckNavigation8B.locate(physical8a.get(START_TRUCK),galaxy,GALAXY_SEED,saved?.seed);
}
function plotTruckDestination8B(){
 const destination=truckDestination8B();
 if(destination.status!=='SURFACE'){
  showToast('TRUCK NAV · '+destination.message);
  return destination;
 }
 // Activate dormant star systems through existing navigation, never teleport.
 const {world,system}=destination;
 if(system.dormant)galaxy.activate(system);
 galaxy.pinnedSystemId=system.id;
 expandedSystemId=system.id;
 target=world;
 siteWaypoint=null;
 const search=$('chart-search');if(search)search.value=system.name;
 drawChart();closeChart();
 showToast('TRUCK ROUTE · '+world.name+' in '+system.name+' plotted. Align with G, fly normally. The original vehicle stays on its saved planet.');
 return destination;
}
const truckLocateControl8B=document.createElement('button');
truckLocateControl8B.type='button';
truckLocateControl8B.id='truck-plot-course8b';
truckLocateControl8B.className='destination';
truckLocateControl8B.textContent='⌖ LOCATE MY ORIGINAL TRUCK';
truckLocateControl8B.title='Find the actual saved truck in the active seeded galaxy and plot course (no teleportation)';
truckLocateControl8B.onclick=plotTruckDestination8B;
$('chart-search')?.parentElement?.appendChild(truckLocateControl8B);
function openChart(){drawChart();$('chart').hidden=false;controls.clear();$('chart-search')?.focus();}
function closeChart(){if($('chart').contains(document.activeElement))document.activeElement.blur();$('chart').hidden=true;}
$('new-galaxy').onclick=()=>{
 const confirmed=window.confirm('START A NEW EXPEDITION? Your existing save will be backed up before the new galaxy begins. The one original truck starts secured in the ship vehicle bay. Cancel to keep playing your current expedition.');
 if(!confirmed)return;
 const seed=((Date.now()^Math.floor(Math.random()*2**32))>>>0);
 try{
  SF.startNewExpedition(seed);
  const url=new URL(location.href);url.searchParams.set('seed',String(seed));location.href=url.href;
 }catch(error){
  showToast('NEW EXPEDITION NOT STARTED · '+String(error?.message||error));
  console.warn('New expedition cancelled without intentional deletion:',error);
 }
};
$('chart-open').onclick=openChart;$('chart-close').onclick=closeChart;$('chart-search').oninput=drawChart;$('chart').addEventListener('click',e=>{if(e.target===$('chart'))closeChart();});
$('panel-toggle').onclick=()=>{const c=$('panel').classList.toggle('collapsed');$('panel-toggle').textContent=c?'+':'−';$('panel-toggle').setAttribute('aria-expanded',String(!c));};
document.querySelectorAll('.scan').forEach(b=>b.onclick=()=>startScan(Number(b.dataset.scan)));
function rotate(yaw,pitch,roll){const right=V.norm(V.cross(forward,up));if(yaw)forward=V.rot(forward,up,yaw);if(pitch){forward=V.rot(forward,right,pitch);up=V.rot(up,right,pitch);}if(roll)up=V.rot(up,forward,roll);forward=V.norm(forward);up=V.norm(V.sub(up,V.mul(forward,V.dot(forward,up))));}
function pointTowardWaypoint(){const b=siteWaypoint?.planet||target,way=siteWaypoint?V.add(b.position,V.mul(V.rot(siteWaypoint.dir,b.spinAxis||[0,1,0],b.spinAngle||0),b.radius+180)):b.position,delta=V.sub(way,pos);if(V.len(delta)<30)return;
 let d=V.norm(delta);if(landed){const radial=V.norm(V.sub(pos,nearest.position));d=V.norm(V.sub(d,V.mul(radial,V.dot(d,radial))));if(V.len(d)<.1)return;up=radial;}else{let right=V.norm(V.cross(forward,up));if(V.len(V.cross(right,d))<.01)right=[1,0,0];up=V.norm(V.cross(right,d));}forward=d;showToast('Heading aligned · thrust with W.');}
const busy=()=>['chart','workbench','field-lab','outpost','observatory','integration-modal','controls-modal','ruin-panel','discovery-panel','survey-panel','interior-panel','ecology-panel','events-panel','sandbox-panel','archive-t17','physical8a-dialog'].some(id=>{const e=$(id);return e&&!e.hidden;});
function isTyping(target){return !!(target?.closest?.('input,textarea,select,[contenteditable=true]'));}
addEventListener('keydown',ev=>{
 const code=controls.resolve(ev.code)||ev.code;
 if(document.querySelector('dialog[open]')||busy()||!$('launch-dialog').hidden||window.StarfallAssetUI7A1?.blocking||isTyping(ev.target)){controls.clear();if(code==='Escape'&&!$('chart').hidden)closeChart();return;}
 if(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Space','KeyC','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight'].includes(code))ev.preventDefault();
 if(ev.code==='Escape'&&interiorState){leaveInterior();return;}
 const mapped=controls.press(ev.code);if(!mapped)return;
 if(ev.repeat)return;
 if(code==='KeyX'&&manufacturedOccupied8G){exitManufactured8G();return;}
 if(code==='KeyX'&&truckOccupied){exitTruck();return;}
 if(code==='KeyX'&&shipWalking8e){interactShip8E();return;}
 if(code==='KeyB'&&eva){if(cargoInteract8B())return;}
 if(code==='KeyI'&&eva&&landed&&!truckOccupied&&!rampTransition){
  const ship=shipWorldState();
  const rel=V.sub(pos,ship.position),right=V.norm(V.cross(ship.forward,ship.up));
  const ahead=V.dot(rel,ship.forward),side=V.dot(rel,right);
  // The shared hatch guard already reports the precise denial (range, cooldown,
  // water or conflicting transition). Do not replace it with a generic toast.
  const nearWaterline=swimming&&V.len(rel)<24&&Math.abs(side)<15;
  // Waterline boarding uses a real animated approach to the central crew hatch.
  // It is allowed only beside the landed ship, never from open ocean.
  tryCrewHatchEntry8ER((ahead>-29&&ahead< -17&&Math.abs(side)<4.8)||nearWaterline);

  return;
 }
 if(code==='KeyI'&&!eva&&!truckOccupied&&landed){
  if(shipWalking8e){if(StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z)!=='bridge'){showToast('8E · Return physically to the command bridge to pilot');return;}
   shipWalking8e=false;camMode=1;showToast('PILOT STATION · flight controls restored');}
  else{shipWalking8e=true;shipWalkAt8e={x:0,z:-40,heading:0};camMode=0;showToast('SHIP INTERIOR · walk to modules; X at stations');}
  camEye=null;saveFlight();return;
 }
 if(code==='KeyX'&&eva){if(interiorState){window.StarfallInteriorsUI?.interact();return;}const ctx=outpostContext(),A=window.StarfallArchaeology,R=window.StarfallRuinsUI;
   const entrance=ctx.body&&ctx.local&&A&&R?.visibleSites?.find(site=>site.bodyId===ctx.bodyId&&A.arc(site.local,ctx.local,ctx.body.radius)<30&&R.records.some(r=>r.id===site.id&&r.level>=2));
   if(entrance){window.StarfallInteriorsUI?.interact();return;}
   const GEO=window.StarfallGeologyLW02,cave=!interiorState&&GEO&&ctx.body?.landable&&ctx.local?
    GEO.sites(ctx.body,GALAXY_SEED).find(site=>GEO.arc(site.local,ctx.local,ctx.body.radius)<7):null;
   if(cave){enterCave(cave);window.StarfallInteriorsUI?.refresh();return;}
   if(enterManufactured8G()||enterTruck())return;window.StarfallInteriorsUI?.interact();return;}
 if(['Digit1','Digit2','Digit3'].includes(code))startScan(Number(code.slice(-1))-1);
 if(code==='KeyV'&&(!eva||truckOccupied)){camMode=(camMode+1)%2;camEye=null;showToast(camMode?(truckOccupied?'Truck cab camera':'Ship cockpit camera'):'Chase camera');}
 if(code==='KeyF'){orbitYaw=0;orbitPitch=0;showToast(truckOccupied?'Camera centred behind truck.':eva?'Camera centred behind astronaut.':'Camera centred behind spacecraft.');}
 if(code==='KeyG'&&!eva)pointTowardWaypoint();if(code==='KeyM')openChart();
 if(code==='KeyT')cycleSimulationSpeed();
 if(code==='KeyH'){renderer.terrainDebugEnabled=!renderer.terrainDebugEnabled;showToast('Terrain diagnostics '+(renderer.terrainDebugEnabled?'ON':'OFF'));}
 if(code==='KeyL'){headlights=!headlights;if(truckOccupied)truckLights=headlights;showToast((truckOccupied?'Truck floodlights ':eva?'Suit / ship lights ':'Landing floodlights ')+(headlights?'ON':'OFF'));}
 if(code==='KeyR'&&ev.shiftKey&&!eva){pos=V.add(target.position,[0,320,-(target.radius+3550)]);forward=V.norm(V.sub(target.position,pos));up=[0,1,0];vel=[0,0,0];landed=false;groundLocal=null;warp=false;camEye=null;showToast('Reset to target orbital approach.');}
});
addEventListener('keyup',ev=>controls.release(ev.code));addEventListener('blur',()=>controls.clear());
let dragging=false,dragButton=0,lastX=0,lastY=0,dragTravel=0,lastPickingCamera=null,lastAssetHighlightAt=0;const canvas=$('universe');
canvas.addEventListener('contextmenu',ev=>ev.preventDefault());

// 7A.1: project the same world transforms used by the renderer into bounded
// screen-space asset pick targets. No physics state or mesh ownership is changed.
function assetPickCandidates(){
 const result=[],reg=window.StarfallEngineering7AUI?.registry;
 const add=(id,position,radius=5,maxRange=500)=>{if(id&&reg?.assets.has(id)&&Array.isArray(position)&&position.every(Number.isFinite))result.push({id,position,radius,maxRange});};
 const ship=shipWorldState(),rover=roverWorldState(),truck=truckWorldState();
 if(landed){add('starfall-ship',ship?.position,18);add('starfall-rover',rover?.position,6);add('starfall-truck',truck?.position,8);}
 if(landed&&nearest){
  const axis=nearest.spinAxis||[0,1,0],spin=nearest.spinAngle||0;
  for(const item of (window.StarfallOutpostUI?.store?.items||[])){
   if(item.bodyId!==nearest.id)continue;
   const radial=V.norm(V.rot(item.local,axis,spin)),h=groundHeight(item.local,nearest),world=V.add(nearest.position,V.mul(radial,nearest.radius+h+.6));
   add(item.id,world,window.StarfallOutposts?.SPECS?.[item.kind]?.radius||4,450);
  }
  for(const r of (window.StarfallLaunchUI?.store?.rovers||[])){
   if(r.bodyId!==nearest.id||!r.local)continue;
   const radial=V.norm(V.rot(r.local,axis,spin)),world=V.add(nearest.position,V.mul(radial,nearest.radius+groundHeight(r.local,nearest)+1.8));add(r.id,world,6);
  }
 }
 const lu=window.StarfallLaunchUI,SU=window.StarfallEngineering7A;
 if(lu){
  for(const sat of lu.store.satellites.slice(-48)){
   const body=galaxy.byId.get(sat.bodyId);if(!body)continue;
   try{const location=SU.satellitePosition(sat,body,simTime,StarfallPhysics.SCENE_METERS_PER_UNIT);add(sat.id,location.position,55,350000);}catch(_){}
  }
  const active=lu.store.launches.filter(x=>x.phase==='ascent').slice(-3),scene=lu.sceneRockets();
  for(let i=0;i<Math.min(active.length,scene.length);i++)add(active[i].id,scene[i].position,25,120000);
 }
 return result;
}
function pickActualStar(clientX,clientY){
 const rect=canvas.getBoundingClientRect(),cam=lastPickingCamera;
 if(!cam||!renderer.skyPicks||eva||landed)return false;
 const x=(clientX-rect.left)/rect.width,y=(clientY-rect.top)/rect.height,tan=Math.tan(renderer.fov/2),aspect=renderer.aspect;
 let best=null,bestDist=14*14;
 for(const item of renderer.skyPicks){const z=V.dot(item.dir,cam.forward);if(z<=.01)continue;
  const sx=.5+.5*V.dot(item.dir,cam.right)/(z*tan*aspect),sy=.5-.5*V.dot(item.dir,cam.up)/(z*tan);
  const dx=(sx-x)*rect.width,dy=(sy-y)*rect.height,d=dx*dx+dy*dy;
  if(d<bestDist){best=item.system;bestDist=d;}}
 if(!best)return false;
 target=best.star;galaxy.pinnedSystemId=best.id;siteWaypoint=null;showToast('STAR ACQUIRED · '+best.name+' · G align · SHIFT+W warp');return true;
}
function pickNearbyAsteroid(clientX,clientY){
 const rect=canvas.getBoundingClientRect(),cam=lastPickingCamera,D=window.StarfallDebrisLW05;
 if(!cam||!D||eva||landed||!rect.width||!rect.height)return false;
 const x=(clientX-rect.left)/rect.width,y=(clientY-rect.top)/rect.height,tan=Math.tan(renderer.fov/2),aspect=renderer.aspect;
 let best=null,bestScore=Infinity;
 const list=renderer.nearbyDebris?.length?renderer.nearbyDebris:asteroidActors;
 for(const rock of list){if(!rock.landable)continue;
  const rel=V.sub(rock.position,cam.eye),depth=V.dot(rel,cam.forward);if(depth<=Math.max(1,rock.radius*.3))continue;
  const sx=.5+.5*V.dot(rel,cam.right)/(depth*tan*aspect),sy=.5-.5*V.dot(rel,cam.up)/(depth*tan);
  const dx=(sx-x)*rect.width,dy=(sy-y)*rect.height,d=dx*dx+dy*dy;
  const radiusPx=Math.min(48,Math.max(10,rock.radius/depth*rect.height/(2*tan)+7));
  if(d<radiusPx*radiusPx&&d<bestScore){best=rock;bestScore=d;}
 }
 if(!best)return false;
 const body=D.bodyFromRock(best);if(!body)return false;
 target=body;galaxy.pinnedSystemId=body.systemId;siteWaypoint=null;
 showToast('ASTEROID ACQUIRED · '+body.name+' · G ALIGN · APPROACH AND TOUCH DOWN');return true;
}
canvas.addEventListener('pointerdown',ev=>{if(document.querySelector('dialog[open]')||busy()||!$('launch-dialog').hidden||window.StarfallAssetUI7A1?.blocking)return;dragging=true;dragButton=ev.button;lastX=ev.clientX;lastY=ev.clientY;dragTravel=0;canvas.setPointerCapture(ev.pointerId);});
canvas.addEventListener('pointermove',ev=>{if(!dragging||busy()||!$('launch-dialog').hidden||window.StarfallAssetUI7A1?.blocking)return;const rawDx=V.clamp(ev.clientX-lastX,-100,100),rawDy=V.clamp(ev.clientY-lastY,-100,100),{dx,dy}=controls.signedDrag(rawDx,rawDy);dragTravel+=Math.abs(dx)+Math.abs(dy);lastX=ev.clientX;lastY=ev.clientY;
 // EVA uses an independent full-range view pitch. Dragging upward looks at the sky;
 // the rover/ship camera keeps its original behavior and control sensitivity.
 if(dragButton===2){orbitYaw=V.clamp(orbitYaw-dx*.003,-Math.PI,Math.PI);orbitPitch=V.clamp(orbitPitch-dy*(eva?.0042:.003),eva?-1.3:-1.15,eva?1.72:1.15);return;}
 if(eva){orbitYaw=V.clamp(orbitYaw-dx*.004,-Math.PI,Math.PI);orbitPitch=V.clamp(orbitPitch-dy*.0042,-1.3,1.72);}else if(landed){const radial=V.norm(V.sub(pos,nearest.position));forward=V.norm(V.rot(forward,radial,-dx*.0025));up=radial;}else rotate(-dx*.0024,controls.flightPitch(-dy*.0021),0);
});
canvas.addEventListener('pointerup',ev=>{if(dragButton===0&&dragTravel<7)window.StarfallEngineering7AUI?.refreshRegistry?.();const selected=dragButton===0&&dragTravel<7&&window.StarfallAssetUI7A1?.pickWorld({...lastPickingCamera,fov:renderer.fov},canvas,ev.clientX,ev.clientY,assetPickCandidates());if(!selected&&!truckOccupied&&!eva&&!landed&&dragButton===0&&dragTravel<7){if(!pickNearbyAsteroid(ev.clientX,ev.clientY))pickActualStar(ev.clientX,ev.clientY);}dragging=false;});canvas.addEventListener('pointercancel',()=>dragging=false);
canvas.addEventListener('wheel',ev=>{ev.preventDefault();if(!eva&&!shipWalking8e&&camMode===0)camDistance=V.clamp(camDistance*Math.exp(ev.deltaY*.0013),90,400);},{passive:false});
document.querySelectorAll('[data-control]').forEach(btn=>{const code=btn.dataset.control;btn.addEventListener('pointerdown',ev=>{if(document.querySelector('dialog[open]')||busy()||!$('launch-dialog').hidden||window.StarfallAssetUI7A1?.blocking)return;ev.preventDefault();controls.touchDown(code);btn.setPointerCapture(ev.pointerId);});for(const kind of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(kind,()=>controls.touchUp(code));});
function surfaceData(body,point){const direction=V.norm(V.sub(point,body.position));const surfaceDirection=V.rot(direction,body.spinAxis||[0,1,0],-(body.spinAngle||0));return{dir:direction,height:body.landable?groundHeight(surfaceDirection,body):0,distance:V.len(V.sub(point,body.position))};}
function stage(alt,body){if(interiorState)return interiorState.kind==='cave'?'SUBTERRANEAN CAVE':'RUIN INTERIOR';if(truckOccupied)return 'SURFACE TRUCK';if(eva)return swimming?'UNDERWATER EVA':'SURFACE EVA';if(landed)return 'TOUCHDOWN';if(warp)return 'INTERSTELLAR WARP';if(!body)return 'INTERSTELLAR SPACE';if(!body.landable&&alt<750)return body.type==='Gas Giant'?'CLOUD DECK':'DEBRIS FIELD';if(alt<30)return 'FINAL DESCENT';if(alt<200)return 'LOW ATMOSPHERE';if(alt<680&&body.kind==='planet')return 'ATMOSPHERIC ENTRY';if(alt<2400)return 'ORBITAL APPROACH';return 'DEEP SPACE';}
function saveFlight(extra={}){
 if(truckBody&&truckLocal&&physical8a.get(START_TRUCK)?.location?.bodyId===truckBody.id)
  physical8a.setSurface(START_TRUCK,truckBody.id,truckLocal,{batteryJ:truckBatteryJ,lights:truckLights,cargoKg:truckCargo,forward:truckForwardVec});
 if(roverBody&&roverLocal&&physical8a.get(START_ROVER)?.location?.bodyId===roverBody.id)
  physical8a.setSurface(START_ROVER,roverBody.id,roverLocal,{forward:roverForwardVec});
 const ship=shipWorldState(),body=ship.body||nearest,radial=body?V.norm(V.sub(ship.position,body.position)):[0,1,0];return SF.save({t02Paid8I:JSON.parse(JSON.stringify(t02Paid8I)),terraformWorlds8j:JSON.parse(JSON.stringify(terraformWorlds8j)),physical8a:physical8a.serialize(),materials8a:materials8a.snapshot(),logisticsOrders8h:logisticsOrders8h.snapshot(),logisticsRoutes8h:logisticsRoutes8h.snapshot(),logisticsOffworldManifests8h:offworldManifests8h.snapshot(),logisticsConveyorPackets8h:conveyorPackets8h.snapshot(),logisticsPressureGasPackets8h:pressureGasPackets8h.snapshot(),chemicalGasOutput8h:chemicalGasOutput8h.snapshot(),chemicalGasInput8h:chemicalGasInput8h.snapshot(),logisticsEnergyReceipts8h:JSON.parse(JSON.stringify(logisticsEnergyReceipts8h)),logisticsPickupReceipts8h:JSON.parse(JSON.stringify(logisticsPickupReceipts8h)),vehicleAssembly8g:vehicleAssembly8g.snapshot(),resources8c:resources8c.serialize(),asteroidMiningLW07:asteroidMiningLW07.snapshot(),asteroidImpactsLW07:impactsLW07.serialize(),atmosphere8g:atmosphere8g.snapshot(),mining8d:mining8d.snapshot(),refinery8e:refinery8e.snapshot(),industrialPlant8e:industrialPlant8e.snapshot(),industrialJob8e:JSON.parse(JSON.stringify(industrialJob8e)),factory8f:factory8f.snapshot(),transformations8e:transformation8e.snapshot(),modularShip8e:modularShip8e.snapshot(),lifeSupport8e:lifeSupport8e,engineeringVehicles:vehicleStore.serialize(),flightGalaxy:{sampler:winch,drops,tetherBody:safetyLine?.bodyId||null,shipCargo8b:cargo8b,shipWalk8e:shipWalkAt8e,seed:GALAXY_SEED,time:simTime,position:(eva?ship.position:pos).map(v=>+v.toFixed(3)),forward:eva?ship.forward:forward,up:eva?ship.up:up,target:target.id,attached:body?.id||null,groundDirection:landed?radial:null,landed,engineering:engEnabled&&engState?{bodyId:engBody,rM:engState.rM,vMS:engState.vMS,craft:engState.craft}:null,roverPose:roverBody&&roverLocal?{bodyId:roverBody.id,local:roverLocal,forward:roverForwardVec}:null,shipDockT13:shipDockT13,truckPose:truckBody&&truckLocal?{bodyId:truckBody.id,local:truckLocal,forward:truckForwardVec,batteryJ:truckBatteryJ,lights:truckLights,cargo:truckCargo,chargeReadyAtS:truckChargeReadyAtS,shoreCrawl8er:truckShoreCrawl8ER,roverChargeReadyAtS:localRoverChargeReadyAtS,roverPortTemperatureK:localRoverPortTemperatureK,fieldServiceT12:localServiceT12,recovery:winch7d}:null},...extra});}
function checkStarCollision(from,to){const segment=V.sub(to,from),den=V.dot(segment,segment);if(den===0)return null;
 for(const sys of galaxy.nearbySystems(V.mul(V.add(from,to),.5),Math.sqrt(den)*.5+2.5e7)){const center=V.sub(sys.position,from),t=V.clamp(V.dot(center,segment)/den,0,1),point=V.add(from,V.mul(segment,t)),gap=V.len(V.sub(point,sys.position));if(gap<sys.star.radius*1.008){return{sys,point};}}
 return null;
}
// S2 crew hatch: world-space ramp eligibility is shared by keyboard and touch.
// No interior or truck ownership change until the real transition completes.
function tryCrewHatchEntry8ER(atEntrance){
 const ship=shipWorldState();
 const check=StarfallShipHatch8ER.requestEntry({landed,eva,truckOccupied,swimming,
  rampTransition,nearShip:shipBody===nearest&&V.len(V.sub(pos,ship.position))<=EVA_BOARD_DISTANCE,
  walkedSinceExit,hatchCooldown,atEntrance});
 if(!check.ok){showToast(check.reason);return false;}
 if(swimming){swimming=false;swimDepthScene=.3;swimVerticalSceneS=0;}
 const hatchLocal=tangentOffsetLocal(shipBody,shipLocal,shipForwardVec,-30,0);
 rampTransition={kind:'in',elapsed:0,duration:1.15,from:[...evaLocal],to:hatchLocal};
 showToast('CREW HATCH · Crossing the central crew boarding ramp');return true;
}
function refreshAsteroidActors(force=false){
 const now=performance.now();if(!force&&now-asteroidActorsAt<65)return asteroidActors;
 const D=window.StarfallDebrisLW05;
 if(!D){asteroidActors=[];return asteroidActors;}
 const rendered=renderer?.nearbyDebris;
 asteroidActors=(Array.isArray(rendered)&&rendered.length?rendered:D.nearby(galaxy,pos,simTime,18000)).filter(x=>x?.landable&&x.kind==='asteroid');
 asteroidActorsAt=now;return asteroidActors;
}
function nearestBodyAt(point){
 const current=galaxy.nearestBody(point);let body=current.planet||first,alt=Number.isFinite(current.alt)?current.alt:Infinity;
 if(landed&&nearest?.kind==='asteroid'){
  const refreshed=nearest.isComet||window.StarfallDebrisLW05?.refreshBody(galaxy,nearest,simTime);
  if(refreshed){body=nearest;alt=V.len(V.sub(point,body.position))-body.radius;}
 }
 const D=window.StarfallDebrisLW05;
 if(!landed&&D)for(const rock of asteroidActors){
  const gap=V.len(V.sub(point,rock.position))-rock.radius;if(gap>=alt)continue;
  const candidate=D.bodyFromRock(rock);if(candidate){body=candidate;alt=gap;}
 }
 if(!landed&&target?.kind==='asteroid'&&D){
  const refreshed=target.isComet||D.refreshBody(galaxy,target,simTime);
  if(refreshed){const gap=V.len(V.sub(point,target.position))-target.radius;if(gap<alt){body=target;alt=gap;}}
 }
 if(!landed)for(const sys of galaxy.nearbySystems(point,2e6)){
  for(const c of sys.comets){
   const gap=V.len(V.sub(point,c.position))-c.radius;
   if(gap<alt&&gap<75000){body=c;alt=gap;}
  }
 }
 return{planet:body,alt};
}
function updatePhysics(dt){if(busy()||document.hidden)return;
 hatchCooldown=Math.max(0,hatchCooldown-dt);roverEntryCooldown=Math.max(0,roverEntryCooldown-dt);
 simTime=physicsClock.advance(dt,timeScale);
 let attached=landed?nearest:(nearest&&V.len(V.sub(pos,nearest.position))<nearest.radius+75000?nearest:null);
 const previousCenter=attached?[...attached.position]:null,oldSpin=attached?.spinAngle||0;
 galaxy.update(simTime);planetaryClimateTick8J();galaxy.hydrateNear(pos,galaxy.byId.get(target.systemId));
 if(attached?.kind==='asteroid'&&!attached.isComet)window.StarfallDebrisLW05?.refreshBody(galaxy,attached,simTime);
 if(target?.kind==='asteroid'&&!target.isComet)window.StarfallDebrisLW05?.refreshBody(galaxy,target,simTime);
 refreshAsteroidActors();
 if(attached){
  if(landed){
   const axis=attached.spinAxis||[0,1,0],turn=(attached.spinAngle||0)-oldSpin;
   if(eva){
    if(shipForwardVec)shipForwardVec=V.rot(shipForwardVec,axis,turn);if(shipUpVec)shipUpVec=V.rot(shipUpVec,axis,turn);
    if(roverForwardVec)roverForwardVec=V.rot(roverForwardVec,axis,turn);
    if(truckForwardVec)truckForwardVec=V.rot(truckForwardVec,axis,turn);
  if(truckOccupied){
     if(!truckLocal)truckLocal=V.rot(V.norm(V.sub(pos,previousCenter)),axis,-oldSpin);
     up=V.rot(up,axis,turn);
     const radial=V.norm(V.rot(truckLocal,axis,attached.spinAngle||0));
     pos=V.add(attached.position,V.mul(radial,attached.radius+groundHeight(truckLocal,attached)+TRUCK_CLEARANCE));
    }else{
     if(!evaLocal)evaLocal=V.rot(V.norm(V.sub(pos,previousCenter)),axis,-oldSpin);
     evaForward=V.rot(evaForward,axis,turn);up=V.rot(up,axis,turn);
     const radial=V.norm(V.rot(evaLocal,axis,attached.spinAngle||0));
     pos=V.add(attached.position,V.mul(radial,attached.radius+groundHeight(evaLocal,attached)+EVA_HEIGHT));
    }
   }else{
    if(!groundLocal)groundLocal=V.rot(V.norm(V.sub(pos,previousCenter)),axis,-oldSpin);
    forward=V.rot(forward,axis,turn);up=V.rot(up,axis,turn);
    const radial=V.norm(V.rot(groundLocal,axis,attached.spinAngle||0));
    pos=V.add(attached.position,V.mul(radial,attached.radius+groundHeight(groundLocal,attached)+SHIP_CLEARANCE));
   }
  }else pos=V.add(attached.position,V.sub(pos,previousCenter));
 }
 const current=nearestBodyAt(pos);nearest=current.planet||first;currentImpactEvent=impactsLW07.step(nearest,galaxy.byId.get(nearest.systemId),simTime,GALAXY_SEED);const sample=surfaceData(nearest,pos);altitude=sample.distance-nearest.radius-sample.height;const radial=sample.dir;vertical=V.dot(vel,radial);
 if(shipWalking8e&&landed&&!eva){
  const turn=((keys.has('KeyA')||keys.has('ArrowLeft'))?1:0)-((keys.has('KeyD')||keys.has('ArrowRight'))?1:0);
  const move=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
  if(turn)shipWalkAt8e.heading+=turn*dt*1.85;
  if(move){const speed=(keys.has('ShiftLeft')||keys.has('ShiftRight'))?7:3.8,
   step=move*speed*dt,heading=shipWalkAt8e.heading;
   const next=StarfallShipWalk8E.move(shipWalkAt8e,-Math.sin(heading)*step,-Math.cos(heading)*step);
   shipWalkAt8e.x=next.x;shipWalkAt8e.z=next.z;
   if(StarfallShipHatch8ER.requestExit({landed,at:shipWalkAt8e,move,
    truckOccupied,rampTransition,shipWalking:shipWalking8e}).ok){
    exitShip();showToast('8E · Crossing the central crew hatch to exterior');return;
   }
  }
  warp=false;vertical=0;vel=[0,0,0];return;
 }
 let yaw=(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)-(keys.has('KeyD')||keys.has('ArrowRight')?1:0);
 if(truckOccupied)yaw=controls.roverYaw(yaw);
 const pitch=controls.flightPitch((keys.has('ArrowUp')?1:0)-(keys.has('ArrowDown')?1:0)),roll=(keys.has('KeyQ')?1:0)-(keys.has('KeyE')?1:0);
 if(landed){if(eva||truckOccupied||manufacturedOccupied8G){
  warp=false;up=radial;
  if(rampTransition){
   rampTransition.elapsed+=dt;const t=Math.min(1,rampTransition.elapsed/rampTransition.duration),smooth=t*t*(3-2*t);
   evaLocal=V.norm(V.mix(rampTransition.from,rampTransition.to,smooth));
   rampLift=(rampTransition.kind==='out'?(1-smooth):smooth)*5.0;
   const dir=V.norm(V.rot(evaLocal,nearest.spinAxis||[0,1,0],nearest.spinAngle||0));
   pos=V.add(nearest.position,V.mul(dir,nearest.radius+groundHeight(evaLocal,nearest)+EVA_HEIGHT+rampLift));up=dir;
   if(t>=1){const direction=rampTransition.kind;rampTransition=null;rampLift=0;
    if(direction==='in'){boardShip('in');vertical=0;vel=[0,0,0];return;}
   }vertical=0;vel=[0,0,0];return;
  }
  if(roverExitMove){
   roverExitMove.progress=Math.min(1,roverExitMove.progress+dt/0.85);
   const t=roverExitMove.progress,dir=V.norm(V.mix(roverExitMove.from,roverExitMove.to,t));
   evaLocal=dir;const worldDir=V.norm(V.rot(dir,nearest.spinAxis||[0,1,0],nearest.spinAngle||0));
   pos=V.add(nearest.position,V.mul(worldDir,nearest.radius+groundHeight(dir,nearest)+EVA_HEIGHT));
   if(t>=1)roverExitMove=null;vertical=0;vel=[0,0,0];return;
  }
    if(interiorState){
   // Finite floor-space collision on stationary rectangular rooms and corridors.
   if(yaw)evaForward=V.norm(V.rot(evaForward,radial,yaw*dt*1.95));
   const walk=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
   if(walk){const basis=interiorState.basis,axis=nearest.spinAxis||[0,1,0],f=V.rot(evaForward,axis,-(nearest.spinAngle||0)),horizontal=V.norm(V.sub(f,V.mul(interiorState.site.local,V.dot(f,interiorState.site.local)))),rate=dt*(keys.has('ShiftLeft')?6.2:3.5)*walk;
    interiorState.at=(interiorState.kind==='cave'?window.StarfallGeologyLW02.move:StarfallInteriors.move)(interiorState.layout,interiorState.at,{x:V.dot(horizontal,basis.right)*rate,z:V.dot(horizontal,basis.forward)*rate});
   }
   const place=interiorWorld(interiorState.at);evaLocal=place.local;pos=place.position;up=place.up;vertical=0;vel=[0,0,0];return;
  } 
   if(truckOccupied&&cargo8b.mode==='ramp'){
    const drive=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
    if(drive&&truckBatteryJ>0){
     const next=BAY8B.advance(cargo8b.pose,drive*dt*7.5);
     cargo8b.pose={x:next.x,y:next.y,z:next.z};
     truckBatteryJ=Math.max(0,truckBatteryJ-dt*2200);
     truckLocal=cargoSurfaceLocal8B(shipCargoWorld8B().position);
     if(next.atGround&&drive<0){cargo8b.mode='ground';showToast('8B · TRUCK EXITED THE LOADING RAMP · independent surface driving');}
    }
    truckForwardVec=[...shipForwardVec];
    const where=truckWorldState();pos=[...where.position];up=where.up;evaForward=[...where.forward];
    vertical=0;vel=[0,0,0];return;
   }
   if(truckOccupied&&cargo8b.mode==='ground'&&shipBody===nearest&&cargoRampReady8B()){
    const rel=cargoRelative8B(truckWorldState().position),heading=-V.dot(truckForwardVec,shipForwardVec);
    if(BAY8B.canApproach(rel,heading)&&(keys.has('KeyW')||keys.has('ArrowUp'))){
     cargo8b.mode='ramp';cargo8b.pose={x:rel.x,z:BAY8B.BAY.rampEndZ,y:BAY8B.height(BAY8B.BAY.rampEndZ)};
     showToast('8B · WIDE RAMP · Drive forward, park inside, exit X, secure with B');return;
    }
   }
   if(manufacturedOccupied8G){manufacturedDrive8G(dt,yaw);return;}
  if(truckOccupied){
    if(yaw)truckForwardVec=V.norm(V.rot(truckForwardVec,radial,yaw*dt*1.13));
   truckForwardVec=V.norm(V.sub(truckForwardVec,V.mul(radial,V.dot(radial,truckForwardVec))));if(V.len(truckForwardVec)<.05)truckForwardVec=V.norm(V.cross(Math.abs(radial[1])>.92?[0,0,1]:[0,1,0],radial));
   const drive=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
   if(drive&&truckBatteryJ>0){
    const right=V.norm(V.cross(truckForwardVec,radial)),weather=window.StarfallMeteorologyLW03?.cell(nearest,truckLocal,simTime,GALAXY_SEED),
      traction=weather?.precipitationKgM2S>0?Math.max(.53,1-weather.precipitationKgM2S*95):weather?.regime==='dust'?.82:1,
      shore=window.StarfallHydrosphereLW04?.sample(nearest,truckLocal,groundHeight(truckLocal,nearest),simTime,GALAXY_SEED)?.hasWater,
      speed=((keys.has('ShiftLeft')||keys.has('ShiftRight'))?20:11.5)*traction*(shore?(truckShoreCrawl8ER?.16:.38):1);
    const step=drive*dt*speed,angle=step/Math.max(1,nearest.radius+groundHeight(truckLocal,nearest)+TRUCK_CLEARANCE);
    const nextDir=V.norm(V.rot(radial,right,-angle));truckForwardVec=V.norm(V.rot(truckForwardVec,right,-angle));
    const nextLocal=V.rot(nextDir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
    const beforeHeight=groundHeight(truckLocal,nearest),afterHeight=groundHeight(nextLocal,nearest);
    const dh=Math.abs(afterHeight-beforeHeight);
    const Hydro=window.StarfallHydrosphereLW04;
    const fromWater=!!Hydro?.sample(nearest,truckLocal,beforeHeight,simTime,GALAXY_SEED)?.hasWater;
    const toWater=!!Hydro?.sample(nearest,nextLocal,afterHeight,simTime,GALAXY_SEED)?.hasWater;
    // A shore-bound expedition truck can crawl through shallow/shoreline relief
    // using the same finite battery, physical pose and real drive commands.
    // This is NOT a teleport and keeps the original 8A asset ID.
    const maxRelief=(fromWater||toWater)?(truckShoreCrawl8ER?Math.max(4.2,Math.abs(step)*4.5):Math.max(1.5,Math.abs(step)*2.6)):Math.max(.45,Math.abs(step)*.55);
    if(dh<maxRelief){truckLocal=nextLocal;pos=V.add(nearest.position,V.mul(nextDir,nearest.radius+groundHeight(truckLocal,nearest)+TRUCK_CLEARANCE));up=nextDir;truckBatteryJ=Math.max(0,truckBatteryJ-dt*(shore&&truckShoreCrawl8ER?5800:speed>12?4500:1800));}
    else if((fromWater||toWater)&&performance.now()-lastShoreBlockedToast8ER>4000){
     lastShoreBlockedToast8ER=performance.now();
     showToast(truckShoreCrawl8ER?'SHORE CRAWL · BANK TOO STEEP · TURN AND FIND LOWER ENTRY':'TRUCK IN WATER · ENABLE SHORE CRAWL IN TRUCK HUD');
    }
   }
   evaForward=[...truckForwardVec];vertical=0;vel=[0,0,0];return;
  }
  if(yaw)evaForward=V.norm(V.rot(evaForward,radial,yaw*dt*1.95));
  evaForward=V.norm(V.sub(evaForward,V.mul(radial,V.dot(radial,evaForward))));if(V.len(evaForward)<.05)evaForward=V.norm(V.cross(Math.abs(radial[1])>.92?[0,0,1]:[0,1,0],radial));
  const walk=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
  const Hydro=window.StarfallHydrosphereLW04;
  const liquidDir=evaLocal||V.rot(radial,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
  const water=Hydro?.sample(nearest,liquidDir,groundHeight(liquidDir,nearest),simTime,GALAXY_SEED);
  if(!water?.hasWater){swimming=false;swimDepthScene=.3;swimVerticalSceneS=0;}
  else if(!swimming){swimming=true;swimDepthScene=-.5;swimVerticalSceneS=0;showToast('ENTERING WATER · W/S swim · Q rise · E dive · L lamp');}
  if(swimming){
   if(swimDepthScene<.001)swimDepthScene=Math.min(.001,swimDepthScene+dt*.75);
   else{
    const suit=Hydro.buoyancy(water,.11,105,dt),command=(keys.has('KeyQ')?1:0)-(keys.has('KeyE')?1:0);
    swimVerticalSceneS=V.clamp((swimVerticalSceneS+suit.netAccelerationMS2*dt/Hydro.SCENE_M+command*dt*.009)*Math.exp(-dt*2.2),-.015,.015);
    swimDepthScene=V.clamp(swimDepthScene-swimVerticalSceneS*dt,.001,Math.min(.045,Math.max(.001,water.surfaceHeightScene-.35)));
   }
  }
  const weather=window.StarfallMeteorologyLW03?.cell(nearest,evaLocal||[0,1,0],simTime,GALAXY_SEED),windResistance=weather?.vacuum?1:Math.max(.52,1-(weather?.windMS||0)/185);
  if(walk){const right=V.norm(V.cross(evaForward,radial)),step=walk*dt*(swimming?2.4:((keys.has('ShiftLeft')||keys.has('ShiftRight'))?7.1:3.7))*windResistance,angle=step/Math.max(nearest.radius+groundHeight(evaLocal||V.rot(radial,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0)),nearest)+EVA_HEIGHT,1);
   const nextDir=V.norm(V.rot(radial,right,-angle));
   if(safetyLine?.bodyId===nearest.id&&shipLocal){
    const proposed=V.rot(nextDir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
    const distance=lineDistance(proposed);
    if(distance>safetyLine.length&&distance>lineDistance(evaLocal)){vertical=0;vel=[0,0,0];return;}
   }
   evaForward=V.norm(V.rot(evaForward,right,-angle));evaLocal=V.rot(nextDir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
   pos=V.add(nearest.position,V.mul(nextDir,nearest.radius+(swimming?water.surfaceHeightScene-swimDepthScene:groundHeight(evaLocal,nearest)+EVA_HEIGHT)));up=nextDir;
   walkedSinceExit+=Math.abs(step);
  }
  if(swimming){
   const d=V.norm(V.rot(evaLocal||liquidDir,nearest.spinAxis||[0,1,0],nearest.spinAngle||0));
   const ocean=Hydro.sample(nearest,evaLocal||liquidDir,groundHeight(evaLocal||liquidDir,nearest),simTime,GALAXY_SEED);
   if(ocean.hasWater){pos=V.add(nearest.position,V.mul(d,nearest.radius+ocean.surfaceHeightScene-swimDepthScene));up=d;}
   else{swimming=false;swimDepthScene=.3;}
  }
  // Spatial transitions only. The astronaut physically walks into the rear ramp or rover seat.
  if(hatchCooldown<=0 && walkedSinceExit>3 && walk>0 && shipBody===nearest){
   const ship=shipWorldState(),delta=V.sub(pos,ship.position),ahead=V.dot(delta,ship.forward);
   const right=V.norm(V.cross(ship.forward,ship.up)),side=V.dot(delta,right);
   if(ahead> -29 && ahead < -17 && Math.abs(side)<4.8){
    if(tryCrewHatchEntry8ER(true)){vertical=0;vel=[0,0,0];return;}
   }
  }
  // Science rover is never rideable; truck only boards through a deliberate X press.
  vertical=0;vel=[0,0,0];return;}
  shipIdleElapsed=keys.has('KeyS')?shipIdleElapsed+dt:0;
  if(shipIdleElapsed>.52&&hatchCooldown<=0){shipIdleElapsed=0;hatchCooldown=1.6;
   showToast('CREW HATCH · Press I / BRIDGE to walk inside, then use the aft crew hatch');}
  if(keys.has('Space')){if(cargo8b.mode==='ramp'){showToast('8B · CARGO RAMP OCCUPIED · secure truck or unload before launch');vertical=0;vel=[0,0,0];return;}if(shipDockT13.state!=='UNDOCKED'){showToast('T13 · UNDOCK SERVICE CABLE BEFORE TAKEOFF');vertical=0;vel=[0,0,0];return;}landingCapture=null;landed=false;groundLocal=null;eva=false;evaLocal=null;shipBody=null;truckOccupied=false;vel=V.add(V.mul(radial,38),V.mul(forward,14));pos=V.add(pos,V.mul(radial,5));showToast('Liftoff · atmospheric ascent');}else{
  if(yaw)forward=V.norm(V.rot(forward,radial,yaw*dt*1.65));forward=V.norm(V.sub(forward,V.mul(radial,V.dot(radial,forward))));up=radial;const desired=(keys.has('KeyW')?34:0)-(keys.has('KeyS')?15:0),speed=V.dot(vel,forward);
  vel=V.mul(forward,speed+(desired-speed)*Math.min(1,dt*2));const nextPos=V.add(pos,V.mul(vel,dt)),ns=surfaceData(nearest,nextPos);groundLocal=V.rot(ns.dir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
   pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+ns.height+SHIP_CLEARANCE));vertical=0;warp=false;return;}}
 if(yaw||pitch||roll)rotate(yaw*dt*1.27,pitch*dt*.98,roll*dt*1.03);
 if(nearest.landable&&altitude<120&&vertical<-1&&!keys.has('Space'))landingCapture=nearest.id;
 if(nearest.isComet&&altitude<26&&!keys.has('Space'))landingCapture=nearest.id;
 if(altitude>180||keys.has('Space')||landingCapture!==nearest.id)landingCapture=null;
 const boost=keys.has('ShiftLeft')||keys.has('ShiftRight'),thrust=keys.has('KeyW'),brake=keys.has('KeyS');
 const toTarget=V.sub(target.position,pos),range=V.len(toTarget),desiredStop=target.kind==='star'?target.radius*1.24:target.kind==='asteroid'?Math.max(180,target.radius*2.8):Math.max(125000,target.radius*38);
 const nearSun=galaxy.nearestStar(pos),starDist=nearSun.alt,starRadius=nearSun.system.star.radius;
 solarWarning=starDist<starRadius*.95;
 heat=V.clamp(heat+(solarWarning?Math.max(0,1.9-(starDist+starRadius)/starRadius)*27*dt:-13*dt),0,100);
 const canWarp=boost&&thrust&&altitude>2600&&range>desiredStop&&starDist>starRadius*.06&&(!nearest||altitude>nearest.radius*2.5);
 if(canWarp){engState=null;engBody=null;warp=true;const speed=Math.min(9e9,Math.max(220000,range*.27));const step=Math.min(range-desiredStop,speed*dt);const to=V.add(pos,V.mul(target.isComet&&V.dot(forward,V.norm(toTarget))>.9?V.norm(toTarget):forward,step));const hit=checkStarCollision(pos,to);
  if(hit){const outside=V.norm(V.sub(hit.point,hit.sys.position)),safe=V.add(hit.sys.position,V.mul(outside,hit.sys.star.radius*1.008));pos=safe;vel=[0,0,0];warp=false;showToast('PHOTOSPHERE CONTACT · warp interrupted');}
  else{pos=to;vel=[0,0,0];}
  return;
 }
 if(warp){warp=false;vel=[0,0,0];engState=null;engBody=null;showToast('Warp drive disengaged · manual approach resumed');}
 if(engEnabled){engineeringFlight(dt);return;}
 let maxSpeed=boost?4800:2300;if(solarWarning)maxSpeed=boost?140000:55000;if(altitude<1800)maxSpeed=boost?800:490;if(altitude<680)maxSpeed=boost?420:280;if(altitude<210)maxSpeed=boost?150:110;if(altitude<65)maxSpeed=boost?48:34;
 const accel=solarWarning?22000:altitude<650?270:altitude<1800?450:900;
 shipThrusting=thrust;
 if(thrust)vel=V.add(vel,V.mul(forward,accel*(boost?1.55:1)*dt));if(brake)vel=V.add(vel,V.mul(forward,-accel*.74*dt));
 if(keys.has('Space'))vel=V.add(vel,V.mul(radial,accel*.6*dt));if(keys.has('KeyC'))vel=V.add(vel,V.mul(radial,-accel*.5*dt));
 if(nearest.isComet&&altitude<120&&!keys.has('Space'))vel=V.mul(vel,Math.exp(-dt*1.6));
 const atmos=nearest.kind==='planet'&&nearest.landable?1-V.clamp((altitude-250)/950,0,1):0;
 vel=V.mul(vel,Math.exp(-(.025+atmos*.26+(altitude<80&&nearest.landable?.31:0))*dt));
 if(altitude<950&&nearest.landable&&!nearest.isComet)vel=V.add(vel,V.mul(radial,-nearest.gravity*11*dt));
 // Assisted approach brakes in the envelope. Engineering retains its SI integrator.
 if(nearest.type==='Gas Giant'&&altitude<350){
  const rho=FP.atmosphere(P.bodyProfile(nearest),Math.max(0,altitude)*P.SCENE_METERS_PER_UNIT).densityKgM3;
  const speedMS=V.len(vel)*P.SCENE_METERS_PER_UNIT;
  const dragRate=.5*rho*speedMS*34*1.3/18000;
  heat=V.clamp(heat+dt*1.83e-4*Math.sqrt(rho)*speedMS**3/1e6,0,100);
  const coast=!thrust&&!brake&&!keys.has('Space')&&!keys.has('KeyC');
  vel=V.mul(vel,Math.exp(-dt*(dragRate+(coast&&altitude<215?3:0))));
 }
 const speed=V.len(vel);if(speed>maxSpeed)vel=V.mul(vel,maxSpeed/speed);
 if(nearest.landable){const down=V.dot(vel,radial);if(altitude<300&&down<0){const limit=altitude<14?5.5:altitude<42?11:altitude<90?30:altitude<175?66:130;if(-down>limit)vel=V.add(vel,V.mul(radial,-limit-down));}
  if(altitude<26&&!keys.has('Space')){const sink=V.dot(vel,radial),desired=-Math.min(6.5,Math.max(3.8,altitude*.33));vel=V.add(vel,V.mul(radial,(desired-sink)*Math.min(1,dt*3.1)));}}
 // Once a descending ship enters its final approach corridor, aerodynamic control
 // stabilizes horizontal drift and keeps actual vertical flight continuous to terrain.
 if(landingCapture===nearest.id&&altitude<135&&!keys.has('Space')){
  const sink=nearest.isComet&&altitude<15?StarfallComets.safeSpeed(nearest)*.75:altitude<14?4.6:altitude<50?7.5:altitude<110?13:20;
  const lateral=V.sub(vel,V.mul(radial,V.dot(vel,radial)));
  vel=V.add(V.mul(lateral,Math.exp(-dt*2.4)),V.mul(radial,-sink));
 }
 const attempted=V.add(pos,V.mul(vel,dt));const sunImpact=checkStarCollision(pos,attempted);
 if(sunImpact){const outside=V.norm(V.sub(sunImpact.point,sunImpact.sys.position));pos=V.add(sunImpact.sys.position,V.mul(outside,sunImpact.sys.star.radius*1.008));vel=V.mul(outside,12);heat=100;showToast('PHOTOSPHERE CONTACT · CRITICAL HEAT · reverse thrust!');return;}
 pos=attempted;const ns=surfaceData(nearest,pos);altitude=ns.distance-nearest.radius-ns.height;vertical=V.dot(vel,ns.dir);
 if(nearest.type==='Gas Giant'&&altitude<120){
  pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+120));altitude=120;
  vel=V.mul(ns.dir,2);vertical=2;return;
 }
 if(!nearest.landable&&altitude<120){pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+120));vel=V.mul(ns.dir,90);if(altitude<20)showToast(nearest.type==='Shattered'?'Shattered world: unstable debris · no safe touchdown':'Gas giant: no solid surface · explore its moons');return;}
 if(nearest.landable&&altitude<66){const t=1-Math.max(0,altitude)/66,tangent=V.sub(forward,V.mul(ns.dir,V.dot(forward,ns.dir)));let d=V.len(tangent)>.05?V.norm(tangent):V.norm(V.cross(ns.dir,[1,0,0]));forward=V.norm(V.mix(forward,d,Math.min(.085,dt*2.3)*t));const upright=V.sub(ns.dir,V.mul(forward,V.dot(ns.dir,forward)));if(V.len(upright)>.03)up=V.norm(V.mix(up,V.norm(upright),Math.min(.085,dt*2.3)*t));}
 if(nearest.isComet&&altitude<=7.5&&V.len(vel)>StarfallComets.safeSpeed(nearest)){
  pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+ns.height+9));
  vel=V.mul(ns.dir,2);landingCapture=null;showToast('Comet contact too fast · brake and descend slowly');return;
 }
 if(nearest.landable&&altitude<=7.5){
  groundLocal=V.rot(ns.dir,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0));
  pos=V.add(nearest.position,V.mul(ns.dir,nearest.radius+ns.height+SHIP_CLEARANCE));landed=true;landingCapture=null;vel=[0,0,0];up=ns.dir;let tangent=V.sub(forward,V.mul(up,V.dot(forward,up)));if(V.len(tangent)<.05)tangent=V.cross([0,1,0],up);forward=V.norm(tangent);
  shipBody=nearest;shipLocal=[...groundLocal];shipForwardVec=[...forward];shipUpVec=[...up];eva=false;evaLocal=null;truckOccupied=false;if(nearest.kind!=='asteroid')placeRoverNearShip();
 $('landed-label').textContent='Welcome to '+nearest.name;$('landing-banner').classList.add('show');clearTimeout(landingTimer);landingTimer=setTimeout(()=>$('landing-banner').classList.remove('show'),6500);
 SF.recordDiscovery({id:'seamless-land:'+nearest.id,type:'landing',name:'Landed on '+nearest.name,detail:'Continuous physical landing',planet:nearest.name,system:nearest.system});showToast('TOUCHDOWN CONFIRMED · disembarking onto surface');saveFlight();exitShip();}
}
function cameraState(dt){
 if(shipWalking8e){
  const ship=shipWorldState(),upV=ship.up,heading=shipWalkHeading8E(),base=shipWalkWorld8E(-1.0);
  const foot=V.add(base,V.mul(upV,2.15)),lookPitch=V.clamp(orbitPitch,-.95,.95),
   pitched=V.norm(V.add(V.mul(heading,Math.cos(lookPitch)),V.mul(upV,Math.sin(lookPitch))));
  const desired=camMode===1?foot:V.add(foot,V.add(V.mul(heading,-4),V.mul(upV,1.3)));
  camEye=[...desired];const aim=V.add(foot,V.mul(pitched,camMode===1?45:15));
  const front=V.norm(V.sub(aim,desired)),right=V.norm(V.cross(front,upV));
  return{eye:desired,target:aim,forward:front,right,up:V.norm(V.cross(right,front))};
 }
 const radial=nearest?V.norm(V.sub(pos,nearest.position)):[0,1,0],groundMix=V.clamp((300-altitude)/260,0,1);
 if(truckOccupied){
  // UI20: V toggles an actual first-person truck cab, not a fake HUD
  // camera offset above the chase vehicle. All truck dynamics stay unchanged.
  if(camMode===1){
   const truck=truckWorldState(),cabUp=truck?.up||radial;
   if(truck){
    const tangent=V.norm(V.sub(truck.forward,V.mul(cabUp,V.dot(truck.forward,cabUp))));
    const cabRight=V.norm(V.cross(tangent,cabUp));
    const yawLook=V.rot(tangent,cabUp,orbitYaw);
    const pitchLook=V.rot(yawLook,cabRight,orbitPitch);
    const desired=V.add(truck.position,V.add(V.mul(cabUp,1.85),V.mul(tangent,1.75)));
    camEye=[...desired];
    const viewForward=V.norm(pitchLook),right=V.norm(V.cross(viewForward,cabUp)),viewUp=V.norm(V.cross(right,viewForward));
    return{eye:desired,target:V.add(desired,V.mul(viewForward,120)),forward:viewForward,right,up:viewUp};
   }
  }
  const tangent=V.norm(V.sub(truckForwardVec,V.mul(radial,V.dot(truckForwardVec,radial))));
  const rightR=V.norm(V.cross(tangent,radial));
  const orbitDirection=V.rot(V.rot(tangent,radial,orbitYaw),rightR,orbitPitch*.28);
  let desired=V.add(pos,V.add(V.mul(orbitDirection,-18),V.mul(radial,6.2)));
  if(nearest?.landable){const sample=surfaceData(nearest,desired),safeRadius=nearest.radius+sample.height+3.4;if(sample.distance<safeRadius)desired=V.add(nearest.position,V.mul(sample.dir,safeRadius));}
  const aim=V.add(pos,V.add(V.mul(tangent,7.5),V.mul(radial,2.5)));
  if(!camEye||V.len(V.sub(camEye,desired))>1200)camEye=[...desired];else camEye=V.mix(camEye,desired,1-Math.exp(-dt*10));
  if(nearest?.landable){const ground=surfaceData(nearest,camEye),clearance=nearest.radius+ground.height+3.4;if(ground.distance<clearance)camEye=V.add(nearest.position,V.mul(ground.dir,clearance));}
  const viewForward=V.norm(V.sub(aim,camEye)),right=V.norm(V.cross(viewForward,radial)),viewUp=V.norm(V.cross(right,viewForward));
  return{eye:camEye,target:aim,forward:viewForward,right,up:viewUp};
 }
 if(eva&&interiorState){
  // First-person camera keeps the roof and walls in view; third-person chase
  // would clip through the structure and expose terrain outside.
  const horizontal=V.norm(V.sub(evaForward,V.mul(radial,V.dot(evaForward,radial)))),lookPlanar=V.norm(V.rot(horizontal,radial,orbitYaw)),pitch=V.clamp(orbitPitch-.10,-1.35,1.35);
  camEye=V.add(pos,V.mul(radial,1.25));const viewForward=V.norm(V.add(V.mul(lookPlanar,Math.cos(pitch)),V.mul(radial,Math.sin(pitch))));
  const right=V.norm(V.cross(viewForward,radial)),viewUp=V.norm(V.cross(right,viewForward));
  return{eye:camEye,target:V.add(camEye,V.mul(viewForward,40)),forward:viewForward,right,up:viewUp};
 }
 if(eva){
  const tangent=V.norm(V.sub(evaForward,V.mul(radial,V.dot(evaForward,radial))));
  const lookPlanar=V.norm(V.rot(tangent,radial,orbitYaw));
  // The previous camera only nudged its position while always aiming at a fixed
  // ground-level point. This capped effective elevation near the horizon. Keep
  // the camera physically above terrain, and pitch the optical axis instead.
  const lookPitch=V.clamp(orbitPitch-.20,-1.50,1.50);
  let desired=V.add(pos,V.add(V.mul(lookPlanar,-12),V.mul(radial,4.5)));
  if(nearest?.landable){const sample=surfaceData(nearest,desired),safeRadius=nearest.radius+sample.height+2.8;if(sample.distance<safeRadius)desired=V.add(nearest.position,V.mul(sample.dir,safeRadius));}
  if(!camEye||V.len(V.sub(camEye,desired))>1200)camEye=[...desired];else camEye=V.mix(camEye,desired,1-Math.exp(-dt*13));
  if(nearest?.landable){const ground=surfaceData(nearest,camEye),clearance=nearest.radius+ground.height+2.8;if(ground.distance<clearance)camEye=V.add(nearest.position,V.mul(ground.dir,clearance));}
  const viewForward=V.norm(V.add(V.mul(lookPlanar,Math.cos(lookPitch)),V.mul(radial,Math.sin(lookPitch))));
  const right=V.norm(V.cross(viewForward,radial)),viewUp=V.norm(V.cross(right,viewForward));
  const aim=V.add(camEye,V.mul(viewForward,60));
  return{eye:camEye,target:aim,forward:viewForward,right,up:viewUp};
 }
 let camUp=V.norm(V.mix(up,radial,groundMix*.85)),cf=V.norm(forward);
 const rightShip=V.norm(V.cross(cf,camUp)),correctedUp=V.norm(V.cross(rightShip,cf));camUp=correctedUp;
 const orbitDirection=V.rot(V.rot(cf,camUp,orbitYaw),rightShip,orbitPitch);
 const cockpit=camMode===1;
 let desired=cockpit?V.add(pos,V.add(V.mul(cf,7),V.mul(camUp,3.0))):V.add(pos,V.add(V.mul(orbitDirection,-camDistance),V.mul(camUp,Math.max(9,camDistance*.22))));
 // Chase cameras must never pass under displaced terrain or the ocean surface.
 if(nearest?.landable&&altitude<Math.max(380,camDistance*2)){
  const sample=surfaceData(nearest,desired),safeRadius=nearest.radius+sample.height+(cockpit?4:Math.max(13,camDistance*.18));
  if(sample.distance<safeRadius)desired=V.add(nearest.position,V.mul(sample.dir,safeRadius));
 }
 const aim=cockpit?V.add(pos,V.mul(cf,200)):V.add(pos,V.mul(camUp,4));
 // No interpolation in world space while standing on a spinning/orbiting planet:
 // that would drag the view underground during 10x and 100x acceleration.
 if(!camEye||landed||nearest?.isComet||altitude<70||warp||V.len(V.sub(camEye,desired))>200000)camEye=[...desired];
 else camEye=V.mix(camEye,desired,1-Math.exp(-dt*11));
 if(nearest?.landable&&altitude<Math.max(380,camDistance*2)){
  const ground=surfaceData(nearest,camEye),clearance=nearest.radius+ground.height+(cockpit?4:Math.max(13,camDistance*.18));
  if(ground.distance<clearance)camEye=V.add(nearest.position,V.mul(ground.dir,clearance));
 }
 const viewForward=V.norm(V.sub(aim,camEye)),right=V.norm(V.cross(viewForward,camUp)),viewUp=V.norm(V.cross(right,viewForward));
 return{eye:camEye,target:aim,forward:viewForward,right,up:viewUp};
}
function refreshHUD(dt){hudClock+=dt;if(hudClock<.16)return;hudClock=0;
 // Paint-only vehicle identity for UI20 cockpit frames (6 Hz bounded).
 document.body.dataset.sfView=shipWalking8e?'ship-interior':truckOccupied?(camMode===1?'truck-cab':'truck-chase'):eva?'eva':camMode===1?'ship-cockpit':'ship-chase';
 document.body.dataset.truckDriving=truckOccupied?'true':'false';
 const hint=$('control-live-hint');if(hint){const codes=controls.settings.bindings;const short=k=>String(k||'—').replace(/^Key/,'').replace(/^Digit/,'').replace(/^Arrow/,'ARROW ').replace('ShiftLeft','SHIFT').replace('Space','SPACE');
  const mode=shipWalking8e?'SHIP INTERIOR':interiorState?(interiorState.kind==='cave'?'CAVE':'RUIN INTERIOR'):truckOccupied?'TRUCK':eva?'EVA':landed?'LANDED SHIP':'SHIP';const word=mode==='SHIP'?'thrust / brake':mode==='LANDED SHIP'?'drive / reverse':'forward / reverse';
  const text=mode+' · '+short(codes.thrust)+' / '+short(codes.brake)+' '+word+' · '+short(codes.turnLeft)+' / '+short(codes.turnRight)+' turn'+(truckOccupied&&controls.settings.roverSteerInvert?' (INVERTED)':'')+' · MOUSE Y '+(controls.settings.lookInvertY?'INVERTED':'NORMAL')+(controls.settings.flightPitchInvert&&mode==='SHIP'?' · FLIGHT PITCH INVERTED':'')+' · CONTROLS ⚙ TO CUSTOMIZE';if(hint.textContent!==text)hint.textContent=text;
 }
if(eva&&nearest.kind==='asteroid'&&evaLocal&&shipLocal){
  $('eva-tether').textContent=safetyLine?'Release safety line':'Attach safety line';
  $('eva-line-info').textContent='Gravity '+(nearest.gravity*9.80665).toFixed(3)+' m/s² · '+lineDistance(evaLocal).toFixed(1)+(safetyLine?' / 60 units · tethered':' units from ship');
 }
const body=nearest||target,phase=solarWarning?'STELLAR CORONA':stage(altitude,body);$('phase-top').textContent='EXPEDITION / '+phase;$('flight-state').textContent=phase;$('mode-text').textContent=truckOccupied?'TRUCK':eva?'EVA':solarWarning?'CORONA':warp?'WARP':landed?'SURFACE':altitude<650?'ATMOSPHERE':altitude<2500?'ORBIT':'FREE FLIGHT';
 $('speed-text').textContent=warp?'FTL CRUISE':V.len(vel).toFixed(0)+' u/s';$('alt-text').textContent=formatDistance(Math.max(0,altitude));$('vertical-text').textContent=vertical.toFixed(0)+' u/s';$('star-count').textContent=renderer.starPoints.toLocaleString();$('body-count').textContent=renderer.renderedBodies+' / '+galaxy.allWorlds.length;$('system-count').textContent=String(galaxy.systems.length);$('coordinates').textContent=pos.map(n=>Math.round(n/1e6)).join(' / ')+' Mu';$('fps-text').textContent=Math.round(fps);$('effects-count').textContent=(renderer.effectsRendered||0).toLocaleString();$('time-scale').textContent=timeScale+'×';$('lighting-state').textContent=renderer.daylightLabel||'—';$('floodlights-state').textContent=headlights?'ON':'OFF';
 const biomeLabel=$('biome-label'),biomeDesc=$('biome-description');if(biomeLabel){const nearby=body?.landable&&altitude<1100;if(nearby){const d=V.rot(V.norm(V.sub(pos,body.position)),body.spinAxis||[0,1,0],-(body.spinAngle||0)),h=groundHeight(d,body),f=Starfall3D.field(d,body.seed),a=BIOMES.classify(body,d,h,f);biomeLabel.textContent=a.name.toUpperCase();biomeDesc.textContent=a.lifePotential?'Potential biology · unconfirmed':'Geological environment · unconfirmed biology';}else{biomeLabel.textContent='—';biomeDesc.textContent='Approach a solid world to survey the surface';}}
 const nearSys=galaxy.nearestSystem(pos);const stellarStatus=window.StarfallSpaceWeatherLW06?.exposure(nearSys,pos,simTime,GALAXY_SEED);const types=[];if(nearSys?.belts.length)types.push(nearSys.belts.length+' ASTEROID BELT'+(nearSys.belts.length>1?'S':''));if(nearSys?.nebulae.length)types.push('NEBULA');if(nearSys?.comets.length)types.push('COMET');if(nearSys?.phenomenon)types.push(nearSys.phenomenon.toUpperCase());if(stellarStatus&&stellarStatus.hazard!=='NOMINAL')types.push('SPACE WEATHER '+stellarStatus.hazard+' · IONIZATION '+Math.round(stellarStatus.ionizationIndex*100)+'%');const eventVisible=nearSys&&(V.len(V.sub(pos,nearSys.position))<nearSys.maxOrbit*2.5||stellarStatus?.ionizationIndex>.06);$('space-event').hidden=!eventVisible;$('space-event').textContent=eventVisible?'SECTOR PHENOMENA / '+(types.join('  ·  ')||'QUIET SYSTEM'):'';
 const entryWarning=!solarWarning&&body.type==='Gas Giant'&&heat>10;
 const alert=$('solar-alert');alert.hidden=!solarWarning&&!entryWarning;
 if(!alert.hidden){
  alert.querySelector('span').textContent=entryWarning?'ATMOSPHERIC HEATING':'☀ CORONAL PROXIMITY WARNING';
  alert.querySelector('small').lastChild.textContent=entryWarning?'% · RELEASE THRUST TO SLOW DOWN':'% · PHOTOSPHERE CONTACT IS DANGEROUS';
 }
 $('heat-fill').style.width=heat.toFixed(1)+'%';$('heat-number').textContent=Math.round(heat)+'%';$('corona-star').textContent=solarWarning?galaxy.nearestStar(pos).system?.name||'—':body.name;
 $('walk-context').textContent=shipWalking8e?(()=>{const id=StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z),meta=StarfallShipWalk8E.roomSchema(id);return 'DECK 01 · '+(meta?.code||'U01')+' · '+(StarfallShipWalk8E.zones.find(z=>z.id===id)?.label||'Service corridor')+' · X TO INTERACT';})():truckOccupied?'X / CLICK TO EXIT THE TRUCK':eva?rampTransition?(rampTransition.kind==='out'?'WALKING DOWN REAR RAMP':'WALKING UP REAR RAMP'):roverExitMove?'STEPPING AWAY FROM TRUCK':(roverBody===nearest&&roverWorldState()&&V.len(V.sub(pos,roverWorldState().position))<24?'SCIENCE ROVER: PROGRAM ONLY · TRUCK: APPROACH AND PRESS X':'EVA · X NEAR TRUCK TO DRIVE · SCIENCE ROVER IS UNCREWED'):landed?'HOLD S TO WALK DOWN THE RAMP · SPACE TO LAUNCH':'';
 $('status-text').textContent=solarWarning?'CORONAL WARNING · THERMAL LOAD '+Math.round(heat)+'% · PHOTOSPHERE IS SOLID':truckOccupied?'TRUCK · W/S DRIVE · A/D STEER · X OR CLICK TO EXIT · BATTERY '+Math.round(truckBatteryJ/44e6*100)+'%':eva?'EVA · SKY LOOK · X NEAR TRUCK · SCIENCE ROVER IS UNCREWED':landed?'SHIP LANDED · SPACE TO TAKE OFF · HOLD S TO WALK DOWN RAMP':warp?'WARP CRUISE · RELEASE SHIFT TO EXIT · G ALIGNS':'LEFT DRAG STEER · RIGHT DRAG LOOK · SCROLL ZOOM · F CENTRE CAMERA';
 if(phase!==nearPhase){nearPhase=phase;if(phase==='ATMOSPHERIC ENTRY')showToast('Atmospheric entry · deceleration engaged');if(phase==='LOW ATMOSPHERE')showToast('Surface acquired · descend to land');if(phase==='STELLAR CORONA')showToast('CORONAL WARNING · stellar radiation increasing');}
 const goal=siteWaypoint?V.add(siteWaypoint.planet.position,V.mul(V.rot(siteWaypoint.dir,siteWaypoint.planet.spinAxis||[0,1,0],siteWaypoint.planet.spinAngle||0),siteWaypoint.planet.radius+8)):target.position,delta=V.sub(goal,pos),dist=V.len(delta),bearing=V.dot(V.norm(delta),forward);
 $('waypoint-label').textContent=truckOccupied?'TRUCK / '+body.name+' · PRESS X TO EXIT':eva?'EVA / '+body.name+' · WALK INTO REAR RAMP TO BOARD':landed?'SURFACE / '+body.name:siteWaypoint?'◆ '+siteWaypoint.name.toUpperCase()+' · '+formatDistance(dist):'✦ '+target.name.toUpperCase()+' · '+formatDistance(dist)+(bearing<.75?' · G TO ALIGN':'');
 $('entry-flash').style.opacity=String(altitude<650&&altitude>65?V.clamp((V.len(vel)-135)/600,0,.44)*Math.sin(performance.now()*.005)**2:0);
 if(lastPlanetId!==body.id){lastPlanetId=body.id;updateBodyUI();}
}
// LW05 local rigid-body contact approximation: never teleport, never edit the
// existing galaxy or orbit data. Real 3D rocks have authoritative hit radii.
let debrisLastCheckMS=0,debrisLastToastMS=-1e10,debrisLastContactS=-1e10,latestDebrisWarning=null;
function updateDebrisHazards(now){
 const D=window.StarfallDebrisLW05;
 if(!D||eva||landed||warp||truckOccupied||busy()||now-debrisLastCheckMS<65)return;
 debrisLastCheckMS=now;
 const rocks=D.nearby(galaxy,pos,simTime,520),risk=D.proximity(rocks,pos,4,nearest?.kind==='asteroid'?nearest.id:null);
 latestDebrisWarning=risk;
 if(!risk)return;
 if(risk.clearance<150&&now-debrisLastToastMS>11000){
  debrisLastToastMS=now;
  showToast(risk.clearance<0?'ASTEROID IMPACT · collision impulse applied':
   'DEBRIS PROXIMITY · '+Math.max(0,Math.round(risk.clearance))+' scene units clearance');
 }
 if(!risk.collision||simTime-debrisLastContactS<.4)return;
 const rock=rocks.find(x=>x.id===risk.rockId);
 if(!rock)return;
 // A selected major asteroid is a legitimate landing surface, not a collision hazard.
 if(rock.landable&&nearest?.kind==='asteroid'&&nearest.id===rock.id&&altitude<110)return;
 const outward=V.norm(V.sub(pos,rock.position));
 pos=V.add(rock.position,V.mul(outward,rock.radius+4.5));
 const incoming=V.dot(vel,outward);
 if(incoming<0)vel=V.sub(vel,V.mul(outward,incoming*1.25));
 if(engState?.vMS){const speed=P.SCENE_METERS_PER_UNIT;engState.vMS=V.mul(vel,speed);engState.rM=V.mul(V.sub(pos,nearest.position),speed);}
 debrisLastContactS=simTime;
 const ship=vehicleStore.get('ship'),previous=ship?.state;
 if(previous&&Number.isFinite(previous.health)){
  vehicleStore.update('ship',{...previous,health:Math.max(0,previous.health-Math.min(.12,.02+V.len(vel)*.00015))});
 }
}
let fpsStamp=performance.now();
function loop(now){const dt=Math.min(Math.max((now-lastTime)/1000,0),.04),perf=window.StarfallIntegration,started=perf?.enabled?performance.now():0;lastTime=now;
 if(graphicsLost){requestAnimationFrame(loop);return;}
 shipThrusting=false;
 try{if(!busy()){updateVehicleSystems(dt);updatePhysics(dt);if(!document.hidden)probeTick(Math.min(4,dt*timeScale));updateDebrisHazards(now);asteroidMiningAdvanceLW07(dt);if(window.StarfallScienceUI?.tick)window.StarfallScienceUI.tick(dt,timeScale);if(window.StarfallOutpostUI?.tick)window.StarfallOutpostUI.tick(dt,timeScale);if(window.StarfallRuinsUI?.tick)window.StarfallRuinsUI.tick(dt,timeScale);if(window.StarfallInteriorsUI?.tick)window.StarfallInteriorsUI.tick(dt,timeScale);if(window.StarfallEventsUI?.tick)window.StarfallEventsUI.tick(dt,timeScale);if(window.StarfallLaunchUI?.tick)window.StarfallLaunchUI.tick(dt,timeScale);window.StarfallMissionOperationsUI?.advanceTo(simTime);if(scan&&(nearest!==scan.planet||warp)){
   scan=null;$('scan-fill').style.width='0%';$('scan-note').textContent='Signal lost. Restart survey.';updateSurveyUI();
  }
  if(scan){scan.progress=Math.min(1,scan.progress+dt/2.2);$('scan-fill').style.width=(scan.progress*100).toFixed(1)+'%';if(scan.progress>=1)finishScan();}}
  const afterUpdate=started?performance.now():0;
  const camera=cameraState(dt),ship=shipWorldState(),rover=roverWorldState();lastPickingCamera=camera;
  const rad=nearest?V.norm(V.sub(pos,nearest.position)):[0,1,0];
  const portraitBase=eva&&!interiorState&&nearest&&nearest.landable?V.add(nearest.position,V.mul(rad,nearest.radius+groundHeight(evaLocal||V.rot(rad,nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0)),nearest)+(swimming?Math.max(.03,(window.StarfallHydrosphereLW04?.material(nearest,GALAXY_SEED)?.seaLevelOffsetScene||2.1)-swimDepthScene-1.7):truckOccupied?3.4:.25)+rampLift+(eva&&!truckOccupied&&!rampTransition&&(keys.has('KeyW')||keys.has('KeyS'))?.10*Math.abs(Math.sin(performance.now()*.013)):0))):null;
  const column=nearest?.type==='Gas Giant'&&altitude<400?probeContext().read(0):null;
  renderer.render({camera,giantColumn:column,shipThrusting:shipThrusting&&!warp&&!landed&&!eva&&!truckOccupied&&!shipWalking8e,shipBoost:!engEnabled&&(keys.has("ShiftLeft")||keys.has("ShiftRight")),swimming:swimming&&swimDepthScene>=.001,weather:!interiorState&&nearest?.landable&&altitude<600?StarfallEvents.evaluate(nearest,V.rot(V.norm(V.sub(pos,nearest.position)),nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0)),simTime,GALAXY_SEED):null,position:pos,viewerPosition:pos,shipPosition:ship.position,hidePlayerShip:shipWalking8e||camMode===1&&!eva&&!truckOccupied,shipWalkInterior:shipWalking8e,hidePlayerTruck:camMode===1&&truckOccupied,lightPosition:eva?pos:ship.position,headlampForward:eva?evaForward:forward,shipForward:eva?ship.forward:forward,shipUp:eva?ship.up:up,roverPosition:rover?.position||null,roverForward:rover?.forward||null,roverUp:rover?.up||null,truckPosition:truckWorldState()?.position||null,truckForward:truckWorldState()?.forward||null,truckUp:truckWorldState()?.up||null,miningRig8D:!!mining8d.active&&miningContext8D().truckPresent,extraRovers:window.StarfallLaunchUI?.sceneRovers()||[],satellites:window.StarfallLaunchUI?.sceneSatellites()||[],rockets:window.StarfallLaunchUI?.sceneRockets()||[],avatarBase:shipWalking8e&&camMode!==1?shipWalkWorld8E(-1.0):eva&&!truckOccupied&&!interiorState?portraitBase:null,
 avatarUp:shipWalking8e?ship.up:rad,avatarForward:shipWalking8e?shipWalkHeading8E():evaForward,avatarWalking:!!(rampTransition||roverExitMove||keys.has('KeyW')||keys.has('KeyS')||keys.has('ArrowUp')||keys.has('ArrowDown')),avatarSpeed:keys.has('ShiftLeft')||keys.has('ShiftRight')?1.7:1,avatarDelta:dt,nearest,altitude,impactEvent:currentImpactEvent,headlights,infrastructure:window.StarfallOutpostUI?.scene()||[],ruins:window.StarfallRuinsUI?.scene()||[],ecology:!interiorState?(window.StarfallEcologyUI?.scene()||[]):[],interior:interiorState?(()=>{const site=interiorState.site,body=nearest,worldUp=V.rot(site.local,body.spinAxis||[0,1,0],body.spinAngle||0);return{kind:interiorState.kind||'ruin',siteId:site.id,tier:site.tier,site,position:V.add(body.position,V.mul(worldUp,body.radius+site.height)),up:worldUp,forward:V.rot(V.mul(interiorState.basis.forward,-1),body.spinAxis||[0,1,0],body.spinAngle||0)};})():null});window.StarfallImagingUI7F?.tick?.(dt*timeScale);if(renderer.terrainDebugEnabled&&now-(window.__terrainDebugAt||0)>260){window.__terrainDebugAt=now;const d=renderer.terrainDiagnostics();const tag=$('terrain-debug');if(tag){tag.hidden=false;tag.textContent='TERRAIN / FIXED TILES\n'+JSON.stringify(d,null,2);}}else if(!renderer.terrainDebugEnabled){const tag=$('terrain-debug');if(tag&&!tag.hidden)tag.hidden=true;}
 StarfallFrameTrial.frame(now,renderer);
 if($('visual-panel').open){
  $('visual-report').textContent=renderer.outputMode+' · '+canvas.width+' × '+canvas.height;
  if(pendingShot){
   pendingShot=false;
   const url=canvas.toDataURL('image/png');
   $('view-shot').src=url;$('view-download').href=url;
   $('view-shot').hidden=$('view-download').hidden=false;
  }
 }
 if(started)perf.recordFrame(now,performance.now()-started,afterUpdate-started,renderer,galaxy,simTime,timeScale);frames++;frameClock=(now-fpsStamp)/1000;
  if(frameClock>2.4){fps=frames/frameClock;frames=0;frameClock=0;fpsStamp=now;if(fps<38&&renderer.pixelRatio>.7){renderer.pixelRatio=Math.max(.7,renderer.pixelRatio-.12);renderer.resize();}else if(fps>56&&renderer.pixelRatio<renderer.dprTarget){renderer.pixelRatio=Math.min(renderer.dprTarget,renderer.pixelRatio+.1);renderer.resize();}}
  window.StarfallAssetUI7A1?.tick();if(window.StarfallAssetUI7A1?.hasWorldSelection&&now-lastAssetHighlightAt>160){lastAssetHighlightAt=now;window.StarfallAssetUI7A1.syncHighlight({...camera,fov:renderer.fov},canvas,assetPickCandidates());}refreshHUD(dt);if(now-lastSave>4000){lastSave=now;saveFlight();}
 }catch(e){console.error('Starfall frame failed:',e);$('status-text').textContent='GRAPHICS / FLIGHT ERROR: '+String(e.message).slice(0,85);}requestAnimationFrame(loop);}
canvas.addEventListener('webglcontextlost',event=>{
 event.preventDefault();graphicsLost=true;keys.clear();dragging=false;
 showToast('Graphics interrupted · simulation paused');
});
canvas.addEventListener('webglcontextrestored',()=>{
 try{
  // All previous GPU objects are invalid, including terrain and shader caches.
  const fresh=new Renderer(canvas,galaxy);
  fresh.terrainDebugEnabled=renderer.terrainDebugEnabled;
  renderer=fresh;applyResolution();keys.clear();lastTime=performance.now();graphicsLost=false;
  showToast('Graphics restored');
 }catch(error){console.error(error);showToast('Graphics recovery failed · reload to restore your save');}
});
const graphics=$('visual-mode');
$('visual-resolution').appendChild($('render-cap').parentElement);
try{
 const mode=localStorage.getItem('starfall-optics');
 if(['classic','balanced','cinema'].includes(mode))graphics.value=mode;
}catch{}
graphics.onchange=()=>{
 applyResolution();
 try{localStorage.setItem('starfall-optics',graphics.value);}catch{}
};
$('visual-open').onclick=()=>{controls.clear();$('visual-panel').showModal();};
$('visual-close').onclick=()=>$('visual-panel').close();
let pendingShot=false;
$('view-take').onclick=()=>{pendingShot=true;};
const guide=[
 'Use Mission → Navigate → Star Chart. Pick a system, expand it and select a destination. The course label shows distance.',
 'Align with G. Hold W for thrust, S to brake, or Shift and W for warp in open space. V switches between the cockpit and chase camera.',
 'Release boost on approach. Descend with C and climb with Space. After touchdown, the crew ramp opens for EVA. Walk back up the ramp to board.',
 'Search the chart for comet. Use the EVA multitool spectrometer after landing. Extract ice beside the surveyed deposit and carry the pouch back to the ship.',
 'At a gas giant, coast 120–200 km above the clouds. Open Mission → Explore → Atmospheric Probe to check hardware, radio and power.',
 'Open Mission → Records for backups and the field manual. Replay this guide any time from Navigate.'
];
let guideIndex=0;
function showGuide(){
 $('guide-count').textContent=(guideIndex+1)+' / '+guide.length;
 $('guide-body').textContent=guide[guideIndex];
 $('guide-back').disabled=guideIndex===0;
 $('guide-next').textContent=guideIndex===guide.length-1?'Finish':'Next';
}
$('guide-open').onclick=()=>{controls.clear();guideIndex=0;showGuide();$('guide-panel').showModal();};
$('guide-next').onclick=()=>{if(guideIndex===guide.length-1)$('guide-panel').close();else{guideIndex++;showGuide();}};
$('guide-back').onclick=()=>{guideIndex=Math.max(0,guideIndex-1);showGuide();};
$('guide-skip').onclick=()=>$('guide-panel').close();
const visualPresets={low:['classic','0.75'],medium:['classic','1'],high:['balanced','1.4'],ultra:['cinema','2']};
$('visual-preset').onchange=()=>{
 const preset=visualPresets[$('visual-preset').value];
 if(!preset)return;
 graphics.value=preset[0];$('render-cap').value=preset[1];
 graphics.onchange();resolution.onchange();
};
function applyResolution(){
 const selected=Object.keys(visualPresets).find(k=>visualPresets[k][0]===graphics.value&&visualPresets[k][1]===$('render-cap').value);
 $('visual-preset').value=selected||'custom';
 renderer.economy=selected==='low';
 renderer.quality=graphics.value;
 if(renderer.quality==='classic')renderer.optics?.clear();
 const cap=Number($('render-cap').value)||1.4;
 renderer.pixelRatio=renderer.dprTarget=Math.min(devicePixelRatio||1,cap);
 renderer.resize();
}
const resolution=$('render-cap');
try{const saved=localStorage.getItem('starfall-render-cap');if(['0.75','1','1.4','2'].includes(saved))resolution.value=saved;}catch{}
resolution.onchange=()=>{
 applyResolution();
 try{localStorage.setItem('starfall-render-cap',resolution.value);}catch{}
};
applyResolution();
addEventListener('resize',()=>renderer.resize());addEventListener('pagehide',saveFlight);
refreshAsteroidActors(true);if(!(landed&&nearest?.kind==='asteroid'))nearest=nearestBodyAt(pos).planet||first;let initial=surfaceData(nearest,pos);altitude=initial.distance-nearest.radius-initial.height;
if(landed){if(!shipBody){shipBody=nearest;shipLocal=groundLocal?[...groundLocal]:null;shipForwardVec=[...forward];shipUpVec=[...up];}if(nearest.kind!=='asteroid')placeRoverNearShip();
 const tp=saved?.truckPose;if(truckBody===nearest&&truckLocal&&tp?.bodyId===nearest.id&&Array.isArray(tp.local)&&tp.local.length===3&&tp.local.every(Number.isFinite)){truckLocal=V.norm(tp.local);if(Array.isArray(tp.forward)&&tp.forward.length===3&&tp.forward.every(Number.isFinite))truckForwardVec=V.norm(tp.forward);truckBatteryJ=V.clamp(Number(tp.batteryJ)||0,0,44e6);truckLights=tp.lights!==false;truckCargo=V.clamp(Number(tp.cargo)||0,0,800);truckChargeReadyAtS=Number.isFinite(tp.chargeReadyAtS)?Math.max(0,tp.chargeReadyAtS):0;if(tp.recovery&&Array.isArray(tp.recovery.destination)&&tp.recovery.destination.length===3&&tp.recovery.destination.every(Number.isFinite)&&Number.isFinite(tp.recovery.remainingWorkJ))winch7d=StarfallFieldServiceT12.restore(tp.recovery,nearest.id);}
 const pose=saved?.roverPose;if(roverBody===nearest&&roverLocal&&pose?.bodyId===nearest.id&&Array.isArray(pose.local)&&pose.local.length===3&&pose.local.every(Number.isFinite)){
  roverLocal=V.norm(pose.local);const f=pose.forward;if(Array.isArray(f)&&f.length===3&&f.every(Number.isFinite)&&V.len(f)>.001)roverForwardVec=V.norm(f);
 }
 exitShip();if(nearest.kind==='asteroid'&&saved?.tetherBody===nearest.id)safetyLine={bodyId:nearest.id,length:60};}
updateBodyUI();setTimeout(()=>$('boot').classList.add('ready'),170);requestAnimationFrame(loop);
// Update 4 surface adapter. Never replaces flight, camera, rendering or boarding controls.
// 9G: only a powered, landed, nearby ship can recharge the EVA scanner.
// This is a genuine debit of original vehicle energyJ; never use a free
// presentation-only battery. The operator must be in EVA at the crew ship.
function multitoolRecharge9G(requestedJ){
 if(!Number.isFinite(requestedJ)||requestedJ<=0)throw Error('Invalid scanner recharge request');
 const ctx=outpostContext(),b=ctx.body;
 if(!ctx.landed||!ctx.eva||truckOccupied||manufacturedOccupied8G||!b||shipBody!==b||!shipLocal||!ctx.local)
  throw Error('Recharge requires EVA beside the landed ship');
 if(StarfallEcology.arc(ctx.local,shipLocal,b.radius)>30)
  throw Error('Recharge at the ship within 30 scene units');
 const craft=vehicleStore.get('ship'),energy=craft.state.energyJ;
 if(!craft.state.powerEnabled)throw Error('Switch on ship power before charging the scanner');
 const available=Math.max(0,energy-15000); // keep life-support emergency reserve
 const transfer=Math.min(35000,requestedJ,available);
 if(transfer<1)throw Error('Insufficient ship energy for scanner recharge');
 vehicleStore.update('ship',{...craft.state,energyJ:energy-transfer});
 persistVehicles();saveFlight();
 return transfer;
}
function scienceContext(){const body=nearest,foot=eva&&!truckOccupied;
 const local=foot&&evaLocal?evaLocal:truckOccupied&&truckBody===body&&truckLocal?truckLocal:roverBody===body&&roverLocal?roverLocal:groundLocal;
 return{seed:GALAXY_SEED,body,bodyId:body?.id,simTime,local,mode:foot?'EVA':truckOccupied?'TRUCK':landed?'LANDED':'FLIGHT',altitudeM:foot?.6:truckOccupied?1.0:landed?SHIP_CLEARANCE:Math.max(0,altitude)*P.SCENE_METERS_PER_UNIT,roverLocal:roverBody===body?roverLocal:null,roverOccupied:false,roverExists:roverBody===body&&!!roverLocal,truckOccupied,landed,energy:vehicleStore.get('rover').state.energyJ,roverStats:vehicleStore.get('rover').stats,roverState:vehicleStore.get('rover').state,roverPowerEnabled:vehicleStore.get('rover').state.powerEnabled};}
function acquireFieldReading(instrument,nonce=0,fromRover=false){const data=scienceContext(),info=StarfallFieldScience.INSTRUMENTS[instrument];
 if(!data.body?.landable||!data.landed)throw Error('Land on a solid body before sampling');
 if(!fromRover&&!(eva||truckOccupied))throw Error('Leave the ship to use the instrument');
 if(fromRover&&!data.roverExists)throw Error('Rover must be on this body');
 if(fromRover&&!Vehicles.allowsInstrument(vehicleStore.get('rover').definition,instrument))throw Error('T15 installed rover sensor suite does not carry '+instrument+'; fit a compatible suite at the parked Workbench');
 const st=vehicleStore.get('rover').state;if(fromRover&&st.powerEnabled&&st.loads.instruments===false)throw Error('Rover science power load disabled');
 const point=fromRover?roverLocal:data.local,alt=fromRover?.6:data.altitudeM;
 const result=StarfallFieldScience.sample({body:data.body,seed:GALAXY_SEED,local:point,altitudeM:alt,instrument,simTime,nonce,energyAvailableJ:fromRover&&st.powerEnabled?st.energyJ:Infinity});
 const surfacePoint=point||[0,1,0],biome=BIOMES.classify(data.body,surfacePoint,groundHeight(surfacePoint,data.body),Starfall3D.field(surfacePoint,data.body.seed));
 const rawObservation={...result,...(fromRover?{sourceAssetId:vehicleStore.get('rover').definition.id,probeId:vehicleStore.get('rover').definition.id}:{}),biome:biome.name,biomeModel:'seeded environmental classification; not measured'};
 const detailed=window.StarfallScienceT14?.annotateObservation(rawObservation,{
   spec:window.StarfallScienceT14.sensorSpecs(StarfallFieldScience.INSTRUMENTS)[instrument],
   sourceAssetId:fromRover?vehicleStore.get('rover').definition.id:null,
   calibrated:true,temperatureK:fromRover?st.temperatureK:290,health:fromRover?st.health:1});
 const observation=Object.freeze(detailed||rawObservation);
 if(fromRover&&st.powerEnabled){vehicleStore.update('rover',{...st,energyJ:st.energyJ-result.powerJ});persistVehicles();}
 return observation;
}
function roverAutonomyPosition(){if(!roverLocal||roverBody!==nearest)return null;return{bodyId:roverBody.id,local:[...roverLocal],forward:V.rot(roverForwardVec,roverBody.spinAxis||[0,1,0],-(roverBody.spinAngle||0)),radius:roverBody.radius};}
function roverDestination(forwardDistance,rightDistance){if(!roverLocal||!roverBody)throw Error('No surface rover');return tangentOffsetLocal(roverBody,roverLocal,roverForwardVec,forwardDistance,rightDistance);}
function driveRoverToward(dest,dt){if(!roverLocal||!roverBody||roverBody!==nearest)return Infinity;
 const start=V.norm(roverLocal),next=V.norm(dest),cos=V.clamp(V.dot(start,next),-1,1),distance=Math.acos(cos)*roverBody.radius;
 if(distance<.0001)return 0;
 const worldRad=V.norm(V.rot(start,roverBody.spinAxis||[0,1,0],roverBody.spinAngle||0)),worldGoal=V.norm(V.rot(next,roverBody.spinAxis||[0,1,0],roverBody.spinAngle||0));
 const tangent=V.norm(V.sub(worldGoal,V.mul(worldRad,V.dot(worldGoal,worldRad))));
 const config=vehicleStore.get('rover'),power=config.state.powerEnabled?(engineeringSystemReport.rover?.draws.drive>0):true;
 if(!power)return distance;
 const trial=StarfallRoverDynamics.sixWheels({body:roverBody,local:start,forward:V.rot(tangent,roverBody.spinAxis||[0,1,0],-(roverBody.spinAngle||0)),surfaceHeight:d=>groundHeight(d,roverBody),sceneRadius:roverBody.radius,vehicle:config.stats,gravityMS2:Math.max(.05,roverBody.gravity*9.80665),command:1,dt,enabled:true});
 roverPhysicsReport=trial;if(!trial.safe||trial.speedSceneS<=.001)return distance;
 const weather=window.StarfallMeteorologyLW03?.cell(roverBody,roverLocal,simTime,GALAXY_SEED),
     traction=weather?.precipitationKgM2S>0?Math.max(.45,1-weather.precipitationKgM2S*110):weather?.regime==='dust'?.85:1,
     traveled=Math.min(distance,trial.speedSceneS*traction*Math.max(0,Math.min(dt,.05)));
 roverLocal=V.norm(V.mix(start,next,traveled/Math.max(distance,1e-6)));
 roverForwardVec=tangent;return Math.max(0,distance-traveled);
}
function science4SetPhysics(on){science4Settings.roverPhysics=!!on;SF.save({science4Settings:{...science4Settings}});}
function outpostContext(){const body=nearest;const local=eva&&evaLocal?evaLocal:roverBody===body&&roverLocal?roverLocal:groundLocal;
 return{body,bodyId:body?.id,landed,eva:eva&&!truckOccupied&&!manufacturedOccupied8G,truckOccupied,local,shipLocal:shipBody===body?shipLocal:null,roverLocal:roverBody===body?roverLocal:null,position:[...pos],up:[...up],forward:[...(eva?evaForward:forward)],time:simTime};}
function refineryContext8E(){
 const ship=vehicleStore.get('ship'),room=shipWalking8e?StarfallShipWalk8E.room(shipWalkAt8e.x,shipWalkAt8e.z):null;
 const local=shipBody&&nearest===shipBody&&landed;
 const near=local&&(room==='fabrication'||(eva&&!truckOccupied&&!shipWalking8e&&
  V.len(V.sub(pos,shipWorldState().position))<50));
 return {bodyId:nearest?.id||null,shipLanded:!!local,operatorNear:!!near,workshopRoom:room,
  workshopInstalled:modularShip8e.describe('fabrication').status==='INSTALLED',
  powerEnabled:ship.state.powerEnabled&&ship.state.loads?.avionics!==false,
  energyJ:Math.max(0,ship.state.energyJ),active:refinery8e.active};
}
function refineryQuote8E(mode){
 return StarfallRefinery8E.quote(mode,materials8a.snapshot(),StarfallMining8D.SHIP,StarfallMining8D.SHIP,refinery8e.receipts);
}
function refineryStart8E(mode){
 const c=refineryContext8E();if(!c.operatorNear)throw Error('Approach landed ship workshop or walk to fabrication room');
 const job=refinery8e.start({mode,materials:materials8a.snapshot(),sourceContainerId:StarfallMining8D.SHIP,
  outputContainerId:StarfallMining8D.SHIP,shipLanded:c.shipLanded,shipBodyId:c.bodyId,
  workshopInstalled:c.workshopInstalled,powerEnabled:c.powerEnabled,batteryJ:c.energyJ});
 saveFlight();return job;
}
function refineryCancel8E(){if(!refinery8e.cancel())return false;saveFlight();return true;}
function refineryAdvance8E(elapsed){
 const a=refinery8e.active;if(!a)return;
 const c=refineryContext8E(),enabled=c.shipLanded&&c.bodyId===a.bodyId&&c.workshopInstalled&&c.powerEnabled;
 if(!enabled)return;
 try{
  const ship=vehicleStore.get('ship'),step=refinery8e.step(Math.min(elapsed,10),ship.state.energyJ,true);
  if(step.usedJ>0){
   vehicleStore.update('ship',{...ship.state,energyJ:Math.max(0,ship.state.energyJ-step.usedJ)});
   refinerySaveSeconds8E+=Math.min(elapsed,10);
  }
  if(step.completed){
   const result=refinery8e.commit(materials8a.snapshot(),StarfallTransformation8E.create(transformation8e.snapshot()));
   const nextMaterials=StarfallMaterials8A.create(result.materials);
   materials8a=nextMaterials;transformation8e=StarfallTransformation8E.create(result.transformations);
   saveFlight();refinerySaveSeconds8E=0;
   showToast('8E · '+result.receipt.productKg.toFixed(2)+' kg '+result.receipt.product+' recovered from '+result.receipt.inputKg+' kg ore');
  }else if(refinerySaveSeconds8E>=2){saveFlight();refinerySaveSeconds8E=0;}
 }catch(error){console.warn('8E refinery paused:',error);/* Preserve input and paid energy. User can cancel or correct stock. */}
}
function industrialConstruction8E(front=24,right=0){
 const holder=StarfallMining8D.SHIP;
 return materials8a.inventory(holder).filter(l=>StarfallIndustrialSite8E.KITS[l.materialId]).map(l=>{
  try{return {...StarfallIndustrialSite8E.quote({
   kitLotId:l.id,materials:materials8a.snapshot(),physical:physical8a.serialize(),shipContainerId:holder,
   bodyId:outpostContext().bodyId,bodyRadius:nearest?.radius||1,
   local:outpostOffset(front,right),shipLocal:shipLocal||[0,1,0],operatorLocal:evaLocal||[0,1,0]}),ready:true};}
  catch(e){return {kitLotId:l.id,materialId:l.materialId,ready:false,reason:e.message};}
 });
}
function industrialInstall8E(kitLotId,front=24,right=0){
 const c=outpostContext(),power=vehicleStore.get('ship');
 if(!c.landed||!c.eva||!c.body?.landable||shipBody!==c.body||!shipLocal||
    !power.state.powerEnabled)throw Error('Exit a landed powered ship before surface facility construction');
 if(!Number.isFinite(front)||!Number.isFinite(right)||Math.hypot(front,right)>73)
  throw Error('Industrial position exceeds ship umbilical');
 const local=outpostOffset(front,right),holder=StarfallMining8D.SHIP;
 // Reuse legacy outpost footprint protection; an industrial plant must never clip
 // into an existing hab, solar farm, storage node or launch pad.
 const outpostItems=window.StarfallOutpostUI?.store?.items||[];
 for(const other of outpostItems){
  if(other.bodyId!==c.bodyId)continue;
  const size=window.StarfallOutposts?.SPECS?.[other.kind]?.radius||8;
  const k=StarfallIndustrialSite8E.KITS[materials8a.inventory(holder).find(l=>l.id===kitLotId)?.materialId];
  if(k&&Math.acos(Math.max(-1,Math.min(1,local.reduce((a,v,i)=>a+v*other.local[i],0))))*
       c.body.radius < k.radiusScene+size+2)
   throw Error('Industrial site overlaps an existing outpost structure');
 }
 const quote=StarfallIndustrialSite8E.quote({materials:materials8a.snapshot(),physical:physical8a.serialize(),
  shipContainerId:holder,kitLotId,bodyId:c.bodyId,bodyRadius:c.body.radius,local,
  shipLocal,operatorLocal:evaLocal});
 if(power.state.energyJ+1e-7<quote.workJ)throw Error('Insufficient ship battery for facility erection');
 const serial=physical8a.serialize().transfers.filter(t=>t.id?.startsWith('plant8e:')).length+1;
 let number=serial;
 while(physical8a.get('facility8e:'+number))number++;
 const operationId='plant8e:'+number,assetId='facility8e:'+number;
 const result=StarfallIndustrialSite8E.install({jobId:operationId,assetId,materials:materials8a.snapshot(),
  physical:physical8a.serialize(),shipContainerId:holder,kitLotId,bodyId:c.bodyId,local,
  bodyRadius:c.body.radius,shipLocal,operatorLocal:evaLocal,
  energyReceipt:{operationId,sourceId:'ship-main:engineering-battery',usedJ:quote.workJ}});
 const materials=StarfallMaterials8A.create(result.materials),assets=StarfallPhysical8A.create(result.physical);
 materials8a=materials;physical8a=assets;
 vehicleStore.update('ship',{...power.state,energyJ:power.state.energyJ-quote.workJ});
 saveFlight();showToast('8E · '+result.machine.type+' erected from physical kit');
 return result.receipt;
}
function assemblyContext8G(){
 const c=outpostContext(),ship=vehicleStore.get('ship');
 return {bodyId:c.bodyId,landed:!!c.landed,eva:!!c.eva&&!truckOccupied&&!shipWalking8e,
  powered:!!ship.state.powerEnabled,energyJ:Math.max(0,ship.state.energyJ),
  padIds:physical8a.list().filter(a=>a.type==='industrial_plant'&&a.state?.station==='vehicle_assembly'&&
   a.location?.kind==='surface'&&a.location.bodyId===c.bodyId).map(a=>a.id)};
}
function assemblyQuote8G(blueprintId,facilityId){
 const c=assemblyContext8G();
 if(!['truck','science_rover'].includes(blueprintId))throw Error('Unsupported 8G surface vehicle blueprint');
 if(!c.landed||!c.eva||!c.powered||!shipLocal||!evaLocal)throw Error('Land, power ship and walk EVA to assembly site');
 const facility=physical8a.get(facilityId);
 if(!facility||facility.location?.kind!=='surface'||facility.location.bodyId!==c.bodyId)
  throw Error('Selected assembly pad not on this world');
 const arc=(a,b)=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(a),V.norm(b)))))*nearest.radius;
 if(arc(evaLocal,facility.location.local)>35||arc(shipLocal,facility.location.local)>80)
  throw Error('Operator >35 m or ship power umbilical >80 m from assembly pad');
 return StarfallVehicleAssemblyContract8G.create(vehicleAssembly8g.snapshot()).quote({
  jobId:'vehicle8g:preview',blueprintId,facilityId,containerId:StarfallMining8D.SHIP,bodyId:c.bodyId,
  local:facility.location.local,materials:materials8a.snapshot(),physical:physical8a.serialize(),
  powerReceipt:{operationId:'vehicle8g:preview',status:'COMMITTED',sourceId:'ship-main:engineering-battery',usedJ:200000}});
}
function assemblyStage8G(blueprintId,facilityId){
 const q=assemblyQuote8G(blueprintId,facilityId),c=assemblyContext8G();
 if(!q.ready)throw Error('Missing manufactured parts: '+q.shortages.map(x=>x.materialId+' '+x.missingKg.toFixed(2)+' kg').join(', '));
 if(c.energyJ<200000)throw Error('Assembly requires 200000 J of real ship battery energy');
 const facility=physical8a.get(facilityId),all=physical8a.list();let n=1;
 while(all.some(x=>x.id==='vehicle8g:'+n)||vehicleAssembly8g.snapshot().receipts.some(x=>x.id==='vehicle8g:'+n))n++;
 const jobId='vehicle8g:'+n;
 // Finished frame must occupy its own collision footprint, never the assembly
 // pad's center. Search a few deterministic tangent offsets; no asset is moved
 // or matter consumed unless a clear surface destination exists.
 const surfaceAssets=all.filter(a=>a.location?.kind==='surface'&&a.location.bodyId===c.bodyId);
 const separation=(a,b)=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(a),V.norm(b)))))*nearest.radius;
 let assemblyLocal=null;
 for(const [front,right] of [[20,0],[-20,0],[0,20],[0,-20],[29,12],[-29,-12]]){
  const local=tangentOffsetLocal(nearest,facility.location.local,shipForwardVec||forward,front,right);
  if(separation(local,facility.location.local)<15)continue;
  if(shipLocal&&separation(local,shipLocal)<27)continue;
  if(surfaceAssets.some(a=>Array.isArray(a.location.local)&&
   separation(local,a.location.local)<(a.type==='industrial_plant'||a.type==='industrial_vessel'?16:14)))continue;
  assemblyLocal=local;break;
 }
 if(!assemblyLocal)throw Error('No clear chassis assembly bay: move plant or other equipment first');
 const output=vehicleAssembly8g.stage({jobId,blueprintId,facilityId,containerId:StarfallMining8D.SHIP,
  bodyId:c.bodyId,local:assemblyLocal,materials:materials8a.snapshot(),
  physical:physical8a.serialize(),powerReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:200000}});
 // Validate all next ledgers before modifying runtime state. This is one synchronous
 // transaction, followed by durable save; no new truck may enter legacy controls.
 const newMaterials=StarfallMaterials8A.create(output.materials);
 const newPhysical=StarfallPhysical8A.create(output.physical);
 const ship=vehicleStore.get('ship');
 if(ship.state.energyJ<200000)throw Error('Battery energy changed before commit');
 materials8a=newMaterials;physical8a=newPhysical;
 vehicleAssembly8g=StarfallVehicleAssemblyContract8G.create(output.assembly);
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-200000});
 saveFlight();showToast('8G · Manufactured non-operational '+blueprintId+' frame '+jobId);
 return output.receipt;
}
function manufacturedWorld8G(asset){
 const b=galaxy.byId.get(asset?.location?.bodyId);
 if(!b||asset.location.kind!=='surface'||!Array.isArray(asset.location.local))return null;
 const axis=b.spinAxis||[0,1,0],dir=V.norm(V.rot(asset.location.local,axis,b.spinAngle||0));
 const h=groundHeight(asset.location.local,b);
 const tangent=V.norm(V.sub(asset.state?.forward||[0,0,1],V.mul(dir,V.dot(asset.state?.forward||[0,0,1],dir))));
 return{body:b,up:dir,forward:V.len(tangent)>.01?tangent:V.norm(V.cross([1,0,0],dir)),
  position:V.add(b.position,V.mul(dir,b.radius+h+2.5))};
}
function activateManufactured8G(assetId){
 const c=assemblyContext8G(),asset=physical8a.get(assetId),ship=vehicleStore.get('ship');
 if(!c.landed||!c.eva||!c.powered||manufacturedOccupied8G||!asset||asset.type!=='vehicle_frame'||
  asset.location?.kind!=='surface'||asset.location.bodyId!==c.bodyId)throw Error('Land, power ship and approach an unfinished frame on EVA');
 const w=manufacturedWorld8G(asset);if(!w||V.len(V.sub(pos,w.position))>35)throw Error('Move within 35 scene units of the frame');
 if(!shipLocal||Math.acos(Math.max(-1,Math.min(1,V.dot(asset.location.local,shipLocal))))*nearest.radius>80)
  throw Error('Frame calibration needs ship power within 80 scene units');
 const facilityId=asset.state?.facilityId,facility=physical8a.get(facilityId);
 if(!facility||facility.location?.bodyId!==c.bodyId||facility.state?.station!=='vehicle_assembly')
  throw Error('Original physical assembly pad not available for commissioning');
 const cost=StarfallVehicleActivation8G.WORK_J;if(ship.state.energyJ<cost)throw Error('2.5 MJ ship battery charge required');
 const result=StarfallVehicleActivation8G.activate({assetId,physical:physical8a.serialize(),
  assembly:vehicleAssembly8g.snapshot(),bodyId:c.bodyId,facilityId,
  powerReceipt:{operationId:'activate:'+assetId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:cost}});
 physical8a=StarfallPhysical8A.create(result.physical);
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-cost});
 saveFlight();showToast('8G · LOW SPEED PROTOTYPE COMMISSIONED · walk to its chassis and press X');
 return result.asset;
}
function enterManufactured8G(){
 if(!eva||truckOccupied||manufacturedOccupied8G||interiorState||shipWalking8e||rampTransition)return false;
 for(const asset of physical8a.list()){
  if(asset.type!=='vehicle_frame'||asset.state?.operational!==true||
     asset.location?.kind!=='surface'||asset.location.bodyId!==nearest?.id)continue;
  const w=manufacturedWorld8G(asset);
  if(!w||V.len(V.sub(pos,w.position))>7.5)continue;
  manufacturedOccupied8G=asset.id;evaLocal=[...asset.location.local];evaForward=[...w.forward];
  pos=[...w.position];up=[...w.up];camEye=null;
  roverEntryCooldown=1.2;showToast('8G · '+asset.id+' · W/S drive · A/D steer · SPACE brake · X exit');
  return true;
 }
 return false;
}
function exitManufactured8G(){
 if(!manufacturedOccupied8G)return false;
 const a=physical8a.get(manufacturedOccupied8G),w=manufacturedWorld8G(a);
 manufacturedOccupied8G=null;if(!w)return false;
 const local=tangentOffsetLocal(w.body,a.location.local,w.forward,-5,-7);
 evaLocal=local;const dir=V.norm(V.rot(local,w.body.spinAxis||[0,1,0],w.body.spinAngle||0));
 pos=V.add(w.body.position,V.mul(dir,w.body.radius+groundHeight(local,w.body)+EVA_HEIGHT));
 evaForward=[...w.forward];up=dir;camEye=null;roverEntryCooldown=1.4;
 saveFlight();showToast('8G · exited physical prototype');return true;
}
function manufacturedDrive8G(dt,yaw){
 const a=physical8a.get(manufacturedOccupied8G),w=manufacturedWorld8G(a);
 if(!w||w.body!==nearest||!a.state?.operational){manufacturedOccupied8G=null;return false;}
 const rad=w.up,v=a.state.drive||{},h=a.state.hardware,
  state={schema:1,distanceM:Number.isFinite(a.state.distanceM)?a.state.distanceM:v.distanceM||0,
   speedMS:Number.isFinite(a.state.speedMS)?a.state.speedMS:v.speedMS||0,
   batteryEnergyJ:Number.isFinite(a.state.batteryEnergyJ)?a.state.batteryEnergyJ:v.batteryEnergyJ||0};
 let f=w.forward;
 if(yaw)f=V.norm(V.rot(f,rad,yaw*dt*.75));
 const drive=((keys.has('KeyW')||keys.has('ArrowUp'))?1:0)-((keys.has('KeyS')||keys.has('ArrowDown'))?1:0);
 const brake=keys.has('Space')?1:0;
 const sys=galaxy.byId.get(w.body.systemId),parent=w.body.kind==='moon'?
  galaxy.byId.get(w.body.parentId):null;
 let grav=9.81;
 try{const profile=P.bodyProfile(w.body,parent?
    P.bodyProfile(parent,P.starProfile(sys.star)):P.starProfile(sys.star));
  if(Number.isFinite(profile.mu)&&Number.isFinite(profile.radiusM)&&profile.radiusM>0)
   grav=Math.max(.1,profile.mu/(profile.radiusM*profile.radiusM));
 }catch(_){/* Preserve playable movement when an exotic body profile is unavailable. */}
 const g=grav;
 const dyn=StarfallVehicleDrive8G.create(h,state);
 const result=dyn.step({throttle:drive,brake},
  {gravityMS2:g,slopeRad:0,frictionCoefficient:.65},Math.max(.001,Math.min(.1,dt)));
 const ds=(state.speedMS+result.speedMS)*.5*dt;
 const right=V.norm(V.cross(f,rad)),ang=ds/Math.max(1,w.body.radius+groundHeight(a.location.local,w.body)+2.5);
 const dir=V.norm(V.rot(rad,right,-ang));
 const local=V.rot(dir,w.body.spinAxis||[0,1,0],-(w.body.spinAngle||0));
 const dh=Math.abs(groundHeight(local,w.body)-groundHeight(a.location.local,w.body));
 const moveOk=dh<Math.max(.6,Math.abs(ds)*.5);
 if(moveOk){f=V.norm(V.rot(f,right,-ang));physical8a.setSurface(a.id,w.body.id,local,
  {speedMS:result.speedMS,batteryEnergyJ:result.batteryEnergyJ,distanceM:result.distanceM,forward:f});}
 else physical8a.setSurface(a.id,w.body.id,a.location.local,
  {speedMS:0,batteryEnergyJ:result.batteryEnergyJ,distanceM:state.distanceM,forward:f});
 const updated=manufacturedWorld8G(physical8a.get(a.id));
 pos=updated.position;up=updated.up;evaLocal=physical8a.get(a.id).location.local;
 evaForward=updated.forward;vertical=0;vel=[0,0,0];return true;
}
function fieldRepairContext8G(){
 const c=assemblyContext8G(),ship=vehicleStore.get('ship');
 return{...c,available:physical8a.list().filter(a=>
  StarfallFieldRepair8G.REPAIRS[a.type]&&a.location?.kind==='surface'&&
  a.location.bodyId===c.bodyId&&a.condition<.999).map(a=>({
   id:a.id,type:a.type,condition:a.condition,
   replacement:StarfallFieldRepair8G.REPAIRS[a.type].part,
   workJ:StarfallFieldRepair8G.REPAIRS[a.type].workJ})),
  sourceContainerId:StarfallMining8D.SHIP,shipPowered:!!ship.state.powerEnabled};
}
function fieldRepair8G(assetId){
 const c=fieldRepairContext8G(),asset=physical8a.get(assetId),ship=vehicleStore.get('ship');
 if(!asset||!StarfallFieldRepair8G.REPAIRS[asset.type])throw Error('Select an actual manufactured frame, dry stage, or habitat envelope');
 if(manufacturedOccupied8G||truckOccupied||shipWalking8e||
  !c.landed||!c.eva||!c.powered||!shipLocal||!evaLocal||shipBody!==nearest)
  throw Error('A landed powered ship and astronaut EVA are required for field repairs');
 const old=physical8a.serialize(),seq=(asset.state?.fieldRepairs8g?.length||0)+1;
 let n=seq,jobId='repair8g:'+asset.id+':'+n;
 while(asset.state?.fieldRepairs8g?.some(x=>x.jobId===jobId)){n++;jobId='repair8g:'+asset.id+':'+n;}
 const workJ=StarfallFieldRepair8G.REPAIRS[asset.type].workJ;
 if(ship.state.energyJ<workJ)throw Error('Not enough real ship energy for replacement-part repair');
 const result=StarfallFieldRepair8G.operate({assetId,asset,jobId,materials:materials8a.snapshot(),
  physical:old,containerId:StarfallMining8D.SHIP,bodyId:c.bodyId,bodyRadius:nearest.radius,
  shipLocal,evaLocal,landed:c.landed,eva:c.eva,shipPowered:c.powered,
  powerReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:workJ}});
 const checkedMaterials=StarfallMaterials8A.create(result.materials);
 const checkedPhysical=StarfallPhysical8A.create(result.physical);
 const latest=vehicleStore.get('ship');
 if(latest.state.energyJ<workJ)throw Error('Ship battery debit unavailable');
 materials8a=checkedMaterials;physical8a=checkedPhysical;
 vehicleStore.update('ship',{...latest.state,energyJ:latest.state.energyJ-workJ});
 saveFlight();showToast('8G · paid field repair '+assetId+'; damaged component returned as scrap');
 return result.receipt;
}
function airFractionationContext8G(){
 const c=assemblyContext8G(),ship=vehicleStore.get('ship');
 const all=physical8a.list(),local=all.filter(x=>x.location?.kind==='surface'&&x.location.bodyId===c.bodyId);
 return {...c,plantIds:local.filter(x=>x.type==='industrial_plant'&&
   x.state?.station==='air_fractionation'&&x.condition>=.5&&x.state?.enabled===true)
   .map(x=>x.id),
  vesselIds:local.filter(x=>x.type==='industrial_vessel'&&x.state?.materialId==='nitrogen'&&
   x.condition>=.5).map(x=>x.id),
  powerEnabled:!!ship.state.powerEnabled};
}
function airFractionationInput8G(plantId,vesselId,jobId){
 const c=airFractionationContext8G(),vessel=physical8a.get(vesselId),body=nearest;
 if(!c.landed||!c.eva||!c.powered||!body?.landable||body.kind!=='planet'||
    shipBody!==body||!shipLocal||!evaLocal||manufacturedOccupied8G||truckOccupied||
    shipWalking8e)throw Error('Nitrogen collection requires landed ship and powered nearby EVA on a planet');
 return {jobId,plantId,vesselId,outputContainerId:vessel?.state?.containerId,
  bodyId:body.id,body,galaxy,physical:physical8a.serialize(),
  materials:materials8a.snapshot(),shipLocal,evaLocal,bodyRadius:body.radius,
  shipLanded:c.landed,operatorEVA:c.eva,shipPowered:c.powerEnabled,
  energyReceipt:{operationId:jobId,sourceId:'ship-main:engineering-battery',
   status:'COMMITTED',usedJ:StarfallAirFractionation8G.WORK_J}};
}
function airFractionationQuote8G(plantId,vesselId){
 const c=airFractionationContext8G();
 const q=atmosphere8g.quote(airFractionationInput8G(plantId,vesselId,'air8g:preview'));
 return {...q,powered:c.energyJ>=q.energyJ};
}
function airFractionationCollect8G(plantId,vesselId){
 const c=airFractionationContext8G(),workJ=StarfallAirFractionation8G.WORK_J;
 if(c.energyJ<workJ)throw Error('Insufficient 810 kJ real ship-battery work for compression');
 const prev=atmosphere8g.snapshot();let n=prev.harvests.length+1;
 while(prev.harvests.some(h=>h.id==='air8g:'+n)||materials8a.inventory().some(l=>l.id==='nitrogen:air8g:'+n))n++;
 const jobId='air8g:'+n;
 const result=atmosphere8g.capture(airFractionationInput8G(plantId,vesselId,jobId));
 const checkedMaterials=StarfallMaterials8A.create(result.materials),
   checkedAtmosphere=StarfallAirFractionation8G.create(result.atmosphere),
   ship=vehicleStore.get('ship');
 if(ship.state.energyJ<workJ)throw Error('Ship energy changed before air separation commit');
 materials8a=checkedMaterials;atmosphere8g=checkedAtmosphere;
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-workJ});
 saveFlight();
 showToast('8G · '+result.receipt.nitrogenKg.toFixed(2)+' kg modeled N₂ stored in rated vessel; 810 kJ paid');
 return result.receipt;
}
function habitatHoseContext8G(){
 const ctx=assemblyContext8G(),all=physical8a.list();
 const nearby=all.filter(x=>x.type==='industrial_vessel'&&x.condition>=.8&&
  (x.location?.kind==='surface'&&x.location.bodyId===ctx.bodyId||
   x.location?.kind==='ship'&&x.location.slot==='engineering-gas-cradle'));
 return {...ctx,habitats:all.filter(x=>x.type==='habitat_envelope'&&
  x.location?.kind==='surface'&&x.location.bodyId===ctx.bodyId&&
  !x.state?.habitatCharge8g&&!(x.state?.pressurePa>0))
  .map(x=>({id:x.id,condition:x.condition,location:x.location})),
  oxygenVessels:nearby.filter(x=>x.state?.materialId==='oxygen')
    .map(x=>({id:x.id,location:x.location})),
  nitrogenVessels:nearby.filter(x=>x.state?.materialId==='nitrogen')
    .map(x=>({id:x.id,location:x.location}))};
}
function habitatHoseInput8G(assetId,oxygenVesselId,nitrogenVesselId,jobId){
 const ctx=habitatHoseContext8G(),ship=vehicleStore.get('ship');
 if(!ctx.landed||!ctx.eva||!ctx.powered||!shipLocal||!evaLocal||
  !nearest?.radius||shipBody!==nearest||manufacturedOccupied8G||
  truckOccupied||shipWalking8e)
  throw Error('Landed powered ship, on-foot EVA and a clear nearby habitat are required');
 return {jobId,habitatId:assetId,oxygenVesselId,nitrogenVesselId,
  bodyId:ctx.bodyId,bodyRadius:nearest.radius,shipLocal,evaLocal,
  shipLanded:ctx.landed,operatorEVA:ctx.eva,shipPowered:ctx.powered,
  physical:physical8a.serialize(),materials:materials8a.snapshot(),
  assembly:vehicleAssembly8g.snapshot(),shipContainerId:StarfallMining8D.SHIP,
  powerReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:StarfallHabitatHose8G.WORK_J}};
}
function habitatHoseQuote8G(assetId,oxygenVesselId,nitrogenVesselId){
 const ctx=habitatHoseContext8G();
 const result=StarfallHabitatHose8G.preview(
   habitatHoseInput8G(assetId,oxygenVesselId,nitrogenVesselId,'habhose8g:preview'));
 return {...result,powered:ctx.energyJ>=result.workJ};
}
/* 8I: connect exactly one charged, paid 8G pressure shell to the original
 * physical T09 outpost/power network. No new gas, water, media or electricity.
 */
/* 8I: actually playable source-paid original 48 V T02 solar/battery.
 * The SOURCE is the actual 8F factory + 8E transformation + 8A lot triple.
 * Native outpost T02 is the only installed electrical owner.
 */
function t02PaidContext8I(){
 const c=outpostContext(),ship=vehicleStore.get('ship'),
  active=t02Paid8I.active,lotStock=materials8a.inventory(StarfallMining8D.SHIP);
 return{bodyId:c.bodyId,landed:!!(landed&&shipBody===nearest),
  eva:!!c.eva&&!shipWalking8e,shipPowered:!!ship?.state?.powerEnabled,
  energyJ:Math.max(0,ship?.state?.energyJ||0),
  timeS:simTime,active:active?JSON.parse(JSON.stringify(active)):null,
  lastReceipt:t02Paid8I.lastReceipt?JSON.parse(JSON.stringify(t02Paid8I.lastReceipt)):null,
  hold:t02PaidHold8I,components:['solar','battery'].map(kind=>{
    const spec=StarfallT02PaidInstall8I.SPECS[kind];
    const lots=lotStock.filter(x=>x.materialId===spec.part&&x.grade>=.98&&
      x.provenance?.startsWith('process:manufacture8f:'));
    return{kind,part:spec.part,requiredKg:spec.kg,
      shipKg:lots.reduce((a,x)=>a+x.massKg,0),
      watts:spec.nameplateW||0,capacityJ:spec.capacityJ||0,
      workJ:spec.workJ,seconds:spec.seconds,lots:lots.length};
  })};
}
function t02PaidPickSite8I(kind){
 const c=outpostContext(),U=window.StarfallOutpostUI,O=window.StarfallOutposts;
 if(!c.landed||!c.eva||!c.body?.landable||!U?.store||!shipLocal||!evaLocal||
  shipBody!==nearest||truckOccupied||manufacturedOccupied8G||shipWalking8e)
  throw Error('Land, exit ship, and walk on EVA near your intended original T02 construction site');
 const opts=[[0,0],[8,0],[-8,0],[0,8],[0,-8],[15,0],[-15,0],[0,15],[0,-15],
  [20,0],[-20,0],[0,20],[0,-20],[23,0],[-23,0],[0,23],[0,-23],
  [16,16],[16,-16],[-16,16],[-16,-16],
  [21,10],[21,-10],[-21,10],[-21,-10],
  [10,21],[10,-21],[-10,21],[-10,-21]];
 let last='No safe terrain or clearance for the actual T02 installation';
 const spec=StarfallT02PaidInstall8I.SPECS[kind];
 for(const [front,right] of opts){
  try{
   const local=outpostOffset(front,right),
    distShip=O.arc(local,shipLocal,c.body.radius),
    distEva=O.arc(local,evaLocal,c.body.radius);
   if(distShip<37||distShip>82||distEva>22){last='Move EVA 40–65 surface units away from ship, near desired power site';continue;}
   const protectedAreas=[{local:shipLocal,radius:37}];
   if(roverBody===nearest&&roverLocal)protectedAreas.push({local:roverLocal,radius:12});
   // A real 8A deployed factory, vessel, vehicle or charged shell is an
   // obstruction, even though it is not an original outpost5 power node.
   for(const asset of physical8a.list()){
    if(asset.location?.kind!=='surface'||asset.location.bodyId!==c.bodyId||
       !Array.isArray(asset.location.local))continue;
    protectedAreas.push({local:asset.location.local,
     radius:asset.type==='habitat_envelope'?14:
      asset.type==='vehicle_frame'?9:asset.type==='industrial_plant'?9:7});
   }
   const p=O.placement({kind,body:c.body,local,
     heightAt:d=>Starfall3D.groundHeight(d,c.body),structures:U.store.items,
     protectedAreas});
   return{local:p.local,shipDistance:distShip,evaDistance:distEva,
     slopeDeg:p.slopeDeg,height:p.height};
  }catch(e){last=String(e?.message||e);}
 }
 throw Error(last);
}
function t02PaidInstallQuote8I(kind){
 if(!StarfallT02PaidInstall8I.SPECS[kind])throw Error('Select solar or battery module');
 const c=t02PaidContext8I();
 if(c.active)throw Error('Finish or cancel current 8I electrical installation first');
 if(!c.landed||!c.eva||!c.shipPowered)throw Error('Powered landed ship and surface EVA required');
 const spec=StarfallT02PaidInstall8I.SPECS[kind];
 if(c.energyJ<spec.workJ)throw Error('Ship battery has insufficient real installation energy');
 const site=t02PaidPickSite8I(kind);
 const lotIds=materials8a.inventory(StarfallMining8D.SHIP)
  .filter(x=>x.materialId===spec.part&&x.grade>=.98&&
    x.provenance?.startsWith('process:manufacture8f:'))
  .sort((a,b)=>a.id.localeCompare(b.id)).map(x=>x.id);
 const operationId='t02paid8i:'+(t02Paid8I.serial+1);
 const input={operationId,kind,bodyId:c.bodyId,
  containerId:StarfallMining8D.SHIP,local:site.local,
  shipLocal,evaLocal,bodyRadius:nearest.radius,
  materials:materials8a.snapshot(),factory:factory8f.snapshot(),
  transformations:transformation8e.snapshot(),
  outpost:window.StarfallOutpostUI.durableSnapshot(),lotIds};
 const quote=StarfallT02PaidInstall8I.quote(input);
 return{...quote,site,lotIds,bodyId:c.bodyId,operationId};
}
function t02PaidInstallStart8I(kind){
 if(!SF.storageStatus().durable)
  throw Error('8I requires durable local storage before source-owned construction');
 const quote=t02PaidInstallQuote8I(kind);
 const original=JSON.parse(JSON.stringify(t02Paid8I));
 t02Paid8I.serial++;
 const active={id:quote.operationId,bodyId:quote.bodyId,kind,lotIds:quote.lotIds,
  local:quote.site.local,startedAtS:simTime,requiredSeconds:quote.seconds,
  requiredWorkJ:quote.requiredJ};
 t02Paid8I.active=active;t02PaidHold8I='';
 if(!saveFlight()){t02Paid8I=original;throw Error('8I construction could not persist; no materials were debited');}
 showToast('8I · '+kind.toUpperCase()+' 8F-built installation STARTED · simulation '+quote.seconds+
  ' s, '+quote.requiredJ+' J ship battery required at completion');
 return JSON.parse(JSON.stringify(active));
}
function t02PaidInstallCancel8I(){
 if(!t02Paid8I.active)return false;
 const original=JSON.parse(JSON.stringify(t02Paid8I));
 t02Paid8I.active=null;t02PaidHold8I='';
 if(!saveFlight()){t02Paid8I=original;throw Error('Unable to durably cancel paid T02 install');}
 return true;
}
function t02PaidInstallTick8I(){
 const active=t02Paid8I.active;if(!active)return;
 const spec=StarfallT02PaidInstall8I.SPECS[active.kind];
 if(!spec||simTime+1e-7<active.startedAtS+spec.seconds)return;
 const c=outpostContext(),U=window.StarfallOutpostUI,ship=vehicleStore.get('ship');
 if(!U?.store||!ship||!landed||shipBody!==nearest||!c.eva||
  c.bodyId!==active.bodyId||!ship.state.powerEnabled||
  !shipLocal||!evaLocal||truckOccupied||manufacturedOccupied8G||shipWalking8e){
  t02PaidHold8I='Return to original build world, land the powered ship and exit on EVA to commission';return;
 }
 try{
  const previous=StarfallT02PaidInstall8I.SPECS[active.kind];
  const outpost=U.durableSnapshot();
  const result=StarfallT02PaidInstall8I.install({
    operationId:active.id,kind:active.kind,bodyId:active.bodyId,
    local:active.local,shipLocal,evaLocal,bodyRadius:nearest.radius,
    containerId:StarfallMining8D.SHIP,lotIds:active.lotIds,
    materials:materials8a.snapshot(),factory:factory8f.snapshot(),
    transformations:transformation8e.snapshot(),outpost,
    startedAtS:active.startedAtS,nowS:simTime,
    shipLanded:landed,operatorEVA:c.eva,shipPowered:ship.state.powerEnabled,
    shipEnergyJ:ship.state.energyJ,
    energyReceipt:{operationId:active.id,status:'COMMITTED',
      sourceId:'ship-main:engineering-battery',usedJ:previous.workJ}});
  const verified=StarfallMaterials8A.create(result.materials);
  if(U.store.items.some(x=>x.id===result.item.id))throw Error('T02 device ID collision');
  if(!SF.storageStatus().durable)throw Error('Durable offline storage missing for atomic T02 receipt');
  const lastMaterials=materials8a,lastShip={...ship.state},
    lastJob=JSON.parse(JSON.stringify(t02Paid8I));
  try{
   materials8a=verified;
   U.store.items.push(result.item);
   vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
   t02Paid8I.active=null;t02Paid8I.lastReceipt=result.receipt;
   if(!saveFlight({outpost5:U.durableSnapshot()}))
    throw Error('T02 integrated save failed');
  }catch(e){
   materials8a=lastMaterials;U.store.items.splice(U.store.items.findIndex(x=>x.id===result.item.id),1);
   vehicleStore.update('ship',lastShip);t02Paid8I=lastJob;throw e;
  }
  t02PaidHold8I='';
  showToast('8I · PAID 48V '+active.kind.toUpperCase()+' INSTALLED · '+result.receipt.installedMassKg+
    ' kg from 8F · '+result.receipt.workJ+' J · BATTERY STARTS EMPTY');
  U.refresh();
 }catch(e){t02PaidHold8I=String(e?.message||e);}
}
function habitatCommissionContext8I(){
 const c=assemblyContext8G(),U=window.StarfallOutpostUI;
 const linked=new Set((U?.store?.items||[]).filter(x=>x.kind==='hab').map(x=>x.physicalAssetId));
 return {...c,shells:physical8a.list().filter(a=>a.type==='habitat_envelope'&&
  a.location?.kind==='surface'&&a.location.bodyId===c.bodyId).map(a=>({
   id:a.id,charged:!!a.state?.habitatCharge8g,
   linked:!!a.state?.habitatCommission8i||linked.has(a.id),
   condition:a.condition,pressureKPa:Math.max(0,(a.state?.pressurePa||0)/1000)
  }))};
}
function habitatCommission8I(assetId){
 const c=habitatCommissionContext8I(),U=window.StarfallOutpostUI,
  ship=vehicleStore.get('ship');
 if(!U?.store||!ship||!nearest?.radius||!shipLocal||!evaLocal||
   !c.landed||!c.eva||!c.powered||shipBody!==nearest||
   manufacturedOccupied8G||truckOccupied||shipWalking8e)
  throw Error('8I commissioning needs powered landed ship, existing outpost registry and physical EVA');
 if(!SF.storageStatus().durable)
  throw Error('8I atomic physical habitat transfer requires durable browser storage');
 const operationId='habcommission8i:'+assetId+':1';
 const result=StarfallHabitatCommission8I.commission({
  operationId,assetId,bodyId:c.bodyId,bodyRadius:nearest.radius,
  physical:physical8a.serialize(),materials:materials8a.snapshot(),
  assembly:vehicleAssembly8g.snapshot(),outpost:U.durableSnapshot(),
  shipLocal,evaLocal,shipLanded:c.landed,operatorEVA:c.eva,
  shipPowered:c.powered,shipEnergyJ:ship.state.energyJ,timeS:simTime});
 const nextPhysical=StarfallPhysical8A.create(result.physical),
  nextMaterials=StarfallMaterials8A.create(result.materials);
 if(U.store.items.some(x=>x.id===result.habitat.id||
  x.physicalAssetId===assetId))throw Error('Already linked T09 habitat');
 if(vehicleStore.get('ship').state.energyJ<StarfallHabitatCommission8I.WORK_J)
  throw Error('Ship battery changed before actual pressure-proof commit');
 const originalPhysical=physical8a,originalMaterials=materials8a,
  originalShip={...ship.state},priorLength=U.store.items.length;
 try{
  physical8a=nextPhysical;materials8a=nextMaterials;
  U.store.items.push(result.habitat);
  vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
  // One atomic original SF transaction persists 8A gas debit, T09 credit,
  // original battery debit and the sole envelope-to-T09 identity.
  if(!saveFlight({outpost5:U.durableSnapshot()}))
   throw Error('8I joint save failed: no habitat commissioning persisted');
 }catch(e){
  physical8a=originalPhysical;materials8a=originalMaterials;
  U.store.items.splice(priorLength);
  vehicleStore.update('ship',originalShip);
  throw e;
 }
 showToast('8I · T09 linked '+result.habitat.id+' · '+result.receipt.transferredKg.toFixed(2)+
  ' kg moved from paid 8G shell · 500 kJ paid · CONNECT REAL T02 POWER');
 U.refresh();return result.receipt;
}
/* 8I first physical life-support supply path: water moves from the existing
 * ship material hold into an existing source-owned T09 habitat. */
function habitatSupplyContext8I(){
 const c=outpostContext(),U=window.StarfallOutpostUI,ship=vehicleStore.get('ship');
 const items=U?.store?.items||[];
 return{bodyId:c.bodyId,landed:!!(c.landed&&shipBody===nearest),
  eva:!!(c.eva&&!shipWalking8e),powered:!!ship?.state?.powerEnabled,
  energyJ:Math.max(0,ship?.state?.energyJ||0),
  habitats:items.filter(x=>x.kind==='hab'&&x.bodyId===c.bodyId&&x.habT09?.schema===1)
   .map(x=>({id:x.id,waterL:x.habT09.waterL,airlock:x.habT09.airlock,
    enabled:x.enabled!==false,condition:x.condition})),
  waterLots:materials8a.inventory(StarfallMining8D.SHIP)
   .filter(x=>x.materialId==='water').map(x=>({id:x.id,massKg:x.massKg,provenance:x.provenance}))};
}
function habitatSupplyWater8I(habitatId,lotId,kg){
 const U=window.StarfallOutpostUI,c=outpostContext(),ship=vehicleStore.get('ship');
 const hab=U?.store?.items.find(x=>x.id===habitatId&&x.kind==='hab');
 if(!hab||!c.body?.radius||!ship||!shipLocal||!evaLocal||
   shipBody!==nearest||!landed||!c.eva||shipWalking8e||truckOccupied)
  throw Error('8I supply requires a constructed habitat on this world and nearby EVA');
 const number=materials8a.operations().filter(x=>x.kind==='HABITAT_WATER_8I'&&
   x.habitatId===habitatId).length+1;
 const input={operationId:'habsupply8i:'+habitatId+':'+number,
  materials:materials8a.snapshot(),habitat:hab,sourceLotId:lotId,
  shipContainerId:StarfallMining8D.SHIP,bodyId:c.bodyId,bodyRadius:c.body.radius,
  shipLocal,evaLocal,shipLanded:landed,operatorEVA:c.eva,
  shipPowered:!!ship.state.powerEnabled,shipEnergyJ:ship.state.energyJ,kg};
 const result=StarfallHabitatSupply8I.transfer(input);
 if(result.duplicate)throw Error('Already recorded 8I water operation');
 // Prevalidate detached inventory before mutating game-owned source state.
 const nextMaterials=StarfallMaterials8A.create(result.materials);
 const at=U.store.items.findIndex(x=>x.id===habitatId);
 if(at<0||U.store.items[at]!==hab)throw Error('Habitat changed during transfer');
 const nextShipState={...ship.state,energyJ:result.shipEnergyJ};
 if(!SF.storageStatus().durable)throw Error('8I water resupply requires durable local save storage; export/restore before retrying');
 const priorMaterials=materials8a,priorHab=JSON.parse(JSON.stringify(hab)),priorShip={...ship.state};
 materials8a=nextMaterials;
 Object.assign(hab,result.habitat);
 vehicleStore.update('ship',nextShipState);
 // Exact one durable SF.save carries BOTH inventory debit and T09 water credit.
 if(!saveFlight({outpost5:U.durableSnapshot()})){
  materials8a=priorMaterials;Object.assign(hab,priorHab);
  vehicleStore.update('ship',priorShip);
  throw Error('8I save failed: original cargo, habitat and battery restored in memory');
 }
 showToast('8I · HABITAT '+habitatId+' WATER +'+kg.toFixed(2)+
  ' L · real cargo −'+kg.toFixed(2)+' kg · paid '+result.receipt.workJ.toFixed(0)+' J');
 U.refresh();
 return result.receipt;
}
function greenhouseContext8I(){
 const c=habitatSupplyContext8I();
 const shipLots=materials8a.inventory(StarfallMining8D.SHIP);
 return{...c,habitats:c.habitats.map(h=>{
  const g=window.StarfallOutpostUI?.store?.items.find(x=>x.id===h.id)?.habT09?.greenhouse8i;
  const t=window.StarfallOutpostUI?.store?.items.find(x=>x.id===h.id)?.habT09;
  return{...h,greenhouse:g?JSON.parse(JSON.stringify(g)):null,
   co2Mol:t?.carbonMol||0,oxygenMol:t?.oxygenMol||0,nutrientKg:g?.nutrientKg||0,
   cropBiomassKg:g?.cropBiomassKg||0};}),
 availableInputs:['greenhouse_kit','crop_seeds','fertilizer'].map(materialId=>({
  materialId,lots:shipLots.filter(x=>x.materialId===materialId&&x.grade>=.98)
   .map(x=>({id:x.id,massKg:x.massKg,provenance:x.provenance}))}))};
}
function greenhouseInstall8I(habitatId){
 const U=window.StarfallOutpostUI,c=outpostContext(),ship=vehicleStore.get('ship');
 const hab=U?.store?.items.find(x=>x.id===habitatId&&x.kind==='hab');
 if(!hab||!c.body?.radius||!ship||!shipLocal||!evaLocal||shipBody!==nearest||
  !landed||!c.eva||shipWalking8e||truckOccupied)
  throw Error('8I original greenhouse requires landed ship and close EVA at existing T09 habitat');
 const count=materials8a.operations().filter(o=>o.kind==='HABITAT_GREENHOUSE_8I'&&
  o.habitatId===habitatId).length+1;
 const result=StarfallGreenhouse8I.install({
  operationId:'greenhouse8i:'+habitatId+':'+count,habitat:hab,habitatId,
  materials:materials8a.snapshot(),shipContainerId:StarfallMining8D.SHIP,
  bodyId:c.bodyId,bodyRadius:c.body.radius,shipLocal,evaLocal,
  shipLanded:landed,operatorEVA:c.eva,shipPowered:!!ship.state.powerEnabled,
  shipEnergyJ:ship.state.energyJ,timeS:simTime});
 if(result.duplicate)throw Error('Greenhouse already installed');
 const next=StarfallMaterials8A.create(result.materials);
 if(!SF.storageStatus().durable)throw Error('8I greenhouse installation requires durable local storage');
 const prevMaterials=materials8a,prevHab=JSON.parse(JSON.stringify(hab)),prevShip={...ship.state};
 materials8a=next;Object.assign(hab,result.habitat);
 vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
 if(!saveFlight({outpost5:U.durableSnapshot()})){
  materials8a=prevMaterials;Object.assign(hab,prevHab);
  vehicleStore.update('ship',prevShip);
  throw Error('8I greenhouse save failed; original source amounts restored');
 }
 showToast('8I · PHOTO-BIOREACTOR INSTALLED IN T09 · real kit, seeds, fertilizer and '+result.receipt.workJ+' J');
 U.refresh();return result.receipt;
}
function greenhouseHarvest8I(habitatId,kg){
 const U=window.StarfallOutpostUI,c=outpostContext(),ship=vehicleStore.get('ship');
 const hab=U?.store?.items.find(x=>x.id===habitatId&&x.kind==='hab');
 if(!hab||!c.body?.radius||!ship||!shipLocal||!evaLocal||shipBody!==nearest||
  !landed||!c.eva||shipWalking8e||truckOccupied)
  throw Error('8I harvest requires real landed ship and EVA at T09');
 const n=materials8a.operations().filter(o=>o.kind==='GREENHOUSE_HARVEST_8I'&&
  o.habitatId===habitatId).length+1;
 const result=StarfallGreenhouse8I.harvest({
  operationId:'harvest8i:'+habitatId+':'+n,habitat:hab,habitatId,
  materials:materials8a.snapshot(),shipContainerId:StarfallMining8D.SHIP,
  bodyId:c.bodyId,bodyRadius:c.body.radius,shipLocal,evaLocal,
  shipLanded:landed,operatorEVA:c.eva,shipPowered:!!ship.state.powerEnabled,
  shipEnergyJ:ship.state.energyJ,kg});
 if(result.duplicate)throw Error('Greenhouse harvest already committed');
 const next=StarfallMaterials8A.create(result.materials);
 if(!SF.storageStatus().durable)throw Error('8I crop harvest requires durable local save');
 const beforeMaterials=materials8a,beforeHab=JSON.parse(JSON.stringify(hab)),
   beforeShip={...ship.state};
 materials8a=next;Object.assign(hab,result.habitat);
 vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
 if(!saveFlight({outpost5:U.durableSnapshot()})){
  materials8a=beforeMaterials;Object.assign(hab,beforeHab);
  vehicleStore.update('ship',beforeShip);
  throw Error('8I crop harvest save failed; restored original greenhouse and ship mass');
 }
 showToast('8I · CROPS '+kg.toFixed(3)+' kg moved T09 → original ship hold · 15 kJ/kg spent · NOT EDIBLE CERTIFIED');
 U.refresh();return result.receipt;
}
function habitatScrubberContext8I(){
 const c=habitatSupplyContext8I();
 return {...c,habitats:c.habitats.map(h=>({...h,
  scrubberCapacityMol:window.StarfallOutpostUI?.store?.items.find(x=>x.id===h.id)?.habT09?.scrubberCapacityMol??0,
  scrubberMediaInstalledKg:window.StarfallOutpostUI?.store?.items.find(x=>x.id===h.id)?.habT09?.scrubberMediaInstalledKg??0})),
  scrubberLots:materials8a.inventory(StarfallMining8D.SHIP)
   .filter(x=>x.materialId==='scrubber_media'&&x.grade>=.98)
   .map(x=>({id:x.id,massKg:x.massKg,provenance:x.provenance}))};
}
function habitatSupplyScrubber8I(habitatId,lotId,kg){
 const U=window.StarfallOutpostUI,c=outpostContext(),ship=vehicleStore.get('ship');
 const hab=U?.store?.items.find(x=>x.id===habitatId&&x.kind==='hab');
 if(!hab||!c.body?.radius||!ship||!shipLocal||!evaLocal||
   shipBody!==nearest||!landed||!c.eva||shipWalking8e||truckOccupied)
  throw Error('8I scrubber transfer needs actual landed ship, close EVA and existing T09 habitat');
 const n=materials8a.operations().filter(o=>o.kind==='HABITAT_SCRUBBER_8I'&&o.habitatId===habitatId).length+1;
 const result=StarfallScrubberSupply8I.refill({
  operationId:'habscrub8i:'+habitatId+':'+n,materials:materials8a.snapshot(),
  habitat:hab,habitatId,sourceLotId:lotId,shipContainerId:StarfallMining8D.SHIP,
  bodyId:c.bodyId,bodyRadius:c.body.radius,shipLocal,evaLocal,
  shipLanded:landed,operatorEVA:c.eva,shipPowered:!!ship.state.powerEnabled,
  shipEnergyJ:ship.state.energyJ,kg});
 if(result.duplicate)throw Error('8I scrubber media receipt already committed');
 const next=StarfallMaterials8A.create(result.materials);
 if(U.store.items.find(x=>x.id===habitatId)!==hab)throw Error('T09 habitat moved during scrubber installation');
 if(!SF.storageStatus().durable)throw Error('8I scrubber installation requires durable saved inventory');
 const oldMaterials=materials8a,oldHab=JSON.parse(JSON.stringify(hab)),oldShip={...ship.state};
 materials8a=next;Object.assign(hab,result.habitat);
 vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
 if(!saveFlight({outpost5:U.durableSnapshot()})){
  materials8a=oldMaterials;Object.assign(hab,oldHab);
  vehicleStore.update('ship',oldShip);
  throw Error('8I scrubber save failed; restored all prior physical sources');
 }
 showToast('8I · ORIGINAL T09 SCRUBBER +'+result.receipt.adsorbableCarbonDioxideMol.toFixed(2)+
  ' mol CO₂ capacity · physical media −'+kg.toFixed(2)+' kg · ship '+result.receipt.workJ.toFixed(0)+' J paid');
 U.refresh();return result.receipt;
}
function habitatOxygenContext8I(){
 const c=habitatSupplyContext8I();
 const vessels=physical8a.list().filter(v=>v.type==='industrial_vessel'&&
  v.state?.materialId==='oxygen'&&v.state?.enabled===true&&v.condition>=.8&&
  v.state?.ratedPressurePa>=5e6&&
  ((v.location?.kind==='surface'&&v.location.bodyId===c.bodyId)||
   (v.location?.kind==='ship'&&v.location.parentId==='ship-main'&&
    v.location.slot==='engineering-gas-cradle')))
  .map(v=>({id:v.id,where:v.location.kind,pressureRatingPa:v.state.ratedPressurePa,
   lots:materials8a.inventory(v.state.containerId).filter(l=>l.materialId==='oxygen'&&l.grade>=.98)
    .map(l=>({id:l.id,massKg:l.massKg,grade:l.grade}))}));
 return {...c,vessels,
  habitats:c.habitats.map(h=>({...h,
   oxygenTankMol:window.StarfallOutpostUI?.store?.items.find(x=>x.id===h.id)?.habT09?.oxygenTankMol??0}))};
}
function habitatSupplyOxygen8I(habitatId,vesselId,lotId,kg){
 const U=window.StarfallOutpostUI,c=outpostContext(),ship=vehicleStore.get('ship');
 const hab=U?.store?.items.find(x=>x.id===habitatId&&x.kind==='hab');
 if(!hab||!c.body?.radius||!ship||!shipLocal||!evaLocal||
   shipBody!==nearest||!landed||!c.eva||shipWalking8e||truckOccupied)
  throw Error('8I oxygen transfer requires original landed ship, nearby EVA and original T09 habitat');
 const n=materials8a.operations().filter(o=>o.kind==='HABITAT_OXYGEN_8I'&&o.habitatId===habitatId).length+1;
 const result=StarfallHabitatOxygen8I.transfer({
  operationId:'haboxygen8i:'+habitatId+':'+n,materials:materials8a.snapshot(),
  physical:physical8a.serialize(),habitat:hab,habitatId,vesselId,sourceLotId:lotId,
  bodyId:c.bodyId,bodyRadius:c.body.radius,shipLocal,evaLocal,shipLanded:landed,
  operatorEVA:c.eva,shipPowered:!!ship.state.powerEnabled,
  shipEnergyJ:ship.state.energyJ,kg});
 if(result.duplicate)throw Error('8I oxygen already committed');
 const nextMaterials=StarfallMaterials8A.create(result.materials);
 const at=U.store.items.findIndex(x=>x.id===habitatId);
 if(at<0||U.store.items[at]!==hab)throw Error('Original habitat moved before oxygen transfer');
 if(!SF.storageStatus().durable)throw Error('8I oxygen refill needs durable local save');
 const priorMaterials=materials8a,priorHab=JSON.parse(JSON.stringify(hab)),priorShip={...ship.state};
 materials8a=nextMaterials;
 Object.assign(hab,result.habitat);
 vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
 if(!saveFlight({outpost5:U.durableSnapshot()})){
  materials8a=priorMaterials;Object.assign(hab,priorHab);
  vehicleStore.update('ship',priorShip);
  throw Error('8I oxygen save failed: original inventory, habitat and ship power restored');
 }
 showToast('8I · T09 O₂ CYLINDER +'+result.receipt.moles.toFixed(2)+
  ' mol from '+vesselId+' · real O₂ −'+kg.toFixed(2)+' kg · '+result.receipt.workJ.toFixed(0)+' J paid');
 U.refresh();return result.receipt;
}
function atmosphericContext8J(){
 const c=outpostContext(),body=c.body;
 if(!body?.id)return{bodyId:null,vessels:[],protectedWorld:true};
 const star=galaxy.byId.get(body.systemId)?.star;
 const profile=StarfallPhysics.bodyProfile(body,star?StarfallPhysics.starProfile(star):null);
 const nativeLife=typeof body.life==='number'?body.life>0:
  !!body.life&&!/^(none|sterile|barren|no life)$/i.test(String(body.life).trim());
 const archaeologicalProtection=!!body.sites?.some(x=>
  /ruin|artifact|ancient|archaeolog/i.test(String(x.type||x.kind||x.name||'')));
 const protectedWorld=nativeLife||archaeologicalProtection;
 const stock=physical8a.list().filter(a=>a.type==='industrial_vessel'&&
  a.state?.enabled===true&&a.condition>=.8&&a.state?.ratedPressurePa>=5e6&&
  ((a.location?.kind==='ship'&&a.location.parentId==='ship-main'&&
    a.location.slot==='engineering-gas-cradle')||
   (a.location?.kind==='surface'&&a.location.bodyId===body.id)))
  .map(a=>({id:a.id,gas:a.state.materialId,location:a.location,
   lots:materials8a.inventory(a.state.containerId).map(l=>({
    id:l.id,massKg:l.massKg,grade:l.grade,materialId:l.materialId}))}));
 const site=terraformWorlds8j[body.id]?StarfallAtmosphereEmission8J.normalize(
   terraformWorlds8j[body.id],profile):StarfallAtmosphereEmission8J.normalize(null,profile);
 return{bodyId:body.id,profile,protectedWorld,nativeLife,archaeologicalProtection,
  vessels:stock,pressurePa:site.pressurePa,pressureDeltaPa:site.pressureDeltaPa,
  atmosphereMassKg:site.atmosphereKg,energyJ:vehicleStore.get('ship')?.state.energyJ||0,
  landed:landed&&shipBody===body,eva:c.eva&&!!evaLocal&&!truckOccupied&&!shipWalking8e,
  powered:!!vehicleStore.get('ship')?.state.powerEnabled};
}
function planetaryEngineeringView(bodyId,dir){
 const w=terraformWorlds8j[bodyId];return w?{pressureDeltaPa:w.pressureDeltaPa,pressurePa:w.pressurePa,
  anomalyK:StarfallCoupledClimate8J.sample(w,dir)?.anomalyK??w.climate8j?.anomalyK??0,cloudDelta:StarfallCoupledClimate8J.sample(w,dir)?.cloudDelta||0,iceCoverageDelta:w.climate8j?.iceCoverageDelta||0,hazeOpacity:w.climate8j?.hazeOpacity||0,
  climate:w.climate8j?JSON.parse(JSON.stringify(w.climate8j)):null}:null;
}
let cryoLast8g=0;
function planetaryClimateTick8J(){
 if(simTime-cryoLast8g>=30){cryoLast8g=simTime;if(physical8a.list().some(a=>a.state.orbital8g))physical8a=StarfallPhysical8A.create(StarfallIndustryCompletion8K.ageTanks(physical8a.serialize(),simTime));}
 for(const [id,w]of Object.entries(terraformWorlds8j)){
  const body=galaxy.byId.get(id),system=body&&galaxy.byId.get(body.systemId);
  if(!body||!system?.star){const inputs=w.climateInputs8j;if(inputs){let t=w.climate8j?.lastS??simTime;for(let n=0;n<4&&t<simTime;n++){t=Math.min(simTime,t+86400);StarfallIndustryCompletion8K.climate(w,inputs.profile,inputs.flux,t);}}continue;}
  const star=StarfallPhysics.starProfile(system.star),profile=StarfallPhysics.bodyProfile(body,star),
   d=V.len(V.sub(body.position,system.position))*1000,flux=star.luminosityW/(4*Math.PI*Math.max(1,d*d));
  let t=w.climate8j?.lastS??simTime;
  if(!w.climate8j)StarfallIndustryCompletion8K.climate(w,profile,flux,simTime,{body,seed:galaxy.seed});
  for(let n=0;n<4&&t<simTime;n++){t=Math.min(simTime,t+86400);StarfallIndustryCompletion8K.climate(w,profile,flux,t,{body,seed:galaxy.seed});}
 }
}
function industryCompletion8K(action,args={}){
 const c=atmosphericContext8J(),ship=vehicleStore.get('ship'),out=window.StarfallOutpostUI,
  launch=window.StarfallLaunchUI;
 if(!c.landed||!c.eva||!c.powered||!evaLocal||!shipLocal||!SF.storageStatus().durable)
  throw Error('Landed powered ship, surface EVA and durable storage required');
 const within=(local,r)=>Array.isArray(local)&&StarfallOutposts.arc(evaLocal,local,nearest.radius)<=r;
 if(!within(shipLocal,95))throw Error('Return within 95 units of the landed ship');
 const base={operationId:action+':'+c.bodyId+':'+Date.now(),materials:materials8a.snapshot(),physical:physical8a.serialize(),
  shipEnergyJ:ship.state.energyJ,timeS:simTime,profile:c.profile,body:nearest};
 let q,patch;
 if(action==='rocket8g'||action==='condition8g'){
  const stage=physical8a.get(args.stageId);if(!within(stage?.location?.local,24))throw Error('Approach manufactured stage within 24 units');
  for(const id of (action==='condition8g'||args.propulsion!=='orbital'?[args.hydrogenVesselId,args.oxygenVesselId]:[])){
   const vessel=physical8a.get(id);if(!within(vessel?.location?.local,24))throw Error('Both propellant vessels must be within operator hose reach');
  }
  if(!launch)throw Error('Native Rocket Lab unavailable');
  q=StarfallIndustryCompletion8K.launch({...base,stageId:args.stageId,hydrogenVesselId:args.hydrogenVesselId,oxygenVesselId:args.oxygenVesselId,hydrogenKg:args.hydrogenKg,propulsion:args.propulsion,prepareOnly:action==='condition8g',factory:factory8f.snapshot(),partsContainerId:StarfallMining8D.SHIP,surfaceHeightM:Starfall3D.groundHeight(stage.location.local,nearest)*1000,assembly:vehicleAssembly8g.snapshot(),launchStore:launch.store.serialize(),
   launchUp:V.rot(stage.location.local,nearest.spinAxis||[0,1,0],nearest.spinAngle||0)});
  patch={materials8a:q.materials,physical8a:q.physical};if(q.launchStore)patch.launch7=q.launchStore;
 }else if(action==='loop8i'){
  const hab=out?.store.items.find(h=>h.id===args.habitatId&&h.bodyId===c.bodyId);
  if(!hab||!within(hab.local,24))throw Error('Approach actual greenhouse habitat within 24 units');
  q=StarfallIndustryCompletion8K.installLoop({...base,habitat:hab,factory:factory8f.snapshot(),containerId:StarfallMining8D.SHIP});
  const state=out.store.serialize();state.items=state.items.map(h=>h.id===hab.id?q.habitat:h);
  patch={materials8a:q.materials,physical8a:q.physical,outpost5:state};
 }else if(action==='capture8j'){
  if(c.nativeLife||c.archaeologicalProtection||c.protectedWorld)throw Error('Planetary protection lock');
  const v=physical8a.get(args.vesselId),collector=physical8a.get(args.collectorId);
  if(!within(v?.location?.local,24)||!within(collector?.location?.local,24))throw Error('Approach the real capture plant and receiving vessel within 24 units');
  if(!within(collector.location.local,24)||StarfallOutposts.arc(collector.location.local,shipLocal,nearest.radius)>65)throw Error('Capture plant outside powered ship umbilical range');
  const w=terraformWorlds8j[c.bodyId]||StarfallAtmosphereEmission8J.normalize(null,c.profile);
  q=StarfallIndustryCompletion8K.capture({...base,collectorId:args.collectorId,vesselId:args.vesselId,kg:args.kg,sourceMode:args.sourceMode,seed:galaxy.seed,world:w,protectedWorld:c.protectedWorld,nativeLife:c.nativeLife,archaeologicalProtection:c.archaeologicalProtection,landable:nearest.landable});
  patch={materials8a:q.materials,terraformWorlds8j:{...terraformWorlds8j,[c.bodyId]:q.world}};
 }else throw Error('Unknown industrial operation');
 const vehicles=vehicleStore.serialize();vehicles.states.ship={...vehicles.states.ship,energyJ:q.shipEnergyJ};patch.engineeringVehicles=vehicles;
 if(SF.save(patch)!==true||!SF.storageStatus().durable)throw Error('Operation could not be saved; no live owners changed');
 const saved=SF.load();for(const key of Object.keys(patch))if(JSON.stringify(saved[key])!==JSON.stringify(patch[key]))throw Error('Saved transaction mismatch; reload saved owners');
 materials8a=StarfallMaterials8A.create(q.materials);vehicleStore.update('ship',{...ship.state,energyJ:q.shipEnergyJ});
 if(q.physical)physical8a=StarfallPhysical8A.create(q.physical);
 if(q.launchStore){launch.store.restore(q.launchStore);launch.refresh();}
 if(q.habitat){out.store.items=patch.outpost5.items;}
 if(q.world)terraformWorlds8j[c.bodyId]=q.world;
 return q;
}
function atmosphericRelease8J(vesselId,lotId,kg){
 const c=atmosphericContext8J(),ship=vehicleStore.get('ship');
 if(!c.bodyId||!nearest?.radius||!c.landed||!c.eva||!shipLocal||!evaLocal||!ship)
  throw Error('8J requires existing landed ship and nearby EVA operator');
 const vessel=physical8a.get(vesselId);
 const arc=(a,b)=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(a),V.norm(b)))))*nearest.radius;
 const close=arc(evaLocal,shipLocal)<=95; // original 8G rated 95-unit EVA-to-ship hose reach
 const vesselNear=!!(vessel?.location?.kind==='surface'&&
  Array.isArray(vessel.location.local)&&arc(evaLocal,vessel.location.local)<24);
 const old=terraformWorlds8j[c.bodyId]||null;
 const nextId='atm8j:'+c.bodyId+':'+
  ((old?.receipts?.length||0)+1);
 const result=StarfallAtmosphereEmission8J.emit({
  receiptId:nextId,profile:c.profile,savedWorld:old,
  bodyId:c.bodyId,vesselId,sourceLotId:lotId,kg,
  materials:materials8a.snapshot(),physical:physical8a.serialize(),
  shipEnergyJ:ship.state.energyJ,timeS:simTime,
  shipLanded:c.landed,shipPowered:c.powered,
  operatorEVA:c.eva,operatorNear:close,vesselNear,
  landable:nearest.landable,protectedWorld:c.protectedWorld,
  nativeLife:c.nativeLife,archaeologicalProtection:c.archaeologicalProtection});
 if(result.duplicate)throw Error('8J gas release already committed');
 const newMaterials=StarfallMaterials8A.create(result.materials);
 if(!SF.storageStatus().durable)throw Error('8J planetary emissions require a durable save');
 const priorMaterials=materials8a,priorWorld=old?JSON.parse(JSON.stringify(old)):null,
  priorShip={...ship.state};
 materials8a=newMaterials;terraformWorlds8j[c.bodyId]=result.world;
 vehicleStore.update('ship',{...ship.state,energyJ:result.shipEnergyJ});
 if(!saveFlight()){
  materials8a=priorMaterials;
  if(priorWorld)terraformWorlds8j[c.bodyId]=priorWorld;else delete terraformWorlds8j[c.bodyId];
  vehicleStore.update('ship',priorShip);
  throw Error('8J atomic planetary atmospheric save failed; restored source custody');
 }
 showToast('8J · ATMOSPHERE '+c.bodyId+' +'+kg.toFixed(3)+
 ' kg '+result.receipt.gas+' · ΔP '+result.receipt.pressureDeltaPa.toExponential(3)+' Pa · '+result.receipt.workJ.toFixed(0)+' J');
 return result.receipt;
}
function habitatHoseTransfer8G(assetId,oxygenVesselId,nitrogenVesselId){
 const ctx=habitatHoseContext8G(),cost=StarfallHabitatHose8G.WORK_J;
 if(ctx.energyJ<cost)throw Error('1.5 MJ ship regulator/compressor work is required');
 const jobId='habhose8g:'+assetId+':1';
 const result=StarfallHabitatHose8G.transfer(
  habitatHoseInput8G(assetId,oxygenVesselId,nitrogenVesselId,jobId));
 const nextMaterials=StarfallMaterials8A.create(result.materials),
  nextPhysical=StarfallPhysical8A.create(result.physical),
  ship=vehicleStore.get('ship');
 if(ship.state.energyJ<cost)throw Error('Ship energy changed before hose transfer commit');
 materials8a=nextMaterials;physical8a=nextPhysical;
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-cost});
 saveFlight();
 showToast('8G · RATED HOSE '+assetId+' · '+result.diagnostics.pressureKPa.toFixed(1)+
  ' kPa from REAL VESSELS · NO CREW SAFETY APPROVAL');
 return result.receipt;
}
function habitatChargeContext8G(){
 const c=assemblyContext8G();
 return {...c,habitats:physical8a.list().filter(a=>a.type==='habitat_envelope'&&
  a.location?.kind==='surface'&&a.location.bodyId===c.bodyId)
  .map(a=>({id:a.id,condition:a.condition,
   charged:!!a.state?.habitatCharge8g,pressureKPa:(a.state?.pressurePa||0)/1000}))};
}
function habitatChargeInput8G(assetId,jobId){
 const c=habitatChargeContext8G();
 if(!c.landed||!c.eva||!c.powered||!shipLocal||!evaLocal||
   !nearest?.radius||shipBody!==nearest||manufacturedOccupied8G||truckOccupied||shipWalking8e)
  throw Error('A powered landed ship and nearby astronaut EVA are required');
 return {jobId,assetId,bodyId:c.bodyId,containerId:StarfallMining8D.SHIP,
  materials:materials8a.snapshot(),physical:physical8a.serialize(),assembly:vehicleAssembly8g.snapshot(),
  bodyRadius:nearest.radius,shipLocal,evaLocal,
  shipLanded:c.landed,operatorEVA:c.eva,shipPowered:c.powered,
  powerReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:StarfallHabitatCharge8G.WORK_J}};
}
function habitatChargeQuote8G(assetId){
 const c=habitatChargeContext8G(),q=StarfallHabitatCharge8G.quote(
  habitatChargeInput8G(assetId,'habcharge8g:preview'));
 return {...q,powered:c.energyJ>=q.workJ};
}
function habitatCharge8G(assetId){
 const c=habitatChargeContext8G();
 if(c.energyJ<StarfallHabitatCharge8G.WORK_J)
  throw Error('Ship battery lacks 1.2 MJ of charge/compressor energy');
 const jobId='habcharge8g:'+assetId+':1',input=habitatChargeInput8G(assetId,jobId);
 const result=StarfallHabitatCharge8G.charge(input);
 const newMaterials=StarfallMaterials8A.create(result.materials);
 const newPhysical=StarfallPhysical8A.create(result.physical);
 const ship=vehicleStore.get('ship');
 if(ship.state.energyJ<StarfallHabitatCharge8G.WORK_J)
  throw Error('Ship battery changed before physical charging commit');
 materials8a=newMaterials;physical8a=newPhysical;
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-StarfallHabitatCharge8G.WORK_J});
 saveFlight();
 showToast('8G · finite O₂/N₂/water installed in '+assetId+' · '+
   result.diagnostics.pressureKPa.toFixed(1)+' kPa · NO life-support approval');
 return result.receipt;
}
function structureAssemblyContext8G(){
 const c=assemblyContext8G();
 return {...c,pads:physical8a.list().filter(a=>a.type==='industrial_plant'&&
  ['rocket_integration','habitat_pad'].includes(a.state?.station)&&
  a.location?.kind==='surface'&&a.location.bodyId===c.bodyId&&a.condition>=.5&&
  a.state?.enabled!==false).map(a=>({id:a.id,station:a.state.station}))};
}
function structuralBuildSite8G(blueprintId,facilityId){
 const ctx=structureAssemblyContext8G(),def=StarfallStructureAssembly8G.BLUEPRINTS[blueprintId];
 if(!def)throw Error('Unknown physical rocket/habitat construction blueprint');
 if(!ctx.landed||!ctx.eva||!ctx.powered||!shipLocal||!evaLocal||!nearest?.radius||
    shipBody!==nearest||manufacturedOccupied8G||truckOccupied)
   throw Error('Exit a powered landed spacecraft on EVA to operate the structure bay');
 const pad=physical8a.get(facilityId);
 if(!pad||pad.type!=='industrial_plant'||pad.state?.station!==def.station||
  pad.location?.kind!=='surface'||pad.location.bodyId!==ctx.bodyId||
  pad.condition<.5||pad.state?.enabled===false)
  throw Error('A paid, installed and healthy rocket/habitat integration pad is required on this world');
 const arc=(a,b)=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(a),V.norm(b)))))*nearest.radius;
 if(arc(evaLocal,pad.location.local)>48||arc(shipLocal,pad.location.local)>78)
  throw Error('Operator must stay within 48 surface units of the pad and ship within 78');
 const objects=physical8a.list().filter(a=>a.location?.kind==='surface'&&a.location.bodyId===ctx.bodyId);
 const siteItems=window.StarfallOutpostUI?.store?.items||[];
 for(const [front,right] of [[35,0],[-35,0],[0,35],[0,-35],[44,8],[-44,-8],[8,44],[-8,-44]]){
  const local=tangentOffsetLocal(nearest,pad.location.local,shipForwardVec||forward,front,right);
  if(arc(local,shipLocal)>82||arc(local,evaLocal)>65||arc(local,shipLocal)<38)continue;
  if(objects.some(a=>Array.isArray(a.location.local)&&
      arc(local,a.location.local)<def.minimumClearanceScene+
      (a.type==='industrial_plant'?9:a.type==='habitat_envelope'?14:a.type==='rocket_stage_dry'?9:7)))
   continue;
  if(siteItems.some(a=>a.bodyId===ctx.bodyId&&Array.isArray(a.local)&&
      arc(local,a.local)<def.minimumClearanceScene+
      (window.StarfallOutposts?.SPECS?.[a.kind]?.radius||8)))continue;
  return local;
 }
 throw Error('No physically clear integration footprint near pad, EVA or ship; relocate equipment');
}
function structureQuote8G(blueprintId,facilityId){
 const ctx=structureAssemblyContext8G(),spec=StarfallStructureAssembly8G.BLUEPRINTS[blueprintId],
  local=structuralBuildSite8G(blueprintId,facilityId);
 const quote=StarfallStructureAssembly8G.create(vehicleAssembly8g.snapshot()).quote({
  jobId:'structure8g:preview',blueprintId,facilityId,bodyId:ctx.bodyId,
  containerId:StarfallMining8D.SHIP,local,materials:materials8a.snapshot(),
  physical:physical8a.serialize(),
  energyReceipt:{operationId:'structure8g:preview',status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:spec.workJ}});
 return {...quote,powered:ctx.energyJ>=spec.workJ,siteLocal:local};
}
function structureStage8G(blueprintId,facilityId){
 const quote=structureQuote8G(blueprintId,facilityId),ctx=structureAssemblyContext8G(),
   spec=StarfallStructureAssembly8G.BLUEPRINTS[blueprintId];
 if(!quote.ready)throw Error('Missing real rocket/habitat parts: '+
  quote.shortages.map(x=>x.materialId+' '+x.missingKg.toFixed(2)+' kg').join(', '));
 if(!quote.powered)throw Error('Ship battery must supply '+spec.workJ+' J installation power');
 const all=physical8a.serialize();let n=1;
 while(all.assets.some(a=>a.id==='structure8g:'+n)||
   vehicleAssembly8g.snapshot().receipts.some(x=>x.id==='structure8g:'+n))n++;
 const jobId='structure8g:'+n;
 const result=StarfallStructureAssembly8G.create(vehicleAssembly8g.snapshot()).stage({
  jobId,blueprintId,facilityId,bodyId:ctx.bodyId,local:quote.siteLocal,
  containerId:StarfallMining8D.SHIP,materials:materials8a.snapshot(),physical:all,
  energyReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:spec.workJ}});
 const checkedMaterials=StarfallMaterials8A.create(result.materials);
 const checkedPhysical=StarfallPhysical8A.create(result.physical);
 const ship=vehicleStore.get('ship');
 if(ship.state.energyJ<spec.workJ)throw Error('Ship energy changed before structural assembly commit');
 materials8a=checkedMaterials;physical8a=checkedPhysical;
 vehicleAssembly8g=StarfallVehicleAssemblyContract8G.create(result.assembly);
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-spec.workJ});
 saveFlight();showToast('8G · '+blueprintId+' physical unqualified structure '+jobId+
  ' · not operational until pressure / propulsion validation');
 return result.receipt;
}
function gasVesselCargoContext8G(){
 const c=assemblyContext8G(),s=physical8a.serialize();
 return {...c,vessels:s.assets.filter(a=>a.type==='industrial_vessel'&&
  ['nitrogen','oxygen','hydrogen','methane','carbon_dioxide'].includes(a.state?.materialId)&&
  (a.location?.kind==='surface'&&a.location.bodyId===c.bodyId||
   a.location?.kind==='ship'&&a.location.slot===StarfallGasVesselCargo8G.LIMIT.slot))
  .map(a=>({id:a.id,materialId:a.state.materialId,location:a.location,
    dryMassKg:a.massKg,gasKg:materials8a.inventory(a.state.containerId)
     .reduce((v,l)=>v+l.massKg,0)}))};
}
function gasVesselCargoTransfer8G(action,assetId){
 const c=gasVesselCargoContext8G(),ship=vehicleStore.get('ship'),assets=physical8a.serialize(),
  workJ=StarfallGasVesselCargo8G.LIMIT.workJ;
 if(!c.landed||!c.eva||!c.powered||!shipLocal||!evaLocal||!nearest?.radius||
   shipBody!==nearest||manufacturedOccupied8G||truckOccupied||shipWalking8e)
  throw Error('Exit a powered landed ship on EVA to handle rated nitrogen/oxygen vessels');
 if(ship.state.energyJ<workJ)throw Error('Ship engineering battery lacks 90 kJ of gantry power');
 let unloadLocal=null;
 if(action==='unload'){
  const arc=local=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(local),V.norm(shipLocal)))))*nearest.radius;
  const near=local=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(local),V.norm(evaLocal)))))*nearest.radius;
  for(const [front,right] of [[28,0],[0,28],[-28,0],[0,-28],[38,10],[-38,-10]]){
   const candidate=outpostOffset(front,right);
   if(arc(candidate)>60||arc(candidate)<26||near(candidate)>35)continue;
   if(assets.assets.some(a=>a.id!==assetId&&a.location?.kind==='surface'&&
      a.location.bodyId===c.bodyId&&Array.isArray(a.location.local)&&
      Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(a.location.local),V.norm(candidate)))))*
      nearest.radius<StarfallGasVesselCargo8G.LIMIT.minSeparationScene))continue;
   unloadLocal=candidate;break;
  }
  if(!unloadLocal)throw Error('No collision-free gantry unloading site within EVA range');
 }
 let counter=assets.transfers.filter(t=>t.id?.startsWith('gasCargo8g:')).length+1;
 while(assets.transfers.some(t=>t.id==='gasCargo8g:'+counter))counter++;
 const jobId='gasCargo8g:'+counter;
 const result=StarfallGasVesselCargo8G.transfer({jobId,assetId,action,bodyId:c.bodyId,
  shipLocal,evaLocal,bodyRadius:nearest.radius,shipLanded:c.landed,
  operatorEVA:c.eva,shipPowered:c.powered,physical:assets,materials:materials8a.snapshot(),
  unloadLocal,powerReceipt:{operationId:jobId,sourceId:'ship-main:engineering-battery',
   usedJ:workJ,status:'COMMITTED'}});
 const verifiedPhysical=StarfallPhysical8A.create(result.physical),
  verifiedMaterials=StarfallMaterials8A.create(result.materials);
 if(vehicleStore.get('ship').state.energyJ<workJ)throw Error('Energy changed before vessel custody commit');
 physical8a=verifiedPhysical;materials8a=verifiedMaterials;
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-workJ});
 saveFlight();
 showToast('8G · '+action.toUpperCase()+' RATED '+result.receipt.containedGasKg.toFixed(2)+
  ' kg '+physical8a.get(assetId).state.materialId+' on physical vessel · 90 kJ paid');
 return result.receipt;
}
function frameCargoContext8G(){
 const c=outpostContext(),ship=vehicleStore.get('ship');
 return {bodyId:c.bodyId,landed:!!c.landed&&shipBody===c.body,
  eva:!!c.eva&&!truckOccupied&&!shipWalking8e,enabled:!!ship.state.powerEnabled,
  energyJ:ship.state.energyJ,
  frames:physical8a.list().filter(a=>a.type==='vehicle_frame'&&
    (a.location?.kind==='ship'&&a.location.slot===StarfallFrameCargo8G.LIMIT.slot||
     a.location?.kind==='surface'&&a.location.bodyId===c.bodyId))
   .map(a=>({id:a.id,massKg:a.massKg,location:a.location}))};
}
function frameCargoTransfer8G(action,assetId){
 const c=frameCargoContext8G(),ship=vehicleStore.get('ship'),all=physical8a.serialize(),asset=physical8a.get(assetId);
 if(!c.landed||!c.eva||!c.enabled||!shipLocal||!evaLocal||!nearest?.radius)
  throw Error('A powered landed ship and astronaut EVA are required');
 if(!asset||asset.type!=='vehicle_frame')throw Error('Select a manufactured physical frame');
 if(ship.state.energyJ<StarfallFrameCargo8G.LIMIT.workJ)
  throw Error('Ship engineering battery has insufficient winch energy');
 let unloadLocal=null;
 if(action==='unload'){
  // Actual visible frame must not spawn in the ship ramp, factory or other
  // owned asset: sample first unobstructed spot near the astronaut.
  for(const [front,right] of [[18,0],[0,18],[-18,0],[0,-18],[24,10],[-24,-10]]){
   const candidate=outpostOffset(front,right);
   const minArc=local=>Math.acos(Math.max(-1,Math.min(1,V.dot(V.norm(candidate),V.norm(local)))))*nearest.radius;
   if(minArc(shipLocal)<24||all.assets.some(a=>a.id!==assetId&&a.location?.kind==='surface'&&
     a.location.bodyId===c.bodyId&&Array.isArray(a.location.local)&&minArc(a.location.local)<16))continue;
   unloadLocal=candidate;break;
  }
  if(!unloadLocal)throw Error('No clear nearby frame unloading bay');
 }
 const n=all.transfers.filter(t=>t.id?.startsWith('frameCargo8g:')).length+1;
 let counter=n;while(all.transfers.some(t=>t.id==='frameCargo8g:'+counter))counter++;
 const jobId='frameCargo8g:'+counter,workJ=StarfallFrameCargo8G.LIMIT.workJ;
 const result=StarfallFrameCargo8G.transfer({jobId,assetId,action,physical:all,materials:materials8a.snapshot(),bodyId:c.bodyId,
  shipLocal,evaLocal,bodyRadius:nearest.radius,shipLanded:c.landed,operatorEVA:c.eva,
  unloadLocal,powerReceipt:{operationId:jobId,status:'COMMITTED',
   sourceId:'ship-main:engineering-battery',usedJ:workJ}});
 const next=StarfallPhysical8A.create(result.physical);
 physical8a=next;vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-workJ});
 saveFlight();showToast('8G · FRAME '+action.toUpperCase()+' · paid '+workJ+' J · '+assetId);
 return result.receipt;
}
/* Original 8H certified station-to-vessel gas manifold physical proof.
 * The ORIGINAL native T02 load is already billed by the outpost owner.
 */
function industrialManifold8H(station,vessel){
 const out=window.StarfallOutpostUI;
 return StarfallIndustrialGasManifold8H.inspect({
  physical8a:physical8a.serialize(),materials8a:materials8a.snapshot(),
  outpost5:out?.durableSnapshot?.(),
  powerReport:out?.powerReports?.get(station.location.bodyId),
  stationId:station.id,vesselId:vessel.id,
  materialId:vessel.state.materialId,bodyId:station.location.bodyId,
  bodyRadius:nearest?.radius||0,timeS:simTime});
}
function industrialEquipment8E(reactionId,assetId,sourceMode='ship'){
 const recipe=StarfallIndustrialChemistry8E.reactions[reactionId];
 if(!recipe)throw Error('Unknown chemical reaction');
 const selected=physical8a.get(assetId);
 if(selected?.type!=='industrial_plant'||selected.state?.station!==recipe.station||
    selected.condition<.5||selected.location.kind!=='surface')
  throw Error('Install a real '+recipe.station+' station before processing');
 if(!['ship','surface'].includes(sourceMode))
  throw Error('Choose original ship feed or real 8A surface hopper');
 let drySourceId=StarfallMining8D.SHIP;
 if(sourceMode==='surface'){
  const id=selected.state?.dryFeedContainerId;
  const c=materials8a.containers().find(v=>v.id===id&&v.ownerId===selected.id);
  const paid=physical8a.serialize().transfers.some(t=>
   t.action==='INSTALL'&&t.status==='COMMITTED'&&t.assetId===selected.id&&
   t.sourceLotId&&Math.abs(t.massKg-selected.massKg)<1e-6);
  if(!paid||!c||!/dry-reactant feed hopper/i.test(c.kind)||
     c.maxMassKg!==120||Math.abs(c.maxVolumeM3-.2)>1e-6)
   throw Error('Real 8H original 8A surface feed bin needs a manufactured paid 8E station; old stations remain ship-fed');
  drySourceId=id;
 }
 const vessels={},destinations={},reactantSources={},reactantAssetIds={},gasManifolds={};
 const compatible=(materialId)=>physical8a.list().filter(a=>
   a.type==='industrial_vessel'&&a.condition>=.8&&a.state?.materialId===materialId&&
   a.location?.kind==='surface'&&a.location.bodyId===selected.location.bodyId);
 const adjacent=(materialId,side)=>{
  let lastReason='No correctly rated same-world physical vessel';
  for(const vessel of compatible(materialId)){
   try{return{vessel,proof:industrialManifold8H(selected,vessel)};}
   catch(e){lastReason=String(e.message||e);}
  }
  throw Error('8H original '+side+' '+materialId+' gas has no physically connected PAID pipeline: '+lastReason);
 };
 for(const materialId of Object.keys(recipe.input)){
  if(StarfallIndustrialChemistry8E.species[materialId]?.phase!=='gas')continue;
  const {vessel,proof}=adjacent(materialId,'reactant');
  reactantSources[materialId]=vessel.state.containerId;
  reactantAssetIds[materialId]=vessel.id;
  gasManifolds['input:'+materialId]={
    vesselId:vessel.id,pipeId:proof.pipeId,powerPortId:proof.sourcePortId};
 }
 for(const materialId of Object.keys(recipe.output)){
  const phase=StarfallIndustrialChemistry8E.species[materialId].phase;
  if(phase!=='gas'){
   // A finished SOLID made from actual surface-hopper feed returns to
   // that same original installed 8A 120kg hopper. Only a paid native
   // 250W T02 conveyor can subsequently move it to a real dry depot.
   // Liquids retain the existing ship-hold path; never put liquid in a dry tray.
   destinations[materialId]=sourceMode==='surface'&&
    ['solid','alloy'].includes(phase)?drySourceId:StarfallMining8D.SHIP;
   continue;
  }
  const {vessel,proof}=adjacent(materialId,'product');
  if(pressureGasPackets8h.list().some(j=>j.status==='ACTIVE'&&j.pipeId===proof.pipeId))
   throw Error('8H physical 80L gas line is in use by an earlier source-owned pressure shipment');
  vessels[materialId]=vessel.id;destinations[materialId]=proof.originalPipeContainerId;
  gasManifolds['output:'+materialId]={
   vesselId:vessel.id,pipeId:proof.pipeId,powerPortId:proof.sourcePortId};
 }
 const lineIds=Object.values(gasManifolds).map(x=>x.pipeId);
 if(new Set(lineIds).size!==lineIds.length)
  throw Error('8H distinct gas chemical streams require separate real powered pipelines');
 return {asset:selected,station:{id:selected.id,kind:recipe.station,condition:selected.condition,
  installed:true,enabled:selected.state.enabled!==false,bodyId:selected.location.bodyId,
  sourceContainerId:drySourceId,tools:selected.state.tools,physicalAssetId:selected.id,
  vesselAssetIds:vessels,reactantAssetIds,gasManifolds,gasOutputStaged8H:true},
  destinations,reactantSources,gasManifolds};
}
function industrialDryFeedTransfer8H(sourceDepotId,stationId,sourceLotId,massKg){
 const ctx=outpostContext();
 if(!ctx.landed||!ctx.eva||truckOccupied||shipWalking8e||
    manufacturedOccupied8G||interiorState||!evaLocal||!ctx.body?.radius)
  throw Error('Walk outside your actual landed ship and reach BOTH dry depot and chemical plant');
 const original=materials8a.snapshot();
 let n=original.operations.filter(o=>o.id?.startsWith('8h-dry-feed:')).length+1;
 while(original.operations.some(o=>o.id==='8h-dry-feed:'+n))n++;
 const q=StarfallIndustrialDryFeed8H.transfer({
  id:'8h-dry-feed:'+n,sourceLotId,sourceDepotId,stationId,massKg,
  materials8a:original,physical8a:physical8a.serialize(),
  conveyorPackets8h:conveyorPackets8h.snapshot(),
  bodyId:ctx.bodyId,bodyRadius:ctx.body.radius,
  operatorLocal:[...evaLocal],operatorEVA:true,landed:true});
 if(SF.save({materials8a:q.materials8a})!==true||
    SF.storageStatus().durable!==true)
  throw Error('8H dry surface feed custody failed original save');
 if(JSON.stringify(SF.load().materials8a)!==JSON.stringify(q.materials8a))
  throw Error('8H original 8A dry station source container readback mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 showToast('8H · '+massKg.toFixed(2)+'kg manually loaded from REAL receiving depot to installed surface station hopper');
 return q.receipt;
}
function industrialDryFeedContext8H(){
 const ctx=outpostContext(),bodyId=ctx.bodyId;
 const stations=physical8a.list().filter(a=>a.type==='industrial_plant'&&
  a.location?.bodyId===bodyId&&a.state?.dryFeedContainerId&&
  materials8a.containers().some(c=>c.id===a.state.dryFeedContainerId&&c.ownerId===a.id))
  .map(a=>({id:a.id,station:a.state.station,
   lotCount:materials8a.inventory(a.state.dryFeedContainerId).length,
   lots:materials8a.inventory(a.state.dryFeedContainerId)}));
 const depots=logisticsConveyorContext8H().depots;
 return {bodyId,stations,depots,
  onFoot:!!ctx.landed&&!!ctx.eva&&!truckOccupied&&!shipWalking8e&&
   !manufacturedOccupied8G&&!interiorState,
  receipts:materials8a.operations().filter(o=>o.id.startsWith('8h-dry-feed:')).slice(-20)};
}
function industrialCandidates8E(){return physical8a.list().filter(a=>a.type==='industrial_plant'&&
 a.location?.kind==='surface'&&a.location.bodyId===nearest?.id).map(a=>({
 id:a.id,station:a.state?.station,bodyId:a.location.bodyId}));}
function industrialQuote8E(reactionId,stationId,scaleMol=100,sourceMode='ship'){
 const c=refineryContext8E(),r=StarfallIndustrialChemistry8E.batch(reactionId,scaleMol);
 const equipment=industrialEquipment8E(reactionId,stationId,sourceMode);
 if(!c.shipLanded||c.bodyId!==equipment.asset.location.bodyId)
  throw Error('Ship must be landed on same world as chemical plant');
 if(!shipLocal||Math.acos(Math.max(-1,Math.min(1,
  shipLocal.reduce((a,v,i)=>a+v*equipment.asset.location.local[i],0))))*nearest.radius>80)
  throw Error('Station outside ship electrical umbilical');
 const id='preview8e:temporary';
 const projected=StarfallIndustrialPlant8E.create(industrialPlant8e.snapshot()).process({
  id,reactionId,scaleMol,materials:materials8a.snapshot(),sourceContainerId:equipment.station.sourceContainerId,
  destinations:equipment.destinations,reactantSources:equipment.reactantSources,
  assetState:physical8a.serialize(),station:equipment.station,
  energyReceipt:{operationId:id,sourceId:'quote-only-not-debited',usedJ:r.energyJ},bodyId:c.bodyId});
 // Preview the real 8A 80L source-owned pipe product and reserve the
 // actual downstream receiver without writing live material, Joules or save.
 StarfallChemicalGasOutput8H.create(chemicalGasOutput8h.snapshot()).prepare({
  materials8a:projected.materials,physical8a:physical8a.serialize(),
  receipt:projected.receipt,gasManifolds:equipment.gasManifolds,
  bodyId:c.bodyId,bodyRadius:nearest.radius,timeS:simTime});
 return {...r,stationId,sourceMode,sourceContainerId:equipment.station.sourceContainerId,destinations:equipment.destinations,gasManifolds:equipment.gasManifolds};
}
function industrialStart8E(reactionId,stationId,scaleMol=100,sourceMode='ship'){
 if(industrialJob8e.active)throw Error('Complete or cancel the current chemical job');
 const c=refineryContext8E();
 if(!c.operatorNear||!c.powerEnabled)throw Error('Use powered landed ship/nearby EVA service');
 const q=industrialQuote8E(reactionId,stationId,scaleMol,sourceMode);
 if(!c.energyJ||c.energyJ<100)throw Error('No ship electrical energy');
 // Real reagent gas cannot simply teleport into a reaction vessel:
 // reserve original 8A vessel gas for its own manufactured 80L 8MPa pipe.
 // The original native T02 grid must pay TWO actual physical feed stages
 // before the existing ship battery starts paying chemical work.
 const opId='chem8e:'+(industrialJob8e.serial+1);
 const owner=window.StarfallOutpostUI,world=nearest;
 const input=StarfallChemicalGasInput8H.create(chemicalGasInput8h.snapshot())
  .prepare({chemicalJobId:opId,reactionId,scaleMol,stationId,
   materials8a:materials8a.snapshot(),physical8a:physical8a.serialize(),
   gasManifolds:q.gasManifolds,outpost5:owner?.durableSnapshot?.(),
   powerReport:owner?.powerReports?.get(c.bodyId),
   bodyId:c.bodyId,bodyRadius:world?.radius,timeS:simTime});
 const active={schema:1,id:opId,reactionId,stationId,scaleMol,sourceMode,
  bodyId:c.bodyId,elapsedS:0,energyJ:0,gasInputRequired8H:true,
  seconds:q.seconds,powerW:q.powerW,gasManifolds:q.gasManifolds};
 const nextJob={...industrialJob8e,serial:industrialJob8e.serial+1,active};
 const patch={materials8a:input.materials8a,
  chemicalGasInput8h:input.transit,industrialJob8e:nextJob};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H chemical inlet gas reservation not durably saved');
 const read=SF.load();
 for(const [key,value] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(value))
   throw Error('8H original inlet 8A custody save readback mismatch');
 materials8a=StarfallMaterials8A.create(input.materials8a);
 chemicalGasInput8h=StarfallChemicalGasInput8H.create(input.transit);
 industrialJob8e.serial++;industrialJob8e.active=active;
 saveFlight();return JSON.parse(JSON.stringify(active));
}
/* Only genuine running source-pinned 8E gas chemistry asks existing T02
 * to sample short, already-paid pump pulses. The native outpost store still
 * owns ALL charge; a stopped or solid-only chemical job does not add work.
 */
function industrialGasHasActive8H(bodyId){
 const a=industrialJob8e.active;
 return chemicalGasInput8h.active(bodyId)||
  chemicalGasOutput8h.active(bodyId)||
  !!(a&&a.bodyId===bodyId&&a.gasManifolds&&
  Object.keys(a.gasManifolds).length>0);
}
function industrialCancel8E(){
 const a=industrialJob8e.active;if(!a)return false;
 // Original 8A source reservations CANCEL safely. Gas already moved
 // to a physical 80L pipe stays there; no fictitious mass/energy refund.
 const cancelled=StarfallChemicalGasInput8H.create(chemicalGasInput8h.snapshot())
  .cancel({chemicalJobId:a.id,materials8a:materials8a.snapshot()});
 const patch={materials8a:cancelled.materials8a,
  chemicalGasInput8h:cancelled.transit,
  industrialJob8e:{...industrialJob8e,active:null}};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('Original chemical inlet cancellation could not persist');
 const read=SF.load();for(const [key,value] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(value))
   throw Error('8H cancellation source-owned 8A readback mismatch');
 materials8a=StarfallMaterials8A.create(cancelled.materials8a);
 chemicalGasInput8h=StarfallChemicalGasInput8H.create(cancelled.transit);
 industrialJob8e.active=null;saveFlight();return true;
}
function industrialAdvance8E(elapsed){
 const a=industrialJob8e.active;if(!a)return;
 const c=refineryContext8E();
 if(!c.shipLanded||!c.powerEnabled||c.bodyId!==a.bodyId)return;
 try{
  const selected=industrialEquipment8E(a.reactionId,a.stationId,a.sourceMode||'ship');
  // No old save, wire cut, pump power loss or target swap may silently
  // allow an unpaid gas batch to finish. Original energy and 8A custody
  // remain untouched while physical manifold is unverified.
  if(JSON.stringify(selected.gasManifolds)!==JSON.stringify(a.gasManifolds||{}))return;
  // Pre-existing active old saves with gaseous reactants MUST NOT bypass
  // the new paid inbound 8A vessel→pipe→reactor path. The owner can
  // cancel/restart; already spent ship Joules are not refunded.
  const reaction=StarfallIndustrialChemistry8E.reactions[a.reactionId];
  const exactGasSpecies=Object.keys(reaction.input).filter(materialId=>
   StarfallIndustrialChemistry8E.species[materialId]?.phase==='gas');
  const needGas=exactGasSpecies.length>0;
  if(needGas&&(a.gasInputRequired8H!==true||
     !chemicalGasInput8h.readyFor(a.id,materials8a.snapshot(),exactGasSpecies)))
    return; // a missing/replayed inlet archive CANNOT authorize ship work
  if(!shipLocal||Math.acos(Math.max(-1,Math.min(1,
    shipLocal.reduce((sum,v,i)=>sum+v*selected.asset.location.local[i],0))))*
      (nearest?.radius||1)>80)return; // Physical power umbilical disconnected; preserve paid work.
  const ship=vehicleStore.get('ship');
  const delta=Math.min(10,Math.max(0,elapsed),a.seconds-a.elapsedS,ship.state.energyJ/a.powerW);
  if(delta>0){
   a.elapsedS+=delta;a.energyJ+=delta*a.powerW;
   vehicleStore.update('ship',{...ship.state,energyJ:Math.max(0,ship.state.energyJ-delta*a.powerW)});
   industrialSaveSeconds8E+=delta;
  }
  if(a.elapsedS+1e-7>=a.seconds){
   const incoming=chemicalGasInput8h.forJob(a.id);
   const reactantSources={...selected.reactantSources};
   const inputProofs={};
   for(const job of incoming){
    if(job.status!=='READY'||job.stage!==2)
     throw Error('8H original chemical gas reactor inlet not source paid');
    const pipe=physical8a.get(job.pipeId);
    reactantSources[job.materialId]=pipe.state.containerId;
    inputProofs[job.materialId]=job;
   }
   const originalPreReaction=materials8a.snapshot();
   const result=StarfallIndustrialPlant8E.create(industrialPlant8e.snapshot()).process({
    id:a.id,reactionId:a.reactionId,scaleMol:a.scaleMol,materials:originalPreReaction,
    sourceContainerId:selected.station.sourceContainerId,destinations:selected.destinations,
    reactantSources,
    assetState:physical8a.serialize(),station:{
     ...selected.station,gasInputStaged8H:needGas,
     gasInputProofs8H:inputProofs},bodyId:a.bodyId,
    energyReceipt:{operationId:a.id,sourceId:'ship-main:engineering-battery',usedJ:a.energyJ}});
   const eaten=StarfallChemicalGasInput8H.create(chemicalGasInput8h.snapshot())
    .consume({chemicalJobId:a.id,materialsBefore:originalPreReaction,
      materialsAfter:result.materials,timeS:simTime});
   // Gas output exists first IN the actual 8A 80L pressure pipe and is
   // reserved for separately paid downstream pumping. Persist original
   // material, 8E receipts and ship energy together BEFORE live swapping.
   const stage=StarfallChemicalGasOutput8H.create(chemicalGasOutput8h.snapshot())
    .prepare({materials8a:result.materials,physical8a:physical8a.serialize(),
     receipt:result.receipt,gasManifolds:selected.gasManifolds,
     bodyId:a.bodyId,bodyRadius:nearest.radius,timeS:simTime});
   const patch={materials8a:stage.materials8a,industrialPlant8e:result.operations,
    chemicalGasOutput8h:stage.transit,chemicalGasInput8h:eaten.transit,
    industrialJob8e:{...industrialJob8e,active:null},
    engineeringVehicles:vehicleStore.serialize()};
   if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
    throw Error('Original 8H chemical product pipe receipt could not durably commit');
   const read=SF.load();
   for(const [key,v] of Object.entries(patch))
    if(JSON.stringify(read[key])!==JSON.stringify(v))
     throw Error('Original 8H chemical gas source and energy readback mismatch');
   materials8a=StarfallMaterials8A.create(stage.materials8a);
   industrialPlant8e=StarfallIndustrialPlant8E.create(result.operations);
   chemicalGasOutput8h=StarfallChemicalGasOutput8H.create(stage.transit);
   chemicalGasInput8h=StarfallChemicalGasInput8H.create(eaten.transit);
   industrialJob8e.active=null;saveFlight();industrialSaveSeconds8E=0;
   showToast('8H · '+a.reactionId+' complete; product gas now physically in 80 L pipe until 420 W native T02 discharge');
  }else if(industrialSaveSeconds8E>=2){saveFlight();industrialSaveSeconds8E=0;}
 }catch(e){console.warn('Industrial chemistry paused; no reagent was consumed',e);}
}
function factoryMachine8F(recipeId){
 const r=StarfallManufacturing8F.RECIPES[recipeId];if(!r)throw Error('Unknown 8F part recipe');
 if(r.station==='bench'&&['hand-shear','bending-brake','glass-cutter'].includes(r.tool)&&
  modularShip8e.describe('fabrication').status==='INSTALLED')
  return {id:'ship-main:fabrication:low-tech-bench',station:'bench',
    tools:['hand-shear','bending-brake','glass-cutter'],installed:true,condition:1};
 // The already installed fabrication room also contains a basic assembly jig.
 // It can fit certified complete components into one kit but cannot make chips,
 // motors, furnaces or metals from nothing.
 if(r.station==='assembly'&&r.tool==='kit-fixture'&&
  modularShip8e.describe('fabrication').status==='INSTALLED')
  return {id:'ship-main:fabrication:kit-fixture',station:'assembly',
   tools:['kit-fixture'],installed:true,condition:1};
 // Pre-existing wire die in the already installed ship fabrication workshop.
 // All other machine tools MUST have a real installed 8A physical asset.
 if(r.station==='wire'&&r.tool==='wire-die'&&modularShip8e.describe('fabrication').status==='INSTALLED')
  return {id:'ship-main:fabrication:wire-die',station:'wire',tools:['wire-die'],installed:true,condition:1};
 const installed=physical8a.list().find(asset=>
  asset.type==='industrial_machine'&&asset.location?.kind==='ship'&&
  asset.location.slot==='workshop'&&asset.state?.station===r.station&&
  asset.state?.tools?.includes(r.tool)&&asset.condition>=.5);
 if(!installed)throw Error('Install a physical '+r.station+' machine with '+r.tool+' tooling');
 return {id:installed.id,station:r.station,tools:installed.state.tools,installed:true,condition:installed.condition};
}
function machineKitQuotes8F(){
 const holder=StarfallMining8D.SHIP;
 return materials8a.inventory(holder).filter(l=>StarfallMachineInstall8F.CAPS[l.materialId]).map(l=>{
  try{return {lotId:l.id,...StarfallMachineInstall8F.quote({lotId:l.id,materials:materials8a.snapshot(),
   physical:physical8a.serialize(),containerId:holder}),ready:true};}
  catch(e){return {lotId:l.id,materialId:l.materialId,ready:false,reason:e.message};}
 });
}
function machineInstall8F(lotId){
 const ctx=refineryContext8E(),holder=StarfallMining8D.SHIP;
 if(!ctx.operatorNear||!ctx.shipLanded||!ctx.workshopInstalled||!ctx.powerEnabled)
  throw Error('Approach a landed, powered ship fabrication station');
 const q=StarfallMachineInstall8F.quote({lotId,materials:materials8a.snapshot(),
  physical:physical8a.serialize(),containerId:holder});
 const ship=vehicleStore.get('ship');
 if(ship.state.energyJ+1e-7<q.workJ)throw Error('Not enough ship battery for mechanical installation');
 const used=new Set(physical8a.list().map(a=>a.id));
 const installed=physical8a.serialize().transfers.filter(t=>t.action==='INSTALL').length;
 let serial=installed+1;while(used.has('machine8f:'+serial))serial++;
 const op='install8f:'+serial,assetId='machine8f:'+serial;
 const stage=StarfallMachineInstall8F.install({
  lotId,materials:materials8a.snapshot(),physical:physical8a.serialize(),
  containerId:holder,assetId,operationId:op,bodyId:ctx.bodyId,
  energyReceipt:{operationId:op,sourceId:'ship-main:engineering-battery',usedJ:q.workJ},
  operatorNear:ctx.operatorNear,workshopInstalled:ctx.workshopInstalled,
  shipLanded:ctx.shipLanded,shipPowerEnabled:ctx.powerEnabled});
 const m=StarfallMaterials8A.create(stage.materials),a=StarfallPhysical8A.create(stage.physical);
 materials8a=m;physical8a=a;
 vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-q.workJ});
 saveFlight();
 showToast('8F · '+q.station+' machine installed from owned kit '+lotId);
 return stage.receipt;
}
function factoryContext8F(){
 const c=refineryContext8E();
 return {...c,active:factory8f.active,receipts:factory8f.receipts};
}
function factoryQuote8F(recipeId){
 return StarfallFactory8F.quote({recipeId,materials:materials8a.snapshot(),
  sourceContainerId:StarfallMining8D.SHIP,outputContainerId:StarfallMining8D.SHIP,
  machine:factoryMachine8F(recipeId)});
}
function factoryStart8F(recipeId){
 const c=factoryContext8F();
 if(!c.operatorNear)throw Error('Use the landed ship fabrication room or local EVA service terminal');
 const job=factory8f.start({recipeId,materials:materials8a.snapshot(),
  sourceContainerId:StarfallMining8D.SHIP,outputContainerId:StarfallMining8D.SHIP,
  machine:factoryMachine8F(recipeId),shipLanded:c.shipLanded,bodyId:c.bodyId,
  powerEnabled:c.powerEnabled,batteryJ:c.energyJ});
 saveFlight();return job;
}
function factoryCancel8F(){if(!factory8f.cancel())return false;saveFlight();return true;}
function factoryAdvance8F(elapsed){
 const a=factory8f.active;if(!a)return;
 const c=factoryContext8F(),enabled=c.shipLanded&&c.bodyId===a.bodyId&&c.workshopInstalled&&c.powerEnabled;
 if(!enabled)return;
 try{
  const machine=factoryMachine8F(a.recipeId);
  if(machine.id!==a.machineId)throw Error('Manufacturing machine removed mid-job');
  const ship=vehicleStore.get('ship');
  const step=factory8f.step(Math.min(elapsed,10),ship.state.energyJ,true);
  if(step.usedJ>0){
   vehicleStore.update('ship',{...ship.state,energyJ:Math.max(0,ship.state.energyJ-step.usedJ)});
   factorySaveSeconds8F+=Math.min(elapsed,10);
  }
  if(step.completed){
   const output=factory8f.commit({materials:materials8a.snapshot(),
    transformer:StarfallTransformation8E.create(transformation8e.snapshot()),machine});
   const check=StarfallMaterials8A.create(output.materials);
   materials8a=check;transformation8e=StarfallTransformation8E.create(output.transformations);
   factory8f.apply(output.factory);
   saveFlight();factorySaveSeconds8F=0;
   showToast('8F · '+output.receipt.partMassKg.toFixed(2)+' kg '+output.receipt.recipeId+' fabricated');
  }else if(factorySaveSeconds8F>=2){saveFlight();factorySaveSeconds8F=0;}
 }catch(error){console.warn('8F machine paused:',error);}
}
/* 8H: only REAL 8D-extracted ore already in the original truck may
 * be dispatched to a factory-built empty dry-cargo depot. Orders never move
 * trucks or material on click: actual driving and physical unloading remain
 * separate operations with energy charged to the original battery.
 */
function logisticsContext8H(){
 const ctx=miningContext8D(),truck=physical8a.get(START_TRUCK);
 const onFoot=ctx.truckPresent&&ctx.operatorNear&&!ctx.truckOccupied&&
  eva&&!interiorState&&!shipWalking8e&&ctx.truckIdle&&!mining8d.active;
 const depots=physical8a.list().filter(a=>a.type==='industrial_plant'&&
  a.state?.station==='cargo_depot'&&a.state?.enabled===true&&a.condition>=.5&&
  a.location?.kind==='surface'&&a.location.bodyId===ctx.bodyId&&
  materials8a.containers().some(c=>c.id===a.state.containerId&&c.ownerId===a.id&&
    /dry-solid cargo dock/i.test(c.kind)));
 const history=mining8d.snapshot().history;
 const lots=materials8a.inventory(StarfallMining8D.TRUCK).filter(l=>
  history.some(h=>h.type==='DRILL'&&h.status==='COMMITTED'&&
   l.id==='mine:'+h.id&&h.destination===StarfallMining8D.TRUCK&&
   l.provenance===h.source&&Math.abs(l.massKg-h.massKg)<1e-7));
 return{bodyId:ctx.bodyId,operatorNear:!!onFoot,
  truckPresent:ctx.truckPresent&&truck?.location?.kind==='surface',
  energyJ:truckBatteryJ,truckLocal:truckLocal?[...truckLocal]:null,
  depots:depots.map(a=>({id:a.id,bodyId:a.location.bodyId,
   local:[...a.location.local],containerId:a.state.containerId,
   stock:materials8a.used(a.state.containerId)})),
  lots:lots.map(l=>({...l})),orders:logisticsOrders8h.list(),
  routes:logisticsRoutes8h.list(),
  pickupLots:depots.flatMap(a=>materials8a.inventory(a.state.containerId)
   .filter(l=>logisticsOrders8h.list().some(o=>o.status==='DELIVERED'&&
     o.outputLotId===l.id&&o.destinationId===a.id&&
     o.destinationContainerId===a.state.containerId)&&
     !logisticsPickupReceipts8h.some(p=>p.sourceLotId===l.id))
   .map(l=>({...l,depotId:a.id})))};
}
function logisticsReserve8H(lotId,depotId){
 const c=logisticsContext8H();
 if(!c.operatorNear||!c.truckPresent||!truckBody||!truckLocal||truckBody!==nearest)
  throw Error('8H park the original truck, exit on foot, approach it and stop the drill');
 if(!c.lots.some(l=>l.id===lotId)||!c.depots.some(d=>d.id===depotId))
  throw Error('8H select an original mined ore lot and a manufactured same-world dry depot');
 saveFlight();
 if(SF.storageStatus().durable!==true)throw Error('8H durable local save unavailable');
 const original=SF.load();
 let n=logisticsOrders8h.list().length+1;
 while(logisticsOrders8h.get('8h-ore:'+n))n++;
 const q=StarfallLogisticsDropoff8H.reserve({id:'8h-ore:'+n,lotId,depotId,
  materials:materials8a.snapshot(),physical:physical8a.serialize(),
  mining:mining8d.snapshot(),orders:logisticsOrders8h.snapshot(),
  actor:{id:START_TRUCK,kind:'truck',bodyId:nearest.id,
   local:[...truckLocal],containerId:StarfallMining8D.TRUCK,
   operational:true,condition:physical8a.get(START_TRUCK).condition},
  operatorNear:true,timeS:simTime,bodyRadius:nearest.radius});
 if(SF.save({materials8a:q.materials,logisticsOrders8h:q.orders})!==true||
    SF.storageStatus().durable!==true)
  throw Error('8H shipment reservation save failed — live material owners unchanged');
 const durable=SF.load();
 if(JSON.stringify(durable.materials8a)!==JSON.stringify(q.materials)||
    JSON.stringify(durable.logisticsOrders8h)!==JSON.stringify(q.orders))
  throw Error('8H durable reservation readback failed — reopen the saved game before continuing');
 materials8a=StarfallMaterials8A.create(q.materials);
 logisticsOrders8h=StarfallLogisticsOrders8H.create(q.orders);
 showToast('8H · '+q.record.massKg+' kg ore reserved on original truck; drive physically to '+depotId);
 return q.record;
}
function logisticsCancel8H(orderId){
 const c=logisticsContext8H();
 if(!c.operatorNear||!c.truckPresent||!truckBody||!truckLocal||truckBody!==nearest)
  throw Error('8H only the on-foot original truck operator may cancel its still-loaded ore order');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H durable storage unavailable for safe reservation cancellation');
 const q=StarfallLogisticsDropoff8H.cancel({id:orderId,
  materials:materials8a.snapshot(),orders:logisticsOrders8h.snapshot(),
  physical:physical8a.serialize(),actor:{id:START_TRUCK,kind:'truck',
   bodyId:nearest.id,local:[...truckLocal],
   containerId:StarfallMining8D.TRUCK,operational:true},
  operatorNear:true,timeS:simTime,bodyRadius:nearest.radius});
 if(SF.save({materials8a:q.materials,logisticsOrders8h:q.orders})!==true||
    SF.storageStatus().durable!==true)
  throw Error('8H cancellation not durably saved; physical ore remains reserved');
 const stored=SF.load();
 if(JSON.stringify(stored.materials8a)!==JSON.stringify(q.materials)||
    JSON.stringify(stored.logisticsOrders8h)!==JSON.stringify(q.orders))
  throw Error('8H cancellation readback mismatch; reload original saved owners');
 materials8a=StarfallMaterials8A.create(q.materials);
 logisticsOrders8h=StarfallLogisticsOrders8H.create(q.orders);
 showToast('8H · Reserved ore released for future hauling · no Joules or kilograms created');
 return q.receipt;
}
function logisticsDeliver8H(orderId){
 const c=logisticsContext8H(),order=logisticsOrders8h.get(orderId);
 if(!c.operatorNear||!c.truckPresent||!order||order.status!=='LOADED'||
  !c.depots.some(d=>d.id===order.destinationId))
  throw Error('8H on-foot original truck operator and valid loaded same-world depot order required');
 const depot=physical8a.get(order.destinationId);
 if(!evaLocal||!depot||depot.location?.bodyId!==nearest.id||
  StarfallOutposts.arc(evaLocal,depot.location.local,nearest.radius)>15)
  throw Error('8H EVA operator must walk within 15 scene units of the actual dry depot coupler');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H no durable physical cargo save — no material or Joules debited');
 const stage=StarfallLogisticsDurable8H.commit({storage:{
  read:()=>SF.load(),write:v=>SF.save(v),status:()=>SF.storageStatus()},
  request:{action:'DELIVER',orderId,bodyId:nearest.id,
   bodyRadius:nearest.radius,timeS:simTime}});
 materials8a=StarfallMaterials8A.create(stage.saved.materials8a);
 physical8a=StarfallPhysical8A.create(stage.saved.physical8a);
 logisticsOrders8h=StarfallLogisticsOrders8H.create(stage.saved.logisticsOrders8h);
 logisticsEnergyReceipts8h=JSON.parse(JSON.stringify(stage.saved.logisticsEnergyReceipts8h));
 truckBatteryJ=stage.saved.flightGalaxy.truckPose.batteryJ;
 showToast('8H · '+stage.materialReceipt.massKg+' kg deposited · '+stage.chargedJ+' J paid by actual truck');
 return stage.materialReceipt;
}
function logisticsPickup8H(lotId,depotId){
 const c=logisticsContext8H();
 if(!c.operatorNear||!c.truckPresent||!landed||!eva||truckOccupied||
  !truckBody||truckBody!==nearest||!truckLocal||!evaLocal||
  interiorState||shipWalking8e||mining8d.active)
  throw Error('8H park the original truck, stop drilling, exit on foot and approach real depot');
 const asset=physical8a.get(depotId);
 if(!asset||!c.pickupLots.some(l=>l.id===lotId&&l.depotId===depotId))
  throw Error('8H select original previously delivered dry material in an actual installed depot');
 if(StarfallOutposts.arc(evaLocal,asset.location.local,nearest.radius)>15)
  throw Error('8H EVA operator must walk within 15 scene units of the installed depot coupler');
 if(StarfallOutposts.arc(truckLocal,asset.location.local,nearest.radius)>24)
  throw Error('8H original truck must be driven within 24 scene units of the depot');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H no durable physical cargo save; no material or Joules moved');
 let next=logisticsPickupReceipts8h.length+1;
 while(logisticsPickupReceipts8h.some(x=>x.id==='8h-pickup:'+next))next++;
 const q=StarfallLogisticsPickup8H.commit({storage:{
  read:()=>SF.load(),write:v=>SF.save(v),status:()=>SF.storageStatus()},
  request:{pickupId:'8h-pickup:'+next,lotId,depotId,operatorNear:true,
   bodyId:nearest.id,bodyRadius:nearest.radius,timeS:simTime}});
 // The original battery, material ledger, and receipt become live only after
 // a verified single persistent write; no partial changes on failure.
 materials8a=StarfallMaterials8A.create(q.saved.materials8a);
 physical8a=StarfallPhysical8A.create(q.saved.physical8a);
 logisticsEnergyReceipts8h=JSON.parse(JSON.stringify(q.saved.logisticsEnergyReceipts8h));
 logisticsPickupReceipts8h=JSON.parse(JSON.stringify(q.saved.logisticsPickupReceipts8h));
 truckBatteryJ=q.saved.flightGalaxy.truckPose.batteryJ;
 showToast('8H · '+q.receipt.massKg+' kg recovered into real truck hopper · '+
   q.receipt.energyJ+' J paid');
 return q.receipt;
}
/* Player drives the original truck. These commands record a route and
 * verified ARRIVAL only; they never set vehicle position, produce stock or
 * debit electricity. Truck driving's existing power model stays authoritative.
 */
function logisticsRoutePlan8H(depotIds){
 const ctx=logisticsContext8H();
 if(!ctx.operatorNear||!ctx.truckPresent||truckOccupied||!eva||
  !truckBody||truckBody!==nearest||!truckLocal||!nearest?.landable)
  throw Error('8H routes require the original parked truck and nearby on-foot EVA operator');
 if(!Array.isArray(depotIds)||depotIds.length<2||depotIds.some(id=>
    !ctx.depots.some(d=>d.id===id)))
  throw Error('8H select two or more actual same-world manufactured depots');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H route save unavailable; original cargo remains unchanged');
 const saved=SF.load(),prior=logisticsRoutes8h.snapshot();
 const next=StarfallPhysicalRoutes8H.create(prior);
 let serial=next.list().length+1;
 while(next.get('8h-route:'+serial))serial++;
 const planned=next.plan({id:'8h-route:'+serial,depotIds,
  bodyId:nearest.id,bodyRadius:nearest.radius,timeS:simTime,
  physical8a:saved.physical8a,materials8a:saved.materials8a,
  truckPose:saved.flightGalaxy?.truckPose});
 if(SF.save({logisticsRoutes8h:planned.routes})!==true||SF.storageStatus().durable!==true||
  JSON.stringify(SF.load().logisticsRoutes8h)!==JSON.stringify(planned.routes))
  throw Error('8H route write/readback failed; no live route changed');
 logisticsRoutes8h=next;
 showToast('8H · '+planned.route.stops.length+' real depots plotted. DRIVE the original truck to each stop.');
 return planned.route;
}
function logisticsRouteArrive8H(routeId){
 const ctx=logisticsContext8H(),route=logisticsRoutes8h.get(routeId);
 const stop=route?.stops?.[route.nextIndex];
 if(!ctx.operatorNear||!ctx.truckPresent||!eva||truckOccupied||!stop||
  !truckBody||truckBody!==nearest||!truckLocal||!evaLocal||
  interiorState||shipWalking8e||mining8d.active)
  throw Error('8H park the original truck, exit on foot and approach next installed depot');
 const depot=physical8a.get(stop.depotId);
 if(!depot||depot.location?.bodyId!==nearest.id||
  StarfallOutposts.arc(evaLocal,depot.location.local,nearest.radius)>15)
  throw Error('8H EVA operator must approach within 15 scene units of next physical dock');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H physical arrival cannot be confirmed without durable storage');
 const saved=SF.load(),next=StarfallPhysicalRoutes8H.create(logisticsRoutes8h.snapshot());
 const observed=next.observe({id:routeId,timeS:simTime,
  bodyId:nearest.id,bodyRadius:nearest.radius,
  physical8a:saved.physical8a,materials8a:saved.materials8a,
  truckPose:saved.flightGalaxy?.truckPose});
 if(SF.save({logisticsRoutes8h:observed.routes})!==true||
  SF.storageStatus().durable!==true||
  JSON.stringify(SF.load().logisticsRoutes8h)!==JSON.stringify(observed.routes))
  throw Error('8H arrival not durably saved — original route remains pending');
 logisticsRoutes8h=next;
 showToast('8H · Physical arrival '+(observed.receipt.stopIndex+1)+' verified at '+stop.depotId);
 return observed;
}
function logisticsRouteCancel8H(routeId){
 const ctx=logisticsContext8H();
 if(!ctx.operatorNear||!ctx.truckPresent||truckOccupied||!eva)
  throw Error('8H only original on-foot truck operator can cancel route');
 saveFlight();
 if(SF.storageStatus().durable!==true)throw Error('8H route cancel requires durable save');
 const next=StarfallPhysicalRoutes8H.create(logisticsRoutes8h.snapshot());
 const q=next.cancel({id:routeId,timeS:simTime});
 if(SF.save({logisticsRoutes8h:q.routes})!==true||SF.storageStatus().durable!==true||
   JSON.stringify(SF.load().logisticsRoutes8h)!==JSON.stringify(q.routes))
  throw Error('8H route cancellation not persisted');
 logisticsRoutes8h=next;return q.route;
}
/* 8H offworld gameplay bridge: use the existing original 8D ship hold,
 * real flight and actual 8A / vehicle Joule owners. A manifest is NEVER a
 * remote instant transfer. Every state change is saved and read back before
 * live owners are replaced. No position, thrust or time is changed here.
 */
/* 8H native charged-grid conveyor bridge.
 * T02's ORIGINAL StarfallOutpostUI owns its solar/battery electrical changes.
 * Its already-paid pulse may grant bounded source-owned 8A material travel.
 * Never run a second grid, alter vehicle position, or spawn a dry material lot.
 */
function logisticsConveyorContext8H(){
 const assets=physical8a.list().filter(a=>a.type==='industrial_plant'&&
  a.condition>=.5&&a.state?.enabled===true&&
  a.location?.kind==='surface'&&['cargo_depot','conveyor_drive'].includes(a.state?.station)&&
  materials8a.containers().some(c=>c.id===a.state.containerId&&c.ownerId===a.id));
 const receipts=physical8a.serialize().transfers||[];
 const certified=assets.filter(a=>receipts.some(t=>t.action==='INSTALL'&&
  t.status==='COMMITTED'&&t.assetId===a.id&&t.sourceLotId&&
  Math.abs(t.massKg-a.massKg)<1e-6));
 const ctx=outpostContext(),here=ctx.bodyId;
 const depots=certified.filter(a=>a.state.station==='cargo_depot'&&a.location.bodyId===here);
 const paidDrives=certified.filter(a=>a.state.station==='conveyor_drive'&&
  a.location.bodyId===here&&a.massKg===180);
 const drives=paidDrives.filter(a=>a.state?.t02LoadId);
 const unwiredDrives=paidDrives.filter(a=>!a.state?.t02LoadId);
 const chemicalKinds=new Set(['reduction_furnace','glass_furnace','high_temp_cell',
  'electrolyzer','catalytic_reactor']);
 const plantTargets=physical8a.list().filter(a=>
  a.type==='industrial_plant'&&chemicalKinds.has(a.state?.station)&&
  a.location?.kind==='surface'&&a.location.bodyId===here&&
  a.condition>=.5&&a.state?.enabled===true&&
  a.state.dryFeedContainerId==='plantfeed8h:'+a.id&&
  receipts.some(t=>t.action==='INSTALL'&&t.status==='COMMITTED'&&
   t.assetId===a.id&&t.sourceLotId&&Math.abs(t.massKg-a.massKg)<1e-6)&&
  materials8a.containers().some(c=>c.id===a.state.dryFeedContainerId&&
   c.ownerId===a.id&&/dry-reactant feed hopper/i.test(c.kind)&&
   Math.abs(c.maxMassKg-120)<1e-6&&Math.abs(c.maxVolumeM3-.20)<1e-6));
 return{bodyId:here,bodyRadius:ctx.body?.radius||null,
  onFoot:ctx.landed&&ctx.eva&&!truckOccupied&&!shipWalking8e&&
   !interiorState&&!manufacturedOccupied8G,
  operatorLocal:ctx.eva&&ctx.local?[...ctx.local]:null,
  depots:depots.map(a=>({id:a.id,local:[...a.location.local],
    containerId:a.state.containerId,lots:materials8a.inventory(a.state.containerId)})),
  plantTargets:plantTargets.map(a=>({id:a.id,station:a.state.station,
    local:[...a.location.local],containerId:a.state.dryFeedContainerId,
    lots:materials8a.inventory(a.state.dryFeedContainerId)})),
  unwiredDrives:unwiredDrives.map(a=>({id:a.id,local:[...a.location.local],
    kitMaterialId:a.state.kitMaterialId,massKg:a.massKg})),
  drives:drives.map(a=>({id:a.id,local:[...a.location.local],
    containerId:a.state.containerId,portId:a.state.t02LoadId,
    stock:materials8a.inventory(a.state.containerId)})),
  packets:conveyorPackets8h.list(),timeS:simTime,
  gridReport:window.StarfallOutpostUI?.powerReports?.get(here)||null};
}
/* Material-free electrical bookkeeping port for ALREADY paid 8E drive hardware.
 * This does not gift a wire, source battery, generator or 8A stock.
 * Original native outpost module remains the single 48V power owner.
 */
function logisticsConveyorInstallPort8H(driveId){
 const ctx=logisticsConveyorContext8H(),os=window.StarfallOutpostUI;
 if(!ctx.onFoot||!ctx.operatorLocal||!ctx.bodyId||!ctx.bodyRadius)
  throw Error('Walk outside a physically landed ship on this world to service the certified conveyor');
 if(!ctx.unwiredDrives.some(x=>x.id===driveId))
  throw Error('Select an original paid 180 kg drive with no existing T02 load');
 if(!os?.store||typeof os.store.restore!=='function'||
    typeof os.durableSnapshot!=='function'||typeof os.advancePowerTo!=='function')
  throw Error('Original T02 outpost store is unavailable');
 const installed=physical8a.serialize(),original=os.durableSnapshot();
 if(SF.storageStatus().durable!==true)
  throw Error('Original durable 8A and T02 save unavailable; cannot install port');
 const result=StarfallConveyorPowerPort8H.attach({
  physical8a:installed,outpost5:original,driveId,
  operatorLocal:ctx.operatorLocal,bodyId:ctx.bodyId,
  bodyRadius:ctx.bodyRadius,timeS:simTime});
 const portState={...original,...result.outpost5};
 const patch={physical8a:result.physical8a,outpost5:portState};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H native electrical port was not durably committed');
 const checked=SF.load();
 for(const [key,value] of Object.entries(patch))
  if(JSON.stringify(checked[key])!==JSON.stringify(value))
   throw Error('8H original physical hardware/T02 port readback mismatch; reload before retrying');
 physical8a=StarfallPhysical8A.create(result.physical8a);
 os.store.restore(result.outpost5);
 os.advancePowerTo(simTime);
 showToast('8H · '+driveId+' native 250 W T02 load installed; WIRE its port in OUTPOSTS / ENGINEERING');
 return result.receipt;
}
function logisticsConveyorStart8H(lotId,sourceId,driveId,targetId,massKg){
 const ctx=logisticsConveyorContext8H(),phys=physical8a;
 if(!ctx.onFoot||!ctx.operatorLocal||!ctx.bodyId||!ctx.bodyRadius)
  throw Error('8H conveyor initiation requires a real landed on-foot EVA operator');
 const plantSource=ctx.plantTargets.some(x=>x.id===sourceId);
 const depotSource=ctx.depots.some(x=>x.id===sourceId);
 if(sourceId===targetId||!(plantSource||depotSource)||
  !(ctx.depots.some(x=>x.id===targetId)||
    !plantSource&&ctx.plantTargets.some(x=>x.id===targetId))||
  !ctx.drives.some(x=>x.id===driveId))
  throw Error('8H choose paid depot → depot/plant OR paid surface plant OUTPUT hopper → depot; a genuinely wired 250W drive is mandatory');
 const source=phys.get(sourceId),
  sourceContainerId=plantSource?source.state.dryFeedContainerId:source.state.containerId,
  lot=materials8a.inventory(sourceContainerId).find(x=>x.id===lotId);
 if(!lot||!Number.isFinite(massKg)||massKg<=0||massKg>40||
  lot.massKg+1e-7<massKg)
  throw Error('8H choose a genuine dry original 8A source lot and <=40 kg mass');
 if(StarfallOutposts.arc(ctx.operatorLocal,source.location.local,ctx.bodyRadius)>15)
  throw Error('8H walk within 15 scene units of actual loading dock');
 const os=window.StarfallOutpostUI;
 if(!os?.store||typeof os.advancePowerTo!=='function'||!os.powerReports||
  typeof os.durableSnapshot!=='function')
  throw Error('8H actual original T02 outpost clock unavailable');
 // Settle all prior original native energy, then request a zero-dt sampled
 // 48V report at the *current* simulation timestamp. A zero-dt check never
 // debits battery, creates charge, or advances conveyor position.
 os.advancePowerTo(simTime);os.advancePowerTo(simTime);
 const report=os.powerReports.get(ctx.bodyId);
 if(!report||Math.abs(report.simulatedAtS-simTime)>1e-6||
  report.dtS!==0)throw Error('8H require current exact original T02 power observation');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H cannot reserve original material with unavailable durable save');
 const saved=SF.load();
 const store={...os.durableSnapshot(),lastTick:simTime};
 const next=StarfallConveyorPackets8H.create(saved.logisticsConveyorPackets8h);
 let serial=next.list().length+1;
 while(next.list().some(x=>x.id==='8h-packet:'+serial))serial++;
 const q=next.start({id:'8h-packet:'+serial,sourceLotId:lotId,
  sourceId,targetId,driveIds:[driveId],massKg,bodyId:ctx.bodyId,
  bodyRadius:ctx.bodyRadius,timeS:simTime,physical8a:saved.physical8a,
  materials8a:saved.materials8a,outpost5:store,powerReport:report});
 const patch={materials8a:q.materials8a,logisticsConveyorPackets8h:q.packets,
  outpost5:store};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H source-owned packet reservation not durably saved');
 const read=SF.load();for(const [key,v] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(v))
   throw Error('8H original packet save readback mismatch; reload before continuing');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 os.store.lastTick=simTime;
 conveyorPackets8h=next;
 showToast('8H · '+massKg.toFixed(2)+' kg reserved at real conveyor. Wait for paid original 48V pulses.');
 return q.receipt;
}
function logisticsConveyorHasActive8H(bodyId){
 return conveyorPackets8h.list().some(j=>j.status==='ACTIVE'&&j.bodyId===bodyId);
}
function logisticsConveyorNativeTick8H({bodyId,outpost5,powerReport,timeS}={}){
 if(!bodyId||!powerReport||!(powerReport.dtS>0))
  return{changed:false,reason:'NO_REAL_PAID_TICK'};
 const active=conveyorPackets8h.list().filter(j=>j.status==='ACTIVE'&&j.bodyId===bodyId);
 if(!active.length)return{changed:false,reason:'NO_ACTIVE_PACKET'};
 const body=galaxy.byId.get(bodyId);
 if(!body?.landable)return{changed:false,reason:'NO_PHYSICAL_BODY'};
 const q=StarfallConveyorNativeBridge8H.observe({
  packets:conveyorPackets8h.snapshot(),materials8a:materials8a.snapshot(),
  physical8a:physical8a.serialize(),outpost5,powerReport,
  bodyId,bodyRadius:body.radius,timeS});
 if(!q.changed)return q;
 // The original outpost has already consumed the native source Joules ONCE.
 // Persist its exact updated energy together with 8A dry custody and packet
 // clock, BEFORE swapping live materials. No second grid call or battery debit.
 const patch={materials8a:q.materials8a,logisticsConveyorPackets8h:q.packets,
  outpost5};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H native T02 conveyor transaction could not be durably committed');
 const read=SF.load();
 for(const [key,v] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(v))
   throw Error('8H source-owned native power / material write mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 conveyorPackets8h=StarfallConveyorPackets8H.create(q.packets);
 if(q.receipt)showToast('8H · physical 8A conveyor hop '+q.receipt.massKg+
  ' kg · original 48V motor power paid once');
 return q;
}
/* 8H live source-owned rated compressed-gas pipeline.
 * Uses original physically fabricated 8E vessels/320kg pipe, original 8A
 * certified compressed stock, one real paid native T02 load, and durable
 * actual saved power state. Never teleports gas or runs a second grid.
 */
/* Read ONLY from authoritative 8A cargo, manufacturing, 8C finite
 * depletion, paid T02 outpost and actual original vehicle/flight operations.
 * A surface depot is NOT connected to the ship's smelter by a UI graph:
 * original truck pickup + driven transit + 8D ship loader remain mandatory.
 */
function industryFlowContext8H(){
 const o=outpostContext(),out=window.StarfallOutpostUI;
 const industry=StarfallIndustryFlow8H.inspect({
  bodyId:o.bodyId,bodyRadius:o.body?.radius||0,
  physical8a:physical8a.serialize(),
  materials8a:materials8a.snapshot(),
  outpost5:out?.durableSnapshot?.()||{schema:1,items:[],wires:[]},
  conveyorPackets:conveyorPackets8h.snapshot(),
  pressurePackets:pressureGasPackets8h.snapshot(),
  logisticsOrders:logisticsOrders8h.list(),
  offworldManifests:offworldManifests8h.list(),
  miningHistory:mining8d.snapshot().history,
  refineryJob:refinery8e.active,
  factoryJob:factory8f.active,
  factoryReceipts:factory8f.receipts?.length||0,
  surveys:resources8c.observations().length
 });
 return industry;
}
function logisticsPressureContext8H(){
 const ctx=outpostContext(),bodyId=ctx.bodyId,
  all=physical8a.list(),receipts=physical8a.serialize().transfers||[],
  containers=materials8a.containers();
 const certified=all.filter(a=>a.location?.kind==='surface'&&
  a.location.bodyId===bodyId&&a.condition>=.8&&a.state?.enabled===true&&
  receipts.some(t=>t.action==='INSTALL'&&t.status==='COMMITTED'&&
   t.assetId===a.id&&t.sourceLotId&&Math.abs(t.massKg-a.massKg)<1e-6)&&
  containers.some(c=>c.id===a.state.containerId&&c.ownerId===a.id));
 const pipes=certified.filter(a=>a.type==='industrial_plant'&&
  a.state?.station==='pressure_pipeline'&&
  a.state?.kitMaterialId==='plant_kit_pressure_pipeline'&&
  a.massKg===320&&a.state.ratedPressurePa>=8e6).map(a=>({
  id:a.id,location:[...a.location.local],
  portId:a.state.t02LoadId||null,
  contents:materials8a.inventory(a.state.containerId),
  maxPressurePa:a.state.ratedPressurePa,
  condition:a.condition}));
 const vessels=certified.filter(a=>a.type==='industrial_vessel'&&
  a.state?.ratedPressurePa>=5e6&&
  StarfallPressureGasPackets8H.MOL[a.state.materialId]).map(a=>({
   id:a.id,materialId:a.state.materialId,
   contents:materials8a.inventory(a.state.containerId),
   location:[...a.location.local],ratedPressurePa:a.state.ratedPressurePa,
   volumeM3:a.volumeM3}));
 return{bodyId,bodyRadius:ctx.body?.radius||0,
  onFoot:ctx.landed&&ctx.eva&&!truckOccupied&&!shipWalking8e&&
   !interiorState&&!manufacturedOccupied8G,
  operatorLocal:ctx.eva&&ctx.local?[...ctx.local]:null,
  pipes,vessels,packets:pressureGasPackets8h.list(),timeS:simTime,
  gridReport:window.StarfallOutpostUI?.powerReports?.get(bodyId)||null};
}
function logisticsPressureInstallPort8H(pipeId){
 const ctx=logisticsPressureContext8H(),os=window.StarfallOutpostUI;
 if(!ctx.onFoot||!ctx.operatorLocal||!ctx.bodyId||!ctx.bodyRadius)
  throw Error('8H only actual on-foot EVA operator can commission pressure-pipe electrical port');
 if(!ctx.pipes.some(x=>x.id===pipeId&&!x.portId))
  throw Error('8H select a real paid and uncommissioned 320kg rated pressure pipe');
 if(!os?.store?.restore||!os?.durableSnapshot||!os?.advancePowerTo)
  throw Error('8H original native 48V T02 owner unavailable');
 if(SF.storageStatus().durable!==true)
  throw Error('8H original save is not durable; cannot commission pump');
 const original=physical8a.serialize(),outpost=os.durableSnapshot();
 const q=StarfallPressurePipePowerPort8H.attach({
  physical8a:original,materials8a:materials8a.snapshot(),outpost5:outpost,
  pipelineId:pipeId,operatorLocal:ctx.operatorLocal,bodyId:ctx.bodyId,
  bodyRadius:ctx.bodyRadius,timeS:simTime});
 const patch={physical8a:q.physical8a,outpost5:{...outpost,...q.outpost5}};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H physical pressure-line and original T02 port not durably saved');
 const stored=SF.load();
 for(const [key,value] of Object.entries(patch))
  if(JSON.stringify(stored[key])!==JSON.stringify(value))
   throw Error('8H original 8A physical and native T02 write mismatch');
 physical8a=StarfallPhysical8A.create(q.physical8a);
 os.store.restore(q.outpost5);
 os.advancePowerTo(simTime);
 showToast('8H · 420 W pressure pump port physically installed (UNWIRED); connect original T02 source');
 return q.receipt;
}
function logisticsPressureStart8H(lotId,sourceId,pipeId,targetId,massKg){
 const ctx=logisticsPressureContext8H(),os=window.StarfallOutpostUI;
 if(!ctx.onFoot||!ctx.operatorLocal||!ctx.bodyId||!ctx.bodyRadius)
  throw Error('8H board or land real ship and walk EVA to the rated pipe');
 const pipe=ctx.pipes.find(x=>x.id===pipeId);
 if(!pipe?.portId||!ctx.vessels.some(x=>x.id===sourceId)||
  !ctx.vessels.some(x=>x.id===targetId)||sourceId===targetId)
  throw Error('8H select real source and destination gas vessels and one commissioned rated pump');
 if(StarfallOutposts.arc(ctx.operatorLocal,pipe.location,ctx.bodyRadius)>15)
  throw Error('8H real EVA operator must stand within 15 scene units of pressure pipe manifold');
 if(!Number.isFinite(massKg)||massKg<=0||massKg>5)
  throw Error('8H finite rated gas packet must be 0-5kg');
 if(!os?.durableSnapshot||!os?.advancePowerTo||!os?.powerReports)
  throw Error('8H original native 48V source grid unavailable');
 os.advancePowerTo(simTime);os.advancePowerTo(simTime);
 const report=os.powerReports.get(ctx.bodyId);
 if(!report||report.dtS!==0||Math.abs(report.simulatedAtS-simTime)>1e-6)
  throw Error('8H require real exact current native T02 pressure-pump report');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H actual paid gas reservation cannot commit without durable source save');
 const snapshot=SF.load(),outpost={...os.durableSnapshot(),lastTick:simTime};
 const api=StarfallPressureGasPackets8H.create(snapshot.logisticsPressureGasPackets8h);
 let serial=api.list().length+1;
 while(api.list().some(x=>x.id==='8h-pressure:'+serial))serial++;
 const q=api.start({id:'8h-pressure:'+serial,sourceLotId:lotId,
  sourceId,pipeId,targetId,massKg,bodyId:ctx.bodyId,bodyRadius:ctx.bodyRadius,
  timeS:simTime,physical8a:snapshot.physical8a,
  materials8a:snapshot.materials8a,outpost5:outpost,
  powerReport:report,operatorLocal:ctx.operatorLocal});
 const patch={materials8a:q.materials8a,
  logisticsPressureGasPackets8h:q.packets,outpost5:outpost};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H original rated gas 8A reservation not durably committed');
 const read=SF.load();
 for(const [key,v] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(v))
   throw Error('8H rated gas original source owner readback mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 pressureGasPackets8h=StarfallPressureGasPackets8H.create(q.packets);
 os.store.lastTick=simTime;
 showToast('8H · original '+massKg.toFixed(2)+'kg compressed '+q.receipt.materialId+
  ' RESERVED for real T02 powered pipe');
 return q.receipt;
}
function logisticsPressureHasActive8H(bodyId){
 return pressureGasPackets8h.list().some(j=>j.status==='ACTIVE'&&j.bodyId===bodyId);
}
function logisticsPressureNativeTick8H({bodyId,outpost5,powerReport,timeS}={}){
 if(!bodyId||!powerReport||!(powerReport.dtS>0)||
  !logisticsPressureHasActive8H(bodyId))
  return{changed:false,reason:'NO_REAL_PAID_GAS_PUMP_TICK'};
 const body=galaxy.byId.get(bodyId);
 if(!body?.landable)throw Error('8H rated gas pump cannot operate off a real planet');
 const q=StarfallPressureGasPackets8H.create(pressureGasPackets8h.snapshot())
  .observe({packets:pressureGasPackets8h.snapshot(),
   materials8a:materials8a.snapshot(),physical8a:physical8a.serialize(),
   outpost5,powerReport,bodyId,bodyRadius:body.radius,timeS});
 if(!q.changed)return q;
 const patch={materials8a:q.materials8a,
  logisticsPressureGasPackets8h:q.packets,outpost5};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H original rated gas pipe cannot commit source owner and native energy');
 const read=SF.load();
 for(const [key,v] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(v))
   throw Error('8H actual compressed gas native T02 paid transaction readback mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 pressureGasPackets8h=StarfallPressureGasPackets8H.create(q.packets);
 if(q.receipt)showToast('8H · '+q.materialMassKg+' kg compressed gas physical pipe hop · energy paid once');
 return q;
}
/* Original T02 grid has JUST debited the real powered 420W pipe.
 * This observer only commits the reserved original 8A pipe→rated vessel
 * lot when the native report actually served the installed port.
 */
/* ORIGINAL native 48V T02 pump has already paid its 420W interval:
 * reserve original gas in source vessel; move to actual 8A 80L pipe only
 * after 420W paid pressure work; pay second flange handoff before plant
 * may consume this exact physical original 8A pipe lot.
 */
function industrialGasInputNativeTick8H({bodyId,outpost5,powerReport,timeS}={}){
 if(!bodyId||!powerReport||!(powerReport.dtS>0)||
    !chemicalGasInput8h.active(bodyId))
  return{changed:false,reason:'NO_ACTIVE_REAL_REAGENT_GAS'};
 const body=galaxy.byId.get(bodyId);
 if(!body?.landable)throw Error('8H chemical inlet pump requires physical world');
 const q=StarfallChemicalGasInput8H.create(chemicalGasInput8h.snapshot())
  .observe({materials8a:materials8a.snapshot(),physical8a:physical8a.serialize(),
   outpost5,powerReport,bodyId,bodyRadius:body.radius,timeS});
 if(!q.changed)return q;
 const patch={materials8a:q.materials8a,chemicalGasInput8h:q.transit,outpost5};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H genuine rated inlet pipe source and native power not durable');
 const read=SF.load();
 for(const [key,value] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(value))
   throw Error('8H native original inlet gas source and battery readback mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 chemicalGasInput8h=StarfallChemicalGasInput8H.create(q.transit);
 if(q.receipts.length&&q.receipts.some(x=>x.status==='REACTOR_INLET_READY'))
  showToast('8H · original chemical reagent gas physically pumped to reactor inlet');
 return q;
}
function industrialGasOutputNativeTick8H({bodyId,outpost5,powerReport,timeS}={}){
 if(!bodyId||!powerReport||!(powerReport.dtS>0)||
    !chemicalGasOutput8h.active(bodyId))
  return{changed:false,reason:'NO_ORIGINAL_CHEMICAL_GAS_PENDING'};
 const body=galaxy.byId.get(bodyId);
 if(!body?.landable)throw Error('Original 8H chemical discharge needs actual planet radius');
 const q=StarfallChemicalGasOutput8H.create(chemicalGasOutput8h.snapshot())
  .observe({materials8a:materials8a.snapshot(),physical8a:physical8a.serialize(),
   outpost5,powerReport,bodyId,bodyRadius:body.radius,timeS});
 if(!q.changed)return q;
 const patch={materials8a:q.materials8a,chemicalGasOutput8h:q.transit,outpost5};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H original chemical 80L gas pipe owner and native battery not durable');
 const read=SF.load();
 for(const [key,v] of Object.entries(patch))
  if(JSON.stringify(read[key])!==JSON.stringify(v))
   throw Error('8H original native T02 paid chemical gas transaction readback mismatch');
 materials8a=StarfallMaterials8A.create(q.materials8a);
 chemicalGasOutput8h=StarfallChemicalGasOutput8H.create(q.transit);
 if(q.arrivals.length)showToast('8H · '+q.arrivals.length+' real chemical output gas lots pumped into rated vessels');
 return q;
}
function logisticsOffworldContext8H(){
 const shipHold=materials8a.inventory(StarfallOffworldManifest8H.HOLD);
 const currently=landed&&nearest?.landable&&shipBody===nearest&&!!shipLocal;
 const onFoot=currently&&eva&&!truckOccupied&&!interiorState&&
  !shipWalking8e&&!manufacturedOccupied8G&&!!evaLocal;
 const nearShip=onFoot&&StarfallOutposts.arc(evaLocal,shipLocal,nearest.radius)<=75;
 const physical=physical8a.serialize();
 const depots=physical8a.list().filter(a=>a.type==='industrial_plant'&&
  a.state?.station==='cargo_depot'&&a.state.enabled===true&&a.condition>=.5&&
  a.location?.kind==='surface'&&
  physical.transfers.some(t=>t.action==='INSTALL'&&t.status==='COMMITTED'&&
   t.assetId===a.id&&t.sourceLotId&&Math.abs(t.massKg-a.massKg)<1e-6)&&
  materials8a.containers().some(c=>c.id===a.state.containerId&&c.ownerId===a.id&&
   /dry-solid cargo dock/i.test(c.kind||''))).map(a=>({
    id:a.id,bodyId:a.location.bodyId,
    worldName:galaxy.byId.get(a.location.bodyId)?.name||a.location.bodyId,
    systemId:galaxy.byId.get(a.location.bodyId)?.systemId||null,
    containerId:a.state.containerId,
    storedKg:materials8a.used(a.state.containerId).massKg
  }));
 return {shipHold,depots,manifests:offworldManifests8h.list(),
  currentWorldId:currently?nearest.id:null,shipSystemId:shipBody?.systemId||null,
  onFoot:!!onFoot,nearShip:!!nearShip,landed:!!landed,timeS:simTime};
}
function logisticsOffworldApply8H(action,manifestId,lotId,depotId){
 if(!['REGISTER','CANCEL','DEPART','ARRIVE','DELIVER'].includes(action))
  throw Error('8H unknown source-owned offworld operation');
 const c=logisticsOffworldContext8H();
 const existing=offworldManifests8h.list().find(x=>x.id===manifestId);
 if(action==='REGISTER'||action==='CANCEL'||action==='DELIVER'){
  if(!c.onFoot||!c.nearShip)throw Error('8H park the ORIGINAL landed ship and walk to its physical EVA dock');
 }
 if(action==='DEPART'&&landed)throw Error('8H fly the original ship out of atmosphere first');
 if(action==='ARRIVE'&&(!landed||shipBody!==nearest))
  throw Error('8H land the original ship at its destination first');
 saveFlight();
 if(SF.storageStatus().durable!==true)
  throw Error('8H offworld operation requires durable original save; no stock moved');
 const saved=SF.load();
 const next=StarfallOffworldManifest8H.create(saved.logisticsOffworldManifests8h);
 const flightGalaxy=saved.flightGalaxy;
 const world=id=>{const w=galaxy.byId.get(id);
  if(!w?.landable)throw Error('8H destination is not a real landable galaxy world');
  return {id:w.id,systemId:w.systemId,radius:w.radius,
   position:[...w.position],landable:true};
 };
 const now=simTime;
 let q;
 if(action==='REGISTER'){
  const dest=physical8a.get(depotId);
  if(!c.currentWorldId||!c.nearShip||!dest?.location?.bodyId||
     !c.depots.some(x=>x.id===depotId&&x.systemId===shipBody.systemId&&
       x.bodyId!==c.currentWorldId))
   throw Error('8H requires a PRE-EXISTING paid manufactured depot on a different world of this real system');
  const lot=shipHoldFor8H(lotId);
  let serial=next.list().length+1;
  while(next.get('8h-manifest:'+serial))serial++;
  q=next.register({id:'8h-manifest:'+serial,lotId,massKg:lot.massKg,depotId,
   originWorld:world(c.currentWorldId),destinationWorld:world(dest.location.bodyId),
   physical8a:saved.physical8a,materials8a:saved.materials8a,
   flightGalaxy,timeS:now});
 }else{
  if(!existing)throw Error('8H original ship manifest ID not found');
  const common={id:manifestId,flightGalaxy,materials8a:saved.materials8a,timeS:now};
  if(action==='CANCEL')q=next.cancel({...common,originWorld:world(existing.sourceWorldId)});
  else if(action==='DEPART')q=next.depart({...common,originWorld:world(existing.sourceWorldId)});
  else if(action==='ARRIVE')q=next.arrive({...common,
   destinationWorld:world(existing.destinationWorldId)});
  else q=next.deliver({...common,destinationWorld:world(existing.destinationWorldId),
   onFoot:true,operatorLocal:[...evaLocal],physical8a:saved.physical8a,
   engineeringVehicles:saved.engineeringVehicles,
   energyReceipts:saved.logisticsEnergyReceipts8h||[]});
 }
 const patch={logisticsOffworldManifests8h:q.manifests};
 if(q.materials8a)patch.materials8a=q.materials8a;
 if(q.engineeringVehicles)patch.engineeringVehicles=q.engineeringVehicles;
 if(q.energyReceipts)patch.logisticsEnergyReceipts8h=q.energyReceipts;
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)
  throw Error('8H offworld transaction did not reach durable local storage');
 const read=SF.load();
 for(const [k,v] of Object.entries(patch))
  if(JSON.stringify(read[k])!==JSON.stringify(v))
   throw Error('8H offworld durable readback mismatch; reload the saved game before continuing');
 offworldManifests8h=next;
 if(q.materials8a)materials8a=StarfallMaterials8A.create(q.materials8a);
 if(q.engineeringVehicles){
  vehicleStore.update('ship',{...vehicleStore.get('ship').state,
   energyJ:q.engineeringVehicles.states.ship.energyJ});
 }
 if(q.energyReceipts)logisticsEnergyReceipts8h=JSON.parse(JSON.stringify(q.energyReceipts));
 const state=q.manifest.status;
 showToast('8H · '+manifestId+' '+state+' — original ship cargo and Joules source-owned');
 return q.manifest;
}
// Shared original-truck operations: physical custody and mining ledgers remain authoritative.
function cycleSimulationSpeed(){
 timeScale=timeScale===1?10:timeScale===10?100:1;
 showToast('Simulation speed '+timeScale+'×');return timeScale;
}
function truckHudInfo(){
 const hopper=materials8a.used(StarfallMining8D.TRUCK),hold=materials8a.used(StarfallMining8D.SHIP);
 const ctx=miningContext8D(),site=miningDeposit8D(),op=mining8d.active;
 const surveyed=!!site&&resources8c.observations().some(x=>x.siteId===site.id);
 const lots=materials8a.inventory(StarfallMining8D.TRUCK),moving=keys.has('KeyW')||keys.has('KeyS')||keys.has('ArrowUp')||keys.has('ArrowDown');
 const spareHead=materials8a.inventory(StarfallMining8D.SHIP).find(l=>l.materialId==='drill_head'&&
  l.grade>=.98&&l.massKg-materials8a.operations().filter(o=>o.status==='RESERVED'&&o.lotId===l.id)
   .reduce((n,o)=>n+o.massKg,0)>=StarfallMining8D.SERVICE.headMassKg);
 return {occupied:truckOccupied,cargoMode:cargo8b.mode,onRamp:cargo8b.mode==='ramp',
  world:nearest?.name||'Unknown',batteryJ:truckBatteryJ,batteryPct:Math.round(truckBatteryJ/44e6*100),
  hopperKg:hopper.massKg,hopperLimitKg:StarfallMining8D.LIMITS.truckMassKg,
  shipHoldKg:hold.massKg,lights:truckLights,camera:camMode===1?'CAB':'CHASE',shoreCrawl:truckShoreCrawl8ER,timeScale,
  drillConditionPct:Math.round(mining8d.toolCondition*100),
  deposit:site?.label||null,surveyed,oreRemainingKg:site?resources8c.remaining(site):0,
  cycle:op?.type||null,cyclePct:op?Math.min(100,Math.round(op.elapsedS/op.durationS*100)):0,
  canExit:truckOccupied&&!moving&&(cargo8b.mode!=='ramp'||cargo8b.pose.z<=BAY8B.BAY.rearZ-BAY8B.BAY.vehicleLength/2+.01),
  canDrill:!!(truckOccupied&&cargo8b.mode==='ground'&&!op&&ctx.truckPresent&&ctx.truckIdle&&ctx.operatorNear&&surveyed&&site&&
    resources8c.remaining(site)>=StarfallMining8D.DRILL.kgPerBatch&&truckBatteryJ>=StarfallMining8D.DRILL.minimumEnergyJ&&mining8d.toolCondition>=.1),
  canLoad:!!(truckOccupied&&cargo8b.mode==='ground'&&!op&&ctx.truckPresent&&ctx.truckIdle&&ctx.operatorNear&&ctx.truckNearShip&&lots.length),
  serviceHeadLotId:spareHead?.id||null,
  canService:!!(truckOccupied&&cargo8b.mode==='ground'&&!op&&ctx.truckPresent&&ctx.truckIdle&&
   ctx.operatorNear&&ctx.truckNearShip&&ctx.shipBodyId===ctx.bodyId&&spareHead&&
   mining8d.toolCondition<1-1e-8&&truckBatteryJ>=StarfallMining8D.SERVICE.minimumEnergyJ),
  lots:lots.map(l=>({id:l.id,materialId:l.materialId,massKg:l.massKg})),
  hint:cargo8b.mode==='ramp'?(cargo8b.pose.z<=BAY8B.BAY.rearZ-BAY8B.BAY.vehicleLength/2+.01?'PARKED ON DECK · EXIT TO SHIP INTERIOR':'MOVE FULLY INTO BAY OR REVERSE OFF RAMP'):
   op?op.type+' '+Math.round(op.elapsedS/op.durationS*100)+'% · KEEP PARKED':
   !surveyed?'SURVEY DEPOSIT ON FOOT BEFORE DRILLING':'PARK OVER SURVEYED DEPOSIT TO MINE'};
}
function truckHudAction(action,lotId){
 if(!truckOccupied)throw Error('Enter expedition truck first');
 if(action==='EXIT')return exitTruck();
 if(action==='MAP'){openChart();return true;}
 if(action==='VIEW'){camMode=(camMode+1)%2;camEye=null;return true;}
 if(action==='TIME')return cycleSimulationSpeed();
 if(action==='LIGHTS'){truckLights=!truckLights;headlights=truckLights;return true;}
 if(action==='SHORE'){truckShoreCrawl8ER=!truckShoreCrawl8ER;
  showToast('SHORE CRAWL '+(truckShoreCrawl8ER?'ON · VERY LOW SPEED · HIGH ENERGY':'OFF · NORMAL DRIVE'));
  saveFlight();return true;}
 if(action==='MINE'){if(!truckHudInfo().canDrill)throw Error('Park over a surveyed deposit with adequate battery and drill condition');return miningStart8D();}
 if(action==='LOAD'){
  if(!truckHudInfo().canLoad)throw Error('Park near landed ship with a real ore lot');
  const lot=materials8a.inventory(StarfallMining8D.TRUCK).find(l=>l.id===lotId);
  if(!lot)throw Error('Select an existing truck ore lot');
  return miningLoad8D(lot.id,Math.min(50,lot.massKg));
 }
 if(action==='CANCEL')return miningCancel8D();
 if(action==='SERVICE'){
  const info=truckHudInfo();if(!info.canService)throw Error('Park beside landed ship with a certified spare drill head and 120 kJ battery');
  return miningService8D(info.serviceHeadLotId);
 }
 throw Error('Unknown truck action');
}
function shipHoldFor8H(lotId){
 const lot=materials8a.inventory(StarfallOffworldManifest8H.HOLD).find(x=>x.id===lotId);
 if(!lot||!Number.isFinite(lot.massKg)||lot.massKg<=0)
  throw Error('8H choose one genuine physically loaded original ship cargo lot');
 return lot;
}
function logisticsOffworldRegister8H(lotId,depotId){
 const already=offworldManifests8h.list();
 return logisticsOffworldApply8H('REGISTER','8h-manifest:'+(already.length+1),lotId,depotId);
}
function logisticsOffworldCancel8H(id){return logisticsOffworldApply8H('CANCEL',id);}
function logisticsOffworldDepart8H(id){return logisticsOffworldApply8H('DEPART',id);}
function logisticsOffworldArrive8H(id){return logisticsOffworldApply8H('ARRIVE',id);}
function logisticsOffworldDeliver8H(id){return logisticsOffworldApply8H('DELIVER',id);}
// Paid bounded ground storage prevents large ore campaigns filling the ship
// with mineral residues. Stocks remain on their original world indefinitely.
function tailingsContext8H(){
 const ship=vehicleStore.get('ship');return {bodyId:nearest?.id,shipEnergyJ:ship.state.energyJ,
  shipPowered:ship.state.powerEnabled&&ship.state.loads?.avionics!==false,
  ready:landed&&eva&&!truckOccupied&&!manufacturedOccupied8G&&!shipWalking8e&&!interiorState&&shipBody===nearest,
  piles:physical8a.list().filter(a=>a.location?.kind==='surface'&&a.location.bodyId===nearest?.id&&
   a.state?.station==='tailings_stockpile').map(a=>({id:a.id,used:materials8a.used(a.state.containerId)})),
  lots:materials8a.inventory(StarfallMining8D.SHIP).filter(l=>StarfallTailingsStorage8H.eligible(l,refinery8e.snapshot()))};
}
function tailingsTransfer8H(stockpileId){
 const c=tailingsContext8H();if(!c.ready||!c.shipPowered)throw Error('Surface EVA beside a landed powered ship required');
 if(saveFlight()!==true||SF.storageStatus().durable!==true)throw Error('Tailings storage needs a durable save; nothing moved');
 const ship=vehicleStore.get('ship');let materials=materials8a.snapshot(),energyJ=ship.state.energyJ,moved=0;
 let serial=materials.operations.filter(o=>o.id.startsWith('8h-tailings:')).length+1;
 for(const lot of c.lots){if(moved>=500-1e-7)break;
  const massKg=Math.min(lot.massKg,500-moved),jobId='8h-tailings:'+serial++;
  const q=StarfallTailingsStorage8H.transfer({jobId,materials,physical:physical8a.serialize(),refinery:refinery8e.snapshot(),
   stockpileId,lotId:lot.id,massKg,bodyId:nearest.id,bodyRadius:nearest.radius,shipLocal,evaLocal,
   shipLanded:landed,operatorEVA:eva,shipPowered:c.shipPowered,shipEnergyJ:energyJ});
  materials=q.materials;energyJ=q.shipEnergyJ;moved+=massKg;
 }
 if(!moved)throw Error('No original refinery tailings in ship hold');
 const vehicles=vehicleStore.serialize();vehicles.states.ship={...vehicles.states.ship,energyJ};
 const patch={materials8a:materials,engineeringVehicles:vehicles};
 if(SF.save(patch)!==true||SF.storageStatus().durable!==true)throw Error('Tailings transfer was not durably saved');
 const saved=SF.load();if(JSON.stringify(saved.materials8a)!==JSON.stringify(materials)||saved.engineeringVehicles.states.ship.energyJ!==energyJ)
  throw Error('Tailings durable readback mismatch; reload saved owners before continuing');
 materials8a=StarfallMaterials8A.create(materials);vehicleStore.update('ship',{...ship.state,energyJ});
 showToast('8H · '+moved.toFixed(1)+' kg tailings stored on '+nearest.name+' · '+Math.round(ship.state.energyJ-energyJ)+' J crane work');
 return{massKg:moved,usedJ:ship.state.energyJ-energyJ};
}
function miningContext8D(){
 const onWorld=landed&&!!nearest?.landable&&!!truckBody&&truckBody===nearest&&!!truckLocal&&cargo8b.mode==='ground';
 const truck=onWorld?truckWorldState():null,ship=shipBody===nearest?shipWorldState():null;
 const distanceToShip=truck&&ship?V.len(V.sub(truck.position,ship.position)):Infinity;
 const distanceToOperator=truck?V.len(V.sub(pos,truck.position)):Infinity;
 return {bodyId:nearest?.id||null,landed,truckPresent:!!truck,truckBodyId:truckBody?.id||null,
  shipBodyId:shipBody?.id||null,operatorNear:truckOccupied||(eva&&!interiorState&&!shipWalking8e&&distanceToOperator<=22),
  truckNearShip:distanceToShip<=65,truckIdle:!(truckOccupied&&(keys.has('KeyW')||keys.has('KeyS')||keys.has('ArrowUp')||keys.has('ArrowDown'))),
  energyJ:truckBatteryJ,truckOccupied,truckLocal:truckLocal?[...truckLocal]:null,
  truckHopper:materials8a.used(StarfallMining8D.TRUCK),shipWarehouse:materials8a.used(StarfallMining8D.SHIP),
  active:mining8d.active,drillCondition:mining8d.toolCondition};
}
function asteroidMiningContextLW07(){
 const body=nearest,local=evaLocal||groundLocal,available=body?.kind==='asteroid'&&landed&&eva&&!truckOccupied&&!interiorState&&shipBody===body;
 const deposit=available&&local?StarfallResources8C.site(body,local,GALAXY_SEED):null;
 const survey=deposit?resources8c.observations().find(x=>x.siteId===deposit.id&&x.instrument==='EVA field spectrometer'):null;
 const distance=deposit&&local?Math.acos(V.clamp(V.dot(V.norm(local),V.norm(deposit.local)),-1,1))*body.radius:Infinity;
 const shipDistance=available&&shipLocal&&local?Math.acos(V.clamp(V.dot(V.norm(local),V.norm(shipLocal)),-1,1))*body.radius:Infinity;
 const jet=!!(available&&body.isComet&&body.activity>.8&&Math.sin(simTime*.18+body.seed)>.86&&!safetyLine);
 const pouch=materials8a.used(StarfallAsteroidMiningLW07.POUCH),active=asteroidMiningLW07.active;
 return{available,jet,bodyId:body?.id||null,deposit,surveyed:!!survey,depositLabel:deposit?.label||'No local deposit',
  remainingKg:deposit?resources8c.remaining(deposit):0,nearDeposit:distance<=Math.max(12,(body?.radius||0)*.035),
  nearShip:shipDistance<=40,pouchMassKg:pouch.massKg,pouchVolumeM3:pouch.volumeM3,active:active?{...active,progress:V.clamp(active.elapsedS/active.durationS,0,1)}:null};
}
function asteroidSurveyLW07(local=evaLocal){
 const ctx=asteroidMiningContextLW07();if(!ctx.available||!local)throw Error('Exit the ship onto a landable asteroid before prospecting');
 const deposit=StarfallResources8C.site(nearest,local,GALAXY_SEED);if(!deposit)throw Error('No accessible resource occurrence at this asteroid surface cell');
 const before=resources8c.serialize(),report=resources8c.survey(deposit,simTime,'EVA field spectrometer');
 if(!saveFlight()){resources8c=StarfallResources8C.create(before);throw Error('Survey could not be saved; no persistent record was added');}
 return report;
}
function asteroidMineStartLW07(){
 const ctx=asteroidMiningContextLW07(),tool=window.StarfallMultitool9G;
 if(!ctx.available||!ctx.deposit)throw Error('Stand on a landable asteroid surface with an accessible deposit');
 if(ctx.jet)throw Error('Active gas jet · attach safety line or wait for it to subside');
 if(ctx.remainingKg<StarfallAsteroidMiningLW07.BATCH.massKg)throw Error('This surveyed deposit is depleted or has less than a 2 kg batch remaining');
 if(nearest.isComet&&ctx.pouchVolumeM3+2/850>StarfallAsteroidMiningLW07.LIMITS.pouchVolumeM3)throw Error('Stow ice before the next extraction');
 if(ctx.pouchMassKg+StarfallAsteroidMiningLW07.BATCH.massKg>StarfallAsteroidMiningLW07.LIMITS.pouchMassKg||ctx.pouchVolumeM3+StarfallAsteroidMiningLW07.BATCH.massKg*StarfallAsteroidMiningLW07.BATCH.volumeM3PerKg>StarfallAsteroidMiningLW07.LIMITS.pouchVolumeM3)throw Error('EVA sample pouch is full; stow its contents at the ship first');
 if(!tool)throw Error('EVA multitool is not initialized');
 return asteroidMiningLW07.start({deposit:ctx.deposit,surveyed:ctx.surveyed,bodyId:ctx.bodyId,
  bodyKind:nearest.kind,landed,eva,operatorNear:ctx.nearDeposit,chargeJ:tool.chargeJ});
}
function asteroidMineTransferLW07(){
 const ctx=asteroidMiningContextLW07();if(!ctx.available||!ctx.nearShip)throw Error('Carry the EVA pouch back to the landed ship before stowing samples');
 const lots=materials8a.inventory(StarfallAsteroidMiningLW07.POUCH);if(!lots.length)throw Error('The EVA sample pouch is empty');
 const lot=lots[0],massKg=lot.massKg,prior=materials8a,transferId='lw07:eva-transfer:'+lot.id+':'+Math.floor(simTime*1000);
 const result=asteroidMiningLW07.transfer(materials8a,lot.id,massKg,transferId);materials8a=result.materials;lastAsteroidMiningError='';
 if(!saveFlight()){materials8a=prior;throw Error('Sample transfer was not durably saved; original pouch custody remains authoritative');}
 return{massKg,lotId:lot.id,transferId};
}
function asteroidMiningAdvanceLW07(dt){
 const active=asteroidMiningLW07.active,tool=window.StarfallMultitool9G;if(!active||!tool)return;
 const ctx=asteroidMiningContextLW07(),enabled=ctx.available&&ctx.bodyId===active.bodyId&&ctx.nearDeposit&&ctx.deposit?.id===active.siteId&&!ctx.jet;
 let remaining=Math.min(4,Math.max(0,dt*timeScale)),guard=0;
 while(remaining>1e-6&&guard++<3){
  const slice=Math.min(2,remaining),step=asteroidMiningLW07.advance(slice,tool.chargeJ,{enabled});
  if(step.usedJ>0){tool.consumeJ(step.usedJ,false);if(performance.now()-lastAsteroidMiningSaveMS>=2000){lastAsteroidMiningSaveMS=performance.now();tool.flush();if(!saveFlight()){if(lastAsteroidMiningError!=='progress-save-failed')showToast('ASTEROID EXTRACTION · progress could not be saved yet');lastAsteroidMiningError='progress-save-failed';}else if(lastAsteroidMiningError==='progress-save-failed')lastAsteroidMiningError='';}}remaining-=slice;
  if(step.completed){
   tool.flush();
   const priorMaterials=materials8a,priorResources=resources8c,priorMining=asteroidMiningLW07.snapshot();
   let committed;try{committed=asteroidMiningLW07.commit(materials8a,resources8c);}catch(error){const message=String(error.message||error);if(message!==lastAsteroidMiningError)showToast('ASTEROID EXTRACTION BLOCKED · '+message);lastAsteroidMiningError=message;return;}
   materials8a=committed.materials;resources8c=committed.resources;
   if(!saveFlight()){materials8a=priorMaterials;resources8c=priorResources;asteroidMiningLW07.apply(priorMining);if(lastAsteroidMiningError!=='save-failed')showToast('ASTEROID EXTRACTION · SAVE FAILED · operation retained for retry');lastAsteroidMiningError='save-failed';return;}
   lastAsteroidMiningError='';showToast('ASTEROID EXTRACTION · 2 kg '+active.deposit.label+' secured in EVA pouch');break;
  }
  if(!enabled||step.usedJ<=0)break;
 }
}
function miningDeposit8D(){
 const ctx=miningContext8D();return ctx.truckPresent?StarfallResources8C.site(nearest,truckLocal,GALAXY_SEED):null;
}
function miningStart8D(){
 const ctx=miningContext8D(),deposit=miningDeposit8D();
 if(!ctx.truckPresent||!deposit)throw Error('Park the drill truck on a mineral-bearing solid terrain sector');
 const surveyed=resources8c.observations().some(r=>r.siteId===deposit.id&&r.bodyId===ctx.bodyId);
 const result=mining8d.startDrill({deposit,surveyed,bodyId:ctx.bodyId,truckBodyId:ctx.truckBodyId,
  truckPresent:ctx.truckPresent,operatorNear:ctx.operatorNear,energyJ:truckBatteryJ,truckIdle:ctx.truckIdle});
 // Validate container capacity and geology before drawing any watt-hours.
 const next=StarfallMining8D.prepareContainers(StarfallMaterials8A.create(materials8a.snapshot()));
 const use=next.used(StarfallMining8D.TRUCK),max=StarfallMining8D.LIMITS;
 if(use.massKg+truckCargo+result.massKg>max.truckMassKg||use.volumeM3+result.massKg*result.volumeM3PerKg>max.truckVolumeM3||
   resources8c.remaining(deposit)<result.massKg){mining8d.cancel();throw Error('Deposit or truck hopper capacity too low for drilling batch');}
 saveFlight();return result;
}
function miningLoad8D(lotId,massKg=50){
 const ctx=miningContext8D(),lot=materials8a.inventory(StarfallMining8D.TRUCK).find(x=>x.id===lotId);
 if(!lot)throw Error('Choose an actual ore lot loaded in this truck hopper');
 if(massKg>lot.massKg+1e-6)throw Error('Requested mass exceeds the truck ore lot');
 if(materials8a.operations().some(o=>o.status==='RESERVED'&&o.lotId===lotId))
  throw Error('Ore reserved for an 8H physical depot: cancel that shipment before operating 8D ship loader');
 const dst=materials8a.used(StarfallMining8D.SHIP);
 if(dst.massKg+massKg>StarfallMining8D.LIMITS.shipMassKg||dst.volumeM3+massKg*lot.volumeM3/lot.massKg>StarfallMining8D.LIMITS.shipVolumeM3)
 throw Error('Ship material cargo store is full');
 const result=mining8d.startLoad({lotId,massKg,bodyId:ctx.bodyId,truckBodyId:ctx.truckBodyId,
  shipBodyId:ctx.shipBodyId,truckNearShip:ctx.truckNearShip,operatorNear:ctx.operatorNear,
  truckIdle:ctx.truckIdle,energyJ:truckBatteryJ});
 saveFlight();return result;
}
function miningCancel8D(){if(!mining8d.cancel())return false;saveFlight();return true;}
function miningService8D(lotId){
 const ctx=miningContext8D(),before=mining8d.snapshot();
 const result=mining8d.startService({...ctx,lotId,materials:materials8a});
 let durable=false;try{durable=saveFlight()===true;}catch(error){console.error(error);}
 if(!durable){mining8d.apply(before);throw Error('Drill service could not be saved; no stock consumed');}
 return result;
}
function miningAdvance8D(dt){
 if(!mining8d.active)return;
 const ctx=miningContext8D(),active=mining8d.active;
 const canRun=ctx.truckPresent&&ctx.operatorNear&&ctx.truckIdle&&ctx.truckBodyId===active.bodyId&&
  (active.type==='DRILL'?miningDeposit8D()?.id===active.siteId:ctx.truckNearShip&&ctx.shipBodyId===active.bodyId);
 try{
  // The render loop caps wall dt at .04 s and KeyT at 100x: at most two
  // bounded 2 s model steps cover the full native-clock interval.
  let result={usedJ:0,completed:false},remaining=Math.min(dt,4);
  while(remaining>1e-9){
   const seconds=Math.min(remaining,2),step=mining8d.advance(seconds,
    Math.max(0,truckBatteryJ-result.usedJ),{enabled:canRun});
   result.usedJ+=step.usedJ;result.completed=step.completed;remaining-=seconds;
   if(step.completed||step.paused)break;
  }
  truckBatteryJ=Math.max(0,truckBatteryJ-result.usedJ);
  if(result.completed){
   // Both authoritative resources are validated on independent clones and
   // swapped only after the transaction succeeds; one SF.save persists all.
   const before=mining8d.snapshot(),oldMaterials=materials8a,oldResources=resources8c;
   const committed=mining8d.commit(materials8a,resources8c);
   materials8a=committed.materials;resources8c=committed.resources;
   // Preserve separately saved legacy truck payload; extracted ore is in 8A lots.
   let durable=false;try{durable=saveFlight()===true;}catch(error){console.error(error);}
   if(!durable){
    mining8d.apply(before);materials8a=oldMaterials;resources8c=oldResources;
    throw Error('8D completion not durable; paid cycle held for retry');
   }
   showToast('8D · '+committed.operation.type+' completed · '+committed.operation.massKg+' kg stock conserved');
  }
 }catch(error){console.error('8D operation paused:',error);}
}
function truckSystems(){const truck=truckWorldState(),robot=roverWorldState(),body=nearest;
 if(!truck||!body)return{available:false};
 // When secured inside the spacecraft the truck has a ship-local cargo
 // pose but NO planet-fixed local radial direction. Do not use surface
 // terrain functions until the same persistent truck is unloaded.
 if(!truckLocal||!truckBody||truckBody!==body)
  return{available:false,stored:cargo8b.mode==='secured'||cargo8b.mode==='ramp',
   cargoMode:cargo8b.mode,assetId:START_TRUCK};
 const dist=robot&&roverBody===body?V.len(V.sub(truck.position,robot.position)):Infinity;
 const at=truckLocal,frontLocal=tangentOffsetLocal(body,at,truck.forward,25,0),elevation=groundHeight(frontLocal,body)-groundHeight(at,body);
 return{available:true,bodyId:body.id,batteryJ:truckBatteryJ,lights:truckLights,cargoKg:truckCargo+materials8a.used(StarfallMining8D.TRUCK).massKg,minedCargoKg:materials8a.used(StarfallMining8D.TRUCK).massKg,scienceRoverDistance:dist,winch:winch7d?{...winch7d}:null,service:StarfallFieldServiceT12.diagnosis({service:localServiceT12,health:vehicleStore.get('rover').state.health}),forwardSlopeDeg:Math.atan2(elevation,25)*180/Math.PI,terrain:StarfallBiomes.classify(body,at,groundHeight(at,body),Starfall3D.field(at,body.seed)).name};}
function truckWinch(){
 if(!landed||!eva||truckOccupied||roverExitMove||rampTransition)throw Error('Exit truck and stand still to attach a winch cable');
 if(winch7d)throw Error('Recovery already connected: CANCEL before restarting');
 if(!evaLocal||StarfallOutposts.arc(evaLocal,truckLocal,truckBody.radius)>18)throw Error('T12 walk back within 18 scene units of parked truck to attach winch');
 const t=truckWorldState(),r=roverWorldState();
 if(!t||!r||truckBody!==roverBody)throw Error('Truck and local science rover must be on the same physical surface');
 const dest=tangentOffsetLocal(truckBody,truckLocal,truckForwardVec,0,13);
 const result=StarfallFieldServiceT12.start({body:truckBody,truckLocal,roverLocal,destination:dest,
  radiusScene:truckBody.radius,height:groundHeight,energyJ:truckBatteryJ,
  unit:P.SCENE_METERS_PER_UNIT,atS:simTime});
 winch7d=result;saveFlight();
 return{active:true,workJ:result.originalWorkJ,distanceAfter:result.initialDistance,cableLengthScene:result.initialCableScene,loadN:result.loadN};
}
function truckWinchCancel(){
 if(!winch7d)return false;winch7d=null;saveFlight();return true;
}
function updateWinch7D(elapsed){
 if(!winch7d)return;
 if(!landed||!eva||truckOccupied||!truckBody||truckBody.id!==winch7d.bodyId||!roverLocal||roverBody!==truckBody){
  winch7d.status='PAUSED';winch7d.reason='Operator/rover not in safe recovered configuration';return;
 }
 const step=StarfallFieldServiceT12.advance({state:winch7d,body:truckBody,truckLocal,roverLocal,
  radiusScene:truckBody.radius,height:groundHeight,truckEnergyJ:truckBatteryJ,dt:Math.min(elapsed,1)});
 truckBatteryJ=step.energyJ;roverLocal=step.roverLocal;winch7d=step.state;
 if(step.done){showToast('T12 · science rover recovered incrementally; work was debited');saveFlight();}
}
function wiredSource(sourceId,vehicleLocal,maxRange){
 const ui=window.StarfallOutpostUI,store=ui?.store,battery=store?.items.find(x=>x.id===sourceId);
 if(!ui||!battery||battery.kind!=='battery'||battery.bodyId!==truckBody?.id||!battery.enabled||battery.condition<=.1)
  throw Error('T12 requires a real enabled local outpost battery');
 if(!ui.powerReports.get(battery.bodyId)?.byId?.[battery.id]?.power)throw Error('T12 battery socket not live on its 48 V bus');
 const group=store.connectedGroups(battery.bodyId).find(g=>g.some(x=>x.id===battery.id))||[];
 if(!group.some(x=>x.kind==='solar'&&x.enabled&&x.condition>.02))throw Error('T12 charging requires an enabled, wired solar and battery group');
 if(StarfallOutposts.arc(battery.local,vehicleLocal,truckBody.radius)>maxRange)throw Error('T12 charging lead does not reach vehicle');
 return{ui,battery};
}
function truckRecharge(sourceId,deliveredJ=360000){
 if(!landed||!eva||truckOccupied||!truckLocal||truckBody!==nearest)throw Error('Park and exit truck on the battery world to connect its port');
 if(!evaLocal||StarfallOutposts.arc(evaLocal,truckLocal,truckBody.radius)>18)throw Error('T12 truck charge requires astronaut at physical socket');
 const{ui,battery}=wiredSource(sourceId,truckLocal,50),T=StarfallFieldServiceT12;
 const receipt=T.transfer({source:battery,sourceBodyId:truckBody.id,targetId:'starfall-truck',
  targetBodyId:truckBody.id,sourceLocal:battery.local,targetLocal:truckLocal,radiusScene:truckBody.radius,
  sourcePowered:true,grid:window.StarfallPowerLedgerT02,installed:true,targetEnergyJ:truckBatteryJ,
  targetCapacityJ:44e6,atS:simTime,readyAtS:truckChargeReadyAtS,
  portTemperatureK:localServiceT12.portTemperatureK,maxScene:50,desiredJ:deliveredJ});
 battery.energyJ=receipt.fromEnergyJ;truckBatteryJ=receipt.toEnergyJ;
 truckChargeReadyAtS=receipt.readyAtS;localServiceT12.portTemperatureK=receipt.portTemperatureK;
 ui.persist();saveFlight();
 const registry=window.StarfallEngineering7AUI?.registry;
 if(registry?.enabled){registry.recordTransfer(battery.id,'starfall-truck',receipt,simTime);window.StarfallEngineering7AUI.refreshRegistry(true);}
 return{...receipt,batteryJ:truckBatteryJ,sourceId};
}
function roverRechargeLocal(sourceId){
 if(!landed||!eva||truckOccupied||truckBody!==nearest||roverBody!==nearest||!roverLocal)throw Error('T12 service: park truck and work beside the local rover');
 if(StarfallOutposts.arc(roverLocal,truckLocal,truckBody.radius)>24)throw Error('T12 service truck must be within 24 scene units of the rover');
 if(!evaLocal||StarfallOutposts.arc(evaLocal,roverLocal,truckBody.radius)>18)throw Error('T12 astronaut must walk within 18 scene units of the local rover charging port');
 const{ui,battery}=wiredSource(sourceId,roverLocal,36),cfg=vehicleStore.get('rover');
 if(!cfg.definition.slots.docking||!cfg.definition.slots.battery)throw Error('T12 rover docking port or battery not installed');
 const receipt=StarfallFieldServiceT12.transfer({source:battery,sourceBodyId:truckBody.id,targetId:'starfall-rover',
  targetBodyId:truckBody.id,sourceLocal:battery.local,targetLocal:roverLocal,radiusScene:truckBody.radius,
  sourcePowered:true,grid:window.StarfallPowerLedgerT02,installed:true,
  targetEnergyJ:cfg.state.energyJ,targetCapacityJ:cfg.stats.batteryCapacityJ,atS:simTime,
  readyAtS:localRoverChargeReadyAtS,portTemperatureK:localRoverPortTemperatureK});
 battery.energyJ=receipt.fromEnergyJ;vehicleStore.update('rover',{...cfg.state,energyJ:receipt.toEnergyJ});
 localRoverChargeReadyAtS=receipt.readyAtS;localRoverPortTemperatureK=receipt.portTemperatureK;
 ui.persist();saveFlight();return receipt;
}
function fieldServiceStatus(remote=null){
 const body=nearest,local=remote?.local||roverLocal;
 const nearby=!!(landed&&eva&&!truckOccupied&&truckBody===body&&local&&(!remote||remote.bodyId===body.id)&&StarfallOutposts.arc(truckLocal,local,body.radius)<=18&&evaLocal&&StarfallOutposts.arc(evaLocal,local,body.radius)<=18);
 const s=remote?StarfallFieldServiceT12.createService(remote.fieldT12):localServiceT12;
 const health=remote?remote.roverT06?.health:vehicleStore.get('rover').state.health;
 return{nearby,bodyId:body?.id,parts:StarfallFieldServiceT12.diagnosis({service:s,rover:remote,health}),
  batteryJ:truckBatteryJ,records:s.records.slice(-10)};
}
function fieldRepair(slot,remote=null){
 const ctx=fieldServiceStatus(remote);
 if(!ctx.nearby||roverExitMove||rampTransition||winch7d)throw Error('T12 parked truck / EVA within 18 scene units of this rover required; detach winch');
 if(remote&&['entry','descent','running'].includes(remote.status))throw Error('T12 cannot service a moving or undeployed robot');
 const vehicle=vehicleStore.get('rover'),def=remote?Vehicles.presets.rover:vehicle.definition; // deployed capsule uses its fixed factory rover preset, not local Workbench upgrades
 const state=remote?remote.fieldT12:localServiceT12;
 const receipt=StarfallFieldServiceT12.maintain({service:state,slot,atS:simTime,truckEnergyJ,
  installedId:def.slots[slot],rover:remote,health:remote?remote.roverT06?.health:vehicle.state.health});
 truckBatteryJ=receipt.batteryJ;
 if(!remote){localServiceT12=receipt.service;if(vehicle.state.health<1)vehicleStore.update('rover',{...vehicle.state,health:Math.min(1,vehicle.state.health+.15)});}
 saveFlight();if(remote)window.StarfallLaunchUI?.persist();
 return receipt;
}
/* T13 uses flight-owned latch and receipts; neither vehicle nor journal charge is mirrored. */
function shipServiceTargetT13(id){
 const body=nearest,poses=shipBody===body&&landed;
 if(!poses)throw Error('T13 ship must be landed on destination world');
 const localId=vehicleStore.get('rover').definition.id;
 if(id===localId||id==='local-rover'){
  if(roverBody!==body||!roverLocal)throw Error('T13 local rover not deployed on this world');
  const v=vehicleStore.get('rover');
  return{id:localId,kind:'local-rover',bodyId:body.id,local:roverLocal,
    installed:!!v.definition.slots.docking&&StarfallVehicles.components[v.definition.slots.docking]?.type==='docking',
    busy:!!window.StarfallScienceUI?.autoDriving,vehicle:v};
 }
 const remote=window.StarfallLaunchUI?.store?.rovers?.find(x=>x.id===id);
 if(remote){
  return{id:remote.id,kind:'deployed-rover',bodyId:remote.bodyId,local:remote.local,installed:true,
   busy:['entry','descent','running','fault'].includes(remote.status)||['ENTRY','DESCENT','TRAVERSING','SCIENCE','FAULT'].includes(remote.roverT06?.state),
   rover:remote};
 }
 const os=window.StarfallOutpostUI?.store,battery=os?.items.find(x=>x.id===id&&x.kind==='battery');
 if(battery){
  const reports=window.StarfallOutpostUI?.powerReports?.get(battery.bodyId),group=os.connectedGroups(battery.bodyId).find(g=>g.some(x=>x.id===id))||[];
  return{id:battery.id,kind:'grid-battery',bodyId:battery.bodyId,local:battery.local,
   powered:reports?.byId?.[id]?.power===true&&battery.enabled!==false&&battery.condition>.1,
   connectedSolar:group.some(x=>x.kind==='solar'&&x.enabled!==false&&x.condition>.02),battery};
 }
 throw Error('T13 specified docking target is not a registered local rover / 48V socket');
}
function shipServiceTargetsT13(){
 if(!landed||!shipBody||!shipLocal)return[];
 const list=[],ship=vehicleStore.get('ship');
 if(roverBody===shipBody&&roverLocal){
  const r=shipServiceTargetT13(vehicleStore.get('rover').definition.id);
  list.push({id:r.id,kind:r.kind,distanceScene:StarfallShipT13.bodyDistance(shipLocal,r.local,shipBody.radius)});
 }
 for(const r of window.StarfallLaunchUI?.store?.rovers||[])if(r.bodyId===shipBody.id&&['parked','complete','safe-stop'].includes(r.status))
  list.push({id:r.id,kind:'deployed-rover',distanceScene:StarfallShipT13.bodyDistance(shipLocal,r.local,shipBody.radius)});
 for(const b of window.StarfallOutpostUI?.store?.items||[])if(b.bodyId===shipBody.id&&b.kind==='battery')
  list.push({id:b.id,kind:'grid-battery',distanceScene:StarfallShipT13.bodyDistance(shipLocal,b.local,shipBody.radius)});
 return list.filter(x=>x.distanceScene<=60).slice(0,50);
}
function shipServiceSnapshotT13(){
 const ship=vehicleStore.get('ship');
 return StarfallShipT13.diagnostic({ship,report:engineeringSystemReport.ship,state:shipDockT13,
  landed:landed&&!!shipLocal,bodyId:shipBody?.id,scienceCount:window.StarfallScienceUI?.journal?.length||0});
}
function shipDockConnectT13(targetId){
 if(!landed||!shipBody||!shipLocal)throw Error('T13 land before connecting a service umbilical');
 const ship=vehicleStore.get('ship'),target=shipServiceTargetT13(targetId);
 const manualShore=target.kind==='grid-battery'&&eva&&!!evaLocal&&
  StarfallShipT13.bodyDistance(evaLocal,shipLocal,shipBody.radius)<=18&&
  StarfallShipT13.bodyDistance(evaLocal,target.local,shipBody.radius)<=18&&
  target.battery?.energyJ>=2000;
 if(!manualShore&&!StarfallShipT13.radio({ship,report:engineeringSystemReport.ship}).ready)
  throw Error('T13 ship avionics bus not powered; manually attach a live shore cable on EVA or enable internal bus');
 if(!manualShore&&ship.state.energyJ<StarfallShipT13.SHIP_RESERVE_J+1200)
  throw Error('T13 ship docking actuator battery reserve unavailable');
 shipDockT13=StarfallShipT13.latch({state:shipDockT13,ship,landed,shipLocal,
  body:shipBody,relativeSpeedMS:0,target,timeS:simTime});
 if(manualShore){
  target.battery.energyJ-=1200;
  window.StarfallOutpostUI.persist();
 }else vehicleStore.update('ship',{...ship.state,energyJ:ship.state.energyJ-1200});
 saveFlight();return shipServiceSnapshotT13();
}
function shipDockUndockT13(){
 shipDockT13=StarfallShipT13.undock({state:shipDockT13,timeS:simTime});
 saveFlight();return shipServiceSnapshotT13();
}
function shipDockChargeT13(){
 if(!landed||!shipBody||!shipLocal)throw Error('T13 no landed ship available');
 const ship=vehicleStore.get('ship'),t=shipServiceTargetT13(shipDockT13.targetId);
 const rover=t.kind==='local-rover'?{id:t.id,energyJ:t.vehicle.state.energyJ,capacityJ:t.vehicle.stats.batteryCapacityJ}:
  t.kind==='deployed-rover'?{id:t.id,energyJ:t.rover.batteryJ,capacityJ:22e6}:null;
 const q=StarfallShipT13.cycle({state:shipDockT13,ship,shipLocal,body:shipBody,target:t,
  timeS:simTime,report:engineeringSystemReport.ship,rover,source:t.battery||null});
 if(t.kind==='grid-battery'){
  t.battery.energyJ=q.transfer.fromEnergyJ;
  vehicleStore.update('ship',{...ship.state,energyJ:q.transfer.toEnergyJ});
  window.StarfallOutpostUI.persist();
 }else{
  vehicleStore.update('ship',{...ship.state,energyJ:q.transfer.fromEnergyJ});
  if(t.kind==='local-rover')vehicleStore.update('rover',{...t.vehicle.state,energyJ:q.transfer.toEnergyJ});
  else{t.rover.batteryJ=q.transfer.toEnergyJ;window.StarfallLaunchUI.persist();}
 }
 shipDockT13=q.state;saveFlight();return q.transfer;
}
function shipThermalObserveT13(){
 const ship=vehicleStore.get('ship'),st=ship.state,spec=StarfallFieldScience.INSTRUMENTS.thermometer;
 const r=StarfallShipT13.radio({ship,report:engineeringSystemReport.ship});
 if(!r.ready||!st.powerEnabled||st.loads.instruments===false||
  !ship.definition.slots.instruments||StarfallVehicles.components[ship.definition.slots.instruments]?.type!=='instrument')
  throw Error('T13 power up installed ship avionics and instruments before sampling');
 if(engineeringSystemReport.ship?.draws?.instruments<ship.stats.instrumentsW)
  throw Error('T13 instrument bus is shed by power deficit');
 const requiredJ=spec.powerW*spec.seconds;
 if(st.energyJ<StarfallShipT13.SHIP_RESERVE_J+requiredJ)
  throw Error('T13 ship battery below safe sensor acquisition reserve');
 const observation={
  id:'obs-ship-hull-'+GALAXY_SEED+'-'+Math.round(simTime*1000)+'-'+shipDockT13.observationSerial,
  kind:'measurement',sourceAssetId:'starfall-ship',bodyId:nearest?.id||'interstellar',
  instrument:'thermometer',parameter:'hullTemperatureK',value:Math.round(st.temperatureK*2)/2,
  unit:'K',uncertainty:.5,resolution:.5,timeS:simTime,receivedAtS:simTime,
  location:landed&&shipLocal?[...shipLocal]:nearest?V.norm(V.rot(V.norm(V.sub(pos,nearest.position)),nearest.spinAxis||[0,1,0],-(nearest.spinAngle||0))):[0,1,0],
  powerJ:requiredJ,model:'modeled hull thermal state; instrument does NOT measure planetary surface temperature',quality:'modeled',calibrated:true};
 if(!window.StarfallScienceUI?.ingestShip?.(observation))
  throw Error('T13 science ledger rejected duplicate or malformed ship instrument measurement');
 shipDockT13.observationSerial++;
 vehicleStore.update('ship',{...st,energyJ:st.energyJ-requiredJ});
 saveFlight();return observation;
}
function shipDockReceiveT13(observationId){
 if(!landed||!shipBody||!shipLocal)throw Error('T13 only actual same-world landed ship may receive dock data');
 const ship=vehicleStore.get('ship'),t=shipServiceTargetT13(shipDockT13.targetId);
 const obs=t.kind==='deployed-rover'?t.rover?.records?.find(x=>x.id===observationId):
  (window.StarfallScienceUI?.journal||[]).find(x=>x.id===observationId);
 if(!obs)throw Error('T13 observation not physically stored onboard selected rover');
 const report=StarfallShipT13.receiveRecord({state:shipDockT13,ship,shipLocal,body:shipBody,target:t,
  observation:obs,atS:simTime,report:engineeringSystemReport.ship,fromJournal:t.kind==='local-rover'});
 if(report.duplicate)return report;
 // Local rover observations already live in Science Journal. Remote, physically
 // plugged-in rover can deliver to Journal once, without inventing a radio ACK.
 if(t.kind==='deployed-rover'){
  const ok=window.StarfallScienceUI?.ingestRover?.({...obs,receivedAtS:simTime});
  if(!ok&&!(window.StarfallScienceUI?.journal||[]).some(x=>x.id===obs.id))
   throw Error('T13 science journal refused receipt; preserve original rover data');
 }
 shipDockT13=report.state;vehicleStore.update('ship',{...ship.state,energyJ:report.energyJ});
 saveFlight();return report;
}
function outpostOffset(front,right){const d=outpostContext();if(!d.body||!d.local||!d.landed)throw Error('Surface placement unavailable');return tangentOffsetLocal(d.body,d.local,d.forward,front,right);}
// HUD locator is strictly a view of the original 8A truck custody.
function truckLocator8ER(){
 const asset=physical8a.get(START_TRUCK);
 if(!asset)return {status:'MISSING',label:'TRUCK RECORD MISSING'};
 if(asset.location.kind==='ship')return {status:'STOWED',label:'TRUCK SECURED IN SHIP · V01 BAY'};
 const body=galaxy.byId.get(asset.location.bodyId);
 if(!body||!Array.isArray(asset.location.local))return {status:'UNKNOWN',label:'TRUCK LOCATION UNAVAILABLE'};
 if(!landed||nearest?.id!==body.id)return {status:'OTHER_WORLD',label:'TRUCK ON '+(body.name||body.id)};
 const playerDir=V.norm(V.sub(pos,body.position));
 const actualLocal=truckBody?.id===body.id&&Array.isArray(truckLocal)?truckLocal:asset.location.local;
 const truckDir=V.norm(V.rot(actualLocal,body.spinAxis||[0,1,0],body.spinAngle||0));
 const angle=Math.acos(V.clamp(V.dot(playerDir,truckDir),-1,1));
 const distance=Math.round(angle*(body.radius+Math.max(0,groundHeight(actualLocal,body))));
 const forwardVector=truckOccupied?truckForwardVec:eva?evaForward:forward;
 const tangent=V.norm(V.sub(forwardVector,V.mul(playerDir,V.dot(forwardVector,playerDir))));
 const right=V.norm(V.cross(tangent,playerDir));
 const toward=V.norm(V.sub(truckDir,V.mul(playerDir,V.dot(truckDir,playerDir))));
 const bearing=Math.atan2(V.dot(toward,right),V.dot(toward,tangent));
 return {status:'SURFACE',distanceScene:distance,bearingRad:bearing,
  label:'EXPEDITION TRUCK',bodyId:body.id,atWater:!!window.StarfallHydrosphereLW04?.sample(body,actualLocal,groundHeight(actualLocal,body),simTime,GALAXY_SEED)?.hasWater};
}
window.StarfallRuntime={galaxy,vehicleStore,industryCompletion8K,planetaryEngineeringView,tailingsContext8H,tailingsTransfer8H,truckDestination8B,plotTruckDestination8B,truckHudInfo,truckHudAction,truckLocator8ER,get physical8a(){return physical8a;},get materials8a(){return materials8a;},get resources8c(){return resources8c;},get atmosphere8g(){return atmosphere8g;},modularShip8e,mining8d,refinery8e,factory8f,industrialJob8e,get chemicalGasOutput8h(){return chemicalGasOutput8h.snapshot();},
 get chemicalGasInput8h(){return chemicalGasInput8h.snapshot();},industrialConstruction8E,industrialInstall8E,industrialCandidates8E,assemblyContext8G,assemblyQuote8G,assemblyStage8G,structureAssemblyContext8G,structureQuote8G,structureStage8G,airFractionationContext8G,airFractionationQuote8G,airFractionationCollect8G,habitatHoseContext8G,habitatHoseQuote8G,habitatHoseTransfer8G,t02PaidContext8I,t02PaidInstallQuote8I,t02PaidInstallStart8I,t02PaidInstallCancel8I,t02PaidInstallTick8I,habitatCommissionContext8I,habitatCommission8I,habitatSupplyContext8I,habitatSupplyWater8I,habitatScrubberContext8I,habitatSupplyScrubber8I,greenhouseContext8I,greenhouseInstall8I,greenhouseHarvest8I,habitatOxygenContext8I,habitatSupplyOxygen8I,atmosphericContext8J,atmosphericRelease8J,habitatChargeContext8G,habitatChargeQuote8G,habitatCharge8G,fieldRepairContext8G,fieldRepair8G,activateManufactured8G,manufacturedWorld8G,enterManufactured8G,exitManufactured8G,get manufacturedOccupied8G(){return manufacturedOccupied8G;},gasVesselCargoContext8G,gasVesselCargoTransfer8G,frameCargoContext8G,frameCargoTransfer8G,industrialDryFeedContext8H,industrialDryFeedTransfer8H,industrialQuote8E,industrialStart8E,industrialCancel8E,industrialGasHasActive8H,industrialGasInputNativeTick8H,industrialGasOutputNativeTick8H,machineKitQuotes8F,machineInstall8F,factoryContext8F,factoryQuote8F,factoryStart8F,factoryCancel8F,refineryContext8E,refineryQuote8E,refineryStart8E,refineryCancel8E,shipCargoMass8A,miningContext8D,miningDeposit8D,miningStart8D,miningLoad8D,miningCancel8D,miningService8D,asteroidMiningContextLW07,asteroidSurveyLW07,asteroidMineStartLW07,asteroidMineTransferLW07,logisticsContext8H,logisticsReserve8H,logisticsCancel8H,logisticsDeliver8H,logisticsPickup8H,logisticsRoutePlan8H,logisticsRouteArrive8H,logisticsRouteCancel8H,logisticsOffworldContext8H,logisticsOffworldRegister8H,logisticsOffworldCancel8H,logisticsOffworldDepart8H,logisticsOffworldArrive8H,logisticsOffworldDeliver8H,industryFlowContext8H,logisticsConveyorContext8H,logisticsConveyorInstallPort8H,logisticsConveyorStart8H,logisticsConveyorHasActive8H,logisticsConveyorNativeTick8H,logisticsPressureContext8H,logisticsPressureInstallPort8H,logisticsPressureStart8H,logisticsPressureHasActive8H,logisticsPressureNativeTick8H,get lifeSupport8e(){return StarfallLifeSupport8E.diagnostics(lifeSupport8e,
    vehicleStore.get('ship').state.powerEnabled?!!engineeringSystemReport.ship?.draws?.lifeSupport:false,
    modularShip8e.describe('life').level);},get shipWalking8e(){return shipWalking8e;},get shipWalkAt8e(){return {...shipWalkAt8e};},get cargo8b(){return{...cargo8b,pose:{...cargo8b.pose}};},captureScienceImage({body,eye,forward,up,size=512,caption='',wide=false}){
 if(!body||!Array.isArray(eye)||!Array.isArray(forward)||!Array.isArray(up))throw Error('Imaging requires a valid loaded camera position');
 return renderer.captureScience({eye,forward,up},body,{size,caption,wide});},assetPickView(){return{camera:lastPickingCamera?{...lastPickingCamera,fov:renderer.fov}:null,candidates:assetPickCandidates()};},engineeringAssetPoses(){return{
 shipPose:shipBody&&shipLocal?{bodyId:shipBody.id,systemId:shipBody.systemId,local:shipLocal}:null,
 roverPose:roverBody&&roverLocal?{bodyId:roverBody.id,systemId:roverBody.systemId,local:roverLocal}:null,
 truckPose:truckBody&&truckLocal?{bodyId:truckBody.id,local:truckLocal,batteryJ:truckBatteryJ}:null
};},enterInterior,enterCave,leaveInterior,get interiorState(){return interiorState?{...interiorState,at:{...interiorState.at}}:null;},outpostContext,outpostOffset,engineeringSystemReport:()=>engineeringSystemReport,renderStats:()=>({spaceWeather:window.StarfallSpaceWeatherLW06?.nearest(galaxy,pos,simTime,GALAXY_SEED)||null,debrisNearby:renderer.debrisRendered||0,debrisRisk:latestDebrisWarning,pixelRatio:renderer.pixelRatio,patchRebuilds:renderer.patchDraws,terrain:renderer.terrainDiagnostics(),meshCache:renderer.meshCache.size,ringCache:renderer.ringCache.size,infrastructureMeshes:renderer.infrastructure.size,renderedBodies:renderer.renderedBodies,culledBodies:renderer.culledBodies,visibleStars:renderer.starPoints,drawCalls:renderer.lastDrawCalls??null,galaxyCacheLoaded:galaxy.skyCatalog.filter(s=>!s.dormant).length}),configureVehicle,safeToReconfigure,equipmentSnapshotT15,restoreVehicleT15,persistVehicles,plotSurfaceWaypoint(bodyId,direction,name='Geothermal source'){
 const body=galaxy.byId.get(bodyId);
 if(!body?.landable||!Array.isArray(direction)||direction.length!==3||!direction.every(Number.isFinite))throw Error('Invalid geological surface waypoint');
 const directionUnit=V.norm(direction);if(V.len(directionUnit)<.99)throw Error('Invalid waypoint direction');
 siteWaypoint={planet:body,name:String(name).slice(0,80),dir:directionUnit};target=body;
 updateSurveyUI();showToast('Waypoint plotted: '+siteWaypoint.name+' — approach manually.');
 return{bodyId,direction:directionUnit};
},get target(){return target;},get nearest(){return nearest;},get time(){return simTime;},get engineering(){return engEnabled;},get attitude(){return engAttitude;},setAttitude(v){engAttitude=['Manual','Hold','Prograde','Retrograde'].includes(v)?v:'Manual';SF.save({scienceSettings:{schema:1,flightMode:engEnabled?'Engineering':'Assisted',sas:engAttitude}});},setFlightPhysicsMode,engineeringInfo,get ship(){return engState;},get scenePosition(){return pos;},get landed(){return landed;},get eva(){return eva;},multitoolRecharge9G,get swimming(){return swimming;},get swimDepthM(){return swimming?swimDepthScene*1000:0;},get truckOccupied(){return truckOccupied;},scienceContext,acquireFieldReading,roverAutonomyPosition,roverDestination,driveRoverToward,science4SetPhysics,get science4Settings(){return{...science4Settings};},get roverPhysicsReport(){return roverPhysicsReport;},truckSystems,truckWinch,truckWinchCancel,truckRecharge,roverRechargeLocal,fieldServiceStatus,fieldRepair,shipServiceSnapshotT13,shipServiceTargetsT13,shipDockConnectT13,shipDockUndockT13,shipDockChargeT13,shipDockReceiveT13,shipThermalObserveT13,get truck(){return{occupied:truckOccupied,local:truckLocal,bodyId:truckBody?.id,batteryJ:truckBatteryJ,lights:truckLights,cargo:truckCargo};}};
Object.defineProperty(window,'STARFALL_DEBUG',{value:{galaxy,get state(){return{interior:interiorState?{siteId:interiorState.site.id,at:{...interiorState.at}}:null,position:[...pos],altitude,landed,eva,truckOccupied,roverOccupied:false,hatchCooldown,roverEntryCooldown,portraitLoaded:!!renderer.avatarParts?.body,avatarLoaded:!!renderer.avatarParts?.body,avatarDrawCalls:renderer.avatarDrawCalls,avatarAnimation:renderer.avatarAnimation,rampState:rampTransition?.kind||null,shipAhead:shipBody?V.dot(V.sub(pos,shipWorldState().position),shipWorldState().forward):null,shipSide:shipBody?V.dot(V.sub(pos,shipWorldState().position),V.norm(V.cross(shipWorldState().forward,shipWorldState().up))):null,walkedSinceExit,roverRange:roverBody&&roverWorldState()?V.len(V.sub(pos,roverWorldState().position)):null,warp,target:target.id,body:nearest.id,mode:nearPhase,fps,systems:galaxy.systems.length,worlds:galaxy.allWorlds.length,renderedBodies:renderer.renderedBodies,culledBodies:renderer.culledBodies,visibleStars:renderer.starPoints,catalogStars:galaxy.skyCatalog.length,loadedCatalogSystems:galaxy.skyCatalog.filter(s=>!s.dormant).length,effectPoints:renderer.effectsRendered,heat,spinAngle:nearest.spinAngle,cameraZoom:camDistance,cameraOrbit:[orbitYaw,orbitPitch],cameraLookElevationDeg:lastPickingCamera&&nearest?Math.asin(V.clamp(V.dot(lastPickingCamera.forward,V.norm(V.sub(pos,nearest.position))),-1,1))*180/Math.PI:null,timeScale,headlights,groundLocal:groundLocal&&[...groundLocal],cameraClearance:nearest?.landable?surfaceData(nearest,camEye||pos).distance-nearest.radius-surfaceData(nearest,camEye||pos).height:null,daylight:renderer.daylightLabel,sunElevation:nearest&&galaxy.byId.get(nearest.systemId)?V.dot(V.norm(V.sub(pos,nearest.position)),V.norm(V.sub(galaxy.byId.get(nearest.systemId).position,nearest.position))):null,patchRebuilds:renderer.patchDraws,terrain:renderer.terrainDiagnostics()};},placeEvaNearGasVessel8G(id){
 if(!landed||!eva||truckOccupied||manufacturedOccupied8G||!nearest?.landable)
  throw Error('Require landed EVA for test vessel proximity');
 const a=physical8a.get(id);
 if(!a||a.type!=='industrial_vessel'||a.location?.kind!=='surface'||a.location.bodyId!==nearest.id)
  throw Error('Require actual local gas-vessel asset');
 const b=nearest,local=tangentOffsetLocal(b,a.location.local,forward,0,-5),
  rad=V.norm(V.rot(local,b.spinAxis||[0,1,0],b.spinAngle||0));
 evaLocal=local;pos=V.add(b.position,V.mul(rad,b.radius+groundHeight(local,b)+EVA_HEIGHT));
 up=rad;roverEntryCooldown=0;roverExitMove=null;rampTransition=null;camEye=null;
},placeEvaNearRepairAsset8G(id){
 if(!landed||!eva||truckOccupied||manufacturedOccupied8G||!nearest?.landable)
  throw Error('Require unoccupied landed EVA for repair scenario');
 const a=physical8a.get(id);
 if(!a||!StarfallFieldRepair8G.REPAIRS[a.type]||
  a.location?.kind!=='surface'||a.location.bodyId!==nearest.id)
  throw Error('Missing same-world real damaged structure');
 const b=nearest,local=tangentOffsetLocal(b,a.location.local,forward,0,-5),
  rad=V.norm(V.rot(local,b.spinAxis||[0,1,0],b.spinAngle||0));
 evaLocal=local;pos=V.add(b.position,V.mul(rad,b.radius+groundHeight(local,b)+EVA_HEIGHT));
 up=rad;roverEntryCooldown=0;roverExitMove=null;rampTransition=null;camEye=null;
},placeEvaNearManufactured8G(id){
 if(!landed||!eva||truckOccupied||manufacturedOccupied8G||!nearest?.landable)
  throw Error('Require landed EVA and no occupied vehicle');
 const a=physical8a.get(id),w=manufacturedWorld8G(a);
 if(!a||!a.state?.operational||!w||w.body!==nearest)
  throw Error('Require an operational manufactured frame on this world');
 const local=tangentOffsetLocal(w.body,a.location.local,w.forward,0,-5),
  rad=V.norm(V.rot(local,w.body.spinAxis||[0,1,0],w.body.spinAngle||0));
 evaLocal=local;pos=V.add(w.body.position,V.mul(rad,w.body.radius+groundHeight(local,w.body)+EVA_HEIGHT));
 up=rad;evaForward=[...w.forward];roverEntryCooldown=0;roverExitMove=null;rampTransition=null;camEye=null;
},placeEvaNearTruck(){if(!landed||!eva||!truckBody||!truckLocal||truckBody!==nearest)throw Error('Require EVA and a surface truck');
 const local=tangentOffsetLocal(truckBody,truckLocal,truckForwardVec,0,-11),radial=V.rot(local,truckBody.spinAxis||[0,1,0],truckBody.spinAngle||0);
 evaLocal=local;pos=V.add(truckBody.position,V.mul(radial,truckBody.radius+groundHeight(local,truckBody)+EVA_HEIGHT));up=radial;evaForward=[...truckForwardVec];roverEntryCooldown=0;roverExitMove=null;rampTransition=null;camEye=null;},resetToOrbit(){pos=V.add(target.position,[0,300,-(target.radius+3550)]);vel=[0,0,0];forward=V.norm(V.sub(target.position,pos));up=[0,1,0];landed=false;groundLocal=null;camEye=null;},setTarget(id){const body=galaxy.byId.get(id)||window.StarfallDebrisLW05?.resolveBody(galaxy,id,simTime);if(!body||!body.radius||!body.kind)throw Error('Unknown celestial target');target=body;galaxy.pinnedSystemId=body.systemId;},setPosition(next){if(!Array.isArray(next)||next.length!==3||!next.every(Number.isFinite))throw Error('Invalid position');pos=[...next];landed=false;groundLocal=null;camEye=null;},align(){pointTowardWaypoint();},setInteriorPosition(x,z){if(!interiorState||!(interiorState.kind==='cave'?window.StarfallGeologyLW02.canStand:StarfallInteriors.canStand)(interiorState.layout,x,z))throw Error('Not a valid interior floor coordinate');interiorState.at={x,z};const q=interiorWorld(interiorState.at);evaLocal=q.local;pos=q.position;up=q.up;camEye=null;},setCameraZoom(n){camDistance=V.clamp(Number(n),25,400);},setSimulationTime(t){if(!Number.isFinite(t)||t<0||t>=1e13)throw Error('Invalid simulation time');simTime=physicsClock.set(t);galaxy.update(simTime);},setTimeScale(t){if(![1,10,100].includes(t))throw Error('Expected 1,10,100');timeScale=t;},setHeadlights(on){headlights=!!on;}}});
})();
