"""Run isolated WebKit UI checks. All model responses and file writes are mocked."""
import json, os, subprocess, tempfile, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(os.getenv('GD_TEST_RESOURCES',Path(__file__).resolve().parents[2]))

def check(browser,url,record):
    page=browser.new_page(viewport={'width':1420,'height':895},locale='zh-CN')
    page.set_default_timeout(8000)
    errors,submitted,saves,pending=[],[],[],[]
    page.on('pageerror',lambda err:(print(err,err.stack),errors.append(str(err))))
    def api(route):
        request=route.request
        key=request.url.split('/')[-1]
        data={}
        if key=='status':
            data=dict(codex=True,apiReview=True,session='fake-local-session',model=False,policy=False,app='guandan-local-v1')
        if key=='records':data=[record] if record else []
        if key=='ask':
            text=request.post_data_json['prompt']
            submitted.append(text)
            if len(submitted)>1:
                route.fulfill(json={'answer':'{"summary":"回复不完整","steps":[]}'})
                return
            steps=re.search(r'只讲这些步数（含过牌） ([0-9、]+)',text).group(1).split('、')
            data=dict(answer=json.dumps(dict(summary='开局理牌　先圈同花顺。\n\n关键决策　看何时能接回。\n\n下次练什么　记下贡牌。',steps=[dict(step=int(n),comment='测试讲评 '+n) for n in steps]),ensure_ascii=False))
            # Keep the first reply pending until we navigate away and back.
            pending.append((route,data,next(n for n in steps if n!='0')))
            return
        if key=='deep-reviews' and request.method=='POST':
            saves.append(request.post_data_json)
            data={'ok':True}
        route.fulfill(json=data)
    page.route('**/api/**',api)
    page.goto(url)
    page.locator('.board').wait_for()
    if record is None:
        from perspective_ui import POSITION
        record=page.evaluate(POSITION)
        page.evaluate("r=>localStorage.setItem('gd2.archive',JSON.stringify([r]))",record)
    page.goto(url+'solo#review/'+record['id'])
    def btn(a):return page.locator('[data-action="'+a+'"]').first
    def shot(name):
        if folder:=os.environ.get('GD_TEST_SHOTS'):
            page.wait_for_timeout(230)
            page.screenshot(path=str(Path(folder)/('teach-'+name+'.png')))
    expect(page.locator('#study-opening')).to_be_visible()
    expect(page.locator('dialog[open]')).to_have_count(0)
    expect(page.locator('[data-action="ai-whole"]')).to_have_count(1)
    expect(page.locator('#study-steps .u-step-list .current')).to_have_count(1)
    expect(page.locator('.u-ai')).to_have_count(0)
    mask=btn('mask-toggle')
    expect(mask).to_have_attribute('aria-pressed','false')
    plans=page.locator('.study-plan:not(.actual-plan) .study-stat')
    actual=page.locator('.study-plan.actual-plan')
    expect(plans.first).to_be_visible()
    expect(actual).to_have_count(1)
    for plan in page.locator('.study-plan').all():
        assert plan.locator('.study-shape i').count()==27
    # Compare physical cards, including duplicate faces and cards left at the end.
    hand=record['initial'][0].copy()
    for exchange in record['exchanges']:
        if exchange['from']==0:
            hand[hand.index(exchange['card'])]=exchange['back']
        if exchange['to']==0:
            hand[hand.index(exchange['back'])]=exchange['card']
    ids=actual.locator('.study-shape i[data-card-id]').evaluate_all(
        'cards=>cards.map(card=>Number(card.dataset.cardId))')
    assert sorted(ids)==sorted(hand)
    shot('open')
    page.locator('.study-plans').evaluate("e=>e.scrollIntoView({block:'center'})")
    shot('plans')
    actual.locator('button.study-shape i').first.hover()
    expect(page.locator('.study-plan .linked-card')).to_have_count(plans.count()+1)
    btn('section-turns').click()
    shot('decisions')
    if os.environ.get('GD_VERIFY_J'):
        expect(plans).to_have_count(2)
        expect(plans.first).to_contain_text('5 手 · 2 副炸牌')
        expect(plans.last).to_contain_text('6 手 · 3 副炸牌')
        expect(actual.locator('.actual-stat')).to_contain_text('已出 7 手')
        expect(actual.locator('.actual-stat')).to_contain_text('余牌 3 手')
        expect(page.locator('#study-turns .wild-item').first).to_be_attached()
        expect(page.locator('#study-training .tactic-item').first).to_be_attached()
        expect(page.locator('#study-opening .study-memory')).to_contain_text('四张王')
        expect(page.locator('#study-turns')).to_contain_text('第 13 步')
        expect(page.locator('#study-turns')).to_contain_text('第 49 步')
        page.locator('.study-guide .study-proof summary').first.click()
        expect(page.locator('.study-guide .study-proof').first).to_contain_text(re.compile('6,?188'))
        page.locator('.study-guide .study-proof').first.evaluate("e=>e.scrollIntoView({block:'center'})")
        shot('proof')
        page.locator('#study-turns .study-item [data-action="inspect-48"]').first.click()
        expect(page.locator('#step-picker input')).to_have_value('49')
        expect(page.locator('#study-steps .study-aside')).to_contain_text('最少 4 手')
        shot('aside')
    picker=page.locator('#step-picker input')
    at=48 if os.environ.get('GD_VERIFY_J') else next(i for i,a in enumerate(record['actions']) if a['seat']==0 and a['move'])
    key='ArrowUp' if os.environ.get('GD_VERIFY_J') else 'ArrowDown'
    if picker.input_value()==str(at+1):
        page.keyboard.press(key)
        expect(picker).not_to_have_value(str(at+1))
    actual.locator(f'button.study-shape[data-action="inspect-{at}"]').click()
    expect(picker).to_have_value(str(at+1))
    cost=page.locator('#commentary .study-cost')
    if os.environ.get('GD_VERIFY_J'):
        expect(cost).to_contain_text('5 → 6')
        expect(cost).to_contain_text('+2')
    step=picker.input_value()
    mask.click()
    expect(mask).to_have_attribute('aria-pressed','true')
    expect(page.locator('.study-plan, .study-cost, .note-box, .u-ai')).to_have_count(0)
    expect(page.locator('.mask-hand i')).to_have_count(27)
    expect(page.locator('.u-current .grade-risk, .u-current .grade-error, .u-current .deep-flag')).to_have_count(0)
    expect(btn('all')).to_have_count(0)
    shot('masked')
    page.locator('.mask-memory summary').click()
    expect(page.locator('.mask-memory div span')).to_have_count(16)
    expect(cost).to_have_count(0)
    btn('unmask-opening').click()
    expect(actual).to_be_visible()
    expect(cost).to_have_count(0)
    btn('unmask-opening').click()
    expect(page.locator('.study-plan')).to_have_count(0)
    btn('unmask-step').click()
    expect(page.locator('#my-note')).to_have_count(1)
    expect(btn('all')).to_be_visible()
    expect(page.locator('.study-plan')).to_have_count(0)
    if os.environ.get('GD_VERIFY_J'):
        expect(cost).to_contain_text('+2')
    page.locator('#commentary').evaluate("e=>e.scrollIntoView({block:'center'})")
    shot('step-revealed')
    btn('unmask-step').click()
    expect(page.locator('.study-cost, .note-box')).to_have_count(0)
    btn('unmask-step').click()
    expect(page.locator('#my-note')).to_have_count(1)
    page.keyboard.press(key)
    expect(picker).not_to_have_value(step)
    expect(page.locator('.study-cost, .note-box, .u-ai')).to_have_count(0)
    page.keyboard.press('ArrowDown' if key=='ArrowUp' else 'ArrowUp')
    expect(picker).to_have_value(step)
    expect(page.locator('.study-cost, .note-box, .u-ai')).to_have_count(0)
    mask.click()
    expect(mask).to_have_attribute('aria-pressed','false')
    expect(actual).to_be_visible()
    expect(page.locator('#study-steps .u-step-list .current')).to_have_count(1)
    btn('section-training').click()
    page.locator('.study-task summary').first.click()
    shot('training')
    question='我不知道应该什么时候炸。'
    page.locator('.u-options > summary').first.click()
    page.fill('#study-question',question)
    btn('preview-whole').click()
    preview=page.locator('#preview').input_value()
    assert question in preview and '下次练什么' in preview and 'DanKS' not in preview and '同花顺' in preview
    assert '关键步最多 180 字' not in preview and len(preview)<=24000
    if os.environ.get('GD_VERIFY_J'):
        assert 'C 实战拆牌' in preview and '余牌最少手数 5→6，计入本手后多 2 手' in preview
        assert '6188' in preview and '五张王' not in preview and '第 49 步' in preview
    page.locator('#modal [data-action=report]').click()
    expect(page.locator('#study-question')).to_have_value(question)
    assert not submitted
    with page.expect_request('**/api/ask'):
        btn('ai-whole').click()
    btn('show-library').click()
    review='review-'+record['id']
    library_item=page.locator('.library-item').filter(has=page.locator('[data-action="'+review+'"]'))
    expect(library_item.locator('.record-actions button')).to_have_text(['复制分享码','盲练','复盘','删除'])
    expect(library_item.locator('.review-status.busy')).to_contain_text('正在分析')
    btn(review).click()
    expect(page.locator('#study-opening')).to_be_visible()
    expect(page.locator('.u-ai')).to_have_count(0)
    assert len(pending)==1 and not saves
    route,data,n=pending.pop()
    btn('section-steps').click()
    picker.fill(n)
    picker.press('Enter')
    expect(picker).to_have_value(n)
    route.fulfill(json=data)
    expect(page.locator('#deep-whole')).to_contain_text('已深度复盘')
    expect(page.locator('#study-opening .u-ai').first).to_contain_text('先圈同花顺')
    expect(page.locator('#study-turns .u-ai').first).to_contain_text('看何时能接回')
    expect(page.locator('#study-training .u-ai').first).to_contain_text('记下贡牌')
    expect(page.locator('#study-steps .u-ai').first).to_contain_text('测试讲评 '+n)
    expect(picker).to_have_value(n)
    assert submitted==[preview] and len(saves)==1
    assert saves[0]['id']==record['id'] and saves[0]['seat']==0 and saves[0]['kind']=='whole'
    shot('deep')
    mask.click()
    expect(page.locator('.u-ai, .note-box, .study-plan')).to_have_count(0)
    btn('unmask-step').click()
    expect(page.locator('#study-steps .u-ai').first).to_contain_text('测试讲评 '+n)
    expect(page.locator('#study-opening .u-ai')).to_have_count(0)
    mask.click()
    expect(page.locator('#study-opening .u-ai').first).to_contain_text('先圈同花顺')
    btn('show-library').click()
    expect(library_item.locator('.review-status.complete')).to_contain_text('已整副深度复盘')
    btn(review).click()
    expect(page.locator('#study-training .u-ai').first).to_contain_text('记下贡牌')
    if not page.locator('.study-repeat summary').is_visible():
        page.locator('.u-options > summary').first.click()
    page.locator('.study-repeat summary').click()
    assert submitted==[preview]
    btn('redo-whole-codex').click()
    expect(page.locator('#deep-info')).to_contain_text('已保留原来的整副讲评')
    expect(page.locator('#study-training .u-ai').first).to_contain_text('记下贡牌')
    assert len(saves)==1 and len(submitted)==2
    # A temporary reveal must never override the default for the next visit.
    for default in ['true','false']:
        btn('show-library').click()
        btn('settings').click()
        btn('set-reviewMask-'+default).click()
        page.locator('#modal .settings [data-action="close"]').click()
        btn(review).click()
        expect(mask).to_have_attribute('aria-pressed',default)
        if default=='true':
            expect(page.locator('.study-plan, .u-ai')).to_have_count(0)
            mask.click()
            expect(mask).to_have_attribute('aria-pressed','false')
            btn('show-library').click()
            btn(review).click()
            expect(mask).to_have_attribute('aria-pressed','true')
        else:
            expect(page.locator('#study-training .u-ai').first).to_contain_text('记下贡牌')
    assert len(saves)==1 and len(submitted)==2
    page.locator('#review-seat').select_option('1')
    expect(page.locator('#study-question')).to_have_value('')
    expect(page.locator('.u-ai')).to_have_count(0)
    if len(record.get('exchanges',[]))==2:
        from perspective_ui import BOARD
        mask.click()
        for seat in [0,1,2,3]:
            page.locator('#review-seat').select_option(str(seat))
            btn('section-steps').click()
            btn('first').click()
            expect(picker).to_have_value('0')
            before=page.evaluate(BOARD,[record,seat,0,True])
            assert before['expected']==before['actual'] and not before['tokens']
            expect(page.locator('#study-steps [data-action=opening]')).to_have_count(0)
            btn('unmask-step').click()
            after=page.evaluate(BOARD,[record,seat,0,True])
            assert after['tokens']==after['exchange']
            page.keyboard.press('ArrowDown')
            expect(picker).not_to_have_value('0')
            expect(page.locator('#commentary')).to_have_count(0)
            btn('unmask-turns').click()
            expect(page.locator('#study-turns .study-intro, #study-turns .u-ai').first).to_be_visible()
            btn('unmask-training').click()
            expect(page.locator('.study-task').first).to_be_visible()
        mask.click()
        page.locator('#review-seat').select_option('1')
    for width in [820,390,360]:
        page.set_viewport_size({'width':width,'height':852})
        page.wait_for_timeout(120)
        dims=page.evaluate('()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]')
        print('width check',width,dims)
        if width==390:shot('mobile')
        assert dims[0]<=dims[1]+1,dims
    assert not errors, errors
    print('Study, seat isolation, preview, mocked whole request and persistence passed')
    page.close()

if __name__=='__main__':
    record=json.loads(Path(os.environ['GD_TEST_RECORD']).read_bytes()) if os.environ.get('GD_TEST_RECORD') else None
    with tempfile.TemporaryDirectory(prefix='gd225-') as home:
        env=dict(PATH=os.environ['PATH'],HOME=home,GD_PORT='0',GD_NO_AI='1')
        if os.environ.get('GD_LEGACY_UI'):
            env.update(GD_NO_AI='0',GD_CORE=os.environ['GD_TEST_CORE'])
        host=subprocess.Popen([os.getenv('GD_TEST_NODE','node'),'v2/server.js','--app'],cwd=ROOT,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        try:
            url=host.stdout.readline().strip()
            assert url.startswith('http://127.0.0.1:')
            with sync_playwright() as pw:
                browser=pw.webkit.launch(headless=True)
                try:
                    check(browser,url,record)
                    if os.environ.get('GD_LEGACY_UI'):
                        import review22_ui
                        review22_ui.check(browser,url)
                finally:browser.close()
        finally:
            host.stdin.close()
            host.wait(timeout=8)
