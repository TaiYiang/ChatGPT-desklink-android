"""Run against synthetic records over loopback only."""
import json, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

folder = Path(__file__).resolve().parent
if sys.argv[1:]:
    sys.exit("This test only supports loopback.")
node = folder.parent / 'node_modules/node-win-x64/bin/node.exe'
cmd = [node, folder/'check-fixture.mjs', '--fixture-pipe']
proc = subprocess.Popen(cmd, cwd=folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL, text=True, encoding='utf-8')
stage = 'start'
def send(s):
    proc.stdin.write(s+'\n')
    proc.stdin.flush()
def read():
    return json.loads(proc.stdout.readline())
try:
    message = read()
    if 'error' in message:
        stage = 'connector ' + message['error']
        raise RuntimeError()
    invite = message['invite']
    origin = invite.split('/#')[0]
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        tab = browser.new_page(viewport={'width':390,'height':844},has_touch=True,locale='zh-CN')
        tab.set_default_timeout(16000)
        stage = 'loopback page'
        for attempt in range(6):
            try:
                response = tab.goto(origin+'/',timeout=6500)
                if response.status==200 and tab.locator('#match').count():
                    break
                stage = 'opening web page (HTTP '+str(response.status)+')'
            except Exception as error:
                stage = next((s for s in ('ERR_CONNECTION_CLOSED','ERR_CERT','ERR_TIMED_OUT','ERR_NAME_NOT_RESOLVED','ERR_CONNECTION_RESET') if s in str(error)), 'network or web response')
            time.sleep(2)
        else:
            raise RuntimeError()
        assert tab.locator('main').is_hidden()
        assert '状态同步' not in tab.content()
        stage = 'QR invitation'
        tab.goto('about:blank')
        tab.goto(invite)
        tab.locator('#match').wait_for()
        code=tab.locator('#match').inner_text()
        assert code==read()['match'] and len(code)==6 and '#' not in tab.url
        assert tab.locator('main').is_hidden()
        stage = 'confirm and read'
        send('approve:'+code)
        tab.locator('article').first.wait_for()
        assert tab.locator('article').count()==3 and tab.locator('details').count()==2
        assert tab.locator('#mode').inner_text()=='示例 · 只读'
        tab.screenshot(path=folder/'phone-example.png',full_page=True)
        tab.locator('#filters button').nth(1).tap()
        assert tab.locator('article').count()==1
        tab.locator('#filters button').first.tap()
        tab.locator('#search').fill('连接测试')
        assert tab.locator('article').count()==2
        stage = 'tab refresh'
        tab.reload()
        tab.locator('article').first.wait_for()
        assert tab.locator('article').count()==3
        stage = 'revocation'
        send('stop')
        proc.wait(timeout=15)
        tab.locator('main').wait_for(state='hidden',timeout=25000)
        assert tab.locator('article').count()==0
        browser.close()
        print('OK: mobile page, empty before approval, match, approval, 2 projects / 3 rows, filters, reload and stop.')
except Exception as exc:
    print('FAILED:',stage,type(exc).__name__)
    sys.exit(1)
finally:
    if proc.poll() is None:
        try:
            send('stop')
        except OSError:
            pass
    proc.wait(timeout=15)
    print('Fixture closed:',proc.returncode==0)
