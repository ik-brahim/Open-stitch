# Open Stitch

A free, in-browser **embroidery design app** with a professional editor. It makes machine files in **DST** (Tajima), **PES** (Brother / Baby Lock), **EXP** (Bernina / Melco) and **JEF** (Janome). Everything runs locally: no server, no account. It can be installed as an app and works offline.


> **Run it on your own server:** see [DEPLOY.md](DEPLOY.md). On a server that already runs a Cloudflare Tunnel, `./deploy/deploy.sh` adds the app to it (`stitch.unrealwire.com`); otherwise `docker compose --profile tunnel up -d` brings its own tunnel. Both use production caching, security headers and offline support.

## Easy and Expert

Switch at any time with the **Easy / Expert** control in the top bar.

- **Easy** starts with a guide: *what do you want to make?* → template → customise (text, size, colours) → check (size, stitches, sewing time, frame fit) → export. The editor then shows only the essential options.
- **Expert** adds:
  - mm rulers and the cursor position
  - exact X/Y, angles, bend, outlines and repeats
  - multi-select with alignment, and snapping
  - all stitch settings (density, pull compensation, underlay, trims, start point)
  - thread brand codes

The look follows the device's light or dark setting. You can force light or dark in **Settings**.

**English and French.** The interface opens in French on French devices; switch any time under **Settings → Language**.

## Working on the canvas (version 5)

- **Paint motifs on the big canvas.** In border mode, switch the stage to **Paint motif**: the squares are drawn full size, with the neighbouring repeats shown faded so the rhythm of the border is visible while you paint.
- **Cross-stitch bands as shapes.** A *Band* is a cross-stitch border you can place next to text and satin shapes in one design. Double-click it (or use **Paint motif on the canvas**) to edit its motif.
- **Direct editing.** Drag on empty space to select an area. Right-click or long-press a shape for its menu (duplicate, sewing order, colour, delete). Double-click text to type on the canvas. Side handles stretch a shape in one direction. `[` and `]` step through the shapes.
- **Colours.** Every colour choice is a row of swatches. Thread colours open a palette of common thread shades. Ready palettes (Classic, Moroccan, Pastel…) recolour your threads in one tap, and you can save your own.
- **Realistic view.** The preview shows thread sheen and fabric weave; the sparkle button switches to a flat view.
- **Version history.** Save named versions of a design and restore any of them. A version is also kept every time you export.
- **Guidance.** A short tour on first use, tips in the guide, and an "Export it" hint in Easy mode once the design is ready.
- **Phone.** The bottom sheet can be dragged taller or shorter; add shapes with the + button.
- **Accessibility.** Selections are announced to screen readers, and the preview describes the design's size, stitches and colours.

**Templates:**
- 7 cross-stitch borders
- name, round badge, monogram and two-line text
- daisy, leaf wreath, neckline spray, heart & leaves
- SVG artwork, blank canvas or blank grid

## Your machine profile

The default profile was read from the DST files the project started with:

| Setting | Value | Taken from |
|---|---|---|
| Format | DST | all files |
| Cross-stitch | 2.0 mm squares, diagonals split at the centre (two 1.4 mm stitches) | SDR, KOM EMX, L9ap |
| Placement / frame lines | 5 mm running stitches | border files |
| Tie stitches | ≈ 0.6 mm | all files |
| Start point | top centre | 5 of 7 files |
| Frame check | 510 × 420 mm (fits every uploaded design) | largest files: 501 mm wide, 418 mm tall |

Other profiles: generic commercial multi-needle, Brother/Baby Lock (PES, 130 × 180), Janome (JEF, 140 × 200), Bernina (EXP, 145 × 255).

> **Versions.** `release/v2` is the frozen version 2. `v3-dev` is version 3, `v4-dev` version 4. Version 5 (canvas editing, French, version history) is on `v5-dev`; version 6 (several hoopings, kerning and lettering styles, better hidden-stitch handling, SVG fill rules and clip paths) on `v6-dev`.

## Big designs: several hoopings (version 6)

When a design is bigger than the frame chosen in the Machine tab, **Export** offers to sew it in several hoopings:

