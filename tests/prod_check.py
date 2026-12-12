"""
Production checks for the built app (dist/), served with the production
headers by scripts/serve.mjs:

  * security and cache headers, no hidden files served
  * the service worker installs and the app opens offline
  * a new release shows the "new version" bar and reloads into it
  * version history lives in IndexedDB; backup and restore of all designs
  * no Content Security Policy violations or page errors

    node scripts/build.mjs && python3 tests/prod_check.py

Needs Playwright for Python and Chrome (/usr/bin/google-chrome, or set CHROME).
"""
import asyncio, json, os, pathlib, socket, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
failures, passed = [], 0


def check(ok, label):
    global passed
    if ok:
        passed += 1
        print('  ok  ', label)
    else:
        failures.append(label)
        print('  FAIL', label)


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def build(out, build_id):
    env = dict(os.environ, OUT_DIR=str(out), BUILD_ID=build_id)
    subprocess.run(['node', 'scripts/build.mjs'], cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)


def head(url):
    req = urllib.request.Request(url, method='GET')
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers)


async def wait_js(pg, expr, timeout=15):
    # the page forbids eval, so poll with evaluate() instead of wait_for_function()
    end = time.time() + timeout
    while time.time() < end:
        try:
            if await pg.evaluate(expr):
                return True
        except Exception:
            pass
        await asyncio.sleep(0.2)
    raise TimeoutError(expr)


async def main():
    tmp = pathlib.Path(tempfile.mkdtemp())
    site = tmp / 'site'
    build(site, 'test-1')
    port = free_port()
    server = subprocess.Popen(['node', 'scripts/serve.mjs', str(site), str(port)], cwd=ROOT, stdout=subprocess.DEVNULL)
    base = f'http://127.0.0.1:{port}/'
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(base + 'healthz'); break
            except Exception:
                time.sleep(0.1)

        print('headers')
        st, h = head(base)
        check(st == 200 and "script-src 'self'" in h.get('Content-Security-Policy', '') and 'unsafe-inline' not in h['Content-Security-Policy'].split('style-src')[0], 'page: strict script policy')
        check(h.get('Cache-Control') == 'no-cache' and h.get('X-Content-Type-Options') == 'nosniff' and h.get('X-Frame-Options') == 'DENY', 'page: no-cache and security headers')
        st, h = head(base + 'js/app.js?v=test-1')
        check(st == 200 and 'immutable' in h.get('Cache-Control', ''), 'versioned scripts are cached for a year')
        st, h = head(base + 'sw.js')
        check(h.get('Cache-Control') == 'no-cache', 'service worker is never cached')
        check(head(base + '.env')[0] == 404 and head(base + 'package.json')[0] == 404, 'hidden and source files are not served')
        v = json.loads(urllib.request.urlopen(base + 'version.json').read())
        check(v.get('build') == 'test-1', 'version.json reports the build')

        async with async_playwright() as p:
            browser = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True)
            pg = await ctx.new_page()
            errors = []
            pg.on('pageerror', lambda e: errors.append(f'page error: {e}'))
            pg.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' else None)

            print('first visit')
            await pg.goto(base)
            await wait_js(pg, '!!(navigator.serviceWorker && navigator.serviceWorker.controller)')
            check(await pg.evaluate("document.getElementById('wizard').open"), 'guide opens on the first visit (not reloaded by the service worker)')
            check(await pg.evaluate("document.documentElement.dataset.build") == 'test-1', 'page carries the build id')
            await pg.click('[data-type=border]')
            await pg.click('[data-tpl] >> nth=0')
            await pg.click('[data-wz=done]') if await pg.locator('[data-wz=done]').count() else None
            await pg.wait_for_timeout(400)
            if await pg.locator('#wizard[open]').count():
                await pg.click('#wzClose')
            if not await pg.locator('#tour').is_hidden():
                await pg.click('#tourSkip')

            print('version history in IndexedDB')
            await pg.click('#menuBtn'); await pg.click('[data-act=history]')
            await pg.fill('#versionName', 'Prod check')
            await pg.click('#saveVersion')
            await pg.wait_for_timeout(400)
            check('Prod check' in await pg.inner_text('#versionList'), 'version saved')
            await pg.click('#historyDlg [data-close]')
            keys = await pg.evaluate("OpenStitch.store.keys('v:')")
            ls = await pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('openstitch.v.')).length")
            check(len(keys) == 1 and ls == 0, f'versions are in IndexedDB, not localStorage ({keys})')

            print('backup and restore')
            await pg.click('#menuBtn'); await pg.click('[data-act=projects]')
            await pg.wait_for_timeout(300)
            check('used of' in await pg.inner_text('#storageInfo'), 'My designs shows storage use')
            async with pg.expect_download() as d:
                await pg.click('#backupAll')
            backup = tmp / (await d.value).suggested_filename
            await (await d.value).save_as(str(backup))
            data = json.loads(backup.read_text())
            check(data.get('kind') == 'backup' and len(data['designs']) == 1 and data['designs'][0]['versions'][0]['name'] == 'Prod check', 'backup holds designs and their versions')
            await pg.set_input_files('#backupFile', str(backup))
            await pg.wait_for_timeout(600)
            n = await pg.locator('#projectGrid .project-card').count()
            check(n == 2, f'restoring adds the designs ({n})')
            check(len(await pg.evaluate("OpenStitch.store.keys('v:')")) == 2, 'restored design keeps its versions')
            await pg.click('#projectsDlg [data-close]')

            print('offline')
            await ctx.set_offline(True)
            await pg.reload()
            await pg.wait_for_timeout(800)
            check('stitches' in await pg.inner_text('#stats'), 'the app opens and works offline')
            await ctx.set_offline(False)

            print('new release')
            build(site, 'test-2')
            await pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
            await pg.wait_for_selector('#updateBar:not([hidden])', timeout=15000)
            check(True, 'the new-version bar appears')
            await pg.click('#updateNow')
            await wait_js(pg, "document.documentElement.dataset.build === 'test-2'")
            check(True, 'Reload switches to the new release')
            check(await pg.locator('#updateBar').is_hidden(), 'bar is gone after the update')
            check(await pg.evaluate("caches.keys()") == ['openstitch-test-2'], 'old caches are removed')

            check(not errors, 'no page errors or policy violations' + ('' if not errors else ': ' + '; '.join(errors[:3])))
            await browser.close()
    finally:
        server.terminate()

    print(f'\n{passed} checks passed' + (f', {len(failures)} failed' if failures else ''))
    sys.exit(1 if failures else 0)


asyncio.run(main())
