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
    poly: {
      label: 'Imported shape', group: 'area', hidden: true,
      stitches: ['tatami', 'satin', 'run'],
      defaults: { size: 40, width: 40, stitch: 'tatami', pts: [[[-20, -20], [20, -20], [20, 20], [-20, 20]]], baseW: 40, baseH: 40 },
      geom: function (el) {
        var sx = el.size / (el.baseW || 1), sy = el.width / (el.baseH || 1);
        return { rings: (el.pts || []).map(function (r) { return r.map(function (p) { return [p[0] * sx, p[1] * sy]; }); }) };
      }
    },
    path: {
      label: 'Imported line', group: 'line', hidden: true,
      stitches: ['bean', 'satin', 'run'],
      defaults: { size: 40, width: 1.2, stitch: 'bean', pts: [[-20, 0], [20, 0]], baseW: 40, taper: false },
      geom: function (el) {
        var k = el.size / (el.baseW || 1);
        return lineGeom((el.pts || []).map(function (p) { return [p[0] * k, p[1] * k]; }), el, false);
      }
    },
    band: {
      label: 'Cross-stitch band', group: 'band',
      stitches: ['cross'],
      defaults: {
        size: 0, width: 0, stitch: 'cross', motifId: 'star', cell: 2, repeats: 5, gap: 2, split: true, mirrorAlternate: false,
        cycle: { enabled: false, thread: 0, seq: [] }, frameType: 'none', frameThread: 0
      },
      geom: function (el) {
        var B = bandData(el);
        var w = B.bounds.maxX - B.bounds.minX, h = B.bounds.maxY - B.bounds.minY;
        return { band: B, rings: [[[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]] };
      }
    },
    text: {
      label: 'Text', group: 'text',
      stitches: ['satin', 'bean', 'run'],
      defaults: { size: 12, width: 1.4, stitch: 'satin', text: 'Open Stitch', spacing: 0, arc: 0, fontStyle: 'block', kerning: true },
      geom: function (el) {
        var L = root.OpenStitch.font.layout(el.text, { size: el.size, weight: el.width, spacing: el.spacing, arc: el.arc, style: el.fontStyle, kerning: el.kerning !== false });
        return { letters: L.letters.map(function (l) { return l.strokes; }) };
      }
    },
    curve: {
      label: 'Curve', group: 'line',
      stitches: ['satin', 'bean', 'run'],
      defaults: { size: 0, width: 2.5, stitch: 'satin', taper: false, ctrl: [[-20, 6], [-8, -6], [8, 6], [20, -6]] },
      geom: function (el) { return lineGeom(G.smooth(el.ctrl || [[0, 0], [10, 0]], false, 12), el, false); }
    }
  };

  /* ---------- cross-stitch band (a border inside a Shapes design) ---------- */

  var bandCache = {}, bandKeys = [];
  function bandData(el) {
    if (!el.motif) el.motif = root.OpenStitch.motifs.build(el.motifId || 'star');
    var layout = {
      cell: Math.max(0.8, +el.cell || 2), repeats: Math.max(1, el.repeats | 0), gap: Math.max(0, el.gap | 0),
      split: el.split !== false, mirrorAlternate: !!el.mirrorAlternate,
      cycle: el.cycle && el.cycle.enabled ? el.cycle : { enabled: false, thread: 0, seq: [] }
    };
    var frame = { type: el.frameType || 'none', thread: el.frameThread | 0, gap: 1 };
    var key = JSON.stringify([el.motif, layout, frame]);
    if (bandCache[key]) return bandCache[key];
    var r = root.OpenStitch.generator.bandBlocks([], el.motif, layout, frame, { runLength: 2.5, trimOver: 3 });
    var b = r.blocks.length ? r.bounds : { minX: 0, maxX: 10, minY: 0, maxY: 10 };
    // frame rows of crosses are part of the grid; take the bounds from the stitches
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    r.blocks.forEach(function (bk) { bk.paths.forEach(function (pp) { pp.forEach(function (p) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }); }); });
    if (isFinite(minX)) b = { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
    var out = { blocks: r.blocks, bounds: b };
    bandCache[key] = out; bandKeys.push(key);
    if (bandKeys.length > 40) delete bandCache[bandKeys.shift()];
    return out;
  }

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
  // Transforms for each copy of a repeated element: { f, inv }.
  function instances(el) {
    var R = el.repeat || { type: 'none' }, out = [];
    var n = Math.max(1, Math.min(72, R.count | 0));
    var id = function (p) { return p; };
    if (R.type === 'radial') {
      for (var i = 0; i < n; i++) out.push(rotAbout(2 * PI * i / n));
    } else if (R.type === 'mirror') {
      var m = function (p) { return [-p[0], p[1]]; };
      out.push({ f: id, inv: id }, { f: m, inv: m });
    } else if (R.type === 'linear') {
      for (var j = 0; j < n; j++) out.push(shiftBy(j * (+R.dx || 0), j * (+R.dy || 0)));
    } else out.push({ f: id, inv: id });
    return out;
  }
  function rotAbout(a) {
    return { f: function (p) { return G.rotate(p, a); }, inv: function (p) { return G.rotate(p, -a); } };
  }
  function shiftBy(dx, dy) {
    return { f: function (p) { return [p[0] + dx, p[1] + dy]; }, inv: function (p) { return [p[0] - dx, p[1] - dy]; } };
  }

  function mapPaths(paths, f) { return paths.map(function (pp) { return pp.map(f); }); }

  // World-space geometry of one element before stitching.
  function worldGeom(el) {
    var K = KINDS[el.kind] || KINDS.leaf;
    var g = K.geom(el), tf = { x: el.x, y: el.y, rot: el.rot };
    var out = { kind: el.kind, group: K.group, width: g.width, line: !!g.line };
    if (g.spine) out.spine = G.place(g.spine, tf);
    if (g.rings) out.rings = g.rings.map(function (r) { return G.place(r, tf); });
    if (g.centre) out.centre = G.place(g.centre, tf);
    if (g.letters) out.letters = g.letters.map(function (st) { return st.map(function (pts) { return G.place(pts, tf); }); });
    if (g.band) {
      var bb = g.band.bounds, cx = (bb.minX + bb.maxX) / 2, cy = (bb.minY + bb.maxY) / 2;
      out.bandParts = g.band.blocks.map(function (bk) {
        return { thread: bk.thread, paths: bk.paths.map(function (pp) { return G.place(pp.map(function (p) { return [p[0] - cx, p[1] - cy]; }), tf); }) };
      });
    }
    return out;
  }

  // Does this element sew a solid area that hides what is under it?
  function coversArea(el) {
    var g = (KINDS[el.kind] || {}).group;
    return g !== 'line' && g !== 'text' && g !== 'band' && el.stitch !== 'run';
  }
  function isColumnSatin(el) {
    var g = (KINDS[el.kind] || {}).group;
    return (el.stitch === 'satin' || el.stitch === 'split') && g !== 'band' && !isAreaFill(el);
  }
  function lineBounds(g, inst, el) {
    var pts = [];
    if (g.spine) pts = g.spine;
    if (g.centre) pts = pts.concat(g.centre);
    if (g.letters) g.letters.forEach(function (st) { st.forEach(function (s) { pts = pts.concat(s); }); });
    if (!pts.length) return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    var b = G.bounds([pts.map(inst.f)]), w = (el.width || 2) + 2;
    return { minX: b.minX - w, maxX: b.maxX + w, minY: b.minY - w, maxY: b.maxY + w };
  }

  // Remove stitches that lie well inside shapes sewn on top (1 mm overlap is
  // kept so no fabric shows at the edge). The thread travels on under the
  // cover when it can; otherwise the column is split.
  function hideCovered(paths, cut, runLen) {
    var OVER = 1;
    function deep(p) {
      return cut.some(function (rs) {
        if (!G.inside(p, rs)) return false;
        return rs.every(function (r) { return G.distToPolyline(p, r.concat([r[0]])) > OVER; });
      });
    }
    function under(p) { return cut.some(function (rs) { return G.inside(p, rs); }); }
    function hiddenLine(a, b) {
      var n = Math.max(1, Math.ceil(G.dist(a, b) / 0.5));
      for (var k = 1; k < n; k++) if (!under([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])) return false;
      return true;
    }
    var out = [];
    paths.forEach(function (p) {
      if (p.length < 2) { out.push(p); return; }
      var flags = p.map(deep), runs = [], cur = null;
      for (var i = 1; i < p.length; i++) {
        if (flags[i - 1] && flags[i]) { cur = null; continue; }
        if (!cur) { cur = [p[i - 1]]; runs.push(cur); }
        cur.push(p[i]);
      }
      if (!runs.length) return;
      var joined = runs[0];
      for (var r = 1; r < runs.length; r++) {
        var a = joined[joined.length - 1], b = runs[r][0];
        if (hiddenLine(a, b)) joined = joined.concat(F.run([a, b], runLen).slice(1, -1), runs[r]);
        else { out.push(joined); joined = runs[r]; }
      }
      out.push(joined);
    });
    return out.filter(function (p) { return p.length > 1; });
  }

  function isAreaFill(el) {
    var g = (KINDS[el.kind] || {}).group;
    return el.stitch === 'tatami' || (el.stitch === 'satin' && g === 'area' && el.kind !== 'ring');
  }

  function reverseSpine(spine, width) {
    return { spine: spine.slice().reverse(), width: function (t) { return width(1 - t); } };
  }

  /*
   * Stitch paths for one element in its own position (before repeats):
   * [{thread, paths}]. `from` is where the needle is now (or null), used to
   * pick the nearer end to start from; `cut` lists the rings of shapes sewn
   * later on top, whose area is left out of fills.
   */
  function stitchElement(el, S, g, from, cut) {
    g = g || worldGeom(el);
    var parts = [];
    // per-shape overrides (used by the calibration sheet) win over the settings
    var dens = +el.density || S.density || 0.4, runLen = S.runLength || 2.5;
    var comp = el.pullComp != null ? +el.pullComp : (S.pullComp == null ? 0.15 : +S.pullComp);
    var ul = el.underlayType || (S.underlay === false ? 'none' : (S.underlayType || 'center'));
    var fillOpts = { spacing: +el.fillSpacing || S.tatamiSpacing, stitchLen: S.tatamiLength, underlay: ul, comp: comp, cut: cut, from: from };
    var fillAngle = (el.angle || 0) + (el.rot || 0);
    fillOpts.angle = fillAngle;
    var spine = g.spine, width = g.width;
    // start a column from whichever end is nearer the needle
    if (spine && from && G.dist(from, spine[spine.length - 1]) < G.dist(from, spine[0]) && el.kind !== 'ring') {
      var rv = reverseSpine(spine, width); spine = rv.spine; width = rv.width;
    }
    var colOpts = { density: dens, underlay: ul, comp: comp };
    var paths;
    if (g.group === 'band') {
      // cross-stitch band: its own colours come from the motif
      return g.bandParts.map(function (pt) { return { thread: pt.thread, paths: pt.paths }; });
    }
    if (g.group === 'text') {
      paths = [];
      var at = from;
      g.letters.forEach(function (strokes) {
        // strokes of one letter: nearest first, each from its nearer end
        var left = strokes.filter(function (st) { return st.length > 1; });
        while (left.length) {
          var bi = 0, rev = false, bd = Infinity;
          left.forEach(function (st, i) {
            if (!at) { if (bd === Infinity) { bd = 0; bi = i; } return; }
            var d0 = G.dist(at, st[0]), d1 = G.dist(at, st[st.length - 1]);
            if (d0 < bd) { bd = d0; bi = i; rev = false; }
            if (d1 < bd) { bd = d1; bi = i; rev = true; }
          });
          var st = left.splice(bi, 1)[0];
          if (rev) st = st.slice().reverse();
          if (el.stitch === 'run') paths.push(F.run(st, Math.min(runLen, 2)));
          else if (el.stitch === 'bean') paths.push(F.bean(st, Math.min(runLen, 1.8)));
          else paths = paths.concat(F.satinColumn(st, function () { return el.width; }, colOpts));
          var lp = paths[paths.length - 1];
          at = lp[lp.length - 1];
        }
      });
    } else if (g.group === 'line') {
      if (el.stitch === 'run') paths = [F.run(spine, runLen)];
      else if (el.stitch === 'bean') paths = [F.bean(spine, Math.min(runLen, 2.2))];
      else paths = F.satinColumn(spine, width, colOpts);
    } else if (g.group === 'spine') {
      if (el.stitch === 'split') paths = F.splitSatin(spine, width, { density: dens, underlay: ul === 'none' ? false : true, comp: comp });
      else if (el.stitch === 'satin') paths = F.satinColumn(spine, width, colOpts);
      else if (el.stitch === 'tatami') paths = F.tatami(g.rings, fillOpts);
      else paths = [];
    } else {
      if (el.stitch === 'satin' && el.kind === 'ring') paths = F.satinColumn(close(g.centre), function () { return el.width; }, colOpts);
      else if (el.stitch === 'satin') paths = F.satinFill(g.rings, { angle: fillAngle, density: dens, underlay: ul, comp: comp, cut: cut, from: from });
      else if (el.stitch === 'tatami') paths = F.tatami(g.rings, fillOpts);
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
        else op = op.concat(F.satinColumn(ring, function () { return +el.outlineWidth || 1.6; }, { density: dens, underlay: 'none', comp: comp }));
      });
      parts.push({ thread: el.outlineThread == null ? el.thread : el.outlineThread, paths: op });
    }
    return parts;
  }

  function close(r) { return r.concat([r[0]]); }

  function defaults() {
    return {
      elements: demo(),
      density: 0.4, tatamiSpacing: 0.45, tatamiLength: 3.5, underlay: true,
      underlayType: 'center', pullComp: 0.15, cutUnder: true, knockdown: false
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
    var geoms = SH.elements.map(function (el) { return worldGeom(el); });
    var insts = SH.elements.map(function (el) { return instances(el); });
    // world rings of every copy of every element, for "cut under" and hit tests
    var worldRings = SH.elements.map(function (el, i) {
      var g = geoms[i];
      return insts[i].map(function (inst) {
        return g.rings ? g.rings.map(function (r) { return r.map(inst.f); }) : null;
      });
    });
    var cutUnder = S.cutUnder !== false;
    var pos = null;

    SH.elements.forEach(function (el, idx) {
      var g = geoms[idx];
      insts[idx].forEach(function (inst, k) {
        var cut = [];
        var column = isColumnSatin(el);
        if (cutUnder && (isAreaFill(el) && g.rings || column)) {
          var own = worldRings[idx][k] ? G.bounds(worldRings[idx][k]) : lineBounds(g, inst, el);
          for (var j = idx + 1; j < SH.elements.length; j++) {
            if (!coversArea(SH.elements[j])) continue;
            worldRings[j].forEach(function (rs) {
              if (!rs) return;
              var cb = G.bounds(rs);
              if (cb.minX > own.maxX || cb.maxX < own.minX || cb.minY > own.maxY || cb.maxY < own.minY) return;
              cut.push(rs.map(function (r) { return r.map(inst.inv); }));
            });
          }
        }
        var parts = stitchElement(el, S, g, pos ? inst.inv(pos) : null, cut);
        // satin columns under shapes sewn later: leave out the hidden stitches
        if (column && cut.length) parts.forEach(function (pt) { pt.paths = hideCovered(pt.paths, cut, S.runLength || 2.5); });
        parts.forEach(function (pt) {
          var paths = mapPaths(pt.paths, inst.f).filter(function (pp) { return pp.length > 1; });
          if (!paths.length) return;
          blocks.push({ thread: pt.thread, paths: paths, el: idx });
          var lp = paths[paths.length - 1];
          pos = lp[lp.length - 1];
        });
        if (g.letters) {
          g.letters.forEach(function (strokes) {
            strokes.forEach(function (st) { hits.push({ el: idx, copy: k > 0, rings: null, line: st.map(inst.f), width: Math.max(2, el.width + 1) }); });
          });
        } else {
          hits.push({
            el: idx,
            copy: k > 0,
            rings: worldRings[idx][k],
            line: g.line ? g.spine.map(inst.f) : null,
            width: g.line ? Math.max(2, (el.width || 2)) : 0
          });
        }
      });
    });

    // knockdown: a sparse layer under the design that flattens pile (towels, fleece)
    if (S.knockdown && blocks.length) {
      var kd = [];
      SH.elements.forEach(function (el, i) {
        if (!coversArea(el)) return;
        worldRings[i].forEach(function (rs) {
          if (rs) kd = kd.concat(F.joinChains(F.scanFill(rs, { angle: 45, spacing: 1.6, stitchLen: 4, extend: 1 }), rs, null));
        });
      });
      if (kd.length) blocks.unshift({ thread: blocks[0].thread, label: 'Knockdown', paths: kd });
    }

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
      blocks.unshift({ thread: O.thread, stop: true, label: 'Placement outline', paths: [root.OpenStitch.generator.runPoints(rect, +S.placementRun || S.runLength || 2.5)] });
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
    KINDS: KINDS, makeElement: makeElement, defaults: defaults, generate: generate, instances: instances,
    hitTest: hitTest, worldGeom: worldGeom
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
