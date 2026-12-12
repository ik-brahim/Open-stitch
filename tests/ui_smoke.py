#!/usr/bin/env python3
"""
Open Stitch — browser smoke test (Playwright, Chromium).

    pip install playwright && playwright install chromium
    python tests/ui_smoke.py [--shots DIR]

Walks the "New design" guide in Easy mode, then exercises the Expert editor
(lettering, SVG import, multi-select, undo/redo, zoom), every export format,
the operator sheet, the machine test, fabric presets, My designs, the file
viewer, the phone layout and dark mode; and the v5 interface: the first-use
tour, painting a band's motif on the stage, colour swatches and palettes,
the shape menu, version history, the realistic view and the French
interface. Fails on any page or console error.
"""
import asyncio, os, pathlib, shutil, sys, tempfile

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'index.html').as_uri()
# --url http://127.0.0.1:8080/ runs the same checks against a served build
if '--url' in sys.argv:
    URL = sys.argv[sys.argv.index('--url') + 1]
SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60">
<circle cx="30" cy="30" r="22" fill="#e67e22" stroke="#c0392b" stroke-width="2"/>
<path d="M60 50 C 70 5, 100 5, 110 50" fill="none" stroke="#1f3a93" stroke-width="3"/>
<text x="0" y="10">skipped</text><script>alert(1)</script></svg>'''


def chrome_path():
    for p in (os.environ.get('CHROME_PATH'), '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'):
        if p and os.path.exists(p):
            return p
    return None  # use Playwright's own Chromium


async def main():
    shots = None
    if '--shots' in sys.argv:
        shots = pathlib.Path(sys.argv[sys.argv.index('--shots') + 1])
        shots.mkdir(parents=True, exist_ok=True)
    tmp = pathlib.Path(tempfile.mkdtemp())
    (tmp / 'art.svg').write_text(SVG)
    errors, checks = [], []

    def check(cond, msg):
        checks.append((bool(cond), msg))
        if not cond:
            errors.append('FAILED: ' + msg)

    async def shot(pg, name, full=False):
        if shots:
            await pg.screenshot(path=str(shots / f'{name}.png'), full_page=full)

    async with async_playwright() as p:
        kw = {'args': ['--no-sandbox']}
        if chrome_path():
            kw['executable_path'] = chrome_path()
        browser = await p.chromium.launch(**kw)

        def watch(pg, name):
            pg.on('pageerror', lambda e: errors.append(f'{name} page error: {e}'))
            pg.on('console', lambda m: errors.append(f'{name} console: {m.text}') if m.type == 'error' else None)
            pg.on('dialog', lambda d: (errors.append(f'{name} unexpected dialog: {d.message}'), asyncio.ensure_future(d.dismiss())))

        # ---------------- desktop, light ----------------
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True, color_scheme='light')
        pg = await ctx.new_page()
        watch(pg, 'desktop')
        await pg.goto(URL)
        await pg.wait_for_timeout(500)
        check(await pg.locator('#wizard').get_attribute('open') is not None, 'first visit opens the New design guide (Easy)')
        await shot(pg, 'd1-guide')
        await pg.click('[data-type=text]')
        await pg.wait_for_timeout(300)
        await pg.click('[data-tpl=text-name]')
        await pg.fill('#wzf_text', 'Brahim é')
        await pg.wait_for_timeout(300)
        await pg.click('[data-wz=next]')
        await pg.wait_for_timeout(300)
        check('stitches' in await pg.inner_text('#wzBody'), 'guide: check step shows the summary')
        await pg.click('[data-wz=next]')
        async with pg.expect_download() as d:
            await pg.click('[data-wz2=download]')
        dl = await d.value
        check(dl.suggested_filename.endswith('.DST'), f'guide: download from the export step ({dl.suggested_filename})')
        await pg.click('[data-wz=done]')
        await pg.wait_for_timeout(900)
        check('Brahim' in await pg.input_value('#designName'), 'guide result opens in the editor')
        check(not await pg.locator('#tour').is_hidden(), 'first-use tour starts after the guide')
        await shot(pg, 'd2-easy-editor')
        for _ in range(5):
            if await pg.locator('#tour').is_hidden():
                break
            await pg.click('#tourNext')
            await pg.wait_for_timeout(150)
        check(await pg.locator('#tour').is_hidden(), 'tour can be stepped through')

        # colours: swatch popover on a thread, palettes
        await pg.click('[data-tab=threads]')
        await pg.click('#threadList .thread-row .sw-btn >> nth=0')
        check(not await pg.locator('#colorPop').is_hidden(), 'thread colour opens the swatch popover')
        await pg.click('#colorGrid button >> nth=3')
        await pg.wait_for_timeout(300)
        check(await pg.locator('#colorPop').is_hidden(), 'picking a swatch closes the popover')
        await pg.click('#paletteList .palette >> nth=1')
        await pg.wait_for_timeout(300)
        check('Palette' in await pg.inner_text('.toast'), 'palette applied')
        await pg.click('[data-tab=design]')

        # Expert mode
        await pg.click('.ui-switch [data-ui=expert]')
        await pg.wait_for_timeout(300)
        check(await pg.get_attribute('html', 'data-ui') == 'expert', 'switch to Expert')
        await pg.click('#addShapes [data-kind=text]')
        await pg.fill('#sf_text', 'Open Stitch')
        await pg.wait_for_timeout(300)
        st_block = await pg.inner_text('#stats')
        await pg.select_option('#sf_fontStyle', 'serif')
        await pg.wait_for_timeout(300)
        check(await pg.inner_text('#stats') != st_block, 'lettering style changes the stitches')
        await shot(pg, 'd2-serif-text')
        await pg.click('[data-tab=layers]')
        check('Open Stitch' in await pg.inner_text('#layerList'), 'text shape added')
        await pg.set_input_files('#svgFile', str(tmp / 'art.svg'))
        await pg.wait_for_timeout(500)
        await pg.click('[data-tab=design]')
        check('selected' in await pg.inner_text('#shapeProps'), 'SVG import selects the imported shapes')
        await pg.click('[data-align=top]')
        await pg.wait_for_timeout(200)
        await pg.click('[data-tab=layers]')
        before = await pg.locator('#layerList .layer').count()
        await pg.click('[data-tab=design]')
        await pg.click('#sfDel')
        await pg.wait_for_timeout(600)
        await pg.click('[data-tab=layers]')
        after_del = await pg.locator('#layerList .layer').count()
        await pg.click('#undoBtn'); await pg.wait_for_timeout(300)
        after_undo = await pg.locator('#layerList .layer').count()
        await pg.click('#redoBtn'); await pg.wait_for_timeout(300)
        after_redo = await pg.locator('#layerList .layer').count()
        await pg.click('#undoBtn'); await pg.wait_for_timeout(300)
        check(after_del < before == after_undo and after_redo == after_del and await pg.locator('#layerList .layer').count() == before,
              f'delete / undo / redo / undo ({before} {after_del} {after_undo} {after_redo})')
        # cross-stitch band: paint its motif on the stage
        await pg.click('#addShapes [data-kind=band]')
        await pg.click('[data-tab=design]')
        await pg.wait_for_timeout(300)
        stats0 = await pg.inner_text('#stats')
        await pg.click('#shapeProps >> text=Paint motif on the canvas')
        await pg.wait_for_timeout(300)
        check(not await pg.locator('#bandBanner').is_hidden() and not await pg.locator('#motifStage').is_hidden(), 'band motif opens on the stage')
        await shot(pg, 'd3-band-paint')
        mb = await pg.locator('#motifStage').bounding_box()
        await pg.mouse.click(mb['x'] + mb['width'] / 2 + 3, mb['y'] + mb['height'] / 2 + 3)
        await pg.mouse.click(mb['x'] + mb['width'] / 2 - 30, mb['y'] + mb['height'] / 2 - 30)
        await pg.click('#bandDone')
        await pg.wait_for_timeout(400)
        check(await pg.locator('#bandBanner').is_hidden() and await pg.inner_text('#stats') != stats0, 'painted band motif changes the design')
        # shape menu (right-click)
        pb = await pg.locator('#preview').bounding_box()
        await pg.click('#zoomFit')
        await pg.wait_for_timeout(200)
        await pg.mouse.click(pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] / 2, button='right')
        await pg.wait_for_timeout(200)
        check(not await pg.locator('#ctxMenu').is_hidden(), 'right-click opens the shape menu')
        await shot(pg, 'd3-context-menu')
        await pg.keyboard.press('Escape')
        await pg.click('#zoomIn'); await pg.click('#zoomIn'); await pg.click('#zoomFit')
        box = await pg.locator('#preview').bounding_box()
        cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 40, cy + 10, steps=4); await pg.mouse.up()
        await pg.wait_for_timeout(300)
        await shot(pg, 'd3-expert')

        # export dialog, every format, read back in the viewer
        for fmt, ext in [('dst', 'DST'), ('pes', 'pes'), ('exp', 'exp'), ('jef', 'jef')]:
            await pg.click('#exportBtn')
            await pg.select_option('#exportFormat', fmt)
            async with pg.expect_download() as d:
                await pg.click('#downloadDst')
            dl = await d.value
            path = tmp / dl.suggested_filename
            await dl.save_as(str(path))
            check(dl.suggested_filename.endswith('.' + ext) and path.stat().st_size > 200, f'export {fmt} ({path.stat().st_size} bytes)')
            await pg.click('#exportDlg [data-close]')
            await pg.set_input_files('#openDst', str(path))
            await pg.wait_for_timeout(300)
            check(not await pg.locator('#viewerBar').is_hidden(), f'viewer opens {fmt}')
            await pg.click('#closeViewer')
        await pg.click('#exportBtn')
        await pg.select_option('#exportFormat', 'dst')
        await shot(pg, 'd4-export')
        async with pg.expect_download() as d:
            await pg.click('#downloadSheet')
        dl = await d.value
        await dl.save_as(str(tmp / 'sheet.png'))
        check((tmp / 'sheet.png').stat().st_size > 20000, 'operator sheet')
        if shots:
            shutil.copy(tmp / 'sheet.png', shots / 'operator-sheet.png')
        await pg.click('#exportDlg [data-close]')

        # version history
        await pg.click('#menuBtn'); await pg.click('[data-act=history]')
        await pg.fill('#versionName', 'Before machine')
        await pg.click('#saveVersion')
        await pg.wait_for_timeout(200)
        n_versions = await pg.locator('#versionList .version').count()
        check(n_versions >= 2 and 'Before machine' in await pg.inner_text('#versionList'), f'version history saves versions ({n_versions}, export adds one)')
        await shot(pg, 'd4-history')
        await pg.click('#versionList .version >> nth=0 >> button')
        await pg.wait_for_timeout(300)
        check('Restored' in await pg.inner_text('.toast'), 'restore a version')

        # realistic view toggle
        await pg.click('#realView')
        await pg.wait_for_timeout(200)
        await shot(pg, 'd4-flat-view')
        await pg.click('#realView')
        check(await pg.evaluate("document.getElementById('realView').classList.contains('on')"), 'realistic view toggles')

        # machine tab: profile, test file, fabric preset
        await pg.click('[data-tab=machine]')
        check(await pg.input_value('#profile') == 'files' and await pg.input_value('#hoop') == '510x420', 'default profile comes from your DST files')
        await pg.click('#calPreview')
        await pg.wait_for_timeout(300)
        check(not await pg.locator('#viewerBar').is_hidden(), 'machine test preview')
        await pg.click('#closeViewer')
        async with pg.expect_download() as d:
            await pg.click('#calDownload')
        check((await d.value).suggested_filename.startswith('open-stitch-test'), 'machine test download')
        await pg.select_option('#fabric', 'towel')
        await pg.wait_for_timeout(200)
        check(await pg.input_value('#density') == '0.36' and await pg.is_checked('#knockdown'), 'towel preset applied')
        await shot(pg, 'd5-machine')

        # border mode in Expert, with rulers
        await pg.click('.modes [data-set-mode=border]')
        await pg.wait_for_timeout(400)
        check('stitches' in await pg.inner_text('#stats'), 'border mode renders')

        # a border too long for a home hoop: several hoopings
        await pg.click('[data-tab=machine]')
        await pg.select_option('#hoop', '130x180')
        await pg.click('[data-tab=design]')
        await pg.fill('#repeats', '12'); await pg.press('#repeats', 'Tab')
        await pg.wait_for_timeout(300)
        await pg.click('#exportBtn')
        await pg.wait_for_timeout(600)
        check(not await pg.locator('#splitBox').is_hidden(), 'export offers several hoopings')
        await shot(pg, 'd6-hoopings')
        async with pg.expect_download() as d:
            await pg.click('#splitDownload')
        dl = await d.value
        zp = tmp / 'hoop.zip'
        await dl.save_as(str(zp))
        import zipfile
        names = zipfile.ZipFile(zp).namelist()
        n_files = len([n for n in names if n.lower().endswith('.dst')])
        check(n_files >= 2 and len(names) == 2 * n_files + 1, f'hoopings zip: {n_files} machine files, sheets and overview')
        await pg.click('#exportDlg [data-close]')
        await pg.click('[data-tab=machine]')
        await pg.select_option('#hoop', '510x420')
        await pg.click('[data-tab=design]')
        await shot(pg, 'd6-border')
        await pg.click('#stageView [data-view=paint]')
        await pg.wait_for_timeout(300)
        check(not await pg.locator('#motifStage').is_hidden() and not await pg.locator('#motifPanel').is_hidden(), 'border motif paints on the stage')
        await shot(pg, 'd6-border-paint')
        await pg.click('#stageView [data-view=preview]')

        # French interface
        await pg.click('#menuBtn'); await pg.click('[data-act=settings]')
        await pg.select_option('#langSel', 'fr')
        await pg.wait_for_timeout(300)
        await pg.click('#settingsDlg [data-close]')
        check('Exporter' in await pg.inner_text('#exportBtn') and 'points' in await pg.inner_text('#stats'), 'French interface')
        await pg.click('.modes [data-set-mode=shapes]')
        await pg.wait_for_timeout(300)
        await shot(pg, 'f1-french')
        await pg.click('#menuBtn'); await pg.click('[data-act=settings]')
        await pg.select_option('#langSel', 'en')
        await pg.click('#settingsDlg [data-close]')
        check('Export' == (await pg.inner_text('#exportBtn')).strip(), 'back to English')

        # My designs and persistence
        await pg.click('#projectsBtn')
        await pg.wait_for_timeout(300)
        n_projects = await pg.locator('#projectGrid .project-card').count()
        check(n_projects >= 2, f'My designs lists the designs ({n_projects})')
        await shot(pg, 'd7-projects')
        await pg.click('#projectsDlg [data-close]')
        await pg.reload()
        await pg.wait_for_timeout(500)
        check('Brahim' in await pg.input_value('#designName') and await pg.locator('#wizard').get_attribute('open') is None,
              'design and Expert mode kept after reload, no guide')
        await ctx.close()

        # ---------------- French device ----------------
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 800}, locale='fr-FR')
        pg = await ctx.new_page()
        watch(pg, 'french')
        await pg.goto(URL)
        await pg.wait_for_timeout(400)
        check('Que voulez-vous' in await pg.inner_text('#wzTitle'), 'French device gets the French guide')
        await shot(pg, 'f2-french-guide')
        await ctx.close()

        # ---------------- desktop, dark ----------------
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 800}, color_scheme='dark')
        pg = await ctx.new_page()
        watch(pg, 'dark')
        await pg.goto(URL)
        await pg.wait_for_timeout(400)
        await pg.click('[data-type=flower]')
        await pg.wait_for_timeout(300)
        await pg.click('[data-tpl=flower-daisy]')
        await pg.wait_for_timeout(200)
        await pg.click('[data-wz=editor]')
        await pg.wait_for_timeout(400)
        bg = await pg.evaluate("getComputedStyle(document.body).backgroundColor")
        check(bg in ('rgb(19, 20, 23)',), f'dark theme follows the device ({bg})')
        await shot(pg, 'k1-dark')
        await ctx.close()

        # ---------------- phone ----------------
        ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        watch(pg, 'phone')
        await pg.goto(URL)
        await pg.wait_for_timeout(400)
        await shot(pg, 'p1-guide')
        await pg.click('#wzClose')
        await pg.click('.modes [data-set-mode=shapes]')
        await pg.wait_for_timeout(300)
        await pg.click('#fabAdd')
        await pg.click('#addShapesSheet [data-kind=heart]')
        await pg.wait_for_timeout(300)
        await pg.click('[data-mtab=design]')
        await pg.wait_for_timeout(300)
        check(await pg.evaluate("document.body.classList.contains('sheet-open')"), 'phone: panel opens as a bottom sheet')
        check('Heart' in await pg.inner_text('#shapeProps'), 'phone: added shape is selected')
        await shot(pg, 'p2-sheet')
        hb = await pg.locator('#sheetHandle').bounding_box()
        h0 = (await pg.locator('#inspector').bounding_box())['height']
        await pg.mouse.move(hb['x'] + hb['width'] / 2, hb['y'] + 4)
        await pg.mouse.down(); await pg.mouse.move(hb['x'] + hb['width'] / 2, hb['y'] - 150, steps=5); await pg.mouse.up()
        await pg.wait_for_timeout(200)
        h1 = (await pg.locator('#inspector').bounding_box())['height']
        check(h1 > h0 + 100, f'phone: drag the sheet handle to resize ({h0:.0f} → {h1:.0f})')
        ex = await pg.locator('#exportBtn').bounding_box()
        check(ex and ex['x'] + ex['width'] <= 390, 'phone: export button fits on screen')
        await ctx.close()
        await browser.close()

    shutil.rmtree(tmp, ignore_errors=True)
    for ok, c in checks:
        print(('ok   ' if ok else 'FAIL ') + c)
    if errors:
        print('\n'.join(e for e in errors if not e.startswith('FAILED')))
        sys.exit(1)
    print(f'\n{len(checks)} checks passed, no page errors')


asyncio.run(main())
