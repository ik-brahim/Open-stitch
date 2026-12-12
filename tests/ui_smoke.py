#!/usr/bin/env python3
"""
Open Stitch — browser smoke test (Playwright, Chromium).

    pip install playwright && playwright install chromium
    python tests/ui_smoke.py [--shots DIR]

Opens index.html, exercises both modes, lettering, SVG import, multi-select,
zoom, undo/redo, every export format, the operator sheet, the machine test
and the file viewer, and fails on any page error or console error.
"""
import asyncio, os, pathlib, shutil, sys, tempfile

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'index.html').as_uri()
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
        checks.append(msg)
        if not cond:
            errors.append('FAILED: ' + msg)

    async with async_playwright() as p:
        kw = {'args': ['--no-sandbox']}
        if chrome_path():
            kw['executable_path'] = chrome_path()
        browser = await p.chromium.launch(**kw)
        for name, vp, mobile in [('desktop', {'width': 1360, 'height': 900}, False), ('mobile', {'width': 390, 'height': 844}, True)]:
            ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile,
                                            has_touch=mobile, accept_downloads=True)
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e, n=name: errors.append(f'{n} page error: {e}'))
            pg.on('console', lambda m, n=name: errors.append(f'{n} console: {m.text}') if m.type == 'error' else None)
            pg.on('dialog', lambda d, n=name: (errors.append(f'{n} unexpected dialog: {d.message}'), asyncio.ensure_future(d.dismiss())))
            await pg.goto(URL)
            await pg.wait_for_timeout(300)
            stats = await pg.inner_text('#stats')
            check('stitches' in stats, f'{name}: border design renders')
            if shots:
                await pg.screenshot(path=str(shots / f'{name}-border.png'), full_page=not mobile)

            await pg.click('.modes [data-set-mode=shapes]')
            await pg.wait_for_timeout(300)
            check('mode-shapes' in await pg.evaluate('document.body.className'), f'{name}: switched to shapes')
            if shots:
                await pg.screenshot(path=str(shots / f'{name}-shapes.png'), full_page=not mobile)

            if name == 'desktop':
                # lettering
                await pg.click('[data-kind=text]')
                await pg.fill('#sf_text', 'Brahim é')
                await pg.wait_for_timeout(250)
                check('Brahim' in await pg.inner_text('#layerList'), 'text shape added and named')
                # SVG import
                await pg.set_input_files('#svgFile', str(tmp / 'art.svg'))
                await pg.wait_for_timeout(500)
                head = await pg.inner_text('#shapeProps')
                check('selected' in head, 'SVG import selects the imported shapes')
                # align the imported shapes
                await pg.click('[data-align=top]')
                await pg.wait_for_timeout(200)
                # undo / redo
                before = await pg.locator('#layerList .layer').count()
                await pg.click('#sfDel')
                await pg.wait_for_timeout(600)
                after_del = await pg.locator('#layerList .layer').count()
                await pg.click('#undoBtn')
                await pg.wait_for_timeout(300)
                after_undo = await pg.locator('#layerList .layer').count()
                check(after_del < before and after_undo == before, f'delete + undo ({before} -> {after_del} -> {after_undo})')
                await pg.click('#redoBtn')
                await pg.wait_for_timeout(300)
                check(await pg.locator('#layerList .layer').count() == after_del, 'redo')
                await pg.click('#undoBtn')
                await pg.wait_for_timeout(300)
                check(await pg.locator('#layerList .layer').count() == before, 'undo after redo')
                # zoom
                await pg.click('#zoomIn'); await pg.click('#zoomIn'); await pg.click('#zoomFit')
                # canvas: click empty corner then drag the middle (moves a shape or pans)
                box = await pg.locator('#preview').bounding_box()
                await pg.mouse.click(box['x'] + 5, box['y'] + box['height'] - 5)
                cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
                await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 40, cy + 10, steps=4); await pg.mouse.up()
                await pg.wait_for_timeout(300)
                if shots:
                    await pg.screenshot(path=str(shots / 'desktop-edited.png'))
                # exports in every format
                for fmt, ext in [('dst', 'DST'), ('pes', 'pes'), ('exp', 'exp'), ('jef', 'jef')]:
                    await pg.select_option('#exportFormat', fmt)
                    async with pg.expect_download() as d:
                        await pg.click('#downloadDst')
                    dl = await d.value
                    path = tmp / dl.suggested_filename
                    await dl.save_as(str(path))
                    check(dl.suggested_filename.endswith('.' + ext) and path.stat().st_size > 200, f'export {fmt} ({path.stat().st_size} bytes)')
                    # read it back in the viewer
                    await pg.set_input_files('#openDst', str(path))
                    await pg.wait_for_timeout(300)
                    check(not await pg.locator('#viewerBar').is_hidden(), f'viewer opens {fmt}')
                    await pg.click('#closeViewer')
                await pg.select_option('#exportFormat', 'dst')
                async with pg.expect_download() as d:
                    await pg.click('#downloadSheet')
                dl = await d.value
                await dl.save_as(str(tmp / 'sheet.png'))
                check((tmp / 'sheet.png').stat().st_size > 20000, 'operator sheet')
                if shots:
                    shutil.copy(tmp / 'sheet.png', shots / 'operator-sheet.png')
                # machine test
                await pg.click('text=Machine test')
                await pg.click('#calPreview')
                await pg.wait_for_timeout(300)
                check('2' in await pg.inner_text('#stats'), 'machine test preview')
                if shots:
                    await pg.screenshot(path=str(shots / 'machine-test.png'))
                await pg.click('#closeViewer')
                async with pg.expect_download() as d:
                    await pg.click('#calDownload')
                dl = await d.value
                check(dl.suggested_filename.startswith('open-stitch-test'), 'machine test download')
                # fabric preset
                await pg.click('text=Stitch settings')
                await pg.select_option('#fabric', 'towel')
                await pg.wait_for_timeout(200)
                check(await pg.input_value('#density') == '0.36' and await pg.is_checked('#knockdown'), 'towel preset applied')
                # persistence
                await pg.reload()
                await pg.wait_for_timeout(400)
                check('Brahim' in await pg.inner_text('#layerList'), 'project kept after reload')
            await ctx.close()
        await browser.close()

    shutil.rmtree(tmp, ignore_errors=True)
    for c in checks:
        print(('FAIL ' if any(e.endswith(c) for e in errors) else 'ok   ') + c)
    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    print(f'\n{len(checks)} checks passed, no page errors')


asyncio.run(main())
