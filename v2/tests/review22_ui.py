"""WebKit regression checks against a temporary home, never a live coaching service."""
import json
import re
from playwright.sync_api import expect
from perspective_ui import POSITION


def check(browser, url):
    page=browser.new_page(viewport={"width":1340,"height":820}, locale="zh-CN")
    page.set_default_timeout(12000)
    errors,requests,saves,checks=[],[],[],[]
    page.on("pageerror",lambda e:errors.append(str(e)))

    def local(route):
        request=route.request
        if not request.url.startswith(url):
            errors.append('Unexpected external request')
            return route.abort()
        path=request.url[len(url):].split('?',1)[0]
        if path=='api/status':
            r=route.fetch()
            return route.fulfill(response=r,json={**r.json(),'codex':True,'apiReview':True})
        if path=='api/deep-reviews':
            if request.method=='POST':
                saves.append(request.post_data_json)
                return route.fulfill(json={'ok':True})
            return route.fulfill(json={})
        if path=='api/ask':
            errors.append('Unrequested Codex call')
            return route.fulfill(json={'error':'Codex disabled in this test'})
        if path=='api/openai':
            data=request.post_data_json
            if data['action']=='status':
                checks.append(data)
                return route.fulfill(json={'saved':True})
            if data['action']!='review':
                errors.append('Unexpected native key action')
                return route.fulfill(json={'error':'Key editing disabled in this test'})
            requests.append(data)
            nums=re.search(r'只讲这些步数（含过牌） ([0-9、]+)',data['prompt']).group(1).split('、')
            answer={'summary':'开局理牌　API 选牌。\n\n关键决策　API 接手。\n\n下次练什么　API 练习。',
                    'steps':[{'step':int(n),'comment':'API 逐手讲评 '+n} for n in nums]}
            return route.fulfill(json={'answer':json.dumps(answer,ensure_ascii=False),
                                       'usage':{'input_tokens':81,'output_tokens':42}})
        return route.continue_()

    page.route('**/*',local)
    page.goto(url)
    page.wait_for_selector('.board')
    assert page.locator('.app-version').inner_text()=='2.4.0'
    record=page.evaluate(POSITION)
    data=page.evaluate("""r=>{
        const rows=GD.scanRecord(r,true,true);
        const turns=rows.filter(x=>x.legalCount>1).map(x=>x.at+1);
        r.actions[turns.at(-1)-1].actor='auto-danks';
        localStorage.setItem('gd2.archive',JSON.stringify([r]));
        return {turns,all:rows.length};
    }""",record)
    steps=data['turns']
    page.goto(url+'solo#review/'+record['id']+'/'+str(steps[0]))
    def button(action):
        return page.locator('[data-action="'+action+'"]').first
    def step():
        return int(page.locator('#step-picker input').input_value())
    choices=button('review-choices')
    rows=page.locator('.u-step-list .focus-item')
    current=page.locator('.u-step-list .current')
    expect(rows).to_have_count(data['all'])
    choices.click()
    expect(rows).to_have_count(len(steps))
    expect(rows.last).to_contain_text('托管')
    expect(choices).to_have_attribute('aria-pressed','true')
    assert step()==steps[0]
    for n in steps[1:]:
        page.keyboard.press('ArrowDown')
        assert step()==n
    for n in reversed(steps[:-1]):
        page.keyboard.press('ArrowUp')
        assert step()==n
    expect(current).to_have_count(1)
    page.locator('.u-evidence > summary').click()
    page.locator('.checked-routes > summary').click()
    expect(page.locator('.checked-routes')).to_contain_text('实战 · ')
    expect(page.locator('.checked-routes')).to_contain_text('最少')
    expect(page.locator('#u-policy .policy-head')).to_contain_text('局面分',timeout=30000)
    expect(page.locator('#plot circle').first).to_be_attached()
    button('metric-margin').click()
    expect(page.locator('#method')).to_contain_text('分差')
    button('metric-value').click()
    expect(page.locator('#progress')).to_contain_text('DanKS')
    assert not requests and not saves and not errors,errors

    source=page.locator('#u-source')
    expect(source).to_have_value('codex')
    source.select_option('api')
    page.locator('.u-options > summary').click()
    button('preview-whole').click()
    whole=page.locator('#preview').input_value()
    assert 'DanKS' not in whole and '实战' in whole and '本地验算' in whole
    assert '、'.join(map(str,steps))+'。' in whole
    assert '下家的手牌' not in whole and '局面值' not in whole
    page.locator('#modal [data-action=report]').click()
    assert not requests and not saves and not checks
    button('ai-whole').click()
    confirm=page.locator('#api-confirm')
    expect(confirm).to_be_enabled()
    expect(page.locator('#api-dialog')).to_contain_text('高推理')
    assert page.locator('#api-preview').text_content()==whole
    page.locator('#api-cancel').click()
    expect(button('ai-whole')).to_be_enabled()
    assert len(checks)==1 and not requests and not saves
    expect(page.locator('.u-ai')).to_have_count(0)
    button('ai-whole').click()
    expect(confirm).to_be_enabled()
    page.locator('#api-model').select_option('gpt-5.4')
    assert len(checks)==2 and not requests and not saves
    confirm.click()
    expect(page.locator('#deep-whole')).to_contain_text('已深度复盘')
    assert len(requests)==1 and len(saves)==1
    sent=requests[0]
    assert sent['confirmed'] is True and sent['whole'] is True and sent['model']=='gpt-5.4'
    assert sent['prompt']==whole and 'key' not in sent
    assert saves[0]['channel']=='api' and saves[0]['id']==record['id'] and saves[0]['seat']==0
    expect(page.locator('#study-opening .u-ai').first).to_contain_text('API 选牌')
    expect(page.locator('#study-steps .u-ai').first).to_contain_text('API 逐手讲评 '+str(steps[0]))
    expect(page.locator('#deep-info')).to_contain_text('输入 81 / 输出 42')
    for other in ['codex','custom']:
        source.select_option(other)
        expect(page.locator('.u-ai')).to_have_count(0)
        expect(button('ai-whole')).to_be_visible()
    source.select_option('api')
    expect(page.locator('#study-training .u-ai').first).to_contain_text('API 练习')
    assert step()==steps[0]
    choices.click()
    expect(rows).to_have_count(data['all'])
    button('review-issues').click()
    expect(current).to_have_count(1)
    expect(button('review-issues')).to_have_class(re.compile('chosen'))
    button('review-focus').click()
    page.locator('#review-seat').select_option('2')
    expect(page.locator('.u-ai')).to_have_count(0)
    choices.click()
    expect(current).to_have_count(1)
    page.keyboard.press('ArrowDown')
    expect(current).to_have_count(1)
    button('review-steps').click()
    expect(current).to_have_count(1)
    assert len(requests)==1 and len(saves)==1 and not errors,errors
    print('Decision filters, local scoring, native confirmation, mocked API, saved source and seat isolation passed')
    page.close()
