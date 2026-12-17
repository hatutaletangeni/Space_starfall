"""Exercise WebGL draws and saved orbital surveys in the offline player."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader',
                                       '--enable-unsafe-swiftshader', '--enable-webgl'])
    page = browser.new_page(viewport={'width': 640, 'height': 400})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if 'frame failed' in m.text else None)
    page.set_default_timeout(90000)
    page.goto((root/'PLAY-STARFALL.html').as_uri())
    page.wait_for_function('!!window.StarfallRuntime')
    page.evaluate("""()=>{
      const proto=Starfall3D.Renderer.prototype, draw=proto.renderMesh, render=proto.render;
      proto.renderMesh=function(p,m,...args){
        if(m===this.exhaust)window.plumes++;
        if(m===this.ship)window.hulls++;
        return draw.call(this,p,m,...args);
      };
      proto.render=function(state){
        window.plumes=window.hulls=0;
        return render.call(this,state);
      };
    }""")
    page.keyboard.down('w')
    page.wait_for_function('window.plumes===2 && window.hulls===1')
    page.keyboard.up('w')
    page.wait_for_function('window.plumes===0 && window.hulls===1')
    page.keyboard.press('v')
    page.wait_for_function('window.hulls===0')
    page.keyboard.press('v')
    page.wait_for_function('window.hulls===1')
    page.evaluate("""()=>{
      const canvas=document.querySelector('#universe');
      const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),200),{once:true});
      canvas.addEventListener('webglcontextrestored',()=>{window.hulls=0;window.recovered=true},{once:true});
      ext.loseContext();
    }""")
    page.wait_for_function('window.recovered && window.hulls===1')
    print('PASS twin exhaust, idle, cockpit, chase and WebGL restoration',flush=True)
    # Seed one orbital approach. Exercise normal save loading and actual scan handlers.
    page.evaluate("""()=>{
      const g=StarfallRuntime.galaxy,b=g.allWorlds.find(x=>x.type==='Gas Giant');
      const s=SF.load(),p=b.position;
      s.flightGalaxy={seed:g.seed,time:StarfallRuntime.time,position:[p[0],p[1]+b.radius+500,p[2]],
        target:b.id,attached:b.id,landed:false,forward:[0,0,1],up:[0,1,0]};
      window.__STARFALL_IMPORT_PENDING=true;
      localStorage.setItem('starfall_save',JSON.stringify(s));
    }""")
    page.reload()
    page.wait_for_function("window.StarfallRuntime?.nearest?.type==='Gas Giant'")
    for i in range(3):
        page.locator('.scan').nth(i).evaluate('el=>el.click()')
        page.wait_for_function(f"document.querySelectorAll('.scan.done').length==={i+1}")
    report=page.locator('#site-list').text_content()
    assert all(x in report for x in ('CH4','kPa','m/s')), report
    assert not page.locator('#site-list button').count()
    page.reload()
    page.wait_for_function("!!window.StarfallRuntime")
    assert page.locator('#site-list').text_content()==report
    assert not errors,errors[:3]
    print('PASS three gas giant scans, no landing sites and stable reload')
    page.evaluate("""()=>{
      const g=StarfallRuntime.galaxy,b=g.byId.get('star-0-p0'),p=b.position;
      const s=SF.load();
      s.flightGalaxy={seed:g.seed,time:StarfallRuntime.time,position:[p[0],p[1]+b.radius+8,p[2]],
        target:b.id,attached:b.id,landed:true,groundDirection:[0,1,0],forward:[0,0,1],up:[0,1,0]};
      window.__STARFALL_IMPORT_PENDING=true;
      localStorage.setItem('starfall_save',JSON.stringify(s));
    }""")
    page.reload()
    page.wait_for_function("window.StarfallRuntime?.landed && StarfallRuntime.eva")
    page.evaluate("""()=>{
      const proto=Starfall3D.Renderer.prototype,draw=proto.renderMesh;
      proto.renderMesh=function(p,m,...args){
        if(m===this.ship)window.landedDraw=true;
        if(m===this.exhaust)window.badExhaust=true;
        return draw.call(this,p,m,...args);
      };
    }""")
    page.wait_for_function('window.landedDraw')
    assert page.evaluate('STARFALL_DEBUG.state.cameraZoom===145 && !window.badExhaust')
    assert not errors,errors[:3]
    print('PASS landed EVA hull draw, zoom preserved and engines off')
    browser.close()
