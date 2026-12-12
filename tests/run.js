#!/usr/bin/env node
/*
 * Open Stitch tests — no dependencies. Run: node tests/run.js [extra .dst files...]
 */
'use strict';
var fs = require('fs');
var path = require('path');
['motifs', 'dst', 'generator', 'geometry', 'fills', 'font', 'shapes', 'formats', 'svg-import', 'tools', 'templates', 'split'].forEach(function (f) { require(path.join(__dirname, '..', 'js', f + '.js')); });
var OS = globalThis.OpenStitch;

var failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

test('every DST record value round-trips', function () {
  for (var dx = -121; dx <= 121; dx++) for (var dy = -121; dy <= 121; dy++) {
    var b = OS.dst._encodeRecord(dx, dy, 0);
    var m = OS.dst._decodeMove(b[0], b[1], b[2]);
    assert(m[0] === dx && m[1] === dy, 'bad record ' + dx + ',' + dy);
  }
});

test('long moves are split into legal records', function () {
  var cmds = [{ t: 'jump', x: 0, y: 0 }, { t: 'stitch', x: 1, y: 0 }, { t: 'jump', x: 100, y: -55 }, { t: 'stitch', x: 100.5, y: -55 }, { t: 'end' }];
  var d = OS.dst.decode(OS.dst.encode(cmds, { center: false }));
  var last = d.cmds.filter(function (c) { return c.t === 'stitch'; }).pop();
  assert(Math.abs(last.x - 100.5) < 0.051 && Math.abs(last.y + 55) < 0.051, 'end position ' + last.x + ',' + last.y);
});

test('header is 512 bytes with the right counts', function () {
  var r = OS.generator.generate(OS.generator.defaults());
  var bytes = OS.dst.encode(r.cmds, { label: 'Test' });
  assert((bytes.length - 512) % 3 === 0, 'record alignment');
  var d = OS.dst.decode(bytes);
  assert(+d.header.ST === (bytes.length - 512) / 3, 'ST count');
  assert(+d.header.CO === r.blocks.length - 1, 'CO count');
  assert(d.label === 'Test', 'label');
  assert(bytes[bytes.length - 1] === 0xF3, 'end record');
});

test('every preset: each painted square gets both diagonals', function () {
  [true, false].forEach(function (split) { Object.keys(OS.motifs.PRESETS).forEach(function (id) {
    var p = OS.generator.defaults();
    p.layout.split = split;
    p.motif = OS.motifs.build(id);
    p.outline.enabled = false;
    var r = OS.generator.generate(p);
    var s = p.layout.cell, g = r.grid;
    var segs = {};
    var prev = null;
    // keys in half-square units, so split diagonals (two half stitches) count too
    var h = s / 2;
    r.cmds.forEach(function (c) {
      if (c.t === 'stitch') {
        if (prev) {
          var a = Math.round(prev[0] / h) + ',' + Math.round(prev[1] / h), b = Math.round(c.x / h) + ',' + Math.round(c.y / h);
          segs[a + '|' + b] = segs[b + '|' + a] = 1;
        }
        prev = [c.x, c.y];
      } else if (c.t === 'jump') prev = [c.x, c.y];
      else if (c.t === 'trim' || c.t === 'color') prev = null;
    });
    var has = function (x0, y0, x1, y1) {
      var full = segs[x0 + ',' + y0 + '|' + x1 + ',' + y1];
      var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      return full || (segs[x0 + ',' + y0 + '|' + mx + ',' + my] && segs[mx + ',' + my + '|' + x1 + ',' + y1]);
    };
    for (var y = 0; y < g.H; y++) for (var x = 0; x < g.W; x++) {
      if (g.cells[y * g.W + x] < 0) continue;
      var X = 2 * x, Y = 2 * y;
      assert(has(X, Y + 2, X + 2, Y), id + ': missing / in cell ' + x + ',' + y);
      assert(has(X, Y, X + 2, Y + 2), id + ': missing \\ in cell ' + x + ',' + y);
    }
  }); });
});

