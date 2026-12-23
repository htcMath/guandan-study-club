"""Exercise the ability profile in disposable WebKit, without real AI or player data."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from perspective_ui import POSITION


ROOT = Path(os.getenv('GD_TEST_RESOURCES', Path(__file__).resolve().parents[2]))
DIMENSIONS = ('shape', 'memory', 'reading', 'tempo', 'team', 'ending')


def check(browser, url):
    context = browser.new_context(viewport={'width': 1420, 'height': 895},
                                  locale='zh-CN', service_workers='block')
    page = context.new_page()
    page.set_default_timeout(9000)
    errors, records, codex, native, checks = [], [], [], [], []
    page.on('pageerror', lambda error: (print(error, error.stack), errors.append(str(error))))

    def reply(summary, ids, prefix):
        steps = [dict(step=i, comment=prefix + str(i)) for i in ids]
        return {'answer': json.dumps(dict(summary=summary, steps=steps), ensure_ascii=False)}

    custom = []

    def intercept(route):
        request = route.request
        if not request.url.startswith(url):
            errors.append('Unexpected external request')
            return route.abort()
        path = request.url[len(url):].split('?', 1)[0]
        if path=='v1/chat/completions':
            custom.append(request.post_data_json)
            body=reply('第三方模拟报告',range(1,7),'维度')['answer']
            return route.fulfill(json={'choices':[{'message':{'content':body}}]})
        if not path.startswith('api/'):
            return route.continue_()
        # No service endpoint, including a local model or keychain, is ever called.
        data = {}
        if path == 'api/status':
            data = dict(codex=True, apiReview=True, session='disposable-profile-test',
                        model=False, policy=False, app='guandan-local-v1')
        elif path == 'api/records':
            data = records
        elif path == 'api/ask':
            codex.append(request.post_data_json['prompt'])
            if len(codex) == 1:
                data = reply('综合测试', range(1, 7), 'test')
            elif len(codex) == 2:
                data = reply('残缺报告不应替换旧结果', [], 'invalid')
            else:
                data = reply('记牌单项测试', [2], '记牌分析')
        elif path == 'api/openai':
            args = request.post_data_json
            if args['action'] == 'status':
                checks.append(args)
                data = {'saved': True}
            elif args['action'] == 'review':
                native.append(args)
                data = reply('API 综合测试', range(1, 7), 'API 维度')
                data['usage'] = {'input_tokens': 81, 'output_tokens': 42}
            else:
                errors.append('Unexpected native key action')
                data = {'error': 'Key editing disabled'}
        elif request.method != 'GET':
            errors.append('Unexpected write to ' + path)
            data = {'error': 'Write disabled in test'}
        return route.fulfill(json=data)

    context.route('**/*', intercept)
    page.goto(url)
    page.locator('.board').wait_for()
    record = page.evaluate(POSITION)
    records.append(page.evaluate("""r=>{
        // A completed, unassisted record with both right and wrong answers.
        delete r.drill;
        r.number=6;
        const turns=r.actions.flatMap((a,i)=>a.seat===0?[i]:[]);
        r.quizzes=[0,1,6,7].map((index,i)=>{
            const step=turns[i], game=GD.restore(r,step), q=GD.question(game,index);
            return {...q,step,ts:r.ended-500+i,ms:275,guess:i===1?(q.answer+1)%(q.max+1):q.answer};
        });
        GD.validateRecord(r);
        const rows=['min','min','flush','estimate'].map((k,i)=>['p-q'+i,r.ended-i,k,i===1?0:1]);
        localStorage.setItem('gd2.practiceResults.v1',JSON.stringify(rows));
        localStorage.setItem('gd2.archive',JSON.stringify([r]));
        return r;
    }""", record))

    def button(action):
        return page.locator(f'[data-action="{action}"]').first

    profile = page.locator('#ability-profile')
    source = page.locator('#ability-source')
    detail = page.locator('.ability-detail')
    report = page.locator('.ability-analysis')
    send = page.locator('#modal [data-action=ability-send]')

    def open_profile():
        button('nav-profile').click()
        expect(profile).to_be_visible()
        expect(profile.locator('.ability-tile')).to_have_count(6)

    def choose(dim):
        profile.locator(f'.ability-tile[data-action="ability-{dim}"]').click()
        expect(detail).to_be_visible()

    def confirm_codex(mode='all'):
        count = len(codex)
        button('ability-' + mode).click()
        expect(send).to_be_enabled()
        assert len(codex) == count
        with page.expect_response('**/api/ask'):
            send.click()
        expect(page.locator('#modal')).to_be_hidden()
        assert len(codex) == count + 1

    page.goto(url + 'solo#library')
    open_profile()
    assert page.evaluate('GD.practiceResults().length') == 4
    for span in [10, 50, 0, 20]:
        button('ability-window-' + str(span)).click()
        expect(profile.locator('.ability-tile')).to_have_count(6)
    for dim in DIMENSIONS:
        choose(dim)
    choose('memory')
    expect(detail).to_contain_text('点数记牌答对')
    expect(page.locator('.ability-breakdown')).to_contain_text('大小王')
    button('ability-train-memory').click()
    expect(page.locator('.topic-options input[value=kings]')).to_be_checked()
    expect(page.locator('.topic-options input[value=bomb]')).not_to_be_checked()
    page.keyboard.press('Escape')
    button('nav-library').click()
    if not profile.is_visible():
        open_profile()
    choose('memory')
    detail.locator('.ability-case').first.click()
    expect(page.locator('.u-report')).to_be_visible()
    open_profile()
    choose('shape')
    expect(detail).to_contain_text('达到最少手数')
    for key in ['api', 'custom', 'codex']:
        source.select_option(key)
    assert not codex and not native and not checks

    # Opening a confirmation or leaving the profile must not submit a prompt.
    button('ability-all').click()
    expect(send).to_be_enabled()
    page.keyboard.press('Escape')
    expect(page.locator('#modal')).to_be_hidden()
    button('show-library').click()
    open_profile()
    assert not codex and not native
    source.select_option('codex')
    confirm_codex()
    expect(report).to_contain_text('综合测试')
    assert '达到最少手数 1/2' in codex[0] and '点数记牌答对 1/2' in codex[0]
    assert '只分析这些维度（含样本不足的维度） 1、2、3、4、5、6。' in codex[0]
    assert 'disposable-profile-test' not in codex[0]
    assert records[0]['id'] not in codex[0]
    assert len(codex[0]) <= 24000
    page.evaluate('window.scrollTo(0,0)')
    if folder := os.environ.get('GD_TEST_SHOTS'):
        page.screenshot(path=str(Path(folder) / 'profile.png'))
    for width in [1024, 820, 390, 360]:
        page.set_viewport_size({'width': width, 'height': 852})
        dims = page.evaluate('()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]')
        assert dims[0] <= dims[1] + 1, (width, dims)
    page.set_viewport_size({'width': 1420, 'height': 895})

    page.reload()
    open_profile()
    source.select_option('codex')
    expect(report).to_contain_text('综合测试')
    assert len(codex) == 1
    confirm_codex()
    expect(page.locator('.ability-error')).to_contain_text('已保留原有记录')
    expect(button('ability-all')).to_be_enabled()
    expect(report).to_contain_text('综合测试')
    expect(profile).not_to_contain_text('残缺报告不应替换旧结果')
    page.reload()
    open_profile()
    source.select_option('codex')
    expect(report).to_contain_text('综合测试')
    assert len(codex) == 2
    choose('memory')
    confirm_codex('single')
    expect(profile).to_contain_text('记牌分析2')
    assert '只分析这些维度（含样本不足的维度） 2。' in codex[-1]
    assert '达到最少手数' not in codex[-1]

    # No charge on cancel, no secret in the JSON request, and separate results.
    source.select_option('api')
    expect(profile).not_to_contain_text('记牌分析2')
    for proceed in (False, True):
        button('ability-all').click()
        confirm = page.locator('#api-confirm')
        expect(confirm).to_be_enabled()
        assert not native
        if not proceed:
            page.locator('#api-cancel').click()
            expect(button('ability-all')).to_be_enabled()
        else:
            preview = page.locator('#api-preview').text_content()
            confirm.click()
            expect(report).to_contain_text('API 综合测试')
    assert len(checks) == 2 and len(native) == 1
    assert native[0]['confirmed'] is True and 'key' not in native[0]
    assert native[0]['prompt'] == preview
    source.select_option('codex')
    expect(profile).to_contain_text('记牌分析2')
    source.select_option('custom')
    button('ability-config').click()
    page.locator('#url').fill(url+'v1')
    page.locator('#model').fill('local-model')
    page.locator('#key').fill('dummy-profile-credential')
    button('save-provider').click()
    button('ability-all').click()
    expect(send).to_be_enabled()
    assert len(custom)==0
    send.click()
    expect(report).to_contain_text('第三方模拟报告')
    assert len(custom)==1 and custom[0]['model']=='local-model'
    assert 'dummy-profile-credential' not in page.evaluate('JSON.stringify(localStorage)')
    assert 'dummy-profile-credential' not in json.dumps(custom)
    assert len(codex) == 3 and not errors, errors
    print('Six dimensions, practice and quiz samples, range, Codex and native API consent, persistence and failed refresh passed')
    context.close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='gd240profile-') as home:
        env = dict(PATH=os.environ['PATH'], HOME=home, GD_PORT='0', GD_NO_AI='1')
        host = subprocess.Popen([os.getenv('GD_TEST_NODE', 'node'), 'v2/server.js', '--app'],
                                cwd=ROOT, env=env, stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, text=True)
        try:
            url = host.stdout.readline().strip()
            assert url.startswith('http://127.0.0.1:')
            with sync_playwright() as pw:
                browser = pw.webkit.launch(headless=True)
                try:
                    check(browser, url)
                finally:
                    browser.close()
        finally:
            host.stdin.close()
            host.wait(timeout=8)
