import json,subprocess,time,base64,os,re,sys,urllib.request
from playwright.sync_api import sync_playwright
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots=os.path.join(root,'test','shots'); os.makedirs(shots,exist_ok=True)
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def get(u): return opener.open(u,timeout=5).read().decode()
import atexit
srv=[subprocess.Popen(['node',root+'/test/fake-nas.js'],env={**os.environ,'PORT':str(p),'OTP':o}) for p,o in((5600,''),(5601,'123456'))]; time.sleep(1)
atexit.register(lambda:[x.kill() for x in srv])
kc={}; trusted=set(); log=[]
def http(m):
    if ':5999' in m['url'] and m['url'].split('/')[2] not in trusted: return {'error':'cert','fingerprint':'AB:CD:EF','host':m['url'].split('/')[2]}
    url=m['url'].replace('https://127.0.0.1:5999','http://127.0.0.1:5600'); h=dict(m['headers'])
    if m.get('files'):
        b='XBOUND'; d=b''
        for k,v in m['fields']: d+=f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for f in m['files']: d+=f'--{b}\r\nContent-Disposition: form-data; name="{f["name"]}"; filename="{f["filename"]}"\r\nContent-Type: application/x-bittorrent\r\n\r\n'.encode()+base64.b64decode(f['data'])+b'\r\n'
        d+=f'--{b}--\r\n'.encode(); h['Content-Type']='multipart/form-data; boundary='+b
    else: d=m['body'].encode(); h['Content-Type']='application/x-www-form-urlencoded'
    try:
        r=opener.open(urllib.request.Request(url,d,h),timeout=5); return {'status':r.status,'body':r.read().decode()}
    except Exception as e: return {'error':'offline','message':'Could not reach the NAS.'}
def bridge(m):
    log.append(m['op'])
    if m['op']=='http': return http(m)
    if m['op']=='load': return {'value':kc.get('v')}
    if m['op']=='save': kc['v']=m['value']
    if m['op']=='forget': kc.clear()
    if m['op']=='trust': trusted.add(m['host'])
    return {}
n=0
def ok(c,name):
    global n; n+=1; print(('PASS ' if c else 'FAIL ')+name); 
    if not c: bad.append(name)