test('split crosses use half-diagonal stitches like the uploaded files', function () {
  var p = OS.generator.defaults();
  var r = OS.generator.generate(p), prev = null, half = 0, full = 0;
  r.cmds.forEach(function (c) {
    if (c.t === 'stitch' && prev) {
      var L = Math.hypot(c.x - prev[0], c.y - prev[1]);
      if (Math.abs(L - Math.SQRT2) < 0.01) half++;
      if (Math.abs(L - 2 * Math.SQRT2) < 0.01) full++;
    }
    if (c.t === 'stitch' || c.t === 'jump') prev = [c.x, c.y];
  });
  assert(p.layout.cell === 2 && half > full * 3, half + ' half vs ' + full + ' full diagonals');
});

test('top-centre origin puts the start point at the top middle', function () {
  var cmds = [{ t: 'jump', x: 10, y: 10 }, { t: 'stitch', x: 30, y: 10 }, { t: 'stitch', x: 30, y: 40 }, { t: 'end' }];
  var d = OS.dst.decode(OS.dst.encode(cmds, { origin: 'top-center' }));
  assert(+d.header['+Y'] === 0 && +d.header['-Y'] === 300, 'header Y extents ' + d.header['+Y'] + ' / ' + d.header['-Y']);
  var e = OS.formats.read('x.exp', OS.formats.write('exp', cmds, ['#000000'], { origin: 'top-center' }));
  var ys = e.cmds.filter(function (c) { return c.t === 'stitch'; }).map(function (c) { return c.y; });
  assert(Math.min.apply(null, ys) === 0, 'EXP top at origin');
});

test('no stitch longer than a cross diagonal or a running stitch', function () {
  var p = OS.generator.defaults();
  var r = OS.generator.generate(p);
  var prev = null, maxLen = 0;
  r.cmds.forEach(function (c) {
    if (c.t === 'stitch' && prev) maxLen = Math.max(maxLen, Math.hypot(c.x - prev[0], c.y - prev[1]));
    if (c.t === 'stitch' || c.t === 'jump') prev = [c.x, c.y];
  });
  var allowed = Math.max(p.layout.cell * Math.SQRT2, p.stitch.runLength * 1.5, (p.stitch.placementRun || 0) * 1.05);
  assert(maxLen <= allowed + 1e-6, 'longest stitch ' + maxLen.toFixed(2) + ' mm');
});

test('colour cycling recolours repeats', function () {
  var p = OS.generator.defaults();
  p.layout.cycle = { enabled: true, thread: 0, seq: [0, 1, 2] };
  var g = OS.generator.buildGrid(p);
  var seen = {};
  for (var i = 0; i < g.cells.length; i++) if (g.cells[i] >= 0) seen[g.cells[i]] = 1;
  assert(seen[0] && seen[1] && seen[2], 'expected threads 0,1,2 in grid');
});


/* ---------- version 2: shapes ---------- */

function shapeProject(elements) {
  var p = OS.generator.defaults();
  p.shapes = OS.shapes.defaults();
  if (elements) p.shapes.elements = elements;
  p.outline.enabled = false;
  return p;
}
function stitchSegments(cmds) {
  var out = [], prev = null;
  cmds.forEach(function (c) {
    if (c.t === 'stitch') { if (prev) out.push([prev, [c.x, c.y]]); prev = [c.x, c.y]; }
    else if (c.t === 'jump') prev = [c.x, c.y];
    else if (c.t === 'trim' || c.t === 'color') prev = null;
  });
  return out;
}

test('every shape kind and stitch type produces stitches', function () {
  Object.keys(OS.shapes.KINDS).forEach(function (k) {
    OS.shapes.KINDS[k].stitches.forEach(function (st) {
      var r = OS.shapes.generate(shapeProject([OS.shapes.makeElement(k, { stitch: st })]));
      var s = OS.dst.stats(r.cmds);
      assert(s.stitches > 10, k + '/' + st + ' made only ' + s.stitches + ' stitches');
    });
  });
});

test('default shapes: no stitch longer than 12 mm', function () {
  Object.keys(OS.shapes.KINDS).forEach(function (k) {
    OS.shapes.KINDS[k].stitches.forEach(function (st) {
      var r = OS.shapes.generate(shapeProject([OS.shapes.makeElement(k, { stitch: st, outline: 'satin' })]));
      stitchSegments(r.cmds).forEach(function (sg) {
        var L = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]);
        assert(L <= 12, k + '/' + st + ': stitch of ' + L.toFixed(1) + ' mm');
      });
    });
  });
});

