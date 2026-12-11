# Open Stitch

A free, in-browser generator for **embroidery designs**, exporting **Tajima DST** files for embroidery machines. It has two modes:

- **Cross-stitch border**: design a motif on a grid and repeat it along a band.
- **Shapes**: compose leaves, petals, flowers, curves and scrolls sewn in satin and fill stitches.

Everything runs locally in the browser: no server, no account, no install.

## Shapes mode (version 2)

- **Shape kinds**: leaf, petal, drop, circle/ellipse, heart, star, ring, spiral and a free curve with draggable control points.
- **Stitch types**:
  - **Satin**: a column that follows the shape's spine, with tapering, pull compensation and centre underlay.
  - **Split satin**: a slanted "fishbone" satin from the midrib out, which leaves a vein. Good for leaves and petals.
  - **Fill (tatami)**: scan-line rows with a brick-staggered stitch pattern, any stitch angle, holes supported, and a perpendicular underlay.
  - **Satin fill** for areas; rows longer than 9 mm are split automatically.
  - **Running** and **triple** lines, and **outline only**.
- **Outlines** on any closed shape: running, triple or a satin border, in their own thread.
- **Repeats**: around the centre (petals of a flower), mirrored left/right (symmetric necklines) or in a row.
- **Editing**: tap a shape in the preview to select it, drag to move it, and set the size, width, bend, rotation, points, turns and stitch angle. Layers set the sewing order, and *Group by thread* reduces colour changes.
- Shapes of the same thread that follow each other share one colour block. Jumps longer than the trim setting get tie-off, trim and tie-in.

## Cross-stitch border mode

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
js/generator.js     motif grid → stitch commands; shared command emitter (trims, ties, colour changes)
js/geometry.js      2D helpers: smoothing, sampling, transforms, hit tests
js/fills.js         running, triple, satin column, split satin, tatami and satin fills
js/shapes.js        shape kinds, repeats and the Shapes-mode generator
js/shape-editor.js  Shapes-mode canvas editing, properties panel and layers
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

- Lettering
- Importing SVG outlines as shapes
- Splitting a design into hoop-sized parts
- PES / EXP export

Always test-sew a new design on scrap fabric first.
