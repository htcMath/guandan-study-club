"""An isolated WebKit test with synthetic hands and no network or API credentials."""
import os, json, re, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from perspective_ui import POSITION


def check(browser, url):
    context = browser.new_context(viewport={'width': 1280, 'height': 800},
                                  locale='zh-CN', service_workers='block')
    page = context.new_page()
    page.set_default_timeout(6500)
    errors, records, sent, saves = [], [], [], []
    key = 'test-only-temporary-credential'
    session = 'fake-test-session'
    page.on('pageerror', lambda error: (print(error), errors.append(str(error))))

    def intercept(route):
        req = route.request
        if not req.url.startswith(url):
            errors.append('External request')
            return route.abort()
        endpoint = req.url[len(url):].split('?', 1)[0]
        if not endpoint.startswith('api/'):
            return route.continue_()
        data = {}
        if endpoint == 'api/status':
            data = dict(codex=False, apiReview=True, session=session,
                        model=False, policy=False, app='guandan-local-v1')
        elif endpoint == 'api/records':
            data = records
        elif endpoint == 'api/deepseek':
            assert req.headers['x-table-session'] == session
            assert req.headers['authorization'] == 'Bearer ' + key
            args = req.post_data_json
            assert key not in req.post_data
            assert args['confirmed'] and args['model'] == 'deepseek-v4-pro'
            sent.append(args)
            if args['whole']:
                prompt = args['prompt']
                match = re.search(r'(?:只讲这些步数（含过牌）|只分析这些维度（含样本不足的维度）) ([0-9、]+)', prompt)
                numbers = list(map(int, match.group(1).split('、')))
                steps = [dict(step=n, comment='模拟讲评') for n in numbers]
                data = {'answer': json.dumps(dict(summary='模拟结论', steps=steps), ensure_ascii=False)}
            else:
                data = {'answer': '模拟单手分析'}
        elif endpoint == 'api/deep-reviews' and req.method == 'POST':
            saves.append(req.post_data)
            data = {'ok': True}
        elif req.method != 'GET':
            errors.append('Unexpected endpoint ' + endpoint)
        return route.fulfill(json=data)

    context.route('**/*', intercept)

    def btn(action):
        return page.locator('[data-action="' + action + '"]:visible').first

    page.goto(url)
    page.locator('.board').wait_for()
    record = page.evaluate(POSITION)
    records.append(record)
    page.evaluate("""r=>{
      const n=r.actions.findIndex(a=>a.seat===0);
      r.actions.length=n;r.id='fixture-live';delete r.result;delete r.ended;
      localStorage.setItem('gd2.current',JSON.stringify({r,phase:'playing'}));
    }""", record)
    page.goto(url + 'solo#library')
    btn('review-' + record['id']).click()
    expect(page.locator('#u-source')).to_have_value('custom')
    expect(btn('ai-whole')).to_contain_text('DeepSeek')
    btn('ai-whole').click()
    btn('preset-flash').click()
    expect(page.locator('#model')).to_have_value('deepseek-flash')
    expect(page.locator('#url')).to_have_value('https://api.deepseek.com/chat/completions')
    page.locator('#key').fill(key)
    btn('preset-custom').click()
    expect(page.locator('#key')).to_have_value('')
    btn('preset-pro').click()
    expect(page.locator('#model')).to_have_value('deepseek-v4-pro')
    page.locator('#key').fill(key)
    if folder := os.environ.get('GD_TEST_SHOTS'):
        page.screenshot(path=str(Path(folder) / 'deepseek.png'))
    btn('save-provider').click()
    assert not sent
    expect(btn('ai-whole')).to_contain_text('AI 深度复盘')
    btn('ai-whole').click()
    expect(page.locator('#deep-whole')).to_contain_text('已深度复盘')
    assert len(sent) == 1 and len(saves) == 1 and key not in saves[0]
    btn('nav-profile').click()
    expect(page.locator('#ability-source')).to_have_value('custom')
    btn('ability-all').click()
    assert len(sent) == 1
    btn('ability-send').click()
    expect(page.locator('.ability-analysis')).to_contain_text('模拟结论')
    assert len(sent) == 2
    btn('nav-table').click()
    btn('ask').click()
    page.fill('#question', '单手模拟')
    btn('send-prompt').click()
    expect(page.locator('#answer')).to_contain_text('模拟单手分析')
    assert len(sent) == 3 and not sent[-1]['whole']
    assert key not in page.evaluate('JSON.stringify(localStorage)')
    page.reload()
    btn('settings').click()
    btn('provider').click()
    expect(page.locator('#key')).to_have_value('')
    expect(page.locator('#url')).to_have_value('')
    assert len(sent) == 3 and not errors, errors
    context.close()
    print('DeepSeek setup, whole review, profile, live question and memory-only key passed')


if __name__ == '__main__':
    root = Path(os.getenv('GD_TEST_RESOURCES', Path(__file__).resolve().parents[2]))
    with tempfile.TemporaryDirectory(prefix='gd-provider-') as home:
        env = dict(PATH=os.environ['PATH'], HOME=home, GD_PORT='0', GD_NO_AI='1')
        host = subprocess.Popen([os.getenv('GD_TEST_NODE', 'node'), 'v2/server.js', '--app'],
                                cwd=root, env=env, stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, text=True)
        try:
            address = host.stdout.readline().strip()
            assert address.startswith('http://127.0.0.1:')
            with sync_playwright() as pw:
                instance = pw.webkit.launch(headless=True)
                try:
                    check(instance, address)
                finally:
                    instance.close()
        finally:
            host.stdin.close()
            host.wait(timeout=8)