test('fill stitches stay inside the shape', function () {
  var el = OS.shapes.makeElement('heart', { stitch: 'tatami', x: 5, y: -3, rot: 20, size: 30, width: 28 });
  var g = OS.shapes.worldGeom(el);
  var paths = OS.fills.tatami(g.rings, { angle: 30, underlay: false });
  var outside = 0, total = 0;
  paths.forEach(function (pp) { pp.forEach(function (p) {
    total++;
    if (!OS.geometry.inside(p, g.rings) && OS.geometry.distToPolyline(p, g.rings[0].concat([g.rings[0][0]])) > 0.2) outside++;
  }); });
  assert(total > 100 && outside === 0, outside + ' of ' + total + ' points outside');
});

test('ring fill leaves the hole empty', function () {
  var el = OS.shapes.makeElement('ring', { stitch: 'tatami', size: 30, width: 6 });
  var paths = OS.fills.tatami(OS.shapes.worldGeom(el).rings, { underlay: false });
  paths.forEach(function (pp) { pp.forEach(function (p) {
    assert(Math.hypot(p[0], p[1]) > 15 - 6 - 0.3, 'point in hole at ' + p);
  }); });
});

test('radial repeat makes the right number of copies', function () {
  var el = OS.shapes.makeElement('petal', { x: 6, repeat: { type: 'radial', count: 7 } });
  var r = OS.shapes.generate(shapeProject([el]));
  assert(r.hits.length === 7, 'hits ' + r.hits.length);
  assert(OS.shapes.hitTest(r.hits, [15, 0]) === 0, 'petal not hit');
  assert(OS.shapes.hitTest(r.hits, [60, 60]) === -1, 'empty space hit');
});

test('same-thread shapes share one colour block', function () {
  var a = OS.shapes.makeElement('circle', { thread: 1, x: -20 }), b = OS.shapes.makeElement('star', { thread: 1, x: 20 });
  var r = OS.shapes.generate(shapeProject([a, b]));
  assert(r.blocks.length === 1, 'blocks ' + r.blocks.length);
  assert(r.cmds.filter(function (c) { return c.t === 'color'; }).length === 0, 'unexpected colour change');
});

test('example flower exports and reads back', function () {
  var r = OS.shapes.generate(shapeProject());
  var d = OS.dst.decode(OS.dst.encode(r.cmds, { label: 'flower' }));
  var s = OS.dst.stats(d.cmds);
  assert(s.stitches > 1000 && s.colors === r.blocks.length, s.stitches + ' stitches, ' + s.colors + ' colours');
});

/* ---------- version 3: formats and engine ---------- */

function realStitches(cmds) {
  var out = [], px = null, py = null;
  cmds.forEach(function (c) {
    if (c.t === 'stitch' && !(c.x === px && c.y === py)) out.push(c);
    if (c.t === 'stitch' || c.t === 'jump') { px = c.x; py = c.y; }
  });
  return out;
}

test('PES, EXP and JEF read back the same needle positions as DST', function () {
  [false, true].forEach(function (shapes) {
    var p = shapeProject();
    var r = shapes ? OS.shapes.generate(p) : OS.generator.generate(p);
    var colors = r.blocks.map(function (b) { return p.threads[b.thread].hex; });
    var ref = realStitches(OS.dst.decode(OS.dst.encode(r.cmds)).cmds);
    ['pes', 'exp', 'jef'].forEach(function (fmt) {
      var back = OS.formats.read('x.' + fmt, OS.formats.write(fmt, r.cmds, colors, { label: 't' }));
      var got = realStitches(back.cmds);
      assert(got.length === ref.length, fmt + ': ' + got.length + ' vs ' + ref.length + ' stitches');
      for (var i = 0; i < got.length; i++) {
        assert(Math.abs(got[i].x - ref[i].x) <= 0.11 && Math.abs(got[i].y - ref[i].y) <= 0.11, fmt + ': stitch ' + i + ' moved');
      }
      assert(OS.dst.stats(back.cmds).colors === r.blocks.length, fmt + ': colour count');
    });
  });
});

