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
   *   underlay 'center' (default), 'zigzag', 'edge' or 'none';
   *            only used for columns wider than 1.5 mm
   *   slant    stitch slant as a fraction of the width (0 = straight across)
   *   short    short stitches on the inside of tight curves (default true)
   * Returns one path.
   */
  function satinColumn(spine, width, o) {
    o = o || {};
    var density = o.density || 0.4, comp = o.comp == null ? 0.15 : o.comp;
    var S = G.sample(spine, density);
    var maxW = 0;
    S.forEach(function (s) { maxW = Math.max(maxW, width(s.t)); });
    var shift = Math.round(((o.slant || 0) * maxW) / density);
    var n = S.length;
    var ulType = underlayType(o.underlay);
    var underlay = ulType !== 'none' && maxW > 1.5;
    var path = underlay ? columnUnderlay(spine, S, width, ulType) : [];
    // with underlay we end at the far end of the column and satin back over it
    var pts = [];
    for (var k = 0; k < n; k++) {
      var i = underlay ? n - 1 - k : k;
      var side = k % 2 === 0 ? 1 : -1;
      // slanted satin: one side is read a little further along the spine
      var s = S[Math.max(0, Math.min(n - 1, i + (side > 0 ? shift : -shift)))];
      var wt = Math.max(0, width(s.t));
      pts.push({ s: s, side: side, half: wt / 2 + (wt > 0.3 ? comp : 0) });
    }
    // Short stitches: on the inside of a curve the edge points crowd together.
    // Where a point lands much closer than normal to the previous full-length
    // point on the same side, pull it in towards the centre.
    var lastFull = { 1: null, '-1': null };
    var minGap = density * 1.4; // same-side points are normally 2 x density apart
    pts.forEach(function (q) {
      var full = edgePoint(q.s, q.half * q.side);
      var prev = lastFull[q.side];
      if (o.short !== false && prev && G.dist(prev, full) < minGap && q.half > 1) {
        q.pt = edgePoint(q.s, q.half * 0.55 * q.side);
      } else {
        q.pt = full;
        lastFull[q.side] = full;
      }
      path.push(q.pt);
    });
    return [path];
  }

  function edgePoint(s, off) { return [s.p[0] + s.n[0] * off, s.p[1] + s.n[1] * off]; }

  function underlayType(u) {
    if (u === false || u === 'none') return 'none';
    if (u === true || u == null) return 'center';
    return u;
  }

  // Underlay for a satin column: always ends at the far end of the spine.
  function columnUnderlay(spine, S, width, type) {
    var n = S.length, out = [];
    function inset(s, side, f) { return edgePoint(s, Math.max(0, width(s.t) / 2 - 0.4) * f * side); }
    if (type === 'edge') {
      // up one edge and back down the other, then up the centre
      for (var a = 0; a < n; a += 5) out.push(inset(S[a], 1, 1));
      for (var b = n - 1; b >= 0; b -= 5) out.push(inset(S[b], -1, 1));
      return out.concat(run(spine, 2.5));
    }
    if (type === 'zigzag') {
      // zig-zag from the start to the far end, every ~2 mm, inset 15 %
      var step = Math.max(2, Math.round(2 / Math.max(0.1, G.dist(S[0].p, S[Math.min(1, n - 1)].p) || 0.4)));
      out.push(S[0].p.slice());
      for (var k = 0, side = 1; k < n; k += step, side = -side) out.push(inset(S[k], side, 0.85));
      out.push(S[n - 1].p.slice());
      return out;
    }
    return run(spine, 2);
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
   *   cut       rings of shapes sewn later on top: the fill is left out under
   *             them, keeping `overlap` mm (default 1) under their edge
   * Returns paths; each path is a chain of rows sewn back and forth.
   */
  function scanFill(rings, o) {
    o = o || {};
    var ang = (o.angle || 0) * Math.PI / 180;
    var spacing = o.spacing || 0.45, L = o.stitchLen || 3.5;
    var extend = o.extend || 0, inset = o.inset || 0;
    var rot = function (r) { return r.map(function (p) { return G.rotate(p, -ang); }); };
    var R = rings.map(rot);
    var covers = (o.cut || []).map(function (cr) { return cr.map(rot); });
    var overlap = o.overlap == null ? 1 : o.overlap;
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
      var spans = [];
      for (var k = 0; k + 1 < xs.length; k += 2) spans.push([xs[k] - extend + inset, xs[k + 1] + extend - inset]);
      covers.forEach(function (cv) {
        crossings(cv, y).forEach(function (c) {
          var c0 = c[0] + overlap, c1 = c[1] - overlap;
          if (c1 > c0) spans = subtract(spans, c0, c1);
        });
      });
      var segs = [];
      spans.forEach(function (sp) {
        if (sp[1] - sp[0] >= 0.3) segs.push({ r: r, y: y, x0: sp[0], x1: sp[1], used: false });
      });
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

  // Inside intervals of a set of rings along the line y (even-odd).
  function crossings(rings, y) {
    var xs = [];
    rings.forEach(function (ring) {
      for (var i = 0; i < ring.length; i++) {
        var a = ring[i], c = ring[(i + 1) % ring.length];
        if ((a[1] <= y && c[1] > y) || (c[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) * (c[0] - a[0]) / (c[1] - a[1]));
      }
    });
    xs.sort(function (p, q) { return p - q; });
    var out = [];
    for (var k = 0; k + 1 < xs.length; k += 2) out.push([xs[k], xs[k + 1]]);
    return out;
  }

  function subtract(spans, c0, c1) {
    var out = [];
    spans.forEach(function (sp) {
      if (c1 <= sp[0] || c0 >= sp[1]) { out.push(sp); return; }
      if (c0 > sp[0]) out.push([sp[0], c0]);
      if (c1 < sp[1]) out.push([c1, sp[1]]);
    });
    return out;
  }

  /*
   * Join fill chains into as few paths as possible: chains are taken
   * nearest-first (either direction), and the gap between two chains is
   * crossed by running stitches that stay inside the shape, either straight
   * across or along the edge, so no jump or trim is needed. Gaps that can't
   * be crossed inside the shape start a new path.
   */
  function joinChains(chains, rings, from, cuts, preferEdge) {
    var left = chains.filter(function (c) { return c.length > 1; });
    var out = [], cur = null, pos = from;
    // on the visible top layer, remember what is already sewn so travel can
    // run through areas that later rows will cover
    var sewn = preferEdge && left.length > 1 ? new Sewn(rings, cuts) : null;
    while (left.length) {
      var best = 0, rev = false, bd = Infinity;
      for (var i = 0; i < left.length; i++) {
        var c = left[i];
        if (!pos) { best = 0; rev = false; break; }
        var d0 = G.dist(pos, c[0]), d1 = G.dist(pos, c[c.length - 1]);
        if (d0 < bd) { bd = d0; best = i; rev = false; }
        if (d1 < bd) { bd = d1; best = i; rev = true; }
      }
      var ch = left.splice(best, 1)[0];
      if (rev) ch = ch.slice().reverse();
      var bridge = cur ? travel(cur[cur.length - 1], ch[0], rings, cuts, preferEdge, sewn) : null;
      if (cur && bridge) cur = cur.concat(bridge, ch.slice(1));
      else { if (cur) out.push(cur); cur = ch.slice(); }
      if (sewn) sewn.mark(ch, 0.35);
      pos = cur[cur.length - 1];
    }
    if (cur) out.push(cur);
    return out;
  }

  // Running stitches from a to b that stay inside the rings and out of the
  // cut-out areas (shapes sewn later on top), or null.
  // preferEdge: over an already-sewn top layer a straight travel line would
  // show, so walk along the edge instead when that is not much longer.
  function travel(a, b, rings, cuts, preferEdge, sewn) {
    cuts = cuts || [];
    var d = G.dist(a, b);
    if (d < 0.05) return [];
    var ok = function (p) { return insideArea(p, rings, cuts); };
    var straight = pathOk([a, b], ok);
    if (straight && (!preferEdge || d < 3)) return run([a, b], 2.5).slice(1, -1);
    if (sewn) {
      // choose between the straight line, the edges and a route through
      // unsewn fabric: the least travel left showing on top wins
      var cands = [];
      if (straight) cands.push([a, b]);
      edgeRoutes(a, b, rings, cuts, ok).forEach(function (c) { cands.push([a].concat(c, [b])); });
      var gr = sewn.route(a, b);
      if (gr && pathOk(gr, ok)) cands.push(gr);
      var pick = null, ps = Infinity;
      cands.forEach(function (c) {
        var L = G.length(c);
        if (L > 6 * d + 20) return;
        var sc = L + 8 * sewn.exposed(c);
        if (sc < ps) { ps = sc; pick = c; }
      });
      if (!pick) return null;
      return run(pick, 2.5).slice(1, -1);
    }
    // walk along the nearest edge (of the shape or of a cut-out), the shorter way round
    var best = null;
    var edges = rings.slice();
    cuts.forEach(function (c) { edges = edges.concat(c); });
    edges.forEach(function (ring) {
      var A = nearestOnRing(ring, a), B = nearestOnRing(ring, b);
      if (A.d > 1 || B.d > 1) return;
      var n = ring.length, fwd = [A.pt], bwd = [A.pt];
      if (A.i !== B.i || A.u > B.u) {
        // forward: vertices after A's segment up to and including B's segment start
        for (var i = (A.i + 1) % n, guard = 0; guard <= n; i = (i + 1) % n, guard++) { fwd.push(ring[i]); if (i === B.i) break; }
      }
      if (A.i !== B.i || A.u < B.u) {
        // backward: A's segment start, then earlier vertices down to B's segment end
        var stop = (B.i + 1) % n;
        for (var j = A.i, g2 = 0; g2 <= n; j = (j - 1 + n) % n, g2++) { bwd.push(ring[j]); if (j === stop) break; }
      }
      fwd.push(B.pt); bwd.push(B.pt);
      [fwd, bwd].forEach(function (cand) {
        if (!pathOk(cand, ok)) return;
        if (!best || G.length(cand) < G.length(best)) best = cand;
      });
    });
    if (straight && (!best || G.length(best) > 3 * d + 10)) return run([a, b], 2.5).slice(1, -1);
    if (!best || G.length(best) > 6 * d + 20) return null;
    return run([a].concat(best, [b]), 2.5).slice(1, -1);
  }

  // Paths along the nearest edge from a to b, both ways round, that stay inside.
  function edgeRoutes(a, b, rings, cuts, ok) {
    var edges = rings.slice(), out = [];
    cuts.forEach(function (c) { edges = edges.concat(c); });
    edges.forEach(function (ring) {
      var A = nearestOnRing(ring, a), B = nearestOnRing(ring, b);
      if (A.d > 1 || B.d > 1) return;
      var n = ring.length, fwd = [A.pt], bwd = [A.pt];
      if (A.i !== B.i || A.u > B.u) {
        for (var i = (A.i + 1) % n, guard = 0; guard <= n; i = (i + 1) % n, guard++) { fwd.push(ring[i]); if (i === B.i) break; }
      }
      if (A.i !== B.i || A.u < B.u) {
        var stop = (B.i + 1) % n;
        for (var j = A.i, g2 = 0; g2 <= n; j = (j - 1 + n) % n, g2++) { bwd.push(ring[j]); if (j === stop) break; }
      }
      fwd.push(B.pt); bwd.push(B.pt);
      [fwd, bwd].forEach(function (c) { if (pathOk(c, ok)) out.push(c); });
    });
    return out;
  }

  // A coarse map (1 mm cells) of where the fill is already sewn, with a
  // shortest-route search that avoids sewn cells.
  function Sewn(rings, cuts) {
    var b = G.bounds(rings), C = 1;
    this.x0 = b.minX - C; this.y0 = b.minY - C;
    this.w = Math.ceil((b.maxX - b.minX) / C) + 3; this.h = Math.ceil((b.maxY - b.minY) / C) + 3;
    this.C = C;
    this.sewn = new Uint8Array(this.w * this.h);
    this.ok = null;
    this.rings = rings; this.cuts = cuts || [];
  }
  Sewn.prototype.idx = function (p) {
    var i = Math.floor((p[0] - this.x0) / this.C), j = Math.floor((p[1] - this.y0) / this.C);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return -1;
    return j * this.w + i;
  };
  Sewn.prototype.mark = function (pts, step) {
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], c = pts[i], n = Math.max(1, Math.ceil(G.dist(a, c) / (step || 0.4)));
      for (var k = 0; k <= n; k++) {
        var q = this.idx([a[0] + (c[0] - a[0]) * k / n, a[1] + (c[1] - a[1]) * k / n]);
        if (q >= 0) this.sewn[q] = 1;
      }
    }
  };
  Sewn.prototype.exposed = function (pts) {
    var e = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], c = pts[i], n = Math.max(1, Math.ceil(G.dist(a, c) / 0.5));
      for (var k = 1; k < n; k++) {
        var q = this.idx([a[0] + (c[0] - a[0]) * k / n, a[1] + (c[1] - a[1]) * k / n]);
        if (q >= 0 && this.sewn[q]) e += 0.5;
      }
    }
    return e;
  };
  Sewn.prototype.okMap = function () {
    if (this.ok) return this.ok;
    var ok = new Uint8Array(this.w * this.h), self = this;
    for (var j = 0; j < this.h; j++) for (var i = 0; i < this.w; i++) {
      var p = [self.x0 + (i + 0.5) * self.C, self.y0 + (j + 0.5) * self.C];
      if (insideArea(p, self.rings, self.cuts)) ok[j * this.w + i] = 1;
    }
    this.ok = ok;
    return ok;
  };
  Sewn.prototype.route = function (a, b) {
    var ok = this.okMap(), W = this.w, H = this.h, N = W * H;
    var s = this.idx(a), t = this.idx(b);
    if (s < 0 || t < 0) return null;
    var dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    var heap = [[0, s, 0]]; dist[s] = 0;
    var D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    function push(item) {
      heap.push(item); var i = heap.length - 1;
      while (i > 0) { var p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; var tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp; i = p; }
    }
    function pop() {
      var top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; var i = 0;
        for (;;) {
          var l = 2 * i + 1, r = l + 1, m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          var tmp = heap[m]; heap[m] = heap[i]; heap[i] = tmp; i = m;
        }
      }
      return top;
    }
    var tx = t % W, ty = (t / W) | 0;
    while (heap.length) {
      var it = pop(), u = it[1];
      if (it[2] > dist[u] + 1e-9) continue;
      if (u === t) break;
      var ux = u % W, uy = (u / W) | 0;
      for (var k = 0; k < 8; k++) {
        var vx = ux + D[k][0], vy = uy + D[k][1];
        if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
        var v = vy * W + vx;
        if (!ok[v] && v !== t) continue;
        var nd = dist[u] + D[k][2] * (this.sewn[v] ? 9 : 1);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push([nd + 0.999 * Math.hypot(vx - tx, vy - ty), v, nd]); }
      }
    }
    if (prev[t] < 0 && s !== t) return null;
    var cells = [];
    for (var c = t; c >= 0; c = prev[c]) { cells.push(c); if (c === s) break; }
    cells.reverse();
    var self = this;
    var pts = [a].concat(cells.slice(1, -1).map(function (c) { return [self.x0 + (c % W + 0.5) * self.C, self.y0 + (((c / W) | 0) + 0.5) * self.C]; }), [b]);
    // straighten where that does not add exposure or leave the shape
    var okf = function (p) { return insideArea(p, self.rings, self.cuts); };
    var out = [pts[0]], i = 0;
    while (i < pts.length - 1) {
      var j = pts.length - 1;
      for (; j > i + 1; j--) {
        var seg = [pts[i], pts[j]];
        if (pathOk(seg, okf) && self.exposed(seg) <= self.exposed(pts.slice(i, j + 1)) + 1e-9) break;
      }
      out.push(pts[j]); i = j;
    }
    return out;
  };

  // Closest point on a closed ring: segment index i (ring[i] -> ring[i+1]), position u along it.
  function nearestOnRing(ring, p) {
    var res = { d: Infinity }, n = ring.length;
    for (var i = 0; i < n; i++) {
      var a = ring[i], b = ring[(i + 1) % n];
      var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      var u = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
      var q = [a[0] + u * dx, a[1] + u * dy], d = G.dist(p, q);
      if (d < res.d) res = { d: d, i: i, u: u, pt: q };
    }
    return res;
  }

  // Inside the shape (or on its edge) and not deep inside a cut-out.
  function insideArea(p, rings, cuts) {
    var tol = 0.3;
    var inShape = G.inside(p, rings) || rings.some(function (r) { return G.distToPolyline(p, r.concat([r[0]])) < tol; });
    if (!inShape) return false;
    return !cuts.some(function (c) {
      return G.inside(p, c) && !c.some(function (r) { return G.distToPolyline(p, r.concat([r[0]])) < tol; });
    });
  }

  function pathOk(pts, ok) {
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(G.dist(a, b) / 0.5));
      for (var k = 1; k < n; k++) {
        if (!ok([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])) return false;
      }
    }
    return true;
  }

  // Underlay then top fill, joined into as few paths as possible.
  function layered(rings, layers, from, cuts) {
    var out = [], pos = from;
    layers.forEach(function (chains, li) {
      // the last layer is the visible top: keep its travel on the edges
      var joined = joinChains(chains, rings, pos, cuts, li === layers.length - 1);
      if (!joined.length) return;
      if (out.length) {
        var last = out[out.length - 1], br = travel(last[last.length - 1], joined[0][0], rings, cuts);
        if (br) { out[out.length - 1] = last.concat(br, joined[0].slice(1)); joined = joined.slice(1); }
      }
      out = out.concat(joined);
      var lp = out[out.length - 1];
      pos = lp[lp.length - 1];
    });
    return out;
  }

  function tatami(rings, o) {
    o = o || {};
    var layers = [];
    if (o.underlay !== false && o.underlay !== 'none') {
      layers.push(scanFill(rings, { angle: (o.angle || 0) + 90, spacing: 2, stitchLen: 3, inset: 0.5, cut: o.cut, overlap: 1.5 }));
    }
    layers.push(scanFill(rings, { angle: o.angle || 0, spacing: o.spacing || 0.45, stitchLen: o.stitchLen || 3.5, extend: o.comp == null ? 0.1 : o.comp, cut: o.cut }));
    return layered(rings, layers, o.from, o.cut);
  }

  // Satin across a whole area; rows over 9 mm get split so no stitch is too long.
  function satinFill(rings, o) {
    o = o || {};
    var layers = [];
    if (o.underlay !== false && o.underlay !== 'none') layers.push(scanFill(rings, { angle: (o.angle || 0) + 90, spacing: 1.8, stitchLen: 3, inset: 0.4, cut: o.cut, overlap: 1.5 }));
    layers.push(scanFill(rings, { angle: o.angle || 0, spacing: o.density || 0.4, stitchLen: 9, extend: o.comp == null ? 0.15 : o.comp, cut: o.cut }));
    return layered(rings, layers, o.from, o.cut);
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.fills = {
    run: run, bean: bean, satinColumn: satinColumn, splitSatin: splitSatin,
    scanFill: scanFill, tatami: tatami, satinFill: satinFill, joinChains: joinChains, travel: travel, Sewn: Sewn
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
