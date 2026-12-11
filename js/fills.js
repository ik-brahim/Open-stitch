/*
 * Open Stitch — stitch types for free shapes.
 * Every function returns paths: arrays of [x, y] points in mm, each point a
 * needle penetration, each path sewn continuously.
 */
(function (root) {
  'use strict';
  var G = root.OpenStitch.geometry;

  /* ---------- lines ---------- */

  function run(pts, len) {
    return G.sample(pts, len || 2.5).map(function (s) { return s.p; });
  }

  // Triple (bean) stitch: every stitch sewn forward, back, forward.
  function bean(pts, len) {
    var r = run(pts, len), out = [r[0]];
    for (var i = 1; i < r.length; i++) out.push(r[i], r[i - 1], r[i]);
    return out;
  }

  /* ---------- satin along a spine ---------- */

  /*
   * Satin column following `spine` (polyline). width(t) gives the full width
   * in mm at t = 0..1. Options:
   *   density  distance between stitches along the spine (mm, default 0.4)
   *   comp     pull compensation added to each side (mm, default 0.15)
   *   underlay sew a centre run first (default true for columns wider than 1.5 mm)
   *   slant    stitch slant as a fraction of the width (0 = straight across)
   * Returns one path.
   */
  function satinColumn(spine, width, o) {
    o = o || {};
    var density = o.density || 0.4, comp = o.comp == null ? 0.15 : o.comp;
    var S = G.sample(spine, density);
    var maxW = 0;
    S.forEach(function (s) { maxW = Math.max(maxW, width(s.t)); });
    var shift = Math.round(((o.slant || 0) * maxW) / density);
    var path = [], n = S.length;
    // with underlay: walk the centre to the far end, then satin back over it
    var underlay = o.underlay !== false && maxW > 1.5;
    if (underlay) path = run(spine, 2);
    for (var k = 0; k < n; k++) {
      var i = underlay ? n - 1 - k : k;
      var side = k % 2 === 0 ? 1 : -1;
      // slanted satin: one side is read a little further along the spine
      var s = S[Math.max(0, Math.min(n - 1, i + (side > 0 ? shift : -shift)))];
      var wt = Math.max(0, width(s.t));
      var w = wt / 2 + (wt > 0.3 ? comp : 0);
      path.push([s.p[0] + s.n[0] * w * side, s.p[1] + s.n[1] * w * side]);
    }
    return [path];
  }

  /*
   * Split satin ("fishbone"): each half of a leaf is sewn from the midrib to
   * the edge with a forward slant, which leaves a visible vein in the middle.
   */
  function splitSatin(spine, width, o) {
    o = o || {};
    var density = o.density || 0.4, comp = o.comp == null ? 0.15 : o.comp;
    var S = G.sample(spine, density);
    var lead = Math.max(1, Math.round((o.slantMm == null ? 1.5 : o.slantMm) / density));
    var gap = 0.15; // half-gap at the vein
    var path = o.underlay === false ? [] : run(spine, 2);
    var n = S.length;
    function edge(i, side) {
      var s = S[Math.max(0, Math.min(n - 1, i))];
      var w = width(s.t) / 2;
      var off = w > 0.3 ? w + comp : w;
      return [s.p[0] + s.n[0] * off * side, s.p[1] + s.n[1] * off * side];
    }
    function vein(i, side) {
      var s = S[Math.max(0, Math.min(n - 1, i))];
      var g = Math.min(gap, width(s.t) / 4);
      return [s.p[0] + s.n[0] * g * side, s.p[1] + s.n[1] * g * side];
    }
    // the slanted edge point runs `lead` samples ahead; stop where it would pass the tip
    var last = n - 1 - lead;
    // left half, from tip back to base (we are at the tip after the underlay)
    path.push(S[n - 1].p.slice());
    for (var k = last; k >= 0; k--) path.push(k % 2 === 0 ? vein(k, 1) : edge(k + lead, 1));
    // right half, base to tip
    for (var j = 0; j <= last; j++) path.push(j % 2 === 0 ? vein(j, -1) : edge(j + lead, -1));
    path.push(S[n - 1].p.slice());
    return [path];
  }

  /* ---------- area fills ---------- */

  /*
   * Scan-line fill of one or more rings (even-odd, so holes work).
   *   angle     stitch direction in degrees
   *   spacing   distance between rows (mm)
   *   stitchLen longest stitch along a row (mm); rows longer than this get
   *             intermediate penetrations in a staggered (brick) pattern
   *   extend    added to both ends of each row (pull compensation)
   *   inset     removed from both ends of each row (for underlay)
   * Returns paths; each path is a chain of rows sewn back and forth.
   */
  function scanFill(rings, o) {
    o = o || {};
    var ang = (o.angle || 0) * Math.PI / 180;
    var spacing = o.spacing || 0.45, L = o.stitchLen || 3.5;
    var extend = o.extend || 0, inset = o.inset || 0;
    var R = rings.map(function (r) { return r.map(function (p) { return G.rotate(p, -ang); }); });
    var b = G.bounds(R);
    var rows = [];
    for (var y = b.minY + spacing / 2, r = 0; y < b.maxY; y += spacing, r++) {
      var xs = [];
      R.forEach(function (ring) {
        for (var i = 0; i < ring.length; i++) {
          var a = ring[i], c = ring[(i + 1) % ring.length];
          if ((a[1] <= y && c[1] > y) || (c[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) * (c[0] - a[0]) / (c[1] - a[1]));
        }
      });
      xs.sort(function (p, q) { return p - q; });
      var segs = [];
      for (var k = 0; k + 1 < xs.length; k += 2) {
        var x0 = xs[k] - extend + inset, x1 = xs[k + 1] + extend - inset;
        if (x1 - x0 >= 0.3) segs.push({ r: r, y: y, x0: x0, x1: x1, used: false });
      }
      rows.push(segs);
    }

    function rowPoints(seg, forward) {
      var pts = [], phase = (seg.r % 3) * L / 3;
      var a = seg.x0, c = seg.x1;
      pts.push(a);
      var m = Math.ceil((a + 0.6 - phase) / L);
      for (var x = phase + m * L; x < c - 0.6; x += L) pts.push(x);
      pts.push(c);
      if (!forward) pts.reverse();
      return pts.map(function (x) { return [x, seg.y]; });
    }

    var chains = [];
    var maxJoin = Math.max(1.2, spacing * 3);
    for (var ri = 0; ri < rows.length; ri++) {
      for (var si = 0; si < rows[ri].length; si++) {
        var cur = rows[ri][si];
        if (cur.used) continue;
        var chain = [], forward = true;
        while (cur) {
          cur.used = true;
          chain = chain.concat(rowPoints(cur, forward));
          var endX = forward ? cur.x1 : cur.x0;
          var next = null, best = Infinity;
          (rows[cur.r + 1] || []).forEach(function (s) {
            if (s.used || s.x1 < cur.x0 || s.x0 > cur.x1) return;
            var startX = forward ? s.x1 : s.x0;
            var d = Math.abs(startX - endX);
            if (d < best) { best = d; next = s; }
          });
          if (next && best > maxJoin) next = null;
          cur = next;
          forward = !forward;
        }
        chains.push(chain.map(function (p) { return G.rotate(p, ang); }));
      }
    }
    return chains;
  }

  function tatami(rings, o) {
    o = o || {};
    var paths = [];
    if (o.underlay !== false) {
      paths = paths.concat(scanFill(rings, { angle: (o.angle || 0) + 90, spacing: 2, stitchLen: 3, inset: 0.5 }));
    }
    return paths.concat(scanFill(rings, { angle: o.angle || 0, spacing: o.spacing || 0.45, stitchLen: o.stitchLen || 3.5, extend: 0.1 }));
  }

  // Satin across a whole area; rows over 9 mm get split so no stitch is too long.
  function satinFill(rings, o) {
    o = o || {};
    var paths = [];
    if (o.underlay !== false) paths = paths.concat(scanFill(rings, { angle: (o.angle || 0) + 90, spacing: 1.8, stitchLen: 3, inset: 0.4 }));
    return paths.concat(scanFill(rings, { angle: o.angle || 0, spacing: o.density || 0.4, stitchLen: 9, extend: o.comp == null ? 0.15 : o.comp }));
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.fills = {
    run: run, bean: bean, satinColumn: satinColumn, splitSatin: splitSatin,
    scanFill: scanFill, tatami: tatami, satinFill: satinFill
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
