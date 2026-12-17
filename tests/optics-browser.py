"""Exercise real navigation, optional optics and PNG readback on both editions."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for mobile in (False,True):
        page=browser.new_page(viewport={'width':844,'height':390 if mobile else 540},
                              is_mobile=mobile,has_touch=mobile,reduced_motion='reduce')
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m: errors.append(m.text) if m.type=='error' or 'fallback' in m.text else None)
        page.set_default_timeout(60000)
        if mobile:
            page.add_init_script('''const ext=WebGL2RenderingContext.prototype.getExtension;
              WebGL2RenderingContext.prototype.getExtension=function(n){
                return n==='EXT_color_buffer_float'?null:ext.call(this,n);
              };''')
        page.goto((root/('PLAY-STARFALL-MOBILE.html' if mobile else 'PLAY-STARFALL.html')).as_uri())
        page.wait_for_function('!!window.StarfallRuntime')
        def press(btn):
            btn.tap() if mobile else btn.click()
        def open_action(label):
            press(page.locator('[data-mobile-action=mission]' if mobile else '#sf-mission-button'))
            press(page.locator('.sf-flow-step').filter(has_text='Navigate'))
            press(page.locator('.sf-flow-action').filter(has_text=label))
        open_action('QUICK START')
        press(page.locator('#guide-next'))
        assert page.locator('#guide-count').text_content().startswith('2')
        press(page.locator('#guide-skip'))
        open_action('GRAPHICS')
        for mode in ['balanced','cinema']:
            page.select_option('#visual-mode',mode)
            page.wait_for_function("document.getElementById('visual-report').textContent.includes('RGBA')")
            if mobile:
                assert 'RGBA8' in page.locator('#visual-report').text_content()
            print(mobile,mode,page.locator('#visual-report').text_content(),flush=True)
        press(page.locator('#view-take'))
        page.wait_for_function("document.getElementById('view-shot').naturalWidth>0")
        assert page.evaluate("""()=>{
          const c=document.createElement('canvas');c.width=80;c.height=40;
          const ctx=c.getContext('2d');ctx.drawImage(document.getElementById('view-shot'),0,0,80,40);
          const px=ctx.getImageData(0,0,80,40).data;
          return px.filter((v,i)=>i%4===0&&v>60).length>30&&document.querySelector('#universe').getContext('webgl2').getError()===0;
        }""")
        press(page.locator('#visual-close'))
        page.reload()
        page.wait_for_function('!!window.StarfallRuntime')
        assert page.input_value('#visual-mode')=='cinema'
        open_action('GRAPHICS')
        page.select_option('#visual-mode','classic')
        page.wait_for_function("document.getElementById('visual-report').textContent.startsWith('Direct')")
        assert not errors,errors[:3]
        print('PASS',mobile,'guide, optional optics, nonblank capture, reload and direct mode',flush=True)
        page.close()
    browser.close()