test('trim jump count is configurable', function () {
  var cmds = [{ t: 'jump', x: 0, y: 0 }, { t: 'stitch', x: 1, y: 0 }, { t: 'trim' }, { t: 'stitch', x: 2, y: 0 }, { t: 'end' }];
  [1, 2, 3, 5].forEach(function (n) {
    var d = OS.dst.decode(OS.dst.encode(cmds, { center: false, trimJumps: n }));
    var jumps = d.cmds.filter(function (c) { return c.t === 'jump'; }).length;
    assert(jumps === n + 1, n + ' trim jumps gave ' + (jumps - 1));
    var last = d.cmds.filter(function (c) { return c.t === 'stitch'; }).pop();
    assert(Math.abs(last.x - 2) < 0.01, 'trim moved the needle');
  });
});

test('fills sew as one continuous path (hidden travel)', function () {
  ['star', 'heart', 'circle', 'ring'].forEach(function (k) {
    var g = OS.shapes.worldGeom(OS.shapes.makeElement(k, { size: 50, width: k === 'ring' ? 8 : 30, stitch: 'tatami' }));
    var paths = OS.fills.tatami(g.rings, { angle: 30 });
    assert(paths.length === 1, k + ' needs ' + paths.length + ' paths');
  });
});

test('fill is left out under shapes sewn on top', function () {
  var base = OS.shapes.makeElement('circle', { size: 60, width: 60, thread: 0 });
  var top = OS.shapes.makeElement('circle', { size: 20, width: 20, thread: 1 });
  var p = shapeProject([base, top]);
  var r = OS.shapes.generate(p);
  var first = [], block = 0;
  r.cmds.forEach(function (c) { if (c.t === 'color') block++; else if (c.t === 'stitch' && block === 0) first.push(c); });
  var inner = first.filter(function (c) { return Math.hypot(c.x, c.y) < 10 - 1.6; });
  assert(inner.length === 0, inner.length + ' base stitches under the top shape');
  p.shapes.cutUnder = false;
  var r2 = OS.shapes.generate(p);
  assert(OS.dst.stats(r2.cmds).stitches > OS.dst.stats(r.cmds).stitches, 'cut-under saved no stitches');
});

test('satin columns use short stitches on tight curves', function () {
  var spine = [];
  for (var i = 0; i <= 40; i++) { var a = Math.PI * i / 40; spine.push([6 * Math.cos(a), 6 * Math.sin(a)]); }
  var long = OS.fills.satinColumn(spine, function () { return 5; }, { underlay: 'none', short: false })[0];
  var short = OS.fills.satinColumn(spine, function () { return 5; }, { underlay: 'none' })[0];
  var r = function (p) { return Math.hypot(p[0], p[1]); };
  var innerLong = long.filter(function (p) { return r(p) < 4; }).length, innerShort = short.filter(function (p) { return r(p) < 4; }).length;
  assert(innerShort < innerLong, 'inner-edge points: ' + innerShort + ' vs ' + innerLong);
});

test('lettering: every glyph and accent lays out with strokes', function () {
  var chars = Object.keys(OS.font.GLYPHS).filter(function (c) { return c !== ' '; }).join('') + 'éèêëàâçôùûîïÉÈÀÇ';
  chars.split('').forEach(function (ch) {
    assert(OS.font.supported(ch), ch + ' not supported');
    var L = OS.font.layout(ch, { size: 10 });
    var n = L.letters[0].strokes.reduce(function (a, s) { return a + s.length; }, 0);
    assert(n >= 2, ch + ' has no strokes');
  });
  var line = OS.font.layout('Hello', { size: 10 });
  assert(Math.abs(line.letters[0].strokes[0][0][0] + line.width / 2) < 0.01, 'text not centred');
  var arc = OS.font.layout('ARC', { size: 10, arc: 40 });
  assert(arc.letters[0].strokes[0][0][1] > 0, 'arched text should curve down at the ends');
});

