"""Start above the rotating nucleus. Use native descent, survey and 8A transfer."""
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(args=['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'])
    p=b.new_page(viewport={'width':760,'height':480})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if 'frame failed' in m.text else None)
    p.set_default_timeout(60000)
    p.goto((Path(__file__).resolve().parents[1]/'PLAY-STARFALL.html').as_uri())
    p.wait_for_function('!!window.StarfallRuntime')
    p.evaluate("""()=>{
      const g=StarfallRuntime.galaxy,c=g.systems.flatMap(s=>s.comets).find(c=>c.a*(1-c.eccentricity)>g.byId.get(c.systemId).star.radius*1.5);
      const s=SF.load(),p=c.position;
      s.flightGalaxy={seed:g.seed,time:StarfallRuntime.time,position:[p[0],p[1]+c.radius+38,p[2]],
        target:c.id,attached:c.id,landed:false,forward:[0,0,1],up:[0,1,0]};
      window.__STARFALL_IMPORT_PENDING=true;
      localStorage.setItem('starfall_save',JSON.stringify(s));
    }""")
    p.reload()
    p.wait_for_function('window.StarfallRuntime?.nearest?.isComet')
    print(p.evaluate('[StarfallRuntime.nearest.id,STARFALL_DEBUG.state.altitude]'),flush=True)
    p.keyboard.down('c')
    try:
        p.wait_for_function('StarfallRuntime.landed && StarfallRuntime.eva')
    finally:
        p.keyboard.up('c')
        print(p.evaluate('[STARFALL_DEBUG.state.altitude,StarfallRuntime.landed]'),errors[:2],flush=True)
    p.keyboard.press('t')
    p.wait_for_function('!STARFALL_DEBUG.state.rampState')
    p.evaluate("document.getElementById('eva-tether').click()")
    p.wait_for_function("document.getElementById('eva-line-info').textContent.includes('tethered')")
    result=p.evaluate("""()=>{
      const r=StarfallRuntime,d=r.asteroidMiningContextLW07();
      r.asteroidSurveyLW07();
      return [d.bodyId,d.remainingKg,r.asteroidMineStartLW07().type,d.deposit];
    }""")
    print(result[:3],flush=True)
    assert result[2]=='EVA_COMET'
    p.wait_for_function('StarfallRuntime.asteroidMiningContextLW07().pouchMassKg===2')
    assert p.evaluate('StarfallRuntime.asteroidMiningContextLW07().remainingKg')==result[1]-2
    if not p.evaluate('StarfallRuntime.asteroidMiningContextLW07().nearShip'):
        p.keyboard.down('w')
        try:
            p.wait_for_function('StarfallRuntime.asteroidMiningContextLW07().nearShip')
        finally:
            p.keyboard.up('w')
    p.evaluate('StarfallRuntime.asteroidMineTransferLW07()')
    p.reload()
    p.wait_for_function('window.StarfallRuntime?.landed && StarfallRuntime.eva')
    assert p.evaluate('StarfallRuntime.nearest.id')==result[0]
    assert p.evaluate("StarfallRuntime.materials8a.inventory(StarfallMining8D.SHIP).some(l=>l.materialId==='water_ice'&&l.massKg===2)")
    assert p.evaluate("deposit=>StarfallRuntime.resources8c.remaining(deposit)",result[3])==result[1]-2
    assert not errors,errors[:3]
    print('PASS comet landing, survey, paid ice extraction, transfer and reload')
    b.close()
