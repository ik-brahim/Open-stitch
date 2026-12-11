/*
 * Open Stitch — starter motifs.
 * Grids are strings: '.' = empty, '1'..'9' = thread 1..9.
 */
(function (root) {
  'use strict';

  function fromRows(rows) {
    var h = rows.length, w = 0, cells = [];
    rows.forEach(function (r) { if (r.length > w) w = r.length; });
    rows.forEach(function (r) {
      for (var x = 0; x < w; x++) {
        var ch = r[x] || '.';
        cells.push(ch === '.' || ch === ' ' ? -1 : parseInt(ch, 10) - 1);
      }
    });
    return { w: w, h: h, cells: cells };
  }

  function fromFn(w, h, fn) {
    var cells = [];
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) cells.push(fn(x, y));
    return { w: w, h: h, cells: cells };
  }

  // 8-point star: union of a square and a diamond, with a hollow ring and centre accent.
  function star() {
    var n = 15, c = 7;
    return fromFn(n, n, function (x, y) {
      var dx = Math.abs(x - c), dy = Math.abs(y - c);
      var inSq = dx <= 5 && dy <= 5, inDia = dx + dy <= 7;
      if (!(inSq || inDia)) return -1;
      var inner = (dx <= 2 && dy <= 2) || dx + dy <= 3;
      var core = dx + dy <= 1;
      if (core) return 0;
      if (inner) return -1;
      return 0;
    });
  }

  function diamond() {
    var n = 13, c = 6;
    return fromFn(n, n, function (x, y) {
      var d = Math.abs(x - c) + Math.abs(y - c);
      if (d === 6 || d === 5) return 0;
      if (d <= 2) return 1;
      return -1;
    });
  }

  function triangles() {
    var w = 12, h = 6;
    return fromFn(w, h, function (x, y) {
      return Math.abs(x - (w - 1) / 2) <= y + 0.5 ? 0 : -1; // widens towards the bottom
    });
  }

  var PRESETS = {
    star: { name: '8-point star', make: star, gap: 2 },
    diamond: { name: 'Diamond', make: diamond, gap: 1 },
    triangles: { name: 'Triangles (zig-zag)', make: triangles, gap: 0 },
    meander: {
      name: 'Greek key',
      gap: 0,
      make: function () {
        return fromRows([
          '1111111.',
          '1.....1.',
          '1.111.1.',
          '1.1.1.1.',
          '1.1...1.',
          '1.11111.',
          '1.......',
          '11111111'
        ]);
      }
    },
    flower: {
      name: 'Snowflake flower',
      gap: 1,
      make: function () {
        return fromRows([
          '...1...',
          '.1.1.1.',
          '..121..',
          '1112111',
          '..121..',
          '.1.1.1.',
          '...1...'
        ]);
      }
    },
    cross: {
      name: 'Berber cross',
      gap: 2,
      make: function () {
        return fromRows([
          '....1....',
          '...111...',
          '....1....',
          '.1..1..1.',
          '111121111',
          '.1..1..1.',
          '....1....',
          '...111...',
          '....1....'
        ]);
      }
    },
    hooks: {
      name: 'Hooks',
      gap: 1,
      make: function () {
        return fromRows([
          '11111.',
          '1...1.',
          '1.1.1.',
          '1.111.',
          '1.....',
          '111111'
        ]);
      }
    }
  };

  function build(id) {
    var p = PRESETS[id] || PRESETS.star;
    return p.make();
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.motifs = { PRESETS: PRESETS, build: build, fromRows: fromRows };
})(typeof globalThis !== 'undefined' ? globalThis : this);