test('lettering: satin text sews and stays near its letters', function () {
  var el = OS.shapes.makeElement('text', { text: 'Abc é', size: 12, width: 1.4 });
  var r = OS.shapes.generate(shapeProject([el]));
  var s = OS.dst.stats(r.cmds);
  assert(s.stitches > 200, 'only ' + s.stitches + ' stitches');
  assert(s.height < 12 * 1.5 && s.height > 10, 'height ' + s.height);
});

test('SVG import turns fills into shapes and strokes into lines', function () {
  var items = [
    { subpaths: [[[0, 0], [100, 0], [100, 50], [0, 50], [0, 0]], [[20, 10], [40, 10], [40, 30], [20, 30], [20, 10]]], fill: '#ff0000', stroke: null, strokeWidth: 1 },
    { subpaths: [[[0, 80], [50, 60], [100, 80]]], fill: null, stroke: '#0000ff', strokeWidth: 4 }
  ];
  var out = OS.svgImport.toElements(items, { width: 80, threads: [{ name: 'Red', hex: '#ee1111' }] });
  assert(out.elements.length === 2, out.elements.length + ' elements');
  assert(out.elements[0].kind === 'poly' && out.elements[0].pts.length === 2, 'fill with hole');
  assert(out.elements[0].thread === 0, 'red should match the existing red thread');
  assert(out.elements[1].kind === 'path' && out.elements[1].stitch === 'satin', 'thick stroke should be satin');
  assert(out.threads.length === 2 && out.added === 1, 'blue thread added');
  assert(Math.abs(out.elements[0].size - 80) < 0.5, 'scaled to 80 mm wide');
  var r = OS.shapes.generate(shapeProject(out.elements));
  assert(OS.dst.stats(r.cmds).stitches > 300, 'imported design sews');
});

test('machine test file: two colour stops, fits its size', function () {
  var st = shapeProject();
  [['standard', 160, 125], ['small', 95, 95]].forEach(function (c) {
    var cal = OS.tools.calibration(st, c[0]);
    var r = OS.shapes.generate(cal.project);
    var s = OS.dst.stats(r.cmds);
    assert(r.blocks.length === 2, c[0] + ': ' + r.blocks.length + ' colour stops');
    assert(s.width <= c[1] && s.height <= c[2], c[0] + ': ' + s.width.toFixed(0) + ' x ' + s.height.toFixed(0) + ' mm');
    assert(cal.legend.length >= 5, 'legend');
  });
});

test('fabric presets hold valid settings', function () {
  Object.keys(OS.tools.FABRICS).forEach(function (k) {
    var f = OS.tools.FABRICS[k];
    assert(f.density >= 0.3 && f.density <= 0.6 && f.tatamiSpacing >= 0.35 && f.pullComp >= 0 && f.pullComp <= 0.5, k);
    assert(['none', 'center', 'zigzag', 'edge'].indexOf(f.underlayType) >= 0, k + ' underlay');
  });
});

test('knockdown adds a first layer under the design', function () {
  var p = shapeProject([OS.shapes.makeElement('circle', { size: 40, width: 40 })]);
  var a = OS.dst.stats(OS.shapes.generate(p).cmds).stitches;
  p.shapes.knockdown = true;
  var r = OS.shapes.generate(p);
  assert(OS.dst.stats(r.cmds).stitches > a + 50, 'no knockdown stitches');
});

test('stitch count per colour adds up', function () {
  var r = OS.shapes.generate(shapeProject());
  var per = OS.tools.stitchesPerBlock(r.cmds);
  assert(per.length === r.blocks.length, per.length + ' vs ' + r.blocks.length);
  assert(per.reduce(function (a, b) { return a + b; }, 0) === OS.dst.stats(r.cmds).stitches, 'sum');
});

/* ---------- version 4: templates and machine profiles ---------- */

test('every template builds a sewable design that fits the default frame', function () {
  var base = shapeProject();
  base.mode = 'border';
  OS.templates.TEMPLATES.forEach(function (t) {
    if (t.needsFile || t.type === 'blank') return;
    var s = OS.templates.build(base, t);
    var r = OS.templates.generate(s);
    var st = OS.dst.stats(r.cmds);
    assert(st.stitches > 300, t.id + ': ' + st.stitches + ' stitches');
    assert(st.width <= 510 && st.height <= 420, t.id + ': ' + st.width.toFixed(0) + ' x ' + st.height.toFixed(0));
    assert(r.blocks.length >= 1 && r.blocks.length <= 6, t.id + ': ' + r.blocks.length + ' colour stops');
  });
});

