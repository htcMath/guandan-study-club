"""Offline smoke test of the Mac host UI. Uses only Playwright's WebKit."""
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

RESOURCE = Path(os.environ.get('GD_TEST_RESOURCES',Path(__file__).resolve().parents[1]))
NODE = os.environ.get('GD_TEST_NODE','node')
DEAL = """(()=>{
 const orig=GD.deal;
 GD.deal=()=>{
  const r=orig(), first=[0,1,2,3,17,26,27,28,29,30,6,60,9,25,53,106,52,51,20,40,41,45,46,15,31,48,83];
  const rest=Array.from({length:108},(_,i)=>i).filter(i=>!first.includes(i));
  r.initial=[first,rest.slice(0,27),rest.slice(27,54),rest.slice(54)];
  r.level=6;r.levels=[6,2];r.exposed=0;return r;
 }
})();"""

def run(p,url):
    errors=[]
    p.on("pageerror",lambda err:(print("error",err,err.stack,flush=True),errors.append(str(err))))
    p.set_default_timeout(4200)
    p.add_init_script("localStorage.setItem('gd2.settings',JSON.stringify({speed:0,strength:'standard',saving:'auto'}))")
    def preset(route):
        response=route.fetch()
        route.fulfill(response=response,body=DEAL+response.text())
    p.route('**/app.js',preset)
    p.goto(url)
    def button(name):
        return p.locator('[data-action="'+name+'"]').first
    def ids(sel='.hand [data-id]'):
        return p.locator(sel).evaluate_all('els=>els.map(e=>+e.dataset.id)')
    def pick(id,modifiers=None):
        p.locator(f'[data-id="{id}"]').first.click(position={'x':9,'y':26},modifiers=modifiers or [])
    def group():
        button('hand-group').click()
    def record():
        return p.evaluate("localStorage.getItem('gd2.current')")
    def capture(name):
        if folder:=os.environ.get('GD_TEST_SHOTS'):
            p.screenshot(path=str(Path(folder)/(name+'.png')))
    def hand_picture(name):
        if folder:=os.environ.get('GD_HAND_SHOTS'):
            p.mouse.move(5,5)
            p.wait_for_timeout(250)
            rect=p.locator('.hand-area').bounding_box()
            rail=p.locator('.rail').bounding_box()
            top=rect['y']-33
            p.screenshot(path=str(Path(folder)/(name+'.png')),clip={
                'x':rect['x']-18,'y':top,'width':rect['width']+36,
                'height':rail['y']+rail['height']-top+5})
    def size(width,hand,rail):
        p.set_viewport_size({'width':width,'height':852})
        p.wait_for_timeout(100)
        check=p.evaluate("""([hs,rs])=>{
          let h=document.querySelector(hs),r=document.querySelector(rs);
          const boxes=Array.from(h.querySelectorAll('[data-id]'),e=>e.getBoundingClientRect());
          return [Math.floor(Math.min(...boxes.map(b=>b.x))),Math.floor(innerWidth-Math.max(...boxes.map(b=>b.right))),r.scrollWidth-r.clientWidth];
        }""",[hand,rail])
        print(hand,width,check,flush=True)
        assert min(check[:2])>=0 and check[2]<2,check
    assert p.locator('.app-version').inner_text()=='2.4.0'
    button('start').click()
    p.locator('.opening-dialog .main').click()
    original=ids()
    assert len(original)==27 and button('hand-group').is_disabled()
    saved=record()
    for id in [2,40,51]: pick(id)
    assert button('play').is_disabled()
    group()
    assert record()==saved and set(ids()[:3])=={2,40,51}
    pick(2)
    assert button('hand-group').inner_text()=='拆回' and len(ids('.hand .picked'))==3
    group()
    assert ids()==original
    for i in range(45):
        button('find-flush').click()
        if set(ids('.hand .picked'))=={0,1,2,3,17} and 'A' in p.locator('.detail').inner_text():break
    else:raise AssertionError('missing A2345')
    group()
    assert '♠A' in p.locator('.hand [data-id="17"] em').inner_text()
    button('find-flush').click()
    assert not set(ids('.hand .picked')).intersection(ids()[:5])
    group()
    assert len(ids('.hand [data-group]'))==10 and record()==saved
    pick(17)
    print('selected',p.locator('.detail').inner_text(),flush=True)
    assert 'A' in p.locator('.detail').inner_text()
    hand_picture('拆回整组')
    pick(17)
    for id in [25,45,40]:pick(id)
    hand_picture('单独分组')
    p.keyboard.press('Escape')
    assert not ids('.hand .picked')
    for width in (1350,1024,820,690,390,360):
        size(width,'.hand','.rail')
        if width in (1350,390):capture('solo'+str(width))
    p.set_viewport_size({'width':1280,'height':850})
    keep=ids()[:10]
    button('sort').click()
    assert ids()[:10]==keep
    pick(0,['Shift'])
    assert ids('.hand .picked')==[0]
    button('play').click()
    assert ids()[:9]==[i for i in keep if i!=0]
    assert p.locator('.hand [data-id="17"] em').inner_text()=='配'
    for i in [51,52,53]:pick(i)
    button('ai-step').click()
    assert len(ids('.hand .picked'))==3
    group()
    assert len(ids('.hand [data-group]'))==12
    p.keyboard.press('ArrowLeft')
    p.keyboard.press('ArrowLeft')
    assert p.locator('.hand [data-group]').count()==10
    assert button('hand-group').count()==0
    button('rewind-play').click()
    button('rewind-ok').click()
    assert ids()[:10]==keep
    pick(17)
    button('play').click()
    stored=p.evaluate("JSON.parse(localStorage.getItem('gd2.current')).r.actions[0].move")
    assert stored['type']=='flush' and stored['rank']==5 and stored['suit']==0,stored
    assert len(ids('.hand [data-group]'))==5
    button('nav-practice').click()
    button('p-mode-min').click()
    button('p-level-7').click()
    for i in (0,4,13):
        p.locator('[data-action^="p-card-"]').nth(i).click()
    button('p-group').click()
    assert p.locator('.gp-card[data-group]').count()==3
    capture('practice')
    p.locator('.gp-card[data-group]').first.click()
    assert button('p-group').inner_text()=='拆回'
    button('p-group').click()
    assert p.locator('.gp-card[data-group]').count()==0
    p.goto(url+'online')
    p.evaluate("""()=>{
      const g=GD.begin(GD.deal()),v={...GD.view(g,0),turn:2,number:1,trick:g.trick};
      const el=document.createElement('main');document.body.replaceChildren(el);
      window.sent=[];
      window.board=GDBoard.mount(el,{code:'TEST',version:1,view:v,me:0,game:1,people:[0,1,2,3].map(i=>({name:'Player'+i}))},(...args)=>sent.push(args));
    }""")
    old=ids('.gb-hand [data-id]')
    for i in old[5:9]:pick(i)
    group()
    assert ids('.gb-hand [data-id]')[:4]==old[5:9]
    for width in (1280,390,360):
        size(width,'.gb-hand','.gb-rail')
        if width==390:capture('lan')
    pick(old[6],['Shift'])
    assert ids('.gb-hand .picked')==[old[6]]
    pick(old[6],['Shift'])
    pick(old[6])
    assert button('hand-group').inner_text()=='拆回'
    group()
    assert ids('.gb-hand [data-id]')==old and not p.evaluate('sent')
    assert not errors,errors
    print('All WebKit checks passed',flush=True)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='gd-layout-') as profile:
        env=dict(HOME=profile,PATH=os.environ['PATH'],GD_PORT='0',GD_NO_AI='1')
        host=subprocess.Popen([NODE,'v2/server.js','--app'],cwd=RESOURCE,env=env,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        try:
            url=host.stdout.readline().strip()
            assert url.startswith('http://127.0.0.1:')
            with sync_playwright() as pw:
                browser=pw.webkit.launch(headless=True)
                try:run(browser.new_page(viewport={'width':1350,'height':852}),url)
                finally:browser.close()
        finally:
            host.stdin.close()
            host.wait(timeout=10)
