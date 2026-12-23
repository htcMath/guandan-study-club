"""Run only in an isolated WebKit context with a synthetic hand and disposable HOME."""
import os, tempfile, subprocess
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from perspective_ui import POSITION

ROOT = Path(os.getenv('GD_TEST_RESOURCES', Path(__file__).resolve().parents[2]))


def check(page, url):
    errors=[]
    page.on('pageerror',lambda e:(print(e,e.stack,flush=True),errors.append(str(e))))
    page.set_default_timeout(5500)
    def click(a):
        page.locator('[data-action="'+a+'"]:visible').first.click()
    def shot(a):
        if folder:=os.environ.get('GD_TEST_SHOTS'):
            page.screenshot(path=str(Path(folder)/('ct-'+a+'.png')))
    def matrix(r,at,s=0):
        expected=page.evaluate("""([r,at,s])=>{
          const g=GD.restore(r,at);
          return [0,3,2,1].map(d=>{
            const cards=d?g.history.flatMap(a=>a.seat===(s+d)%4&&a.move?a.move.cards:[]):
              g.hands.flatMap((h,i)=>i===s?[]:h);
            return [16,15,r.level,0,...Array.from({length:13},(_,k)=>14-k).filter(k=>k!==r.level)]
              .map(k=>cards.filter(c=>k?GD.rank(c)===k:GD.wild(c,r.level)).length);
          });
        }""",[r,at,s])
        rows=page.locator('.count-grid tbody tr').evaluate_all("""els=>els.map(
          tr=>Array.from(tr.querySelectorAll('button'),b=>Number(b.innerText)))""")
        assert rows==expected,(rows,expected)
    def geometry():
        gaps=page.evaluate("""()=>{
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          const c=rect('.count-grid'),t=rect('.count-shell'),a=rect('.actions'),f=rect('.felt');
          const panel=rect('.open-deal'),upper=rect('.seat-3'),partner=rect('.seat-2');
          const lead=document.querySelector('.played-2')?.getBoundingClientRect();
          return [c.left-f.left, f.right-c.right, a.top-t.bottom,
                  upper.top-panel.bottom,lead?lead.top-partner.bottom:0];
        }""")
        assert min(gaps)>=-1,gaps
    page.goto(url)
    expect(page.locator('.board')).to_be_visible()
    record=page.evaluate(POSITION)
    page.evaluate("""r=>{
      localStorage.setItem('gd2.settings',JSON.stringify({counter:true,speed:0,saving:'off'}));
      localStorage.setItem('gd2.archive',JSON.stringify([r]));
      r.actions.length=12;r.id='live-1';delete r.ended;delete r.result;
      localStorage.setItem('gd2.current',JSON.stringify({r,phase:'playing'}));
    }""",record)
    page.reload()
    rows=page.locator('.count-grid tbody tr')
    expect(rows).to_have_count(1)
    click('counter-mode')
    expect(rows).to_have_count(4)
    matrix(record,12)
    geometry()
    shot('solo')
    click('counter-cell-0-9')
    expect(page.locator('.ct-details')).to_be_visible()
    page.keyboard.press('Escape')
    click('flush')
    expect(page.locator('#flush-panel')).to_be_visible()
    page.keyboard.press('Escape')
    click('counter')
    expect(rows).to_have_count(0)
    click('counter')
    expect(rows).to_have_count(4)
    click('history')
    click('first')
    matrix(record,0)
    click('last')
    matrix(record,12)
    click('back-table')
    click('rewind')
    matrix(record,11)
    click('rewind-latest')
    click('settings')
    click('set-counter-false')
    page.keyboard.press('Escape')
    expect(rows).to_have_count(0)
    click('settings')
    click('set-counter-advanced')
    page.keyboard.press('Escape')
    expect(rows).to_have_count(4)
    for w,h in [(390,844),(1024,768),(1280,720),(1440,860)]:
        page.set_viewport_size({'width':w,'height':h})
        geometry()
        shot(str(w))
    page.goto(url+'solo#review/'+record['id'])
    expect(page.locator('#study-opening')).to_be_visible()
    click('section-steps')
    picker=page.locator('#step-picker input')
    for s in [0,1,2,3]:
        page.locator('#review-seat').select_option(str(s))
        page.keyboard.press('ArrowDown')
        matrix(record,int(picker.input_value())-1,s)
    geometry()
    shot('replay')
    click('mask-toggle')
    expect(rows).to_have_count(0)
    expect(page.locator('.counter-switch')).to_have_count(0)
    click('unmask-step')
    expect(rows).to_have_count(4)
    page.keyboard.press('ArrowDown')
    expect(rows).to_have_count(0)
    click('mask-toggle')
    page.set_viewport_size({'width':375,'height':820})
    geometry()
    click('section-steps')
    shot('mobile-review')
    # Mount a LAN seat against synthetic public records without connecting a room.
    page.add_style_tag(url=url+'board.css')
    page.add_script_tag(url=url+'board.js')
    page.evaluate("""r=>{
      document.querySelector('#app').replaceChildren();
      const g=GD.restore(r,12), view={...GD.view(g,2),turn:g.turn,trick:g.trick,number:r.number};
      const room={code:'test',game:1,me:2,version:1,view,people:r.initial.map(()=>({auto:false,bot:false}))};
      window.countTest=GDBoard.mount(document.querySelector('#app'),room,()=>{throw Error('Unexpected send')});
    }""",record)
    click('counter')
    click('ct-advanced')
    matrix(record,12,2)
    click('counter-cell-3-10')
    expect(page.locator('.ct-details')).to_be_visible()
    shot('network')
    click('ct-runs')
    expect(page.locator('.gb-log')).to_contain_text('三家合计')
    click('ct-simple')
    expect(rows).to_have_count(1)
    click('dismiss')
    assert not errors,errors
    print('Counter modes, per-face details, rewind, history, review, mask, four seat views and LAN passed')


if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='gd-counter-') as home:
        env=dict(PATH=os.environ['PATH'], HOME=home, GD_PORT='0', GD_NO_AI='1')
        host=subprocess.Popen([os.getenv('GD_TEST_NODE','node'),'v2/server.js','--app'],
                              cwd=ROOT,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        try:
            url=host.stdout.readline().strip()
            assert url.startswith('http://127.0.0.1:')
            with sync_playwright() as pw:
                browser=pw.webkit.launch(headless=True)
                try:
                    page=browser.new_page(viewport={'width':1360,'height':820},locale='zh-CN')
                    check(page,url)
                finally:
                    browser.close()
        finally:
            host.stdin.close()
            host.wait(timeout=8)