- The cut lines go where the fewest stitches cross, so a border is split in the gap between two repeats.
- Each stitch goes to the hooping that holds its middle, so satin meets along its own stitch ends rather than along a straight seam. Runs that were cut get tie stitches.
- **Registration marks** (small crosses on the cut line) are sewn at the end of one hooping and at the start of the next, followed by a stop. Line the next hooping up on the marks already sewn, then pull the marks out at the end.
- For home hoops, the design can be turned a quarter turn to use the long side of the hoop.
- The zip holds one machine file per hooping, an operator sheet for each (with the hoop centre measured from the design's edges) and an overview picture.

## Before you sew: the machine test

Under **Machine test**, download the test file (standard 145 × 115 mm, or small for 100 × 100 hoops). Sew it on the fabric and stabiliser you will use. It has labelled swatches for:

- satin density (0.30–0.50 mm)
- pull compensation (each bar next to an exact 5 mm line)
- fill row spacing, with and without underlay
- a satin spiral for tight curves
- trims (does your machine cut between the rings?)
- 8 mm satin lettering

Enter the best values in the **Machine** tab, then **Save current settings as "My machine"**.

**Fabric presets** (woven, denim, knit, piqué, fleece, towel, leather) are starting points only: the test sew-out is how to fine-tune them.

## Features

### Shapes mode
- **Shapes**: leaf, petal, drop, circle/ellipse, heart, star, ring, spiral, free curve with handles, cross-stitch **band**, and **text**.
- **Stitch types**:
  - Satin columns with taper, pull compensation and short stitches on tight curves.
  - Split satin, a "fishbone" style with a vein.
  - Fill (tatami) at any angle, with holes.
  - Satin fill, triple and running lines.
- **Underlay**: none, centre run, zig-zag or edge run.
- **Lettering**: a single-stroke font with capitals, lowercase, digits, punctuation and French accents (é è ê ë à â ç ô ù û î ï …), in three styles: **Block**, **Serif** and **Italic**. Letter pairs such as AV, To and LT are **kerned** automatically. Text can be satin, triple or running stitch, with letter spacing, and can follow an **arc**.
- **SVG import**:
  - Filled paths become fill shapes, with holes kept.
  - Strokes become satin or triple lines.
  - Colours are matched to your threads, or added as new threads.
  - The SVG fill rule is followed: overlapping parts drawn the same way are all filled.
  - Clip paths are applied, and gradient fills take the average of their colours.
  - Text in the SVG is skipped, and scripts in the file never run.
- **Repeats**: around the centre, mirrored left/right, or in a row.
- **Smarter sewing**:
  - Fills are sewn as one continuous path. Travel runs inside the shape instead of jumping.
  - Each shape starts from its end nearest the needle.
  - Fill hidden under shapes sewn later is left out (1 mm overlap kept). You can turn this off.
  - An optional **knockdown** layer is available for towels and fleece.
- **Editing**:
  - Tap to select. Shift-tap, or tick layers, to select several.
  - Drag to move, with 0.5 mm snapping.
  - Rotate and resize with the handles.
  - Zoom with the buttons, the mouse wheel or a pinch. Drag empty space to pan.
  - With several shapes selected: align, spread evenly, centre in hoop, or set the thread for all.
  - The layer list sets the sewing order, and **Group by thread** cuts colour changes.
- **Keyboard**:
  - Ctrl/⌘+E export, Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo.
  - + / − / 0 zoom.
  - B / E / G paint, erase and fill in border mode.
  - Arrows nudge 0.5 mm (Shift: 5 mm).
  - Delete removes, Ctrl/⌘+D duplicates, Esc deselects.

### Cross-stitch border mode
- **Motif editor**: paint, erase, fill, mirror, flip, resize. Starter motifs are included.
- **Layout**: cross size, repeats, gap, mirror every second repeat, and colour change on each repeat.
- **Frames**: line, triple line, a row of crosses or dotted crosses.
- **Stitching**: each square gets a full X. Travel stays hidden inside each connected area.

### Everywhere
- **App shell**:
  - Top bar with Easy / Expert, undo / redo and export.
  - A tool rail, the canvas stage with floating zoom tools, and a stitch-out bar.
  - An inspector with Design, Layers, Threads and Machine tabs, plus a status bar.
- **On phones**: a bottom tab bar opens each panel as a sheet, and a + button adds shapes.
- **My designs**: several designs saved in the browser, with thumbnails, duplicate and delete.
- **Export dialog**: format, file name, size and frame check, operator sheet and picture.
- **Installable** as an app on phone and desktop, and works offline (when served over https, e.g. GitHub Pages).
- **Undo / redo** for every change.
- **Placement outline**: sewn first, and the machine stops after it.
- **Preview**: thread colours and a stitch-out animation, plus stitch count, colours, trims, sewing time and a hoop-size check.
- **Export** in DST, PES, EXP or JEF. Also exports an **operator sheet**: a printable PNG with the preview, colour stops, your thread codes, the nearest Brother / Janome thread names and the stitch count per colour.
- **Viewer** for DST, PES, EXP and JEF files.
- **Projects** autosave in the browser and can be saved and opened as `.openstitch.json` files.

## Machine formats: what to know

| Format | Machines | Notes |
|---|---|---|
| DST | Tajima and most commercial machines | No colours in the file. A trim is written as a run of jumps; set **Jumps per trim** to match your machine (default 3). |
| PES | Brother, Baby Lock | Version 1 PES with a PEC section, thumbnails and nearest Brother thread colours. |
| EXP | Bernina, Melco | No colours in the file. Trims and colour stops are written as commands. |
| JEF | Janome | Nearest Janome colours; hoop chosen from the design size. |

The PES, EXP and JEF writers follow the published descriptions of these formats. Each file is read back by Open Stitch's own reader in the tests, but none of them had been checked on a real machine when this was written. **Sew the machine test in your format first**, and report any problem.

## Use it

Open `index.html` in a browser, or serve the folder:

```sh
npm start                # python3 -m http.server 8000 → http://localhost:8000
```

**GitHub Pages:** the `Deploy to GitHub Pages` workflow publishes `main` automatically. Turn it on once under *Settings → Pages → Source: GitHub Actions*.

## Tests

```sh
npm test                 # engine, formats, lettering, SVG import, machine test (Node, no dependencies)
node tests/run.js a.dst  # also decode real files
npm run test:ui          # browser smoke test: guide, Easy/Expert, canvas editing, exports, French, phone, dark mode
                         # (needs: pip install playwright && playwright install chromium)
```

The `Tests` workflow runs both on every push and pull request, and uploads screenshots.

## Project layout

```
index.html            page
css/style.css         design system (light / dark) and app shell
manifest.webmanifest  install as an app
sw.js                 offline cache
icons/                app icons
js/dst.js             Tajima DST encoder / decoder
js/formats.js         PES, EXP, JEF writers and readers; thread palettes
js/generator.js       cross-stitch border generator; shared command emitter (trims, ties, colour changes)
js/geometry.js        2D helpers
js/fills.js           running, triple, satin column, split satin, tatami and satin fills, hidden travel
js/font.js            single-stroke lettering font and text layout
js/shapes.js          shape kinds, repeats, cut-under, knockdown, Shapes generator
js/svg-import.js      SVG import
js/split.js           splitting a design into several hoopings
js/tools.js           machine test file, operator sheet, fabric presets
js/templates.js       New design templates and machine profiles
js/projects.js        My designs library (browser storage)
js/wizard.js          the New design guide
js/render.js          canvas preview (flat or realistic)
js/colors.js          swatches, colour popover, palettes
js/i18n.js            interface language (t() and page translation)
js/i18n-fr.js         French text
js/ui-common.js       shared UI helpers (downloads, toasts, form bindings)
js/motif-editor.js    motif painting on the stage (border mode and bands)
js/shape-editor.js    Shapes-mode canvas editor and panels
js/app.js             state, undo/redo, settings, export, viewer
tests/run.js          Node tests
tests/ui_smoke.py     browser smoke test
```

## Known limitations

- Fill travel avoids fabric that is already sewn where it can, but the order of the fill rows is not changed to hide it completely, as commercial software can.
- Hidden stitches are left out for fills and satin under later shapes; lettering under other shapes is sewn in full.
- The lettering font is a single monoline design (Serif adds serifs, Italic slants it). There is no script font yet.
- SVG clip paths are applied exactly when they are convex (rectangles, circles); with a concave clip path, whole shapes are kept or dropped. Patterns and masks are ignored.
- Splitting into hoopings cuts along straight lines. It doesn't follow the outline of objects.

Always test-sew a new design on scrap fabric first.
