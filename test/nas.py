"""Home, Files and System, in the sample NAS and against a pretend NAS over HTTP."""
import json,os,subprocess,sys,time,urllib.request,atexit
from playwright.sync_api import sync_playwright
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots=os.path.join(root,'test','shots'); os.makedirs(shots,exist_ok=True)
opener=urllib.request.build_opener(urllib.request.ProxyHandler({})); get=lambda u:opener.open(u,timeout=5).read().decode()
srv=[subprocess.Popen(['node',root+'/test/fake-nas.js'],env={**os.environ,'PORT':str(p),**o}) for p,o in((5610,{}),(5611,{'BASIC':'1'}),(5612,{'NODS':'1'}))]; time.sleep(1); atexit.register(lambda:[x.kill() for x in srv])
kc={}; ops=[]; bad=[]; errs=[]; n=0
def bridge(m):
    ops.append(m)
    if m['op']=='http':
        try: r=opener.open(urllib.request.Request(m['url'],m['body'].encode(),{**m['headers'],'Content-Type':'application/x-www-form-urlencoded'}),timeout=5); return {'status':r.status,'body':r.read().decode()}
        except Exception as e: return {'error':'offline','message':'Could not reach the NAS.'}
    if m['op']=='load': return {'value':kc.get('v')}
    if m['op']=='save': kc['v']=m['value']
    if m['op']=='forget': kc.clear()
    return {}
