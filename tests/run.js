#!/usr/bin/env node
/*
 * Open Stitch tests — no dependencies. Run: node tests/run.js [extra .dst files...]
 */
'use strict';
var fs = require('fs');
var path = require('path');
['motifs', 'dst', 'generator'].forEach(function (f) { require(path.join(__dirname, '..', 'js', f + '.js')); });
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
