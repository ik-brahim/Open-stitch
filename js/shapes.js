/*
 * Open Stitch — free shapes (version 2).
 *
 * A shapes design is a list of elements sewn in order. Each element is a
 * shape kind (leaf, petal, circle, curve, ...) placed at x / y with a
 * rotation, sewn with one stitch type, optionally outlined, and optionally
 * repeated (around a centre, mirrored, or in a row).
 */
(function (root) {
  'use strict';
  var G = root.OpenStitch.geometry, F = root.OpenStitch.fills;
  var PI = Math.PI;

  /* ---------- shape kinds ---------- */

  // spine shapes: base at the origin, growing along +x
  function spineShape(profile) {
    return function (el) {
      var L = el.size, bend = (el.bend || 0) * L * 0.25, pts = [];
      for (var i = 0; i <= 24; i++) {
        var t = i / 24;
        pts.push([t * L, -bend * 4 * t * (1 - t)]);
      }
      var W = el.width;
      var width = function (t) { return W * profile(Math.max(0, Math.min(1, t))); };
      return { spine: pts, width: width, rings: [edgeRing(pts, width)] };
    };
  }

  function edgeRing(spine, width) {
    var S = G.sample(spine, 0.5), left = [], right = [];
    S.forEach(function (s) {
      var w = width(s.t) / 2;
      left.push([s.p[0] + s.n[0] * w, s.p[1] + s.n[1] * w]);
      right.push([s.p[0] - s.n[0] * w, s.p[1] - s.n[1] * w]);
    });
    return left.concat(right.reverse());
  }

  function ellipse(rx, ry, n) {
    var pts = [];
    n = n || 72;
    for (var i = 0; i < n; i++) { var a = 2 * PI * i / n; pts.push([rx * Math.cos(a), ry * Math.sin(a)]); }
    return pts;
  }

  var KINDS = {
    leaf: {
      label: 'Leaf', group: 'spine',
      stitches: ['split', 'satin', 'tatami', 'run'],
      defaults: { size: 24, width: 10, stitch: 'split', bend: 0.25 },
      geom: spineShape(function (t) { return Math.pow(Math.sin(PI * t), 0.85); })
    },
    petal: {
      label: 'Petal', group: 'spine',
      stitches: ['satin', 'split', 'tatami', 'run'],
      defaults: { size: 18, width: 8, stitch: 'satin', bend: 0 },
      geom: spineShape(function (t) { return Math.pow(Math.sin(PI * Math.pow(t, 0.72)), 0.55); })
    },
    drop: {
      label: 'Drop', group: 'spine',
      stitches: ['tatami', 'satin', 'split', 'run'],
      defaults: { size: 16, width: 10, stitch: 'tatami', bend: 0 },
      geom: spineShape(function (t) { return Math.pow(Math.sin(PI * Math.pow(t, 0.55)), 0.45); })
    },
    circle: {
      label: 'Circle', group: 'area',
      stitches: ['tatami', 'satin', 'run'],
      defaults: { size: 14, width: 14, stitch: 'tatami' },
      geom: function (el) { return { rings: [ellipse(el.size / 2, el.width / 2)] }; }
    },
    heart: {
      label: 'Heart', group: 'area',
      stitches: ['tatami', 'satin', 'run'],
      defaults: { size: 20, width: 20, stitch: 'tatami' },
      geom: function (el) {
        var pts = [], sx = el.size / 34, sy = el.width / 31;
        for (var i = 0; i < 96; i++) {
          var a = 2 * PI * i / 96;
          var x = 16 * Math.pow(Math.sin(a), 3);
          var y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
          pts.push([x * sx, (y + 2.5) * sy]);
        }
        return { rings: [pts] };
      }
    },
    star: {
      label: 'Star', group: 'area',
      stitches: ['tatami', 'satin', 'run'],
      defaults: { size: 22, width: 9, stitch: 'tatami', points: 5 },
      geom: function (el) {
        var n = Math.max(3, el.points | 0), R = el.size / 2, r = Math.min(R * 0.95, el.width / 2), pts = [];
        for (var i = 0; i < 2 * n; i++) {
          var a = -PI / 2 + PI * i / n, rr = i % 2 ? r : R;
          pts.push([rr * Math.cos(a), rr * Math.sin(a)]);
        }
        return { rings: [pts] };
      }
    },
    ring: {
      label: 'Ring', group: 'area',
      stitches: ['satin', 'tatami', 'run'],
      defaults: { size: 20, width: 3, stitch: 'satin' },
      geom: function (el) {
        var R = el.size / 2, r = Math.max(0.5, R - el.width);
        return { rings: [ellipse(R, R, 96), ellipse(r, r, 96).reverse()], centre: ellipse((R + r) / 2, (R + r) / 2, 96) };
      }
    },
    spiral: {
      label: 'Spiral', group: 'line',
      stitches: ['satin', 'bean', 'run'],
      defaults: { size: 20, width: 2.5, stitch: 'satin', turns: 1.75, taper: true },
      geom: function (el) {
        var turns = Math.max(0.25, +el.turns || 1.5), R = el.size / 2, pts = [];
        var n = Math.round(48 * turns);
        for (var i = 0; i <= n; i++) {
          var t = i / n, a = t * turns * 2 * PI, r = R * (0.12 + 0.88 * t);
          pts.push([r * Math.cos(a), r * Math.sin(a)]);
        }
        return lineGeom(pts, el, true);
      }
    },
    curve: {
      label: 'Curve', group: 'line',
      stitches: ['satin', 'bean', 'run'],
      defaults: { size: 0, width: 2.5, stitch: 'satin', taper: false, ctrl: [[-20, 6], [-8, -6], [8, 6], [20, -6]] },
      geom: function (el) { return lineGeom(G.smooth(el.ctrl || [[0, 0], [10, 0]], false, 12), el, false); }
    }
  };

  function lineGeom(pts, el, reverseTaper) {
    var W = el.width;
    var width = el.taper
      ? function (t) { var u = reverseTaper ? t : Math.min(t, 1 - t) * 2; return W * (0.25 + 0.75 * Math.min(1, u * 1.6)); }
      : function () { return W; };
    return { spine: pts, width: width, line: true };
  }

  /* ---------- elements ---------- */

  var nextId = 1;
  function makeElement(kind, extra) {
    var K = KINDS[kind] || KINDS.leaf;
    var el = {
      id: 'e' + Date.now().toString(36) + (nextId++),
      kind: kind, x: 0, y: 0, rot: 0, thread: 0,
      angle: 45, outline: 'none', outlineThread: 0, outlineWidth: 1.6,
      repeat: { type: 'none', count: 6, dx: 20, dy: 0 }
    };
    Object.keys(K.defaults).forEach(function (k) { el[k] = JSON.parse(JSON.stringify(K.defaults[k])); });
    if (extra) Object.keys(extra).forEach(function (k) { el[k] = extra[k]; });
    return el;
  }

  // Transforms for each copy of a repeated element.
  function instances(el) {
    var R = el.repeat || { type: 'none' }, out = [];
    var n = Math.max(1, Math.min(72, R.count | 0));
    if (R.type === 'radial') {
      for (var i = 0; i < n; i++) out.push(rotAbout(2 * PI * i / n));
    } else if (R.type === 'mirror') {
      out.push(function (p) { return p; }, function (p) { return [-p[0], p[1]]; });
    } else if (R.type === 'linear') {
      for (var j = 0; j < n; j++) out.push(shiftBy(j * (+R.dx || 0), j * (+R.dy || 0)));
    } else out.push(function (p) { return p; });
    return out;
  }
  function rotAbout(a) { return function (p) { return G.rotate(p, a); }; }
  function shiftBy(dx, dy) { return function (p) { return [p[0] + dx, p[1] + dy]; }; }

  function mapPaths(paths, f) { return paths.map(function (pp) { return pp.map(f); }); }

  // World-space geometry of one element before stitching.
  function worldGeom(el) {
    var K = KINDS[el.kind] || KINDS.leaf;
    var g = K.geom(el), tf = { x: el.x, y: el.y, rot: el.rot };
    var out = { kind: el.kind, group: K.group, width: g.width, line: !!g.line };
    if (g.spine) out.spine = G.place(g.spine, tf);
    if (g.rings) out.rings = g.rings.map(function (r) { return G.place(r, tf); });
    if (g.centre) out.centre = G.place(g.centre, tf);
    return out;
  }

  // Stitch paths for one element (before repeats): [{thread, paths}]
  function stitchElement(el, S) {
    var g = worldGeom(el), parts = [];
    var dens = S.density || 0.4, runLen = S.runLength || 2.5, ul = S.underlay !== false;
    var fillAngle = (el.angle || 0) + (el.rot || 0);
    var paths;
    if (g.group === 'line') {
      if (el.stitch === 'run') paths = [F.run(g.spine, runLen)];
      else if (el.stitch === 'bean') paths = [F.bean(g.spine, Math.min(runLen, 2.2))];
      else paths = F.satinColumn(g.spine, g.width, { density: dens, underlay: ul });
    } else if (g.group === 'spine') {
      if (el.stitch === 'split') paths = F.splitSatin(g.spine, g.width, { density: dens, underlay: ul });
      else if (el.stitch === 'satin') paths = F.satinColumn(g.spine, g.width, { density: dens, underlay: ul });
      else if (el.stitch === 'tatami') paths = F.tatami(g.rings, { angle: fillAngle, spacing: S.tatamiSpacing, stitchLen: S.tatamiLength, underlay: ul });
      else paths = [];
    } else {
      if (el.stitch === 'satin' && el.kind === 'ring') paths = F.satinColumn(close(g.centre), function () { return el.width; }, { density: dens, underlay: ul });
      else if (el.stitch === 'satin') paths = F.satinFill(g.rings, { angle: fillAngle, density: dens, underlay: ul });
      else if (el.stitch === 'tatami') paths = F.tatami(g.rings, { angle: fillAngle, spacing: S.tatamiSpacing, stitchLen: S.tatamiLength, underlay: ul });
      else paths = [];
    }
    // closed shapes sewn as "run" are outline-only
    if (el.stitch === 'run' && g.rings) paths = g.rings.map(function (r) { return F.run(close(r), runLen); });
    parts.push({ thread: el.thread, paths: paths });

    if (g.rings && el.outline && el.outline !== 'none') {
      var op = [];
      g.rings.forEach(function (r) {
        var ring = close(r);
        if (el.outline === 'run') op.push(F.run(ring, runLen));
        else if (el.outline === 'bean') op.push(F.bean(ring, 2));
        else op = op.concat(F.satinColumn(ring, function () { return +el.outlineWidth || 1.6; }, { density: dens, underlay: false }));
      });
      parts.push({ thread: el.outlineThread == null ? el.thread : el.outlineThread, paths: op });
    }
    return parts;
  }

  function close(r) { return r.concat([r[0]]); }

  function defaults() {
    return {
      elements: demo(),
      density: 0.4, tatamiSpacing: 0.45, tatamiLength: 3.5, underlay: true
    };
  }

  // A small flower to start from.
  function demo() {
    return [
      makeElement('curve', { x: 0, y: 0, thread: 0, width: 2.4, taper: true, ctrl: [[1, 20], [5, 40], [-4, 58], [2, 78]] }),
      makeElement('leaf', { x: 2, y: 46, rot: -35, size: 26, width: 11, thread: 0, bend: 0.3 }),
      makeElement('leaf', { x: -1, y: 60, rot: 215, size: 22, width: 10, thread: 0, bend: -0.3 }),
      makeElement('petal', { x: 6, y: 0, rot: 0, size: 18, width: 8.5, thread: 1, stitch: 'split', repeat: { type: 'radial', count: 8, dx: 20, dy: 0 } }),
      makeElement('circle', { x: 0, y: 0, size: 12, width: 12, thread: 2, stitch: 'tatami', outline: 'satin', outlineThread: 3, outlineWidth: 1.6 })
    ];
  }

  /**
   * project: the app state (uses project.shapes, project.threads,
   * project.stitch, project.outline). Returns { cmds, blocks, hits }.
   */
  function generate(project) {
    var SH = project.shapes, S = Object.assign({}, project.stitch, SH);
    var blocks = [], hits = [];
    // radial repeats turn around the design origin (0, 0); mirror flips across x = 0
    SH.elements.forEach(function (el, idx) {
      var parts = stitchElement(el, S);
      var g = worldGeom(el);
      instances(el).forEach(function (f) {
        parts.forEach(function (pt) {
          if (pt.paths.length) blocks.push({ thread: pt.thread, paths: mapPaths(pt.paths, f), el: idx });
        });
        hits.push({
          el: idx,
          rings: g.rings ? g.rings.map(function (r) { return r.map(f); }) : null,
          line: g.line ? g.spine.map(f) : null,
          width: g.line ? Math.max(2, (el.width || 2)) : 0
        });
      });
    });

    var O = project.outline;
    if (O && O.enabled && blocks.length) {
      var b = null;
      blocks.forEach(function (bk) { bk.paths.forEach(function (pp) { pp.forEach(function (p) {
        if (!b) b = { minX: p[0], maxX: p[0], minY: p[1], maxY: p[1] };
        b.minX = Math.min(b.minX, p[0]); b.maxX = Math.max(b.maxX, p[0]);
        b.minY = Math.min(b.minY, p[1]); b.maxY = Math.max(b.maxY, p[1]);
      }); }); });
      var mg = Math.max(0, +O.margin || 0);
      var rect = [[b.minX - mg, b.minY - mg], [b.maxX + mg, b.minY - mg], [b.maxX + mg, b.maxY + mg], [b.minX - mg, b.maxY + mg], [b.minX - mg, b.minY - mg]];
      blocks.unshift({ thread: O.thread, stop: true, label: 'Placement outline', paths: [root.OpenStitch.generator.runPoints(rect, S.runLength || 2.5)] });
    }

    var cmds = root.OpenStitch.generator.emit(blocks, S);

    // colour blocks for the UI: one per colour change, in sewing order
    var ui = [], prev = null, prevStop = false;
    blocks.forEach(function (bk) {
      if (!bk.paths.some(function (pp) { return pp.length > 1; })) return;
      if (prev === null || bk.thread !== prev || prevStop) {
        var t = project.threads[bk.thread];
        ui.push({ thread: bk.thread, label: bk.label || (t ? t.name : 'Thread ' + (bk.thread + 1)) });
      }
      prev = bk.thread; prevStop = !!bk.stop;
    });
    return { cmds: cmds, blocks: ui, hits: hits };
  }

  // Which element is under the point? Topmost (last sewn) wins.
  function hitTest(hits, pt, tol) {
    for (var i = hits.length - 1; i >= 0; i--) {
      var h = hits[i];
      if (h.rings && G.inside(pt, h.rings)) return h.el;
      if (h.line && G.distToPolyline(pt, h.line) <= h.width / 2 + (tol || 1.5)) return h.el;
    }
    for (var j = hits.length - 1; j >= 0; j--) {
      var r = hits[j].rings;
      if (r && r.some(function (ring) { return G.distToPolyline(pt, close(ring)) <= (tol || 1.5); })) return hits[j].el;
    }
    return -1;
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.shapes = {
    KINDS: KINDS, makeElement: makeElement, defaults: defaults, generate: generate,
    hitTest: hitTest, worldGeom: worldGeom
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