test('template fields change the result (size, text)', function () {
  var t = OS.templates.get('text-name'), base = shapeProject();
  var p = OS.templates.params(t);
  var a = OS.dst.stats(OS.templates.generate(OS.templates.build(base, t, p)).cmds);
  p.height = 50;
  var b = OS.dst.stats(OS.templates.generate(OS.templates.build(base, t, p)).cmds);
  assert(b.height > a.height * 1.6, 'height ' + a.height.toFixed(1) + ' -> ' + b.height.toFixed(1));
  var border = OS.templates.get('border-star'), bp = OS.templates.params(border);
  bp.length = 200;
  var bs = OS.templates.build(base, border, bp);
  var w = OS.dst.stats(OS.templates.generate(bs).cmds).width;
  assert(w <= 215 && w > 150, 'border length ' + w.toFixed(0));
});

test('machine profile from the uploaded DST files', function () {
  var s = OS.templates.applyProfile(shapeProject(), 'files');
  assert(s.exportFormat === 'dst' && s.hoop === '510x420' && s.stitch.origin === 'top-center', 'format / frame / origin');
  assert(s.layout.cell === 2 && s.layout.split === true && s.stitch.placementRun === 5, 'crosses and placement line');
  var b = OS.templates.applyProfile(shapeProject(), 'brother');
  assert(b.exportFormat === 'pes' && b.hoop === '130x180', 'brother profile');
});

test('plain thread names', function () {
  assert(OS.templates.threadName('#c0392b') === 'Red', OS.templates.threadName('#c0392b'));
  assert(OS.templates.threadName('#1f3a93') === 'Navy', OS.templates.threadName('#1f3a93'));
  assert(OS.templates.threadName('#2e9e5b') === 'Green', OS.templates.threadName('#2e9e5b'));
});

test('cross-stitch band shape sews next to text, and its motif drives the stitches', function () {
  var band = OS.shapes.makeElement('band', { repeats: 4, cell: 2, thread: 0 });
  var text = OS.shapes.makeElement('text', { text: 'AB', y: 20, thread: 1 });
  var r = OS.shapes.generate(shapeProject([band, text]));
  var s = OS.dst.stats(r.cmds);
  assert(s.stitches > 400, 'stitches ' + s.stitches);
  var b = OS.dst.bounds(r.cmds.filter(function (c) { return c.t === 'stitch'; }));
  assert(b.maxX - b.minX > 4 * 2 * band.motif.w * 0.9, 'band too short');
  var m2 = JSON.parse(JSON.stringify(band)); m2.motif.cells = m2.motif.cells.map(function () { return -1; });
  m2.motif.cells[0] = 0;
  var r2 = OS.shapes.generate(shapeProject([m2]));
  assert(OS.dst.stats(r2.cmds).stitches < s.stitches / 4, 'editing the band motif changes the stitches');
});

test('interface text: French dictionary and fallbacks', function () {
  globalThis.window = globalThis;
  var store = OS.i18n;
  require(path.join(__dirname, '..', 'js', 'i18n.js'));
  require(path.join(__dirname, '..', 'js', 'i18n-fr.js'));
  var I = globalThis.OpenStitch.i18n;
  assert(I.t('Export') === 'Export', 'English by default');
  // set() also translates the page; in Node there is none, so switch through a stub
  var doc = globalThis.document; globalThis.document = { body: null, documentElement: {}, createTreeWalker: function () { return { nextNode: function () { return null; } }; } };
  try { I.set('fr'); } catch (e) { /* no DOM */ }
  assert(I.get() === 'fr', 'language switch');
  assert(I.t('Export') === 'Exporter', 'French word');
  assert(I.t('Fits your {w} × {h} mm frame.', { w: 130, h: 180 }) === 'Tient dans votre cadre de 130 × 180 mm.', 'placeholders');
  assert(I.t('A phrase nobody translated') === 'A phrase nobody translated', 'fallback to English');
  assert(OS.templates.threadName('#2e9e5b') === 'Vert', 'thread names follow the language');
  try { I.set('en'); } catch (e) { /* no DOM */ }
  globalThis.document = doc;
  if (!store) delete globalThis.OpenStitch.i18n;
  assert(OS.templates.threadName('#2e9e5b') === 'Green', 'back to English');
});

