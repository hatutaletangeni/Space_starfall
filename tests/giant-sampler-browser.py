"""Run each standalone with real starter stock, a seeded approach and visible controls."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for mobile in (True,False):
        page=browser.new_page(viewport={'width':844,'height':390 if mobile else 530},
                              is_mobile=mobile,has_touch=mobile)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if 'frame failed' in m.text else None)
        page.set_default_timeout(30000)
        page.goto((root/('PLAY-STARFALL-MOBILE.html' if mobile else 'PLAY-STARFALL.html')).as_uri())
        page.wait_for_function('!!window.StarfallRuntime')
        page.evaluate('SF.startNewExpedition(742)')
        page.reload()
        page.wait_for_function('!!window.StarfallRuntime && !!SF.load().initialIndustrialManifest8k')
        page.evaluate("""()=>{
          const g=StarfallRuntime.galaxy,b=g.allWorlds.find(x=>x.type==='Gas Giant'),p=b.position,s=SF.load();
          s.flightGalaxy={seed:g.seed,time:StarfallRuntime.time,position:[p[0],p[1]+b.radius+150,p[2]],
            target:b.id,attached:b.id,landed:false,forward:[0,0,1],up:[0,1,0]};
          window.__STARFALL_IMPORT_PENDING=true;
          localStorage.setItem('starfall_save',JSON.stringify(s));
        }""")
        page.reload()
        page.wait_for_function("window.StarfallRuntime?.nearest?.type==='Gas Giant'")
        def press(button):
            button.tap() if mobile else button.click()
        def open_probe():
            press(page.locator('[data-mobile-action=mission]' if mobile else '#sf-mission-button'))
            press(page.locator('.sf-flow-step').filter(has_text='Explore'))
            press(page.locator('.sf-flow-action').filter(has_text='ATMOSPHERIC PROBE'))
            assert page.locator('#sonde-panel').is_visible()
        open_probe()
        print(mobile,page.locator('#sonde-live').text_content(),flush=True)
        before=page.evaluate("StarfallRuntime.materials8a.used(StarfallMining8D.SHIP).massKg")
        press(page.locator('#sonde-deploy'))
        assert page.locator('#sonde-deploy').is_disabled(),page.locator('#sonde-message').text_content()
        assert page.evaluate("SF.load().flightGalaxy.sampler.active.id==='sonde-1'")
        page.reload()
        page.wait_for_function('!!window.StarfallRuntime')
        page.keyboard.press('t')
        open_probe()
        page.wait_for_function("SF.load().flightGalaxy.sampler.records.length===1",timeout=150000)
        page.wait_for_function("document.querySelector('#sonde-log').textContent.includes('mg sealed')")
        print(page.locator('#sonde-log').text_content(),flush=True)
        page.reload()
        page.wait_for_function('!!window.StarfallRuntime')
        result=page.evaluate("""()=>{
          const m=StarfallRuntime.materials8a,s=SF.load().flightGalaxy.sampler;
          return [m.used(StarfallMining8D.SHIP).massKg,m.used(StarfallSampler.RIG).massKg,
                  m.inventory(StarfallSampler.RACK).length,m.used(StarfallSampler.RACK).massKg,s.records[0].massKg,s.active];
        }""")
        assert abs(before-result[0]-3.15)<1e-6 and abs(result[1]-3.15)<1e-6,result
        assert result[2]==1 and result[3]==result[4]>0 and result[5] is None,result
        open_probe()
        press(page.locator('#drop-launch'))
        assert page.locator('#drop-launch').is_disabled(),page.locator('#drop-message').text_content()
        page.wait_for_function("SF.load().flightGalaxy.drops[0].received>0",timeout=90000)
        page.reload()
        page.wait_for_function('!!window.StarfallRuntime')
        assert page.evaluate("""()=>{
          const d=SF.load().flightGalaxy.drops[0],m=StarfallRuntime.materials8a;
          return d.latest.heightM<150000 && d.received>0 && Math.abs(m.used(d.id).massKg-3)<1e-6 &&
            SF.load().discoveries.filter(x=>x.id==='probe:'+d.id+':'+d.bodyId).length===1;
        }""")
        print('PASS independent descent, radio receipt, journal and reload',flush=True)
        # Fly through the recovery boundary and climb away under real inputs.
        page.keyboard.down('c')
        page.wait_for_function('STARFALL_DEBUG.state.altitude<=120.1')
        page.keyboard.up('c')
        assert page.evaluate('!StarfallRuntime.landed && STARFALL_DEBUG.state.altitude>=119.99')
        page.keyboard.down('Space')
        page.wait_for_function('STARFALL_DEBUG.state.altitude>165')
        page.keyboard.up('Space')
        assert not errors,errors[:3]
        print('PASS',mobile,'paid winch, reload during deployment, single sealed cell',flush=True)
        page.close()
    browser.close()
