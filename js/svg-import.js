/*
 * Open Stitch — SVG import for Shapes mode.
 *
 * read(svgText)            browser only: samples every drawable element into
 *                          polylines (in SVG units) with its fill and stroke.
 * toElements(items, opts)  pure: scales the items to a target width and turns
 *                          them into Shapes elements, matching colours to threads.
 */
(function (root) {
  'use strict';
  var G = root.OpenStitch.geometry;
  var DRAWABLE = 'path,rect,circle,ellipse,polygon,polyline,line';

  function parseColor(c) {
    if (!c || c === 'none' || c === 'transparent') return null;
    var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(c);
    if (m) {
      if (m[4] !== undefined && +m[4] === 0) return null;
      return '#' + [m[1], m[2], m[3]].map(function (v) { return ('0' + Math.round(+v).toString(16)).slice(-2); }).join('');
    }
    if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map(function (h) { return h + h; }).join('').toLowerCase();
    return null;
  }

  // A gradient fill becomes the average of its stop colours.
  function gradientColor(live, ref) {
    var m = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(ref || '');
    if (!m) return null;
    var g = live.querySelector('[id="' + m[1].replace(/"/g, '') + '"]');
    var guard = 0;
    while (g && !g.querySelector('stop') && guard++ < 5) {
      var href = g.getAttribute('href') || g.getAttribute('xlink:href');
      g = href ? live.querySelector('[id="' + href.replace('#', '').replace(/"/g, '') + '"]') : null;
    }
    if (!g || !/gradient$/i.test(g.nodeName)) return null;
    var r = 0, gg = 0, b = 0, n = 0;
    Array.prototype.slice.call(g.querySelectorAll('stop')).forEach(function (st) {
      var c = parseColor(getComputedStyle(st).stopColor || st.getAttribute('stop-color'));
      if (!c) return;
      var v = parseInt(c.slice(1), 16);
      r += (v >> 16) & 255; gg += (v >> 8) & 255; b += v & 255; n++;
    });
    if (!n) return null;
    return '#' + [r, gg, b].map(function (x) { return ('0' + Math.round(x / n).toString(16)).slice(-2); }).join('');
  }

  // Polygon of a clip path, in the coordinates of the page, or null.
  function clipPolygon(live, el) {
    for (var node = el; node && node !== live.parentNode; node = node.parentNode) {
      if (!node.getAttribute) continue;
      var ref = node.getAttribute('clip-path') || (node.style && node.style.clipPath);
      var m = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(ref || '');
      if (!m) continue;
      var cp = live.querySelector('clipPath[id="' + m[1].replace(/"/g, '') + '"]');
      if (!cp) continue;
      var shape = cp.querySelector(DRAWABLE);
      if (!shape || !shape.getTotalLength) continue;
      var base = node.getCTM ? node.getCTM() : null;
      var own = shape.transform && shape.transform.baseVal && shape.transform.baseVal.consolidate();
      var mm = own ? (base ? base.multiply(own.matrix) : own.matrix) : base;
      var len = shape.getTotalLength(), n = Math.max(16, Math.min(400, Math.ceil(len / 2))), pts = [];
      for (var i = 0; i < n; i++) {
        var pt = shape.getPointAtLength(len * i / n);
        pts.push(mm ? [mm.a * pt.x + mm.c * pt.y + mm.e, mm.b * pt.x + mm.d * pt.y + mm.f] : [pt.x, pt.y]);
      }
      return pts;
    }
    return null;
  }

  function read(svgText) {
    var doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    var svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('This file is not a valid SVG.');
    // scripts and event handlers never run: we only measure the geometry
    Array.prototype.slice.call(svg.querySelectorAll('script, foreignObject')).forEach(function (n) { n.remove(); });
    var host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;height:1000px;opacity:0;pointer-events:none';
    var live = document.importNode(svg, true);
    Array.prototype.slice.call(live.querySelectorAll('*')).concat([live]).forEach(function (n) {
      Array.prototype.slice.call(n.attributes || []).forEach(function (a) { if (/^on/i.test(a.name)) n.removeAttribute(a.name); });
    });
    host.appendChild(live);
    document.body.appendChild(host);
    var items = [], skippedText = live.querySelectorAll('text').length, clipped = 0;
    try {
      Array.prototype.slice.call(live.querySelectorAll(DRAWABLE)).forEach(function (el) {
        if (el.closest('defs, clipPath, mask, symbol, marker, pattern')) return;
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        var fill = parseColor(cs.fill) || gradientColor(live, cs.fill), stroke = parseColor(cs.stroke) || gradientColor(live, cs.stroke);
        if (+cs.fillOpacity === 0) fill = null;
        if (+cs.strokeOpacity === 0) stroke = null;
        var tag = el.nodeName.toLowerCase();
        if (tag === 'line' || tag === 'polyline') fill = null;
        if (!fill && !stroke) return;
        var len = el.getTotalLength ? el.getTotalLength() : 0;
        if (!len) return;
        var m = el.getCTM();
        var n = Math.max(24, Math.min(3000, Math.ceil(len / 0.6)));
        var step = len / n, subs = [], cur = [], prev = null;
        for (var i = 0; i <= n; i++) {
          var pt = el.getPointAtLength(Math.min(len, i * step));
          var x = m ? m.a * pt.x + m.c * pt.y + m.e : pt.x, y = m ? m.b * pt.x + m.d * pt.y + m.f : pt.y;
          var q = [x, y];
          // a big jump between samples means a new sub-path (M command)
          if (prev && G.dist(prev, q) > step * 4 * Math.max(1, Math.abs(m ? m.a : 1))) { if (cur.length > 1) subs.push(cur); cur = []; }
          cur.push(q); prev = q;
        }
        if (cur.length > 1) subs.push(cur);
        var scale = m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
        var item = { subpaths: subs, fill: fill, stroke: stroke, strokeWidth: (parseFloat(cs.strokeWidth) || 1) * scale, rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero' };
        var clip = clipPolygon(live, el);
        if (clip) {
          item = applyClip(item, clip);
          if (!item) { clipped++; return; }
        }
        items.push(item);
      });
    } finally {
      host.remove();
    }
    return { items: items, skippedText: skippedText, clippedAway: clipped };
  }

  /* ---------- geometry for clipping and fill rules ---------- */

  function area(r) {
    var a = 0;
    for (var i = 0, n = r.length; i < n; i++) { var p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
    return a / 2;
  }
  function insideRing(p, r) {
    var c = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    }
    return c;
  }
  function convex(r) {
    var sgn = 0;
    for (var i = 0, n = r.length; i < n; i++) {
      var a = r[i], b = r[(i + 1) % n], c = r[(i + 2) % n];
      var z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(z) < 1e-9) continue;
      if (!sgn) sgn = z > 0 ? 1 : -1;
      else if ((z > 0 ? 1 : -1) !== sgn) return false;
    }
    return true;
  }
  // Sutherland–Hodgman: a ring clipped to a convex polygon
  function clipRing(ring, clip) {
    var ccw = area(clip) > 0, out = ring;
    for (var i = 0, n = clip.length; i < n && out.length; i++) {
      var A = clip[i], B = clip[(i + 1) % n];
      var inn = function (p) { var z = (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]); return ccw ? z >= 0 : z <= 0; };
      var cut = function (p, q) {
        var dx = q[0] - p[0], dy = q[1] - p[1], ex = B[0] - A[0], ey = B[1] - A[1];
        var den = dx * ey - dy * ex;
        var t = den ? ((A[0] - p[0]) * ey - (A[1] - p[1]) * ex) / den : 0;
        return [p[0] + dx * t, p[1] + dy * t];
      };
      var src = out; out = [];
      for (var k = 0; k < src.length; k++) {
        var P = src[k], Q = src[(k + 1) % src.length];
        if (inn(Q)) { if (!inn(P)) out.push(cut(P, Q)); out.push(Q); }
        else if (inn(P)) out.push(cut(P, Q));
      }
    }
    return out;
  }
  // an open line clipped to a (possibly concave) polygon: keep the inside pieces
  function clipLine(line, clip) {
    var out = [], cur = [];
    for (var i = 0; i < line.length; i++) {
      if (insideRing(line[i], clip)) cur.push(line[i]);
      else { if (cur.length > 1) out.push(cur); cur = []; }
    }
    if (cur.length > 1) out.push(cur);
    return out;
  }
  function applyClip(item, clip) {
    var it = Object.assign({}, item);
    if (it.fill) {
      if (convex(clip)) {
        it.subpaths = item.subpaths.map(function (r) { return clipRing(r, clip); }).filter(function (r) { return r.length > 2 && Math.abs(area(r)) > 1e-6; });
      } else {
        // a concave clip: keep the rings that are mostly inside it
        it.subpaths = item.subpaths.filter(function (r) {
          var k = 0; r.forEach(function (p) { if (insideRing(p, clip)) k++; });
          return k > r.length / 2;
        });
      }
      if (it.stroke) it.strokeSubpaths = item.subpaths.reduce(function (a, r) { return a.concat(clipLine(r.concat([r[0]]), clip)); }, []);
    } else {
      it.subpaths = item.subpaths.reduce(function (a, l) { return a.concat(clipLine(l, clip)); }, []);
    }
    return it.subpaths.length ? it : null;
  }

  // Under the non-zero rule, overlapping parts that wind the same way are all
  // filled. The stitch engine fills even-odd, so group the rings: each outer
  // ring becomes its own shape with the holes directly inside it, and rings
  // inside an area that is already filled are dropped.
  function nonzeroGroups(rings) {
    var info = rings.map(function (r) { return { r: r, sign: area(r) > 0 ? 1 : -1, abs: Math.abs(area(r)) }; });
    function contains(a, b) {
      if (a.abs <= b.abs) return false;
      var k = 0, tot = 0, step = Math.max(1, Math.floor(b.r.length / 12));
      for (var i = 0; i < b.r.length; i += step) { tot++; if (insideRing(b.r[i], a.r)) k++; }
      return k > tot / 2;
    }
    info.forEach(function (x) {
      x.parents = info.filter(function (y) { return y !== x && contains(y, x); });
      x.outside = x.parents.reduce(function (w, y) { return w + y.sign; }, 0);
      x.insideW = x.outside + x.sign;
    });
    var groups = [];
    info.sort(function (a, b) { return b.abs - a.abs; });
    info.forEach(function (x) {
      if (x.outside === 0 && x.insideW !== 0) { x.group = { rings: [x.r] }; groups.push(x.group); return; }
      if (x.outside !== 0 && x.insideW === 0) {
        // a hole: belongs to the smallest enclosing outer ring
        var host = x.parents.filter(function (y) { return y.group && y.group.rings[0] === y.r; }).sort(function (a, b) { return a.abs - b.abs; })[0];
        if (host) host.group.rings.push(x.r);
        return;
      }
      if (x.outside === 0 && x.insideW === 0) return;
      // inside an area that stays filled: an island in a hole starts a new shape
      var holeParent = x.parents.some(function (y) { return y.outside !== 0 && y.insideW === 0; });
      if (holeParent) { x.group = { rings: [x.r] }; groups.push(x.group); }
    });
    return groups.map(function (g) { return g.rings; });
  }

  // Douglas-Peucker simplification
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    var keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (stack.length) {
      var r = stack.pop(), a = pts[r[0]], b = pts[r[1]], idx = -1, md = tol;
      for (var i = r[0] + 1; i < r[1]; i++) {
        var d = G.distToPolyline(pts[i], [a, b]);
        if (d > md) { md = d; idx = i; }
      }
      if (idx >= 0) { keep[idx] = 1; stack.push([r[0], idx], [idx, r[1]]); }
    }
    return pts.filter(function (p, i) { return keep[i]; });
  }

  function OS_name(hex) {
    return root.OpenStitch.templates ? root.OpenStitch.templates.threadName(hex) : 'Imported';
  }

  function rgbDist(a, b) {
    var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    var dr = ((x >> 16) & 255) - ((y >> 16) & 255), dg = ((x >> 8) & 255) - ((y >> 8) & 255), db = (x & 255) - (y & 255);
    return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
  }

  /**
   * items: from read(). opts: { width: longest side in mm, threads: current
   * thread list (it may be extended), maxThreads }.
   * Returns { elements, threads, added }.
   */
  function toElements(items, opts) {
    opts = opts || {};
    var threads = (opts.threads || []).map(function (t) { return Object.assign({}, t); });
    var maxThreads = opts.maxThreads || 12, added = 0;
    var all = [];
    items.forEach(function (it) { it.subpaths.forEach(function (s) { all = all.concat(s); }); });
    if (!all.length) return { elements: [], threads: threads, added: 0 };
    var b = G.bounds([all]);
    // opts.width is the size of the longest side in mm
    var k = (opts.width || 80) / Math.max(1e-6, b.maxX - b.minX, b.maxY - b.minY);
    var cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    if (opts._frame) { k = opts._frame.k; cx = opts._frame.cx; cy = opts._frame.cy; }

    function threadFor(hex) {
      var best = -1, bd = Infinity;
      threads.forEach(function (t, i) { var d = rgbDist(t.hex, hex); if (d < bd) { bd = d; best = i; } });
      if ((best < 0 || bd > 40) && threads.length < maxThreads) {
        threads.push({ name: OS_name(hex), hex: hex, code: '' });
        added++;
        return threads.length - 1;
      }
      return Math.max(0, best);
    }

    var mk = root.OpenStitch.shapes.makeElement, elements = [];
    items.forEach(function (it) {
      var subs = it.subpaths.map(function (s) {
        return simplify(s.map(function (p) { return [(p[0] - cx) * k, (p[1] - cy) * k]; }), 0.12);
      }).filter(function (s) { return s.length > 1; });
      if (!subs.length) return;
      var bb = G.bounds(subs), ox = (bb.minX + bb.maxX) / 2, oy = (bb.minY + bb.maxY) / 2;
      var local = subs.map(function (s) { return s.map(function (p) { return [+(p[0] - ox).toFixed(2), +(p[1] - oy).toFixed(2)]; }); });
      var w = Math.max(0.5, bb.maxX - bb.minX), h = Math.max(0.5, bb.maxY - bb.minY);
      var sw = it.strokeWidth * k;
      if (it.fill) {
        var rings = local.filter(function (r) { return r.length > 2; });
        if (!rings.length) return;
        var groups = it.rule === 'nonzero' && rings.length > 1 ? nonzeroGroups(rings) : [rings];
        groups.forEach(function (gr) {
          var gb = G.bounds(gr), gx = (gb.minX + gb.maxX) / 2, gy = (gb.minY + gb.maxY) / 2;
          var gw = Math.max(0.5, gb.maxX - gb.minX), gh = Math.max(0.5, gb.maxY - gb.minY);
          var el = mk('poly', {
            x: +(ox + gx).toFixed(2), y: +(oy + gy).toFixed(2),
            pts: gr.map(function (r) { return r.map(function (p) { return [+(p[0] - gx).toFixed(2), +(p[1] - gy).toFixed(2)]; }); }),
            baseW: gw, baseH: gh, size: +gw.toFixed(2), width: +gh.toFixed(2),
            thread: threadFor(it.fill), stitch: Math.min(gw, gh) < 7 ? 'satin' : 'tatami', angle: 45
          });
          if (it.stroke && sw >= 0.3 && !it.strokeSubpaths) {
            el.outline = sw >= 1.2 ? 'satin' : 'bean';
            el.outlineWidth = Math.min(5, Math.max(1, +sw.toFixed(1)));
            el.outlineThread = threadFor(it.stroke);
          }
          elements.push(el);
        });
        // a clipped outline is sewn as separate lines (only the visible parts)
        if (it.stroke && sw >= 0.3 && it.strokeSubpaths) {
          var st = toElements([{ subpaths: it.strokeSubpaths, stroke: it.stroke, strokeWidth: it.strokeWidth }], { width: opts.width, threads: threads, maxThreads: maxThreads, _frame: { k: k, cx: cx, cy: cy } });
          threads = st.threads; added += st.added;
          elements = elements.concat(st.elements);
        }
      } else if (it.stroke) {
        var thr = threadFor(it.stroke);
        local.forEach(function (line) {
          var lb = G.bounds([line]);
          var lw = Math.max(0.5, lb.maxX - lb.minX, lb.maxY - lb.minY);
          var lox = (lb.minX + lb.maxX) / 2, loy = (lb.minY + lb.maxY) / 2;
          elements.push(mk('path', {
            x: +(ox + lox).toFixed(2), y: +(oy + loy).toFixed(2),
            pts: line.map(function (p) { return [+(p[0] - lox).toFixed(2), +(p[1] - loy).toFixed(2)]; }),
            baseW: lw, size: +lw.toFixed(2), thread: thr,
            stitch: sw >= 1.2 ? 'satin' : 'bean', width: Math.min(6, Math.max(1, +sw.toFixed(1)))
          }));
        });
      }
    });
    return { elements: elements, threads: threads, added: added };
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.svgImport = { read: read, toElements: toElements, simplify: simplify, parseColor: parseColor, applyClip: applyClip, nonzeroGroups: nonzeroGroups };
})(typeof globalThis !== 'undefined' ? globalThis : this);
