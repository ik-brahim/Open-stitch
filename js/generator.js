/*
 * Open Stitch — cross-stitch border generator.
 *
 * Turns a project (motif grid + layout settings + threads) into the internal
 * command list used by dst.js: { t, x, y } in millimetres, y down.
 *
 * How the crosses are sewn: each horizontal run of same-coloured cells is
 * sewn as a zig-zag one way ( / \ / \ ) and a zig-zag back ( \ / \ / ), so
 * every cell ends up with a full X and no stitches along cell edges, except
 * one short edge stitch where the path turns around at the end of the run.
 */
(function (root) {
  'use strict';

  var EMPTY = -1;

  function defaults() {
    return {
      name: 'My border',
      threads: [
        { name: 'Green', hex: '#2e9e5b' },
        { name: 'Purple', hex: '#8e44ad' },
        { name: 'Orange', hex: '#e67e22' },
        { name: 'Red', hex: '#c0392b' },
        { name: 'Navy', hex: '#1f3a93' },
        { name: 'Gold', hex: '#d4ac0d' }
      ],
      motif: root.OpenStitch.motifs.build('star'),
      layout: {
        cell: 2.0,          // mm per grid square (2 mm, as in the uploaded border files)
        split: true,        // needle point in the middle of each diagonal
        repeats: 9,
        gap: 2,             // empty cells between repeats
        mirrorAlternate: false,
        cycle: { enabled: true, thread: 0, seq: [0, 1, 2] }
      },
      frame: { type: 'cross', thread: 3, gap: 1 },
      outline: { enabled: true, margin: 6, thread: 4 },
      stitch: { trimOver: 3, tie: true, runLength: 2.5, placementRun: 5, trimJumps: 3, origin: 'top-center' },
      hoop: '510x420'
    };
  }

  /* ---------- grid ---------- */

  // Lay the motif out along the band and add frame rows.
  function buildGrid(p) {
    var m = p.motif, L = p.layout, F = p.frame;
    var reps = Math.max(1, L.repeats | 0), gap = Math.max(0, L.gap | 0);
    var W = reps * m.w + (reps - 1) * gap;
    var cellFrame = F.type === 'cross' || F.type === 'checker';
    var fgap = Math.max(0, F.gap | 0);
    var top = cellFrame ? 1 + fgap : 0;
    var H = m.h + 2 * top;
    var cells = new Int16Array(W * H).fill(EMPTY);

    var cyc = L.cycle && L.cycle.enabled && L.cycle.seq && L.cycle.seq.length ? L.cycle : null;

    for (var r = 0; r < reps; r++) {
      var x0 = r * (m.w + gap);
      var mirror = L.mirrorAlternate && r % 2 === 1;
      for (var y = 0; y < m.h; y++) {
        for (var x = 0; x < m.w; x++) {
          var v = m.cells[y * m.w + (mirror ? m.w - 1 - x : x)];
          if (v === EMPTY || v === undefined) continue;
          if (cyc && v === cyc.thread) v = cyc.seq[r % cyc.seq.length];
          cells[(y + top) * W + x0 + x] = v;
        }
      }
    }
    if (cellFrame) {
      for (var fx = 0; fx < W; fx++) {
        if (F.type === 'checker' && fx % 2 === 1) continue;
        cells[fx] = F.thread;
        cells[(H - 1) * W + fx] = F.thread;
      }
    }
    return { W: W, H: H, cells: cells };
  }

  /* ---------- sewing items ---------- */

  // A cross-stitch run: cells a..b (inclusive) of row `row`.
  // split: put a needle point in the middle of each diagonal (two short
  // stitches per diagonal, as commercial cross-stitch files do).
  function crossRunItem(a, b, row, s, split) {
    function path(fromRight) {
      var xs = [];
      if (fromRight) for (var k = b + 1; k >= a; k--) xs.push(k);
      else for (var k2 = a; k2 <= b + 1; k2++) xs.push(k2);
      var top = row * s, bot = (row + 1) * s;
      var pts = [], i;
      for (i = 0; i < xs.length; i++) pts.push([xs[i] * s, i % 2 === 0 ? bot : top]);
      for (i = xs.length - 1; i >= 0; i--) pts.push([xs[i] * s, i % 2 === 0 ? top : bot]);
      if (!split) return pts;
      var out = [pts[0]];
      for (var j = 1; j < pts.length; j++) {
        var p = pts[j - 1], q = pts[j];
        if (p[0] !== q[0] && p[1] !== q[1]) out.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        out.push(q);
      }
      return out;
    }
    return twoWay(path(false), path(true));
  }

  /* ---------- connected areas ---------- */

  // Groups of same-thread cells that touch (sides or corners).
  function components(g) {
    var seen = new Uint8Array(g.W * g.H), out = [];
    for (var i = 0; i < g.cells.length; i++) {
      if (g.cells[i] === EMPTY || seen[i]) continue;
      var t = g.cells[i], stack = [i], cells = [];
      seen[i] = 1;
      while (stack.length) {
        var c = stack.pop(), cx = c % g.W, cy = (c - cx) / g.W;
        cells.push(c);
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H) continue;
          var n = ny * g.W + nx;
          if (!seen[n] && g.cells[n] === t) { seen[n] = 1; stack.push(n); }
        }
      }
      out.push({ thread: t, cells: cells });
    }
    return out;
  }

  /*
   * One connected area becomes one continuous path: its runs are sewn in
   * nearest-first order and joined by travel stitches that follow the cells'
   * own diagonals, so the travel hides inside the crosses and needs no trim.
   */
  function componentItem(comp, g, s, split) {
    var W = g.W, inComp = {};
    comp.cells.forEach(function (c) { inComp[c] = 1; });

    // horizontal runs inside this component
    var runs = [];
    var sorted = comp.cells.slice().sort(function (a, b) { return a - b; });
    for (var k = 0; k < sorted.length; k++) {
      var c = sorted[k], x = c % W, y = (c - x) / W;
      if (k > 0 && sorted[k - 1] === c - 1 && (c - 1) % W === x - 1 && x > 0) { runs[runs.length - 1].b = x; continue; }
      runs.push({ a: x, b: x, row: y });
    }
    var items = runs.map(function (r) { return crossRunItem(r.a, r.b, r.row, s, split); });

    // corner graph: node id = cy * (W + 1) + cx. Diagonals cost 1, cell edges 3.
    var CW = W + 1;
    var adj = {};
    function link(a, b, w) { (adj[a] = adj[a] || []).push([b, w]); (adj[b] = adj[b] || []).push([a, w]); }
    comp.cells.forEach(function (c) {
      var x = c % W, y = (c - x) / W;
      var tl = y * CW + x, tr = tl + 1, bl = tl + CW, br = bl + 1;
      link(tl, br, 1); link(tr, bl, 1);
      link(tl, tr, 3); link(bl, br, 3); link(tl, bl, 3); link(tr, br, 3);
    });
    function node(pt) { return Math.round(pt[1] / s) * CW + Math.round(pt[0] / s); }
    function travel(from, to) {
      var src = node(from), dst = node(to);
      if (src === dst) return [];
      var dist = {}, prev = {}, buckets = [[src]];
      dist[src] = 0;
      for (var d = 0; d < buckets.length; d++) {
        var bucket = buckets[d];
        if (!bucket) continue;
        for (var q = 0; q < bucket.length; q++) {
          var u = bucket[q];
          if (dist[u] !== d) continue;
          if (u === dst) { d = buckets.length; break; }
          (adj[u] || []).forEach(function (e) {
            var nd = d + e[1];
            if (dist[e[0]] === undefined || nd < dist[e[0]]) {
              dist[e[0]] = nd; prev[e[0]] = u;
              (buckets[nd] = buckets[nd] || []).push(e[0]);
            }
          });
        }
      }
      if (dist[dst] === undefined) return null;
      var path = [], n = dst;
      while (n !== src) { path.push([(n % CW) * s, Math.floor(n / CW) * s]); n = prev[n]; }
      return path.reverse();
    }

    function build(startPt) {
      var ordered = orderItems(items, startPt);
      var pts = ordered[0].slice();
      for (var i = 1; i < ordered.length; i++) {
        var tr = travel(pts[pts.length - 1], ordered[i][0]);
        if (tr === null) tr = [ordered[i][0]]; // should not happen inside one component
        pts = pts.concat(tr, ordered[i].slice(1));
      }
      return pts;
    }

    // Any run end can be the entry point; the full path is only built for
    // the entry that ends up being used.
    var options = [];
    items.forEach(function (it) { options.push(it.options[0], it.options[1]); });
    return { options: options, lazy: build };
  }

  // Straight running line, optionally triple (bean) stitch.
  function lineItem(x0, y0, x1, y1, len, triple) {
    var pts = runPoints([[x0, y0], [x1, y1]], len);
    if (triple) pts = bean(pts);
    return twoWay(pts, pts.slice().reverse());
  }

  function twoWay(fwd, rev) {
    return { options: [fwd, rev] };
  }

  function runPoints(poly, len) {
    var out = [poly[0].slice()];
    for (var i = 1; i < poly.length; i++) {
      var a = poly[i - 1], b = poly[i];
      var d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      var n = Math.max(1, Math.round(d / len));
      for (var k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  }

  function bean(pts) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) out.push(pts[i], pts[i - 1], pts[i]);
    return out;
  }

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  // Greedy nearest-neighbour ordering, choosing the best direction for each item.
  function orderItems(items, from) {
    var left = items.slice(), out = [], pos = from;
    while (left.length) {
      var best = -1, bestOpt = 0, bestD = Infinity;
      for (var i = 0; i < left.length; i++) {
        for (var o = 0; o < left[i].options.length; o++) {
          var d = dist(pos, left[i].options[o][0]);
          if (d < bestD) { bestD = d; best = i; bestOpt = o; if (d === 0) break; }
        }
        if (bestD === 0) break;
      }
      var opt = left[best].options[bestOpt];
      var path = left[best].lazy ? left[best].lazy(opt[0]) : opt;
      out.push(path);
      pos = path[path.length - 1];
      left.splice(best, 1);
    }
    return out;
  }

  /* ---------- main ---------- */

  /**
   * Returns { cmds, blocks: [{thread, label}], grid, size: {w, h} }.
   */
  function generate(p) {
    var s = +p.layout.cell || 2.5;
    var g = buildGrid(p);
    var F = p.frame, O = p.outline, S = p.stitch;
    var runLen = Math.max(1, +S.runLength || 2.5);
    var trimOver = Math.max(0, +S.trimOver);
    var tie = S.tie !== false;

    // collect items per thread
    var byThread = {};
    function add(t, item) { (byThread[t] = byThread[t] || []).push(item); }

    var split = p.layout.split !== false;
    components(g).forEach(function (comp) { add(comp.thread, componentItem(comp, g, s, split)); });

    var minX = 0, maxX = g.W * s, minY = 0, maxY = g.H * s;
    if (F.type === 'line' || F.type === 'triple') {
      var off = (Math.max(0, F.gap | 0) + 0.5) * s;
      var ty = -off, by = g.H * s + off;
      add(F.thread, lineItem(0, ty, g.W * s, ty, runLen, F.type === 'triple'));
      add(F.thread, lineItem(0, by, g.W * s, by, runLen, F.type === 'triple'));
      minY = ty; maxY = by;
    }

    var blocks = [];
    if (O.enabled) {
      var mg = Math.max(0, +O.margin || 0);
      var rect = [[minX - mg, minY - mg], [maxX + mg, minY - mg], [maxX + mg, maxY + mg], [minX - mg, maxY + mg], [minX - mg, minY - mg]];
      blocks.push({ thread: O.thread, label: 'Placement outline', stop: true, paths: [runPoints(rect, +S.placementRun || runLen)] });
    }

    var threadOrder = Object.keys(byThread).map(Number).sort(function (a, b) { return a - b; });
    var pos = [minX, minY];
    threadOrder.forEach(function (t) {
      var paths = orderItems(byThread[t], pos);
      var last = paths[paths.length - 1];
      pos = last[last.length - 1];
      blocks.push({ thread: t, label: (p.threads[t] && p.threads[t].name) || ('Thread ' + (t + 1)), paths: paths });
    });

    if (p.blocksOnly) return { blocks: blocks, grid: g, bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY } };

    var cmds = emit(blocks, S);

    return {
      cmds: cmds,
      blocks: blocks.map(function (b) { return { thread: b.thread, label: b.label }; }),
      grid: g
    };
  }

  /*
   * Stitch paths of a border without commands, for a cross-stitch band placed
   * inside a Shapes design: { blocks: [{thread, paths}], bounds } in mm with
   * the grid's top-left corner at 0,0. No placement outline.
   */
  function bandBlocks(threads, motif, layout, frame, stitch) {
    return generate({
      threads: threads, motif: motif, layout: layout, frame: frame || { type: 'none', thread: 0, gap: 1 },
      outline: { enabled: false }, stitch: stitch || {}, blocksOnly: true
    });
  }

  /*
   * Turn blocks [{thread, paths}] into commands. A colour change is inserted
   * where the thread changes, and after a block marked `stop` (placement lines). Between paths: a jump, plus tie-off, trim
   * and tie-in when the gap is longer than stitch.trimOver.
   */
  function emit(blocks, S) {
    S = S || {};
    var trimOver = Math.max(0, S.trimOver == null ? 3 : +S.trimOver);
    var tie = S.tie !== false;
    var cmds = [];
    var TIE = 0.6;
    function st(pt) { cmds.push({ t: 'stitch', x: pt[0], y: pt[1] }); }
    function tieIn(path) {
      if (!tie || path.length < 2) return;
      var p0 = path[0], u = toward(p0, path[1], TIE);
      st(p0); st(u); st(p0);
    }
    function tieOff(path) {
      if (!tie || path.length < 2) return;
      var pe = path[path.length - 1], u = toward(pe, path[path.length - 2], TIE);
      st(u); st(pe);
    }
    var cur = null, prevPath = null, prevThread = null, prevStop = false, started = false;
    blocks.forEach(function (blk) {
      var paths = blk.paths.filter(function (pp) { return pp && pp.length > 1; });
      if (!paths.length) return;
      if (started && (blk.thread !== prevThread || prevStop)) {
        if (prevPath) { tieOff(prevPath); cmds.push({ t: 'trim' }); }
        cmds.push({ t: 'color' });
        cur = null; prevPath = null;
      }
      started = true;
      prevThread = blk.thread;
      prevStop = !!blk.stop;
      paths.forEach(function (path) {
        var start = path[0];
        if (!cur) {
          cmds.push({ t: 'jump', x: start[0], y: start[1] });
          tieIn(path);
        } else {
          var d = dist(cur, start);
          if (d > trimOver) {
            tieOff(prevPath);
            cmds.push({ t: 'trim' });
            cmds.push({ t: 'jump', x: start[0], y: start[1] });
            tieIn(path);
          } else if (d > 0.05) {
            cmds.push({ t: 'jump', x: start[0], y: start[1] });
          }
        }
        for (var i = 1; i < path.length; i++) st(path[i]);
        cur = path[path.length - 1];
        prevPath = path;
      });
    });
    if (prevPath) { tieOff(prevPath); cmds.push({ t: 'trim' }); }
    cmds.push({ t: 'end' });
    return cmds;
  }

  function toward(a, b, len) {
    var d = dist(a, b) || 1;
    var k = Math.min(len, d / 2) / d;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.generator = { defaults: defaults, generate: generate, bandBlocks: bandBlocks, emit: emit, runPoints: runPoints, buildGrid: buildGrid, EMPTY: EMPTY };
})(typeof globalThis !== 'undefined' ? globalThis : this);