test('satin columns are left out under shapes sewn on top', function () {
  var leaf = OS.shapes.makeElement('leaf', { stitch: 'satin', size: 40, width: 12, thread: 0 });
  var cover = OS.shapes.makeElement('circle', { stitch: 'tatami', size: 30, width: 30, thread: 1, x: 20 });
  var on = shapeProject([leaf, cover]), off = shapeProject([leaf, cover]);
  off.shapes.cutUnder = false;
  var a = OS.tools.stitchesPerBlock(OS.shapes.generate(on).cmds)[0], b = OS.tools.stitchesPerBlock(OS.shapes.generate(off).cmds)[0];
  assert(a < b * 0.6, 'hidden satin removed: ' + a + ' vs ' + b);
  assert(a > 10, 'the ends that show are still sewn');
});

test('fill travel avoids fabric that is already sewn', function () {
  var ring = []; for (var i = 0; i < 64; i++) { var t = i / 64 * Math.PI * 2; ring.push([30 * Math.cos(t), 30 * Math.sin(t)]); }
  var S = new OS.fills.Sewn([ring], []);
  // sew a band across the middle, leaving the top free
  for (var y = -6; y <= 20; y += 0.5) S.mark([[-29, y], [29, y]], 0.4);
  var r = S.route([-25, 0], [25, 0]);
  assert(r, 'route found');
  assert(S.exposed(r) < S.exposed([[-25, 0], [25, 0]]) * 0.5, 'route exposure ' + S.exposed(r));
});

test('lettering: kerning pulls AV and To together, styles differ', function () {
  var F = OS.font;
  assert(F._kern('A', 'V') > 1 && F._kern('T', 'o') > 1, 'AV and To are kerned');
  assert(F._kern('H', 'H') < 0.1 && F._kern('o', 'o') < 0.6, 'straight and round pairs keep their spacing');
  var on = F.layout('AVATAR', { size: 10 }).width, off = F.layout('AVATAR', { size: 10, kerning: false }).width;
  assert(on < off - 4, 'kerned ' + on.toFixed(1) + ' vs ' + off.toFixed(1));
  var serif = F.layout('HI', { size: 10, style: 'serif' }), block = F.layout('HI', { size: 10 });
  var n = function (L) { return L.letters.reduce(function (a, l) { return a + l.strokes.length; }, 0); };
  assert(n(serif) === n(block) + 6, 'serifs on the ends of H and I: ' + n(serif));
  var it = F.layout('I', { size: 10, style: 'italic' }).letters[0].strokes[0];
  var top = it.reduce(function (a, p) { return p[1] < a[1] ? p : a; }), bot = it.reduce(function (a, p) { return p[1] > a[1] ? p : a; });
  assert(top[0] - bot[0] > 1.5, 'italic leans right');
  // every style sews
  ['block', 'serif', 'italic'].forEach(function (st) {
    var r = OS.shapes.generate(shapeProject([OS.shapes.makeElement('text', { text: 'Ab', size: 12, fontStyle: st })]));
    assert(OS.dst.stats(r.cmds).stitches > 100, st);
  });
});

