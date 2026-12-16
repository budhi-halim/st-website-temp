from playwright.sync_api import sync_playwright
import shutil
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('google-chrome'),headless=True,args=['--no-sandbox','--ignore-certificate-errors'])
    for lang,w,h,dpr in [('en',1440,900,1.5),('id',393,850,3)]:
        context=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=dpr,ignore_https_errors=True)
        page=context.new_page()
        errors=[];requests=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('request',lambda r:requests.append(r.url))
        page.goto('http://127.0.0.1:8765/'+lang+'/landscape/?time=day',wait_until='domcontentloaded')
        page.wait_for_function("document.body.dataset.ready==='true' && document.querySelectorAll('img[data-responsive-selected]').length>=20",timeout=30000)
        page.wait_for_function("document.querySelector('.scene-loader').dataset.loaderHidden==='true'",timeout=45000)
        s=page.evaluate("""()=>({optics:document.querySelectorAll('.glass-optic .glass-rim').length,live:document.querySelectorAll('ft-glass,ft-backdrop').length,backdrop:getComputedStyle(document.querySelector('.glass-optic')).backdropFilter,photos:[...document.querySelectorAll('img[data-responsive-selected]')].every(e=>e.complete&&e.naturalWidth>0),height:document.documentElement.scrollHeight,materials:[...document.querySelectorAll('ft-surface')].every(e=>e.dataset.toolkitState==='ready'),diag:!!window.ST_DIAGNOSTIC})""")
        assert s['optics']==5 and s['live']==0 and s['backdrop']=='none' and s['photos'] and s['materials'] and not s['diag'],s
        assert not any('frontend-toolkit' in r or 'diagnostic-' in r for r in requests)
        page.evaluate("document.querySelector('a[href=\"#contact\"]').click()")
        page.wait_for_timeout(1600)
        assert page.evaluate('window.scrollY')>1000
        assert not errors,errors
        print(lang,s,flush=True)
        context.close()
    browser.close()
