# Open Stitch

A free, in-browser generator for **cross-stitch embroidery borders**, exporting **Tajima DST** files for embroidery machines.

Design a motif on a grid, repeat it along a band, pick thread colours, and download a `.DST` file. Everything runs locally in the browser: no server, no account, no install.

## Features

- **Motif editor**: paint squares on a grid with mirror symmetry, flood fill, flip and resize. Works with touch.
- **Starter motifs**: 8-point star, diamond, triangles, Greek key, snowflake flower, Berber cross, hooks.
- **Band layout**: set the cross size (mm), the number of repeats and the gap. You can mirror every second repeat, and change a colour on each repeat (for example green → purple → orange).
- **Frames**: a running line, a triple (bean) line, a solid row of crosses or a dotted row, along the top and bottom.
- **Placement outline**: a running-stitch rectangle sewn first, in its own colour, so the machine stops after it.
- **Stitch engine**:
  - Each run of crosses is sewn as a zig-zag out and a zig-zag back. Every square gets a full X with no edge stitches.
  - Each connected area is sewn as one continuous path. Travel stitches follow the crosses' own diagonals, so they stay hidden and need no trims.
  - Settings for tie-in and tie-off stitches, the trim threshold and the running-stitch length.
- **Preview**: thread-coloured rendering, a stitch-out simulation and an optional view of jumps. Shows the stitch count, colours, trims, estimated sewing time and a hoop-size check.
- **DST viewer**: open any `.DST` file to preview it and see its stats.
- **Projects**: work is autosaved in the browser. You can also save and open projects as `.openstitch.json` files.

## Use it

Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

To publish it with GitHub Pages: go to *Settings → Pages*, choose *Deploy from a branch*, pick `main`, and set the folder to `/ (root)`.

## Tests

```sh
node tests/run.js                    # generator + DST encoder tests
node tests/run.js path/to/*.dst      # also decode real DST files
```

## Project layout

```
index.html          UI
css/style.css       styles
js/dst.js           Tajima DST encoder / decoder (no dependencies)
js/generator.js     motif grid → stitch commands
js/motifs.js        starter motifs
js/render.js        canvas preview
js/app.js           UI logic
tests/run.js        tests (plain Node)
```

## DST notes

- Units are 0.1 mm, and each record moves at most ±12.1 mm. Longer moves are split automatically.
- A trim is written as three jumps with zero net movement (the common Tajima convention). Each colour change is a `C3` record. The design is centred on the machine origin.
- DST stores no thread colours, only colour changes. Set the matching threads on your machine in the order shown under the preview.

## Roadmap

- Free shapes with satin and tatami fills (leaves, petals, curves)
- Splitting a design into hoop-sized parts
- PES / EXP export

Always test-sew a new design on scrap fabric first.