test('SVG import: non-zero fill rule and clip paths', function () {
  var circle = function (cx, cy, r, dir) { var o = []; for (var i = 0; i < 48; i++) { var t = dir * i / 48 * Math.PI * 2; o.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); } return o; };
  var I = OS.svgImport;
  // two overlapping circles drawn the same way: both filled, overlap too
  var g = I.nonzeroGroups([circle(0, 0, 10, 1), circle(12, 0, 10, 1)]);
  assert(g.length === 2 && g[0].length === 1 && g[1].length === 1, 'two shapes: ' + JSON.stringify(g.map(function (x) { return x.length; })));
  // a hole drawn the other way stays a hole; one drawn the same way is filled
  var h = I.nonzeroGroups([circle(0, 0, 20, 1), circle(0, 0, 8, -1)]);
  assert(h.length === 1 && h[0].length === 2, 'ring with a hole');
  var f = I.nonzeroGroups([circle(0, 0, 20, 1), circle(0, 0, 8, 1)]);
  assert(f.length === 1 && f[0].length === 1, 'same-direction inner ring is filled');
  // an island inside a hole is its own shape
  var isl = I.nonzeroGroups([circle(0, 0, 20, 1), circle(0, 0, 12, -1), circle(0, 0, 5, 1)]);
  assert(isl.length === 2, 'island');
  var els = I.toElements([{ subpaths: [circle(0, 0, 10, 1), circle(12, 0, 10, 1)], fill: '#cc0000', rule: 'nonzero' }], { width: 40, threads: [{ hex: '#cc0000', name: 'Red' }] }).elements;
  assert(els.length === 2, 'two elements from one path');
  // clipping a big square fill to a smaller square
  var sq = function (a) { return [[-a, -a], [a, -a], [a, a], [-a, a]]; };
  var c = I.applyClip({ subpaths: [sq(20)], fill: '#000' }, sq(5));
  var bb = OS.geometry.bounds(c.subpaths);
  assert(Math.abs(bb.maxX - 5) < 1e-6 && Math.abs(bb.minY + 5) < 1e-6, 'clipped to the clip square');
  assert(I.applyClip({ subpaths: [sq(2).map(function (p) { return [p[0] + 50, p[1]]; })], fill: '#000' }, sq(5)) === null, 'fully clipped away');
  var line = I.applyClip({ subpaths: [[[-20, 0], [-10, 0], [0, 0], [10, 0], [20, 0]]], stroke: '#000' }, sq(12));
  assert(line.subpaths.length === 1 && line.subpaths[0].length === 3, 'line kept inside');
});

test('splitting a long border into hoopings', function () {
  var T = OS.templates, tp = T.get(T.list('border')[0].id);
  var st = T.build(OS.generator.defaults(), tp, Object.assign(T.params(tp), { length: 480 }));
  var r = OS.generator.generate(st);
  var whole = OS.dst.stats(r.cmds);
  var plan = OS.split.plan(r.cmds, r.blocks, { w: 130, h: 180 });
  assert(!plan.fits && plan.parts.length >= 3, 'parts ' + plan.parts.length);
  assert(plan.rotated, 'uses the long side of the hoop');
  var sum = 0;
  plan.parts.forEach(function (p) {
    var s = OS.dst.stats(p.fileCmds);
    assert(s.width <= 130 + 1e-6 && s.height <= 180 + 1e-6, 'hooping ' + (p.index + 1) + ' is ' + s.width.toFixed(1) + ' × ' + s.height.toFixed(1));
    sum += p.stitches;
    // round trip through DST
    var d = OS.dst.decode(OS.dst.encode(p.fileCmds, {}));
    assert(Math.abs(OS.dst.stats(d.cmds).stitches - s.stitches) <= s.stitches * 0.02 + 5, 'DST round trip');
  });
  // every design stitch is sewn once; extra stitches are only ties and marks
  assert(sum >= whole.stitches && sum < whole.stitches * 1.06, 'stitch total ' + sum + ' vs ' + whole.stitches);
  // registration marks: a stop after the marks that start every later hooping
  plan.parts.slice(1).forEach(function (p) { assert(p.blocks[0].label === 'Registration marks', 'marks first'); });
  // cut lines fall in the gaps between repeats: few stitches nearby
  var fits = OS.split.plan(r.cmds, r.blocks, { w: 510, h: 420 });
  assert(fits.fits, 'fits the big frame');
});

// Optional: decode real DST files given on the command line.
process.argv.slice(2).forEach(function (f) {
  test('decode ' + path.basename(f), function () {
    var d = OS.dst.decode(fs.readFileSync(f));
    var s = OS.dst.stats(d.cmds);
    assert(s.stitches > 0, 'no stitches');
    console.log('       ' + s.width.toFixed(1) + ' x ' + s.height.toFixed(1) + ' mm, ' + s.stitches + ' stitches, ' + s.colors + ' colours');
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
