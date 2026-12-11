#!/usr/bin/env node
/*
 * Open Stitch tests — no dependencies. Run: node tests/run.js [extra .dst files...]
 */
'use strict';
var fs = require('fs');
var path = require('path');
['motifs', 'dst', 'generator', 'geometry', 'fills', 'shapes'].forEach(function (f) { require(path.join(__dirname, '..', 'js', f + '.js')); });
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
  Object.keys(OS.motifs.PRESETS).forEach(function (id) {
    var p = OS.generator.defaults();
    p.motif = OS.motifs.build(id);
    p.outline.enabled = false;
    var r = OS.generator.generate(p);
    var s = p.layout.cell, g = r.grid;
    var segs = {};
    var prev = null;
    r.cmds.forEach(function (c) {
      if (c.t === 'stitch') {
        if (prev) {
          var a = Math.round(prev[0] / s) + ',' + Math.round(prev[1] / s), b = Math.round(c.x / s) + ',' + Math.round(c.y / s);
          segs[a + '|' + b] = segs[b + '|' + a] = 1;
        }
        prev = [c.x, c.y];
      } else if (c.t === 'jump') prev = [c.x, c.y];
      else if (c.t === 'trim' || c.t === 'color') prev = null;
    });
    for (var y = 0; y < g.H; y++) for (var x = 0; x < g.W; x++) {
      if (g.cells[y * g.W + x] < 0) continue;
      assert(segs[x + ',' + (y + 1) + '|' + (x + 1) + ',' + y], id + ': missing / in cell ' + x + ',' + y);
      assert(segs[x + ',' + y + '|' + (x + 1) + ',' + (y + 1)], id + ': missing \\ in cell ' + x + ',' + y);
    }
  });
});

test('no stitch longer than a cross diagonal or a running stitch', function () {
  var p = OS.generator.defaults();
  var r = OS.generator.generate(p);
  var prev = null, maxLen = 0;
  r.cmds.forEach(function (c) {
    if (c.t === 'stitch' && prev) maxLen = Math.max(maxLen, Math.hypot(c.x - prev[0], c.y - prev[1]));
    if (c.t === 'stitch' || c.t === 'jump') prev = [c.x, c.y];
  });
  assert(maxLen <= p.layout.cell * Math.SQRT2 + 1e-6 || maxLen <= p.stitch.runLength * 1.5, 'longest stitch ' + maxLen.toFixed(2) + ' mm');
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
