# Open Stitch

A free, in-browser **embroidery design generator**. It makes machine files in **DST** (Tajima), **PES** (Brother / Baby Lock), **EXP** (Bernina / Melco) and **JEF** (Janome). Everything runs locally in the browser: no server, no account, no install.

Two ways to design:

- **Cross-stitch border**: paint a motif on a grid and repeat it along a band.
- **Shapes**: leaves, petals, flowers, curves, spirals, **lettering** and **imported SVG artwork**, sewn in satin, split satin, fill and line stitches.

> **Versions.** `release/v2` is the frozen version 2 (border + shapes, DST only), kept for side-by-side testing. Version 3 is developed on `v3-dev`.

## Before you sew: the machine test

Under **Machine test**, download the test file (standard 145 × 115 mm, or small for 100 × 100 hoops). Sew it on the fabric and stabiliser you will use. It has labelled swatches for:

- satin density (0.30–0.50 mm)
- pull compensation (each bar next to an exact 5 mm line)
- fill row spacing, with and without underlay
- a satin spiral for tight curves
- trims (does your machine cut between the rings?)
- 8 mm satin lettering

Enter the best values under **Stitch settings**, then **Save current settings as "My machine"**.

**Fabric presets** (woven, denim, knit, piqué, fleece, towel, leather) are starting points only: the test sew-out is how to fine-tune them.

## Features

### Shapes mode
- **Shapes**: leaf, petal, drop, circle/ellipse, heart, star, ring, spiral, free curve with handles, and **text**.
- **Stitch types**:
  - Satin columns with taper, pull compensation and short stitches on tight curves.
  - Split satin, a "fishbone" style with a vein.
  - Fill (tatami) at any angle, with holes.
  - Satin fill, triple and running lines.
- **Underlay**: none, centre run, zig-zag or edge run.
- **Lettering**: a single-stroke font with capitals, lowercase, digits, punctuation and French accents (é è ê ë à â ç ô ù û î ï …). Text can be satin, triple or running stitch, with letter spacing, and can follow an **arc**.
- **SVG import**:
  - Filled paths become fill shapes, with holes kept.
  - Strokes become satin or triple lines.
  - Colours are matched to your threads, or added as new threads.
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
  - Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo.
  - Arrows nudge 0.5 mm (Shift: 5 mm).
  - Delete removes, Ctrl/⌘+D duplicates, Esc deselects.

### Cross-stitch border mode
- **Motif editor**: paint, erase, fill, mirror, flip, resize. Starter motifs are included.
- **Layout**: cross size, repeats, gap, mirror every second repeat, and colour change on each repeat.
- **Frames**: line, triple line, a row of crosses or dotted crosses.
- **Stitching**: each square gets a full X. Travel stays hidden inside each connected area.

### Everywhere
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
npm run test:ui          # browser smoke test (needs: pip install playwright && playwright install chromium)
```

The `Tests` workflow runs both on every push and pull request, and uploads screenshots.

## Project layout

```
index.html            page
css/style.css         styles
js/dst.js             Tajima DST encoder / decoder
js/formats.js         PES, EXP, JEF writers and readers; thread palettes
js/generator.js       cross-stitch border generator; shared command emitter (trims, ties, colour changes)
js/geometry.js        2D helpers
js/fills.js           running, triple, satin column, split satin, tatami and satin fills, hidden travel
js/font.js            single-stroke lettering font and text layout
js/shapes.js          shape kinds, repeats, cut-under, knockdown, Shapes generator
js/svg-import.js      SVG import
js/tools.js           machine test file, operator sheet, fabric presets
js/render.js          canvas preview
js/ui-common.js       shared UI helpers (downloads, toasts, form bindings)
js/motif-editor.js    border-mode grid editor
js/shape-editor.js    Shapes-mode canvas editor and panels
js/app.js             state, undo/redo, settings, export, viewer
tests/run.js          Node tests
tests/ui_smoke.py     browser smoke test
```

## Known limitations

- Travel stitches inside a fill can cross areas of the same fill that are already sewn. They're hidden by the matching colour, but they're not routed under unsewn areas the way commercial software does it.
- Overlap is handled only for fills sewn under later shapes. Satin under satin is not cut.
- The lettering font is a single monoline style. There is no kerning, and letters are joined by trims.
- SVG import uses even-odd filling: overlapping sub-paths with the non-zero rule can come out with holes. Gradients, patterns and clip paths are ignored.
- Design splitting for multi-hooping is not included yet.

Always test-sew a new design on scrap fabric first.
