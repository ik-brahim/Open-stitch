/*
 * Open Stitch — split a design that is too big for the hoop into several
 * hoopings.
 *
 * Cut lines are placed where the fewest stitches cross them (between the
 * repeats of a border, for example). Each stitch goes to the hooping that
 * holds its midpoint, so satin columns meet along their own stitch ends
 * rather than along a straight seam. Runs that were cut get tie stitches.
 * Registration marks (small running-stitch crosses on each cut line) are
 * sewn at the end of a hooping and at the start of the next one, followed
 * by a stop, so the next hooping can be lined up on the marks already sewn.
 */
(function (root) {
  'use strict';

  var TIE = 0.6, MARK = 4, MARK_OFF = 5, NEAR = 3;

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function toward(a, b, len) {
    var d = dist(a, b) || 1, k = Math.min(len, d / 2) / d;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  // Command list → colour blocks of stitch paths.
  function toBlocks(cmds, blocks) {
    var out = [], bi = 0, cur = null, path = null, connected = false;
    function block() {
      if (!out[bi]) out[bi] = { src: bi, thread: (blocks[bi] || {}).thread, label: (blocks[bi] || {}).label, paths: [] };
      return out[bi];
    }
    cmds.forEach(function (c) {
      if (c.t === 'stitch') {
        var p = [c.x, c.y];
        if (!connected || !path) { path = [p]; block().paths.push(path); }
        else path.push(p);
        connected = true; cur = p;
      } else if (c.t === 'color') { bi++; connected = false; path = null; }
      else if (c.t === 'jump' || c.t === 'trim') { connected = false; path = null; }
    });
    return out.filter(function (b) { return b && b.paths.length; });
  }

  function segments(bl) {
    var segs = [];
    bl.forEach(function (b) {
      b.paths.forEach(function (p) {
        for (var i = 1; i < p.length; i++) segs.push([p[i - 1], p[i]]);
      });
    });
    return segs;
  }

  function boundsOf(bl) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    bl.forEach(function (blk) {
      blk.paths.forEach(function (p) {
        (p.pts || p).forEach(function (q) {
          if (q[0] < b.minX) b.minX = q[0]; if (q[0] > b.maxX) b.maxX = q[0];
          if (q[1] < b.minY) b.minY = q[1]; if (q[1] > b.maxY) b.maxY = q[1];
        });
      });
    });
    return b;
  }

  // Cut positions along one axis (0 = x, 1 = y): n parts, each at most
  // `size` long, preferring places that few stitches cross.
  function cuts(segs, lo, hi, n, size, axis) {
    if (n <= 1) return [];
    var spans = segs.map(function (s) {
      var a = s[0][axis], b = s[1][axis];
      return a < b ? [a, b] : [b, a];
    }).filter(function (s) { return s[1] - s[0] > 1e-6; });
    var out = [], prev = lo;
    for (var i = 1; i < n; i++) {
      var ideal = lo + (hi - lo) * i / n;
      var rest = n - i;
      var from = Math.max(prev + 1, hi - rest * size), to = Math.min(prev + size, hi - 1);
      if (from > to) { from = to = Math.max(prev + 1, Math.min(ideal, hi - 1)); }
      var best = null;
      for (var c = from; c <= to + 1e-9; c += 0.25) {
        // stitches crossing the line, and stitches close to it: a cut in an
        // empty gap (between two repeats) is far easier to line up
        var k = 0, near = 0;
        for (var j = 0; j < spans.length; j++) {
          if (spans[j][0] < c && spans[j][1] > c) k++;
          if (spans[j][1] > c - NEAR && spans[j][0] < c + NEAR) near++;
        }
        var score = k * 4 + near + Math.abs(c - ideal) / (hi - lo) * 2;
        if (!best || score < best.score) best = { c: c, score: score, k: k };
      }
      out.push(best.c);
      prev = best.c;
    }
    return out;
  }

  function cellOf(p, xs, ys) {
    var col = 0, row = 0;
    while (col < xs.length && p[0] >= xs[col]) col++;
    while (row < ys.length && p[1] >= ys[row]) row++;
    return [col, row];
  }

  function markPath(c) {
    var x = c[0], y = c[1], m = MARK;
    return [[x, y], [x - m, y], [x + m, y], [x, y], [x, y - m], [x, y + m], [x, y]].reduce(function (acc, p, i, arr) {
      if (!i) return [p];
      var a = arr[i - 1], d = dist(a, p), n = Math.max(1, Math.ceil(d / 2));
      for (var k = 1; k <= n; k++) acc.push([a[0] + (p[0] - a[0]) * k / n, a[1] + (p[1] - a[1]) * k / n]);
      return acc;
    }, []);
  }

  // Write a hooping's blocks as commands, tying only where runs were cut.
  function emit(parts, trimOver) {
    var cmds = [], cur = null, prev = null, started = false, out = [], prevThread = null, prevStop = false;
    function st(p) { cmds.push({ t: 'stitch', x: p[0], y: p[1] }); }
    function tieIn(pp) { var p0 = pp.pts[0]; if (pp.tieStart) { st(p0); st(toward(p0, pp.pts[1], TIE)); st(p0); } }
    function tieOff(pp) { if (pp && pp.tieEnd) { var n = pp.pts.length, pe = pp.pts[n - 1]; st(toward(pe, pp.pts[n - 2], TIE)); st(pe); } }
    parts.forEach(function (blk) {
      var paths = blk.paths.filter(function (p) { return p.pts.length > 1; });
      if (!paths.length) return;
      if (started && (blk.thread !== prevThread || prevStop || blk.stop)) {
        tieOff(prev); cmds.push({ t: 'trim' }); cmds.push({ t: 'color' });
        cur = null; prev = null;
      }
      if (!started || blk.thread !== prevThread || prevStop || blk.stop) out.push({ thread: blk.thread, label: blk.label, src: blk.src });
      started = true; prevThread = blk.thread; prevStop = !!blk.stop;
      paths.forEach(function (pp) {
        var s = pp.pts[0];
        if (!cur) { cmds.push({ t: 'jump', x: s[0], y: s[1] }); tieIn(pp); }
        else {
          var d = dist(cur, s);
          if (d > trimOver) { tieOff(prev); cmds.push({ t: 'trim' }); cmds.push({ t: 'jump', x: s[0], y: s[1] }); tieIn(pp); }
          else if (d > 0.05) cmds.push({ t: 'jump', x: s[0], y: s[1] });
        }
        for (var i = 1; i < pp.pts.length; i++) st(pp.pts[i]);
        cur = pp.pts[pp.pts.length - 1]; prev = pp;
      });
    });
    if (prev) { tieOff(prev); cmds.push({ t: 'trim' }); }
    cmds.push({ t: 'end' });
    return { cmds: cmds, blocks: out };
  }

  function stitchCount(cmds) { var n = 0; cmds.forEach(function (c) { if (c.t === 'stitch') n++; }); return n; }

  // Divide the blocks into cols × rows hoopings with the given cut lines.
  function divide(bl, xs, ys, cols, rows, o) {
    var cells = [];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) cells.push({ col: c, row: r, blocks: [] });
    function cell(c, r) { return cells[r * cols + c]; }
    bl.forEach(function (b) {
      var per = cells.map(function () { return null; });
      b.paths.forEach(function (p) {
        var curCell = -1, run = null;
        for (var i = 1; i < p.length; i++) {
          var mid = [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2];
          var cr = cellOf(mid, xs, ys), k = cr[1] * cols + cr[0];
          if (k !== curCell) {
            if (run) run.tieEnd = true;
            if (!per[k]) per[k] = { src: b.src, thread: b.thread, label: b.label, paths: [] };
            run = { pts: [p[i - 1]], tieStart: i > 1, tieEnd: false };
            per[k].paths.push(run);
            curCell = k;
          }
          run.pts.push(p[i]);
        }
        if (run) run.tieEnd = false;
      });
      per.forEach(function (pb, k) { if (pb) cells[k].blocks.push(pb); });
    });
    // design bounds of each cell, then registration marks on shared cut lines
    cells.forEach(function (ce) { ce.bounds = boundsOf(ce.blocks); });
    cells.forEach(function (ce, k) {
      ce.startMarks = []; ce.endMarks = [];
      if (!o.marks) return;
      var b = ce.bounds;
      if (!isFinite(b.minX)) return;
      [[1, 0], [0, 1]].forEach(function (dir) {
        [-1, 1].forEach(function (sg) {
          var nc = ce.col + dir[0] * sg, nr = ce.row + dir[1] * sg;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) return;
          var other = cell(nc, nr);
          if (!isFinite(other.bounds.minX)) return;
          var marks;
          if (dir[0]) {
            var x = xs[Math.min(ce.col, nc)];
            var y0 = Math.max(b.minY, other.bounds.minY), y1 = Math.min(b.maxY, other.bounds.maxY);
            if (y1 < y0) { y0 = Math.min(b.minY, other.bounds.minY); y1 = Math.max(b.maxY, other.bounds.maxY); }
            marks = o.marksOutside ? [[x, y0 - MARK_OFF], [x, y1 + MARK_OFF]] : [[x, y0 + MARK], [x, y1 - MARK]];
          } else {
            var y = ys[Math.min(ce.row, nr)];
            var x0 = Math.max(b.minX, other.bounds.minX), x1 = Math.min(b.maxX, other.bounds.maxX);
            if (x1 < x0) { x0 = Math.min(b.minX, other.bounds.minX); x1 = Math.max(b.maxX, other.bounds.maxX); }
            marks = o.marksOutside ? [[x0 - MARK_OFF, y], [x1 + MARK_OFF, y]] : [[x0 + MARK, y], [x1 - MARK, y]];
          }
          var earlier = (nr * cols + nc) < k;
          (earlier ? ce.startMarks : ce.endMarks).push.apply(earlier ? ce.startMarks : ce.endMarks, marks);
        });
      });
    });
    return cells;
  }

  function finish(ce, o) {
    var list = [];
    var first = ce.blocks[0], last = ce.blocks[ce.blocks.length - 1];
    if (ce.startMarks.length) list.push({ thread: first.thread, label: 'Registration marks', stop: true, mark: true, paths: ce.startMarks.map(function (m) { return { pts: markPath(m) }; }) });
    list = list.concat(ce.blocks);
    if (ce.endMarks.length) list.push({ thread: last.thread, label: 'Registration marks', stop: true, mark: true, paths: ce.endMarks.map(function (m) { return { pts: markPath(m) }; }) });
    var r = emit(list, o.trimOver);
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    r.cmds.forEach(function (c) {
      if (c.t !== 'stitch' && c.t !== 'jump') return;
      if (c.x < b.minX) b.minX = c.x; if (c.x > b.maxX) b.maxX = c.x;
      if (c.y < b.minY) b.minY = c.y; if (c.y > b.maxY) b.maxY = c.y;
    });
    return { col: ce.col, row: ce.row, marks: ce.startMarks.concat(ce.endMarks), cmds: r.cmds, blocks: r.blocks, bounds: b, design: ce.bounds, stitches: stitchCount(r.cmds) };
  }

  function rotateCmds(cmds) {
    // a quarter turn clockwise (y points down): (x, y) → (−y, x)
    return cmds.map(function (c) { return c.x == null ? c : { t: c.t, x: -c.y, y: c.x }; });
  }

  function tryPlan(bl, segs, b, fw, fh, o) {
    var W = b.maxX - b.minX, H = b.maxY - b.minY;
    var room = o.marks ? 2 * (MARK_OFF + MARK) + 1 : 0;
    var slack = 1.5;
    if (!isFinite(W)) return null;
    for (var tries = 0; tries < 8; tries++) {
      var extra = Math.floor(tries / 2), along = tries % 2 === 0 ? W >= H : W < H;
      var cols = Math.max(1, Math.ceil(W / (fw - 4 * slack))) + (along ? extra : 0);
      var rows = Math.max(1, Math.ceil(H / (fh - 4 * slack))) + (along ? 0 : extra);
      if (cols * rows > o.maxParts) return null;
      var xs = cuts(segs, b.minX, b.maxX, cols, fw - 4 * slack, 0);
      var ys = cuts(segs, b.minY, b.maxY, rows, fh - 4 * slack, 1);
      // marks go outside the design when the hoop has room for them
      var outside = o.marks && (cols > 1 ? H + room <= fh : true) && (rows > 1 ? W + room <= fw : true);
      var cells = divide(bl, xs, ys, cols, rows, { marks: o.marks, marksOutside: outside });
      var parts = cells.filter(function (ce) { return ce.blocks.length; }).map(function (ce) { return finish(ce, o); });
      var ok = parts.every(function (p) { return p.bounds.maxX - p.bounds.minX <= fw + 1e-6 && p.bounds.maxY - p.bounds.minY <= fh + 1e-6; });
      if (ok) return { parts: parts, xs: xs, ys: ys, cols: cols, rows: rows };
    }
    return null;
  }

  /*
   * plan(cmds, blocks, opts)
   *   opts.w, opts.h   sewing field of the hoop (mm)
   *   opts.marks       registration marks (default true)
   *   opts.rotate      allow turning the design a quarter turn (default true)
   *   opts.trimOver    trim jumps longer than this (mm)
   * Returns { fits, parts: [{ index, cmds, blocks, bounds, design, stitches }], xs, ys, cols, rows, rotated }
   * or { fits: true, parts: [] } when the design already fits.
   */
  function plan(cmds, blocks, opts) {
    var o = Object.assign({ marks: true, rotate: true, trimOver: 3, maxParts: 24 }, opts || {});
    var bl = toBlocks(cmds, blocks || []);
    var b = boundsOf(bl);
    if (!isFinite(b.minX)) return { fits: true, parts: [] };
    var W = b.maxX - b.minX, H = b.maxY - b.minY;
    if ((W <= o.w && H <= o.h) || (o.rotate && W <= o.h && H <= o.w)) {
      return { fits: true, parts: [], rotated: !(W <= o.w && H <= o.h) };
    }
    var segs = segments(bl);
    var a = tryPlan(bl, segs, b, o.w, o.h, o);
    var r = o.rotate && o.w !== o.h ? tryPlan(bl, segs, b, o.h, o.w, o) : null;
    var pick = a, rotated = false;
    if (r && (!a || r.parts.length < a.parts.length)) { pick = r; rotated = true; }
    if (!pick) return { fits: false, parts: [], error: 'too-many' };
    pick.parts.forEach(function (p, i) {
      p.index = i;
      p.fileCmds = rotated ? rotateCmds(p.cmds) : p.cmds;
    });
    pick.fits = false;
    pick.rotated = rotated;
    pick.bounds = b;
    return pick;
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.split = { plan: plan, _toBlocks: toBlocks, _cuts: cuts, MARK: MARK };
})(typeof globalThis !== 'undefined' ? globalThis : this);