def ok(c,name):
    global n; n+=1; print(('PASS ' if c else 'FAIL ')+name)
    if not c: bad.append(name)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--allow-file-access-from-files'])
    def page(real=False,w=402,h=874):
        c=b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='Europe/London',locale='en-GB'); p=c.new_page(); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        if real: p.expose_function('__nas',bridge); p.add_init_script('window.__testBridge={postMessage:m=>window.__nas(m)}')
        p.set_default_timeout(6000); p.goto('file://'+root+'/web/index.html'); return p
    txt=lambda p,s:p.inner_text(s).replace('\n',' ')
    has=lambda p,x:p.evaluate('x=>S.nas.demo.fs.has(x)',x)
    idle=lambda p:(p.wait_for_timeout(350),p.wait_for_function("!JOBS.some(j=>j.state==='run')",timeout=15000))
    folder=lambda p,x:(p.evaluate('x=>openInFiles(x)',x),p.wait_for_function("x=>FM.path===x&&FM.items",arg=x),p.wait_for_timeout(700))
    item=lambda p,x:p.locator('.li[data-i]',has=p.locator(f'b:text-is("{x}")'))
    def opts(p,x,choice): item(p,x).locator('.more').click(); p.wait_for_selector('.pop'); p.wait_for_timeout(250); p.click(f'.pop button:has-text("{choice}")')
    # home
    p=page(); p.wait_for_selector('.bay[data-d]'); p.wait_for_function("document.querySelector('#nCpuV')?.dataset.t"); ok(p.locator('.bay[data-d]').count()==5,'four drives and one M.2 drawn'); ok(txt(p,'#nSay')=='All 5 drives are healthy','plain summary'); ok(p.get_attribute('.vol [data-free]','data-t')=='6.04 TB','free space')
    p.click('.bay >> nth=1'); p.wait_for_timeout(600); ok('Passed' in txt(p,'#nDrive') and 'Storage pool 1' in txt(p,'#nDrive'),'drive pulls out with its details'); p.click('.bay >> nth=1'); p.wait_for_timeout(600); ok(p.evaluate("!document.querySelector('#nDrive.open')"),'and goes back')
    p.click('#nVols'); p.wait_for_timeout(300); ok('survives 1 drive failing' in txt(p,'#sheetBody'),'storage details'); p.click('#sheetClose'); p.click('#nCpu'); p.wait_for_selector('#lTop .item'); ok('jellyfin' in txt(p,'#lTop'),'busiest programs'); p.click('#sheetClose'); p.wait_for_selector('#sheet',state='hidden')
    p.evaluate("()=>{const d=S.nas.demo.disks[2];d.status='crashed';nTick=0;return nasPoll()}"); p.wait_for_function("document.querySelector('#nSay').textContent==='Drive 3 has failed'"); ok(p.locator('.bay.bad').count()==1,'a failed drive shows straight away')
    p.evaluate("()=>{const d=S.nas.demo.disks[2];d.status='normal';d.exceed_bad_sector_thr=true;nTick=0;return nasPoll()}"); p.wait_for_function("document.querySelector('#nSay').textContent==='Drive 3 needs attention'"); ok(p.locator('.bay.warn').count()==1,'so does one going bad')
    # files
    p=page(); p.click('#tabbar [data-v=files]'); p.wait_for_selector('.share'); ok(p.locator('.share').count()==6,'six shared folders'); p.click('.chip:has-text("Biggest")'); p.wait_for_function("FM.mode==='big'&&!FM.busy"); ok(txt(p,'.li >> nth=0').startswith('TAR MacBook') or 'MacBook.sparse' in txt(p,'.li >> nth=0'),'biggest first: '+txt(p,'.li >> nth=0')); p.fill('#mQ',''); p.wait_for_selector('.share')
    p.click('.share:has-text("documents")'); p.wait_for_function("FM.path==='/documents'&&FM.items"); p.wait_for_timeout(700); ok(txt(p,'.li >> nth=0').startswith('Receipts'),'folders first'); p.fill('#mQ','car'); ok(p.locator('.li[data-i]').count()==1,'quick filter'); p.fill('#mQ','kettle'); p.click('[data-a=deep]'); p.wait_for_function("FM.mode==='name'&&!FM.busy"); ok('documents/Receipts' in txt(p,'.li'),'search looks in folders inside'); p.fill('#mQ','')
    item(p,'Packing list.txt').locator('.hitMain').click(); p.wait_for_selector('pre.text'); ok('Raincoats' in txt(p,'pre.text'),'reads a text file'); p.click('#sheetClose'); p.wait_for_selector('#sheet',state='hidden')
    p.click('#fab'); p.wait_for_timeout(250); p.click('.pop button:has-text("New folder")'); p.fill('#nmV','a/b'); p.click('#nmF [type=submit]'); ok('cannot contain' in txt(p,'#nmE'),'bad name refused'); p.fill('#nmV','Bills'); p.click('#nmF [type=submit]'); p.wait_for_selector('.li b:text-is("Bills")'); ok(has(p,'/documents/Bills'),'folder made')
    opts(p,'Car insurance.pdf','Rename'); p.fill('#nmV','Car 2027.pdf'); p.click('#nmF [type=submit]'); p.wait_for_selector('.li b:text-is("Car 2027.pdf")'); ok(not has(p,'/documents/Car insurance.pdf'),'renamed')
    opts(p,'Car 2027.pdf','Move to'); p.wait_for_selector('[data-p="/documents/Bills"]'); p.click('[data-p="/documents/Bills"]'); p.wait_for_selector('text=No folders inside'); p.click('[data-use]'); idle(p); p.wait_for_timeout(300); ok(has(p,'/documents/Bills/Car 2027.pdf') and not has(p,'/documents/Car 2027.pdf'),'moved')
    opts(p,'Boiler manual.pdf','Copy to'); p.click('[data-p="/documents/Bills"]'); p.wait_for_selector('text=No folders inside'); p.click('[data-use]'); idle(p); ok(has(p,'/documents/Bills/Boiler manual.pdf') and has(p,'/documents/Boiler manual.pdf'),'copied')
    opts(p,'Boiler manual.pdf','Copy to'); p.click('[data-p="/documents/Bills"]'); p.wait_for_selector('text=No folders inside'); p.click('[data-use]'); p.wait_for_selector('#cSkip'); ok('already there' in txt(p,'#sheetTitle'),'asks before replacing'); p.click('#cOver'); idle(p); ok(has(p,'/documents/Bills/Boiler manual.pdf'),'replaced only after asking')
    opts(p,'Scans.zip','Extract'); idle(p); p.wait_for_timeout(300); ok(has(p,'/documents/Scans/Page 1.pdf'),'unzipped')
    p.click('#mSel'); p.click('.li >> nth=1'); p.click('.li >> nth=2'); ok(txt(p,'#bulk').endswith('Delete 2'),'two picked'); p.click('#bulk [data-a=more]'); p.wait_for_timeout(250); p.click('.pop button:has-text("Compress")'); p.fill('#nmV','Both'); p.click('#nmF [type=submit]'); idle(p); p.wait_for_timeout(300); ok(has(p,'/documents/Both.zip'),'zipped')
    opts(p,'Both.zip','Delete'); ok(has(p,'/documents/Both.zip'),'nothing goes before you confirm'); p.click('#dNo'); p.wait_for_selector('#sheet',state='hidden'); ok(has(p,'/documents/Both.zip'),'Keep keeps it'); opts(p,'Both.zip','Delete'); p.click('#dYes'); idle(p); ok(not has(p,'/documents/Both.zip'),'deleted')
    opts(p,'Receipts','Details'); p.wait_for_function("document.querySelector('#iN')?.textContent==='3 files, 0 folders'&&!/so far/.test(document.querySelector('#iS').textContent)"); ok(txt(p,'#iS')=='900 KB','folder size: '+txt(p,'#iS')); p.click('[data-a=link]'); p.click('[data-key=days] [data-v="30"]'); p.click('#lG'); p.wait_for_selector('#kC'); ok('nas.example.com/sharing/' in txt(p,'.fp'),'share link made'); p.click('#sheetClose'); p.wait_for_selector('#sheet',state='hidden')
    p.click('#mUp'); p.wait_for_selector('.share'); folder(p,'/photo/Coast walk'); p.click('#mView [data-v=grid]'); p.wait_for_selector('.gt img'); p.click('.gt >> nth=3'); p.wait_for_selector('.viewer figure img'); ok('IMG_2412' in txt(p,'.viewer header'),'opens the photo you tapped'); p.evaluate("document.querySelector('.reelV').scrollLeft+=innerWidth"); p.wait_for_function("document.querySelector('.viewer header p').textContent.includes('2415')"); ok(True,'swipe to the next photo'); p.keyboard.press('Escape'); ok(p.is_hidden('#viewer'),'closes')
    # gestures, with real touches
    cdp=p.context.new_cdp_session(p); touch=lambda k,x,y:cdp.send('Input.dispatchTouchEvent',{'type':k,'touchPoints':[] if k=='touchEnd' else [{'x':x,'y':y}]})
    def drag(x0,y0,x1,y1,wait=.012):
        touch('touchStart',x0,y0)
        for i in range(1,13): touch('touchMove',x0+(x1-x0)*i/12,y0+(y1-y0)*i/12); time.sleep(wait)
        touch('touchEnd',0,0); p.wait_for_timeout(700)
    drag(6,400,330,410); ok(p.evaluate('FM.path')=='/photo','swipe from the edge goes back'); drag(6,400,40,410,.05); ok(p.evaluate('FM.path')=='/photo','a small nudge does not')
    p.click('#tabbar [data-v=dl]'); p.wait_for_selector('.row'); p.evaluate("document.querySelector('.row').scrollIntoView({block:'center'})"); p.wait_for_timeout(400); y=p.locator('.row >> nth=0').bounding_box()['y']+40; drag(120,y,330,y); ok('Paused' in txt(p,'.row >> nth=0'),'swipe right pauses'); drag(330,y,90,y); ok('Remove this download' in txt(p,'#sheetTitle'),'swipe left asks to remove')
    y=p.locator('#sheet').bounding_box()['y']+20; drag(200,y,200,y+300); ok(p.is_hidden('#sheet'),'pull the drawer down to close it')
    p.evaluate('scrollTo(0,0)'); p.click('#btnSlow'); p.wait_for_function("S.cfg.bt_max_download===977"); ok(txt(p,'#btnLimits')=='Slow mode','slow mode on'); p.click('#btnSlow'); p.wait_for_function("S.cfg.bt_max_download===0&&S.cfg.bt_max_upload===2048"); ok(True,'old limits come back')
    p.evaluate("S.filter.status='done';render()"); p.click('.row >> nth=0 >> .main'); p.click('[data-a=reveal]'); p.wait_for_function("S.view==='files'&&FM.path==='/downloads/apps'"); ok(True,'finished download opens in Files')
    # system
    p=page(); p.click('#tabbar [data-v=system]'); p.wait_for_selector('#yFan [data-v=coolfan]'); p.click('#yFan [data-v=coolfan]'); p.wait_for_selector('.toast:has-text("Fan set to cool")'); ok(True,'fan changed'); p.click('[data-p=containers]'); p.wait_for_selector('.li:has-text("paperless")'); p.wait_for_timeout(700); p.click('.li:has-text("paperless") [role=switch]'); p.wait_for_selector('.toast:has-text("paperless started")'); ok(True,'container started')
    p.click('.li:has-text("jellyfin") [role=switch]'); p.wait_for_timeout(250); p.click('.pop button:has-text("Leave")'); p.wait_for_timeout(300); ok(p.get_attribute('.li:has-text("jellyfin") [role=switch]','aria-checked')=='true','stopping asks first'); p.click('#yB'); p.wait_for_timeout(700)
    p.click('[data-p=tasks]'); p.wait_for_selector('[data-run]'); p.wait_for_timeout(700); p.click('[data-run="0"]'); p.wait_for_timeout(250); p.click('.pop button'); p.wait_for_selector('.toast:has-text("is running")'); ok(True,'scheduled task run'); p.click('#yB'); p.wait_for_timeout(700)
    p.click('[data-a=off]'); p.wait_for_timeout(600); ok(not p.evaluate('S.nas.demo.powered'),'shut down waits for the slide'); k=p.locator('.slide button').bounding_box(); X,Y=k['x']+26,k['y']+26; p.mouse.move(X,Y); p.mouse.down(); p.mouse.move(X+90,Y,steps=5); p.mouse.up(); p.wait_for_timeout(500); ok(not p.evaluate('S.nas.demo.powered'),'half a slide does nothing'); p.mouse.move(X,Y); p.mouse.down(); p.mouse.move(X+360,Y,steps=9); p.mouse.up(); p.wait_for_selector('.toast:has-text("Shutting down")'); ok(p.evaluate('S.nas.demo.powered')=='shutdown','full slide shuts down')
    # signing in over HTTP: administrator, ordinary account, and a NAS without Download Station
    def signin(port):
        kc.clear(); p=page(True); p.wait_for_selector('#sHome'); p.fill('#sHome',f'http://127.0.0.1:{port}'); p.fill('#sUser','jz'); p.fill('#sPass','p&ss wörd'); p.click('#sGo'); p.wait_for_selector('#sheet',state='hidden'); return p
    p=signin(5610); p.wait_for_selector('.bay[data-d]'); ok(p.locator('.bay[data-d]').count()==5,'real sign-in shows the drives'); ok(not any('session=' in o.get('body','') and 'method=login' in o.get('body','') for o in ops),'one sign-in covers every part'); folder(p,'/documents'); item(p,'Packing list.txt').locator('.hitMain').click(); p.wait_for_selector('pre.text'); ok('Raincoats' in txt(p,'pre.text'),'text file over HTTP'); p.click('#sheetClose')
    p=signin(5611); p.wait_for_selector('#nSign'); ok('only shows drive health' in txt(p,'#v-nas') and p.get_attribute('.vol [data-free]','data-t')=='6.04 TB','ordinary account: explains, still shows free space'); p.click('#tabbar [data-v=system]'); p.click('[data-p=packages]'); p.wait_for_selector('text=needs to be an administrator'); ok(True,'says why packages are not shown'); p.screenshot(path=shots+'/60-basic.png')
    p=signin(5612); p.wait_for_selector('.bay[data-d]'); p.click('#tabbar [data-v=dl]'); p.wait_for_selector('text=Download Station is not on this NAS'); ok(True,'works without Download Station'); p.click('#tabbar [data-v=files]'); p.wait_for_selector('.share'); ok(True,'files still work')
for s in srv: s.kill()
print('errors:',errs); print(n,'checks,',len(bad),'failed',bad); sys.exit(bool(bad or errs))