bad=[];errs=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--allow-file-access-from-files'])
    def page(real,w=440,h=956):
        c=b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='Europe/London',locale='en-GB'); p=c.new_page(); p.on('pageerror',lambda e:errs.append(str(e))); p.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        if real: p.expose_function('__nas',bridge); p.add_init_script('window.__testBridge={postMessage:m=>window.__nas(m)}')
        p.set_default_timeout(6000); p.goto('file://'+root+'/web/index.html'); return p
    snap=lambda p,x:p.screenshot(path=f'{shots}/{x}.png')
    names=lambda p:p.locator('.row .name').all_inner_texts()
    # sample mode
    p=page(False); p.wait_for_selector('.row'); time.sleep(16); snap(p,'1-home'); ok(p.locator('.row').count()==14,'14 rows shown'); ok('linuxmint' in ' '.join(names(p)) and names(p)[0].startswith('ubuntu'),'newest first')
    p.click('#btnFilter'); snap(p,'2-filters'); p.click('[data-key=size] [data-v="2-10"]'); ok(p.inner_text('#fShow')=='Show 5 downloads','size 2 to 10 GB gives 5: '+p.inner_text('#fShow'))
    p.click('[data-key=age] [data-v="6"]'); p.click('#fShow'); ok(p.locator('.row').count()==4,'size plus last 7 days gives 4'); ok(p.locator('.pill').count()==2,'two filter pills'); snap(p,'3-filtered')
    p.click('.pill >> nth=0'); p.click('.pill >> nth=0'); ok(p.locator('.row').count()==14,'pills remove filters')
    p.click('#btnFilter'); p.click('[data-key=size] [data-v="own"]'); p.fill('#fMin','40'); p.fill('#fMax','70'); ok(p.inner_text('#fShow')=='Show 2 downloads','custom size 40 to 70 GB'); p.click('#fClear')
    p.click('[data-key=age] [data-v="own"]'); d=p.evaluate("()=>{const f=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.toLocaleDateString('sv')};return[f(35),f(20)]}"); p.fill('#fFrom',d[0]); p.fill('#fTo',d[1]); ok(p.inner_text('#fShow')=='Show 3 downloads','custom dates: '+p.inner_text('#fShow')); snap(p,'4-custom'); p.click('#fClear'); p.click('[data-key=folder] [data-v="video"]'); ok(p.inner_text('#fShow')=='Show 2 downloads','parent folder filter'); p.click('#fClear'); p.click('#fShow')
    p.click('#btnSort'); p.click('[data-by=size]'); snap(p,'5-sort'); p.click('#sheetClose'); ok(names(p)[0].startswith('OpenStreetMap'),'largest first'); p.click('#btnSort'); p.click('[data-by=eta]'); p.click('[data-key=compact] [data-v="1"]'); p.click('#sheetClose'); ok('debian' in names(p)[0] or 'ubuntu' in names(p)[0],'time left puts live ones first'); snap(p,'6-compact')
    p.fill('#q','iso ubuntu'); ok(p.locator('.row').count()==1,'search'); p.fill('#q','zzz'); ok(p.is_visible('#empty'),'no match message'); p.click('#empty button'); ok(p.locator('.row').count()==14,'clear')
    p.click('.row >> nth=0 >> .main'); p.wait_for_selector('.kv'); time.sleep(.4); snap(p,'7-detail'); p.click('[data-t=files]'); ok('iso' in p.inner_text('#sheetBody'),'files tab'); p.click('[data-t=trackers]'); ok('announce' in p.inner_text('#sheetBody'),'trackers tab'); p.click('#sheetClose')
    r=p.locator('.row >> nth=0'); bb=r.locator('.main').bounding_box(); p.mouse.move(bb['x']+40,bb['y']+20); p.mouse.down(); time.sleep(.7); p.mouse.up(); ok(p.is_visible('#bulk'),'press and hold selects'); ok(p.locator('.row.sel').count()==1,'one selected after hold'); p.click('.row >> nth=1 >> .main'); ok(p.locator('.row.sel').count()==2,'second selected'); snap(p,'8-select'); p.click('#bulk [data-a=pause]'); time.sleep(.6); ok('Paused 4' in p.inner_text('#chips'),'bulk pause: '+p.inner_text('#chips').replace('\n',' '))
    for w in(360,): 
        q=page(False,w,740); q.wait_for_selector('.row'); time.sleep(3); ok(q.evaluate('document.documentElement.scrollWidth')<=w,'no sideways scroll at 360'); snap(q,'9-small')
    # search, feeds, browser, files, trackers, settings
    p=page(False); p.wait_for_selector('.row'); W=p.wait_for_timeout
    p.click('#tabbar [data-v=search]'); snap(p,'20-search'); p.fill('#qWord','ubuntu'); p.press('#qWord','Enter'); p.wait_for_selector('#qList .hit'); p.wait_for_function("document.getElementById('qCount').textContent=='24 results'"); ok(p.inner_text('#qList .hit >> nth=0').find('207 seeds')>0,'search, most seeds first: '+p.inner_text('#qList .hit >> nth=0').replace('\n',' '))
    p.fill('#qTitle','server'); ok(p.locator('#qList .hit').count()==4,'filter results by title'); p.fill('#qTitle',''); p.click('#qCats [data-v=Books]'); ok(p.locator('#qList .hit').count()==4,'filter results by type'); p.click('#qSort [data-v=size]'); W(300); snap(p,'21-results'); p.click('#qList .hit >> nth=0'); W(300); snap(p,'22-hit'); p.click('#hAdd'); ok('magnet' in p.input_value('#aText'),'result goes to add screen'); p.click('#aGo'); p.wait_for_selector('#sheet',state='hidden')
    p.click('#tabbar [data-v=feeds]'); p.wait_for_selector('#v-feeds .hit'); W(300); snap(p,'23-feeds'); p.click('#fNew'); p.fill('#nUrl','nope'); p.click('#nGo'); ok('full address' in p.inner_text('#nErr'),'bad feed refused'); p.fill('#nUrl','https://feeds.example.com/x.xml'); p.click('#nGo'); p.wait_for_selector('text=feeds.example.com'); ok(True,'feed added')
    p.click('#v-feeds .hit >> nth=0'); p.wait_for_selector('#fItems .hit'); W(300); snap(p,'24-feed'); p.fill('#fQ','debian'); ok(p.locator('#fItems .hit').count()==1,'search a feed'); p.click('#fMore'); p.wait_for_selector('text=Add a rule'); p.click('[data-new]'); p.fill('#rM','fedora'); p.click('#rD'); p.click('[data-p="/video"]'); p.wait_for_selector('[data-use]'); p.click('[data-use]'); ok(p.input_value('#rM')=='fedora','rule kept while choosing folder'); p.click('#rS'); p.wait_for_selector('.menu >> text=fedora'); W(200); snap(p,'25-rules'); p.click('#sheetClose')
    p.click('#tabbar [data-v=web]'); W(100); snap(p,'26-web'); p.click('#tabbar [data-v=home]'); ok('ubuntu' in names(p)[0] and p.locator('.row').count()==15,'found item is now downloading')
    p.fill('#q','apollo'); p.click('.row >> nth=0 >> .main'); p.click('[data-t=files]'); p.wait_for_selector('.fileRow'); p.click('[data-sel=pdf]'); W(200); snap(p,'27-files'); c=p.locator('.pick2[data-file][aria-pressed=true]').count(); p.click('[data-set=skip]'); W(700); ok(c==p.locator('.fileRow.off').count()==3,f'skip all pdfs: {c}'); p.click('.pick2[data-file] >> nth=0'); p.click('[data-set=high]'); W(700); ok('high priority' in p.inner_text('#sheetBody'),'file priority set'); p.click('[data-fold="data"]'); ok(p.locator('.fold[aria-expanded=false]').count()==1,'fold a folder')
    p.click('[data-t=trackers]'); p.click('[data-track]'); p.fill('#tT','udp://new.example.org:80/announce'); p.click('#tG'); p.wait_for_selector('text=new.example.org'); ok(True,'tracker added'); W(200); snap(p,'28-trackers'); p.click('[data-untrack="2"]'); p.click('[data-untrack="2"]'); W(700); ok('new.example' not in p.inner_text('#sheetBody'),'tracker removed'); p.click('#sheetClose')
    p.click('#btnSettings'); p.wait_for_selector('text=DS923+'); W(300); p.evaluate("document.getElementById('sheet').scrollTop=9999"); snap(p,'29-settings'); p.click('[data-m=queue]'); p.fill('#kN','999'); p.click('#kG'); ok('1 to 80' in p.inner_text('#kE'),'queue limit checked'); p.fill('#kN','3'); p.click('#kG'); p.wait_for_selector('[data-m=queue] >> text=3'); ok(True,'queue size saved'); p.click('[data-m=sched]'); p.wait_for_selector('[data-m=sched][aria-checked=true]'); ok(True,'schedule switched on')
    c=b.new_context(viewport={'width':1180,'height':820},locale='en-GB'); q=c.new_page(); q.on('pageerror',lambda e:errs.append(str(e))); q.goto('file://'+root+'/web/index.html'); q.wait_for_selector('.row'); q.click('.row >> nth=0 >> .main'); q.wait_for_timeout(900); snap(q,'30-ipad'); q.click('.row >> nth=1 >> .main'); q.wait_for_timeout(300); ok('debian' in q.inner_text('#sheetTitle'),'iPad: list stays usable beside details')
    for v in('search','feeds','web'):
        q=page(False,360,740); q.click(f'#tabbar [data-v={v}]'); q.wait_for_timeout(600); ok(q.evaluate('document.documentElement.scrollWidth')<=360,v+' fits small screen')
    # real HTTP
    p=page(True); p.wait_for_selector('#sHome'); snap(p,'10-signin'); p.fill('#sHome','http://127.0.0.1:5600'); p.fill('#sUser','jz'); p.fill('#sPass','wrong'); p.click('#sGo'); p.wait_for_function("document.getElementById('sErr').textContent"); ok('not right' in p.inner_text('#sErr'),'wrong password message')
    p.fill('#sPass','p&ss wörd'); p.click('#sGo'); p.wait_for_selector('.row'); ok('p&ss' in kc['v'],'signed in and saved')
    p.click('#fab'); p.fill('#aText','not a link'); p.click('#aGo'); ok('not a link' in p.inner_text('#aErr') or 'This is not' in p.inner_text('#aErr'),'bad link refused')
    p.fill('#aText','magnet:?xt=urn:btih:'+'a'*40+'&dn=Test+One,%20two&tr=udp://t.example/ann\nhttps://example.org/file.zip'); p.set_input_files('#aFile',{'name':'my film <b>.torrent','mimeType':'application/octet-stream','buffer':b'd4:infoe\xff\x00'}); p.wait_for_selector('.files button'); p.click('#aDest'); p.wait_for_selector('[data-p="/video"]'); p.click('[data-p="/video"]'); p.wait_for_selector('[data-p="/video/films"]'); snap(p,'11-folder'); p.click('[data-p="/video/films"]'); p.wait_for_selector('text=No folders inside'); p.click('[data-use]'); ok('Test+One' in p.input_value('#aText'),'draft kept while choosing folder'); snap(p,'12-add'); p.click('#aGo'); p.wait_for_selector('#sheet',state='hidden'); st=json.loads(get('http://127.0.0.1:5600/test/state')); top=st['tasks'][:3]; ok([t[0] for t in top]==['my film <b>','file.zip','Test One, two'] and all(t[2]=='video/films' for t in top),'magnet, link and torrent file added: '+str(top)); time.sleep(.5); ok(p.locator('.row b b').count()==0,'names shown as plain text')
    get('http://127.0.0.1:5600/test/expire'); p.wait_for_timeout(3200); ok('Connected' in p.inner_text('#conn'),'recovers when session expires')
    p.click('#btnSettings'); snap(p,'13-settings'); p.click('[data-a=limits] >> nth=0'); p.fill('#lD','5'); p.fill('#lU',''); snap(p,'14-limits'); p.click('#lGo'); p.wait_for_selector('text=Default folder'); st=json.loads(get('http://127.0.0.1:5600/test/state')); ok(st['cfg']['bt_max_download']==4883 and st['cfg']['bt_max_upload']==0,'speed limits saved'); ok('5 MB/s' in p.inner_text('#sheetBody'),'limit shown back as 5 MB/s'); p.click('#sheetClose')
    p.click('.row >> nth=0 >> .main'); p.wait_for_selector('.kv'); p.click('[data-a=delete]'); time.sleep(.3); snap(p,'15-remove'); p.click('#rGo'); p.wait_for_timeout(600); ok('my film' not in get('http://127.0.0.1:5600/test/state'),'removed on NAS')
    p.evaluate("receive({link:'magnet:?xt=urn:btih:'+'b'.repeat(40)})"); ok('bbbb' in p.input_value('#aText'),'magnet link from Safari fills the add screen'); p.click('#sheetClose')
    srv[0].kill(); p.wait_for_timeout(9000); ok('reach' in p.inner_text('#conn'),'offline shown: '+p.inner_text('#conn')); ok(p.locator('.row').count()>10,'list stays while offline'); snap(p,'16-offline')
    srv[0]=subprocess.Popen(['node',root+'/test/fake-nas.js'],env={**os.environ,'PORT':'5600','OTP':''}); p.wait_for_timeout(14000); ok('Connected' in p.inner_text('#conn'),'reconnects by itself')
    p.reload(); p.wait_for_selector('.row'); ok(True,'opens straight in after restart'); p.click('#btnSettings'); p.click('[data-a=signout]'); p.wait_for_selector('#sHome'); ok('v' not in kc,'sign out forgets password')
    p.fill('#sHome','https://127.0.0.1:5999'); p.fill('#sUser','jz'); p.fill('#sPass','p&ss wörd'); p.click('#sGo'); p.wait_for_selector('#sTrust'); snap(p,'17-cert'); p.click('#sTrust'); p.wait_for_selector('.row'); ok(True,'certificate trust flow')
    p.click('#btnSettings'); p.click('[data-a=signout]'); p.fill('#sHome','http://127.0.0.1:5601'); p.fill('#sUser','jz'); p.fill('#sPass','p&ss wörd'); p.click('#sGo'); p.wait_for_selector('#sOtp:visible'); p.fill('#sOtp','123456'); p.click('#sGo'); p.wait_for_selector('.row'); ok('trusted-1' in kc['v'],'2-step code, phone remembered'); p.reload(); p.wait_for_selector('.row'); ok(True,'no code needed next time')
    ad=p.evaluate("['192.168.1.20','nas.example.com','nas.example.com:5001','DiskStation','192.168.1.20:5000'].map(a=>Nas.addresses(a))"); print(ad)
for s in srv: s.kill()
print('errors:',errs); print(n,'checks,',len(bad),'failed',bad); sys.exit(bool(bad or errs))
