/*
 * Open Stitch — small 2D geometry helpers (millimetres, y down).
 */
(function (root) {
  'use strict';

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  function length(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
    return L;
  }

  // Centripetal-ish Catmull-Rom through the control points.
  function smooth(ctrl, closed, segs) {
    segs = segs || 12;
    var n = ctrl.length;
    if (n < 3) return ctrl.map(function (p) { return p.slice(); });
    var out = [];
    var get = function (i) {
      if (closed) return ctrl[(i + n) % n];
      return ctrl[Math.max(0, Math.min(n - 1, i))];
    };
    var last = closed ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      for (var s = 0; s < segs; s++) {
        var t = s / segs, t2 = t * t, t3 = t2 * t;
        out.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
        ]);
      }
    }
    out.push(closed ? out[0].slice() : ctrl[n - 1].slice());
    return out;
  }

  /*
   * Walk a polyline at equal steps. Returns [{p, n, t}] where n is the unit
   * normal (left of travel direction) and t is 0..1 along the length.
   */
  function sample(pts, step) {
    var L = length(pts);
    if (L === 0) return [{ p: pts[0].slice(), n: [0, -1], t: 0 }];
    var count = Math.max(1, Math.round(L / step));
    var out = [], seg = 1, acc = 0, segLen = dist(pts[0], pts[1]);
    for (var k = 0; k <= count; k++) {
      var d = L * k / count;
      while (seg < pts.length - 1 && acc + segLen < d - 1e-9) { acc += segLen; seg++; segLen = dist(pts[seg - 1], pts[seg]); }
      var a = pts[seg - 1], b = pts[seg];
      var u = segLen ? (d - acc) / segLen : 0;
      var p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      out.push({ p: p, t: d / L, seg: seg });
    }
    // normals from neighbouring samples (smoother than per-segment)
    for (var i = 0; i < out.length; i++) {
      var pa = out[Math.max(0, i - 1)].p, pb = out[Math.min(out.length - 1, i + 1)].p;
      var dx = pb[0] - pa[0], dy = pb[1] - pa[1], m = Math.hypot(dx, dy) || 1;
      out[i].n = [dy / m, -dx / m];
    }
    return out;
  }

  function rotate(p, ang) {
    var c = Math.cos(ang), s = Math.sin(ang);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  }

  // Apply position / rotation (degrees) / mirror to local points.
  function place(pts, tf) {
    var a = (tf.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return pts.map(function (p) {
      var x = p[0], y = p[1];
      return [tf.x + x * c - y * s, tf.y + x * s + y * c];
    });
  }

  // Even-odd point in polygon for one or more rings.
  function inside(pt, rings) {
    var c = false;
    rings.forEach(function (ring) {
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var a = ring[i], b = ring[j];
        if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
      }
    });
    return c;
  }

  function distToPolyline(pt, pts) {
    var best = Infinity;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      var t = L2 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(pt[0] - a[0] - t * dx, pt[1] - a[1] - t * dy));
    }
    return best;
  }

  function bounds(rings) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    rings.forEach(function (r) {
      r.forEach(function (p) {
        if (p[0] < b.minX) b.minX = p[0]; if (p[0] > b.maxX) b.maxX = p[0];
        if (p[1] < b.minY) b.minY = p[1]; if (p[1] > b.maxY) b.maxY = p[1];
      });
    });
    return b;
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.geometry = {
    dist: dist, length: length, smooth: smooth, sample: sample, rotate: rotate,
    place: place, inside: inside, distToPolyline: distToPolyline, bounds: bounds
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
