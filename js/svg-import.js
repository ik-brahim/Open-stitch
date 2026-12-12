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
    var items = [], skippedText = live.querySelectorAll('text').length;
    try {
      Array.prototype.slice.call(live.querySelectorAll(DRAWABLE)).forEach(function (el) {
        if (el.closest('defs, clipPath, mask, symbol, marker, pattern')) return;
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        var fill = parseColor(cs.fill), stroke = parseColor(cs.stroke);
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
        items.push({ subpaths: subs, fill: fill, stroke: stroke, strokeWidth: (parseFloat(cs.strokeWidth) || 1) * scale });
      });
    } finally {
      host.remove();
    }
    return { items: items, skippedText: skippedText };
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
        var el = mk('poly', {
          x: +ox.toFixed(2), y: +oy.toFixed(2), pts: rings, baseW: w, baseH: h, size: +w.toFixed(2), width: +h.toFixed(2),
          thread: threadFor(it.fill), stitch: Math.min(w, h) < 7 ? 'satin' : 'tatami', angle: 45
        });
        if (it.stroke && sw >= 0.3) {
          el.outline = sw >= 1.2 ? 'satin' : 'bean';
          el.outlineWidth = Math.min(5, Math.max(1, +sw.toFixed(1)));
          el.outlineThread = threadFor(it.stroke);
        }
        elements.push(el);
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
  root.OpenStitch.svgImport = { read: read, toElements: toElements, simplify: simplify, parseColor: parseColor };
})(typeof globalThis !== 'undefined' ? globalThis : this);
