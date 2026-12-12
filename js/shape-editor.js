/*
 * Open Stitch — Shapes mode editor: selection (single and multiple),
 * dragging, rotate / resize handles, zoom and pan, snapping, alignment,
 * the properties panel, layers, SVG import and keyboard shortcuts.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, SH = OS.shapes, G = OS.geometry;
  var $ = function (id) { return document.getElementById(id); };

  var api = null;
  var sel = -1;             // primary selected element
  var multi = [];           // all selected elements (includes sel)
  var drag = null;
  var showHoop = false;     // false: zoom to the design
  var viewBox = null;       // user zoom / pan, null = automatic
  var lastView = null;
  var pointers = {};

  var STITCH_LABELS = {
    split: 'Split satin (with vein)', satin: 'Satin', tatami: 'Fill (tatami)',
    run: 'Running / outline only', bean: 'Triple line'
  };
  var BLUE = '#1b6ef3';

  function S() { return api.state(); }
  function els() { return S().shapes.elements; }
  function cur() { return els()[sel] || null; }
  function selected() { return multi.filter(function (i) { return els()[i]; }); }
  function snapOn() { return $('snapGrid') && $('snapGrid').checked; }
  function snap(v) { return snapOn() ? Math.round(v * 2) / 2 : round1(v); }
  function round1(v) { return Math.round(v * 10) / 10; }

  function select(i, add) {
    if (i < 0) { sel = -1; multi = []; return; }
    if (add) {
      var p = multi.indexOf(i);
      if (p >= 0) { multi.splice(p, 1); sel = multi.length ? multi[multi.length - 1] : -1; return; }
      multi.push(i); sel = i; return;
    }
    sel = i; multi = [i];
  }

  /* ---------- view ---------- */

  function hoopSize() {
    var hoop = S().hoop, w = 200, h = 200;
    if (hoop && hoop !== 'none') { var d = hoop.split('x').map(Number); w = d[0]; h = d[1]; }
    return { w: w, h: h };
  }

  function view() {
    if (drag && drag.view) return drag.view; // keep the view still while dragging
    var hs = hoopSize(), v;
    if (viewBox) {
      v = { minX: viewBox.cx - viewBox.hw, maxX: viewBox.cx + viewBox.hw, minY: viewBox.cy - viewBox.hh, maxY: viewBox.cy + viewBox.hh };
    } else {
      var res = api.result(), b = res && res.cmds ? OS.dst.bounds(res.cmds) : null;
      if (showHoop) {
        v = { minX: -hs.w / 2, maxX: hs.w / 2, minY: -hs.h / 2, maxY: hs.h / 2 };
        if (b) {
          v.minX = Math.min(v.minX, b.minX - 5); v.maxX = Math.max(v.maxX, b.maxX + 5);
          v.minY = Math.min(v.minY, b.minY - 5); v.maxY = Math.max(v.maxY, b.maxY + 5);
        }
      } else {
        if (!b) b = { minX: -30, maxX: 30, minY: -30, maxY: 30 };
        var cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
        var hw = Math.max(30, (b.maxX - b.minX) / 2 + 10), hh = Math.max(30, (b.maxY - b.minY) / 2 + 10);
        v = { minX: cx - hw, maxX: cx + hw, minY: cy - hh, maxY: cy + hh };
      }
    }
    v.hoop = hs;
    lastView = v;
    return v;
  }

  // The area actually visible on the canvas (the renderer letterboxes the view).
  function visibleBox() {
    var t = api.transform(), cv = $('preview');
    var w = cv.clientWidth, h = cv.clientHeight;
    var x0 = (0 - t.ox) / t.scale, x1 = (w - t.ox) / t.scale, y0 = (0 - t.oy) / t.scale, y1 = (h - t.oy) / t.scale;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2 };
  }

  function zoomBy(f, at) {
    var vb = viewBox || visibleBox();
    var c = at || [vb.cx, vb.cy];
    var hw = Math.max(3, Math.min(2000, vb.hw * f)), hh = Math.max(3, Math.min(2000, vb.hh * f));
    var k = hw / vb.hw;
    viewBox = { cx: c[0] + (vb.cx - c[0]) * k, cy: c[1] + (vb.cy - c[1]) * k, hw: hw, hh: hh };
    api.redraw();
  }

  /* ---------- overlay ---------- */

  // Bounding box of an element's first copy (repeats are not handled).
  function selBounds(idx) {
    var res = api.result(), b = null;
    if (!res || !res.hits) return null;
    res.hits.forEach(function (h) {
      if (h.el !== idx || h.copy) return;
      var pts = [];
      (h.rings || []).forEach(function (r) { pts = pts.concat(r); });
      if (h.line) pts = pts.concat(h.line);
      pts.forEach(function (p) {
        if (!b) b = { minX: p[0], maxX: p[0], minY: p[1], maxY: p[1] };
        b.minX = Math.min(b.minX, p[0]); b.maxX = Math.max(b.maxX, p[0]);
        b.minY = Math.min(b.minY, p[1]); b.maxY = Math.max(b.maxY, p[1]);
      });
    });
    return b;
  }

  function handlePositions(t) {
    var el = cur();
    if (!el || selected().length !== 1) return null;
    var b = selBounds(sel);
    if (!b) return null;
    var pad = 6 / t.scale;
    return {
      box: b,
      scale: [b.maxX + pad, b.maxY + pad],
      rotate: [(b.minX + b.maxX) / 2, b.minY - 26 / t.scale],
      centre: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]
    };
  }

  function overlay(ctx, X, Y, scale) {
    var v = lastView || view();
    ctx.save();
    ctx.strokeStyle = 'rgba(60,50,40,0.35)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1;
    ctx.strokeRect(X(-v.hoop.w / 2), Y(-v.hoop.h / 2), v.hoop.w * scale, v.hoop.h * scale);
    ctx.strokeStyle = 'rgba(60,50,40,0.18)';
    ctx.beginPath();
    ctx.moveTo(X(0), Y(-5000)); ctx.lineTo(X(0), Y(5000));
    ctx.moveTo(X(-5000), Y(0)); ctx.lineTo(X(5000), Y(0));
    ctx.stroke();
    ctx.setLineDash([]);

    var res = api.result();
    var sl = selected();
    if (sl.length && res && res.hits) {
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      res.hits.forEach(function (h) {
        if (sl.indexOf(h.el) < 0) return;
        ctx.strokeStyle = h.el === sel ? BLUE : 'rgba(27,110,243,0.55)';
        ctx.beginPath();
        (h.rings || []).forEach(function (r) {
          r.forEach(function (p, i) { if (i) ctx.lineTo(X(p[0]), Y(p[1])); else ctx.moveTo(X(p[0]), Y(p[1])); });
          ctx.closePath();
        });
        if (h.line) h.line.forEach(function (p, i) { if (i) ctx.lineTo(X(p[0]), Y(p[1])); else ctx.moveTo(X(p[0]), Y(p[1])); });
        ctx.stroke();
      });
      ctx.setLineDash([]);
      var el = cur();
      if (el && sl.length === 1) {
        var hp = handlePositions({ scale: scale });
        if (hp) {
          ctx.strokeStyle = 'rgba(27,110,243,0.5)';
          ctx.lineWidth = 1;
          ctx.strokeRect(X(hp.box.minX), Y(hp.box.minY), (hp.box.maxX - hp.box.minX) * scale, (hp.box.maxY - hp.box.minY) * scale);
          ctx.beginPath(); ctx.moveTo(X(hp.centre[0]), Y(hp.box.minY)); ctx.lineTo(X(hp.rotate[0]), Y(hp.rotate[1])); ctx.stroke();
          handleDot(ctx, X(hp.scale[0]), Y(hp.scale[1]), 'square');
          handleDot(ctx, X(hp.rotate[0]), Y(hp.rotate[1]), 'round');
        }
        ctx.fillStyle = BLUE;
        ctx.beginPath(); ctx.arc(X(el.x), Y(el.y), 3.5, 0, Math.PI * 2); ctx.fill();
        if (el.kind === 'curve') {
          handles(el).forEach(function (p) { handleDot(ctx, X(p[0]), Y(p[1]), 'round'); });
        }
      }
    }
    ctx.restore();
  }

  function handleDot(ctx, x, y, shape) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (shape === 'square') ctx.rect(x - 7, y - 7, 14, 14); else ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  function handles(el) { return G.place(el.ctrl, { x: el.x, y: el.y, rot: el.rot }); }
  function toLocal(el, p) {
    var q = G.rotate([p[0] - el.x, p[1] - el.y], -(el.rot || 0) * Math.PI / 180);
    return [round1(q[0]), round1(q[1])];
  }

  /* ---------- canvas interaction ---------- */

  function toMm(ev) {
    var cv = $('preview'), r = cv.getBoundingClientRect(), t = api.transform();
    return [(ev.clientX - r.left - t.ox) / t.scale, (ev.clientY - r.top - t.oy) / t.scale];
  }

  function near(a, b, px, t) { return Math.hypot(a[0] - b[0], a[1] - b[1]) * t.scale < px; }

  function onDown(ev) {
    if (!api.isShapes()) return;
    pointers[ev.pointerId] = [ev.clientX, ev.clientY];
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      // second finger: switch to pinch zoom / pan
      var a = pointers[ids[0]], b = pointers[ids[1]];
      drag = { type: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vb: viewBox || visibleBox() };
      capture(ev);
      return;
    }
    var p = toMm(ev), t = api.transform();
    var el = cur();
    var hp = handlePositions(t);
    if (hp && near(hp.scale, p, 14, t)) {
      drag = { type: 'scale', c: hp.centre, d0: Math.max(0.5, G.dist(hp.centre, p)), el: JSON.parse(JSON.stringify(el)), view: view() };
      capture(ev); return;
    }
    if (hp && near(hp.rotate, p, 14, t)) {
      drag = { type: 'rotate', c: [el.x, el.y], a0: Math.atan2(p[1] - el.y, p[0] - el.x), rot0: el.rot || 0, view: view() };
      capture(ev); return;
    }
    if (el && el.kind === 'curve' && selected().length === 1) {
      var hs = handles(el);
      for (var i = 0; i < hs.length; i++) {
        if (near(hs[i], p, 16, t)) { drag = { type: 'handle', i: i, view: view() }; capture(ev); return; }
      }
    }
    var res = api.result();
    var hit = res && res.hits ? SH.hitTest(res.hits, p, 10 / t.scale) : -1;
    var additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    if (hit < 0) {
      if (!additive) select(-1);
      renderPanel();
      drag = { type: 'pan', start: [ev.clientX, ev.clientY], vb: viewBox || visibleBox(), moved: false };
      capture(ev);
      api.redraw();
      return;
    }
    if (additive) select(hit, true);
    else if (multi.indexOf(hit) < 0) select(hit);
    else sel = hit;
    renderPanel();
    if (multi.indexOf(hit) >= 0) {
      drag = {
        type: 'move', start: p, view: view(), moved: false,
        orig: selected().map(function (i) { return { i: i, x: els()[i].x, y: els()[i].y }; })
      };
      capture(ev);
    }
    api.redraw();
  }

  function capture(ev) {
    ev.preventDefault();
    try { $('preview').setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  }

  var raf = null;
  function regen() {
    if (!raf) raf = requestAnimationFrame(function () { raf = null; api.regenerateNow(); syncFields(); });
  }

  function onMove(ev) {
    if (pointers[ev.pointerId]) pointers[ev.pointerId] = [ev.clientX, ev.clientY];
    if (api.isShapes() && api.cursor) api.cursor(toMm(ev));
    if (!drag) return;
    var t = api.transform();
    if (drag.type === 'pinch') {
      var ids = Object.keys(pointers);
      if (ids.length < 2) return;
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      var f = drag.d0 / d;
      viewBox = {
        cx: drag.vb.cx - (m[0] - drag.m0[0]) / t.scale, cy: drag.vb.cy - (m[1] - drag.m0[1]) / t.scale,
        hw: Math.max(3, drag.vb.hw * f), hh: Math.max(3, drag.vb.hh * f)
      };
      api.redraw();
      return;
    }
    if (drag.type === 'pan') {
      var dx = (ev.clientX - drag.start[0]) / t.scale, dy = (ev.clientY - drag.start[1]) / t.scale;
      if (Math.abs(ev.clientX - drag.start[0]) + Math.abs(ev.clientY - drag.start[1]) > 3) drag.moved = true;
      if (drag.moved) {
        viewBox = { cx: drag.vb.cx - dx, cy: drag.vb.cy - dy, hw: drag.vb.hw, hh: drag.vb.hh };
        api.redraw();
      }
      return;
    }
    var p = toMm(ev), el = cur();
    if (!el) return;
    if (drag.type === 'move') {
      var mx = p[0] - drag.start[0], my = p[1] - drag.start[1];
      drag.orig.forEach(function (o) { var e = els()[o.i]; e.x = snap(o.x + mx); e.y = snap(o.y + my); });
      drag.moved = true;
    } else if (drag.type === 'handle') {
      el.ctrl[drag.i] = toLocal(el, p);
    } else if (drag.type === 'rotate') {
      var ang = Math.atan2(p[1] - drag.c[1], p[0] - drag.c[0]);
      var r = drag.rot0 + (ang - drag.a0) * 180 / Math.PI;
      r = ((r + 540) % 360) - 180;
      el.rot = snapOn() ? Math.round(r / 5) * 5 : Math.round(r);
    } else if (drag.type === 'scale') {
      applyScale(el, drag.el, Math.max(0.05, G.dist(drag.c, p) / drag.d0));
    }
    regen();
  }

  // Resize an element by factor f, starting from a copy of its original values.
  function applyScale(el, orig, f) {
    var g = SH.KINDS[el.kind].group;
    var r2 = function (v) { return Math.max(0.5, Math.round(v * f * 10) / 10); };
    if (el.kind === 'curve') {
      el.ctrl = orig.ctrl.map(function (q) { return [round1(q[0] * f), round1(q[1] * f)]; });
    } else if (g === 'text' || g === 'line') {
      el.size = r2(orig.size);
    } else {
      el.size = r2(orig.size);
      el.width = r2(orig.width);
    }
  }

  function onUp(ev) {
    delete pointers[ev.pointerId];
    if (!drag) return;
    var wasView = drag.type === 'pan' || drag.type === 'pinch';
    var moved = drag.type !== 'move' || drag.moved;
    drag = null;
    if (!wasView && moved) api.changed();
    api.redraw();
  }

  function onWheel(ev) {
    if (!api.isShapes()) return;
    ev.preventDefault();
    zoomBy(ev.deltaY > 0 ? 1.15 : 1 / 1.15, toMm(ev));
  }

  /* ---------- keyboard ---------- */

  function key(e) {
    if (!e.ctrlKey && !e.metaKey) {
      if (e.key === '+' || e.key === '=') { zoomBy(1 / 1.3); return; }
      if (e.key === '-' || e.key === '_') { zoomBy(1.3); return; }
      if (e.key === '0') { viewBox = null; api.redraw(); return; }
    }
    var sl = selected();
    if (e.key === 'Escape') { select(-1); renderPanel(); api.redraw(); return; }
    if (!sl.length) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicate(); return; }
    var step = e.shiftKey ? 5 : 0.5, dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step; else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step; else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    sl.forEach(function (i) { els()[i].x = round1(els()[i].x + dx); els()[i].y = round1(els()[i].y + dy); });
    api.changed(); syncFields();
  }

  /* ---------- panel ---------- */

  function field(spec, el) {
    var v = get(el, spec.key);
    if (typeof v === 'number') v = Math.round(v * 100) / 100;
    var id = 'sf_' + spec.key.replace('.', '_');
    var h = '<label class="field' + (spec.grow ? ' grow' : '') + (spec.type === 'text' ? ' wide' : '') + '">' + spec.label;
    if (spec.type === 'select') {
      h += '<select id="' + id + '">' + spec.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>';
    } else if (spec.type === 'check') {
      return '<label class="check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + spec.label + '</label>';
    } else if (spec.type === 'text') {
      h += '<input type="text" id="' + id + '" maxlength="200" value="' + api.esc(v == null ? '' : v) + '">';
    } else if (spec.type === 'range') {
      h += '<span class="range-row"><input type="range" id="' + id + '" min="' + spec.min + '" max="' + spec.max + '" step="' + spec.step + '" value="' + v + '">' +
        '<input type="number" id="' + id + '_n" min="' + spec.min + '" max="' + spec.max + '" step="' + spec.step + '" value="' + v + '"></span>';
    } else {
      h += '<input type="number" id="' + id + '" step="' + (spec.step || 1) + '" value="' + v + '">';
    }
    return h + '</label>';
  }

  function get(el, key) {
    var k = key.split('.');
    return k.length === 2 ? (el[k[0]] || {})[k[1]] : el[key];
  }
  function set(el, key, v) {
    var k = key.split('.');
    if (k.length === 2) { el[k[0]] = el[k[0]] || {}; el[k[0]][k[1]] = v; } else el[key] = v;
  }

  function specs(el) {
    var K = SH.KINDS[el.kind], g = K.group;
    var threadOpts = S().threads.map(function (t, i) { return [i, (i + 1) + '. ' + api.esc(t.name)]; });
    var sizeLabel = {
      spine: 'Length (mm)', area: el.kind === 'heart' || el.kind === 'poly' ? 'Width (mm)' : 'Diameter (mm)',
      line: el.kind === 'path' ? 'Overall size (mm)' : 'Diameter (mm)', text: 'Letter height (mm)'
    }[g];
    var widthLabel = {
      leaf: 'Width (mm)', petal: 'Width (mm)', drop: 'Width (mm)', circle: 'Height (mm)', heart: 'Height (mm)', poly: 'Height (mm)',
      star: 'Inner diameter (mm)', ring: 'Band width (mm)', spiral: 'Thickness (mm)', curve: 'Thickness (mm)', path: 'Thickness (mm)',
      text: 'Stroke thickness (mm)'
    }[el.kind];
    var hasRings = g === 'area' || g === 'spine';
    var filled = el.stitch === 'tatami' || (el.stitch === 'satin' && g === 'area' && el.kind !== 'ring');
    var L = [];
    if (g === 'text') L.push({ key: 'text', label: 'Text', type: 'text', grow: true });
    L.push(
      { key: 'stitch', label: 'Stitch', type: 'select', grow: true, rerender: true, options: K.stitches.map(function (s) { return [s, STITCH_LABELS[s]]; }) },
      { key: 'thread', label: 'Thread', type: 'select', options: threadOpts }
    );
    if (el.kind !== 'curve') L.push({ key: 'size', label: sizeLabel, type: 'range', min: g === 'text' ? 3 : 2, max: g === 'text' ? 80 : 300, step: 0.5 });
    var showWidth = !((g === 'text' || g === 'line') && el.stitch !== 'satin');
    if (showWidth) L.push({ key: 'width', label: widthLabel, type: 'range', min: 0.5, max: g === 'line' || g === 'text' ? 10 : 300, step: 0.1 });
    if (g === 'text') {
      L.push({ key: 'spacing', label: 'Letter spacing (mm)', type: 'range', min: -3, max: 15, step: 0.1 });
      L.push({ key: 'arc', label: 'Arc radius (mm, 0 = straight)', type: 'range', min: -300, max: 300, step: 1 });
    }
    if (g === 'spine') L.push({ key: 'bend', label: 'Bend', type: 'range', min: -1, max: 1, step: 0.05 });
    if (el.kind === 'star') L.push({ key: 'points', label: 'Points', type: 'range', min: 3, max: 16, step: 1 });
    if (el.kind === 'spiral') L.push({ key: 'turns', label: 'Turns', type: 'range', min: 0.25, max: 5, step: 0.25 });
    if (g === 'line' && el.stitch === 'satin') L.push({ key: 'taper', label: 'Taper the ends', type: 'check' });
    L.push({ key: 'rot', label: 'Rotation (°)', type: 'range', min: -180, max: 180, step: 1 });
    L.push({ key: 'x', label: 'X (mm)', type: 'number', step: 0.5 }, { key: 'y', label: 'Y (mm)', type: 'number', step: 0.5 });
    if (filled) L.push({ key: 'angle', label: 'Stitch angle (°)', type: 'range', min: -90, max: 90, step: 5 });
    if (hasRings) {
      L.push({ key: 'outline', label: 'Outline', type: 'select', rerender: true, options: [['none', 'None'], ['run', 'Running'], ['bean', 'Triple'], ['satin', 'Satin border']] });
      if (el.outline && el.outline !== 'none') {
        L.push({ key: 'outlineThread', label: 'Outline thread', type: 'select', options: threadOpts });
        if (el.outline === 'satin') L.push({ key: 'outlineWidth', label: 'Border width (mm)', type: 'range', min: 0.8, max: 5, step: 0.1 });
      }
    }
    L.push({ key: 'repeat.type', label: 'Repeat', type: 'select', rerender: true, options: [['none', 'No repeat'], ['radial', 'Around the centre'], ['mirror', 'Mirror left / right'], ['linear', 'In a row']] });
    var rt = (el.repeat || {}).type;
    if (rt === 'radial' || rt === 'linear') L.push({ key: 'repeat.count', label: 'Copies', type: 'range', min: 2, max: 36, step: 1 });
    if (rt === 'linear') L.push({ key: 'repeat.dx', label: 'Step X (mm)', type: 'number', step: 0.5 }, { key: 'repeat.dy', label: 'Step Y (mm)', type: 'number', step: 0.5 });
    if (api.easy()) {
      // Easy mode: only what most people need
      L = L.filter(function (sp) { return EASY_KEYS[sp.key] && !(sp.key === 'repeat.count' && rt === 'none'); });
      L.forEach(function (sp) { if (sp.key === 'stitch') sp.options = sp.options.filter(function (o) { return o[0] !== 'run' || g !== 'area'; }); });
    }
    return L;
  }
  var EASY_KEYS = { text: 1, stitch: 1, thread: 1, size: 1, width: 1, rot: 1, arc: 1, 'repeat.count': 1 };

  var STRING_KEYS = { stitch: 1, outline: 1, 'repeat.type': 1, text: 1 };

  function renderPanel() {
    var box = $('shapeProps');
    var sl = selected();
    renderLayers();
    if (sl.length > 1) { renderMulti(box, sl); return; }
    var el = cur();
    if (!el) {
      box.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-select"/></svg><div><b>Nothing selected</b></div>' +
        '<div>Tap a shape on the canvas to edit it, or add one from the tool bar' + (window.innerWidth <= 860 ? ' (+ button)' : '') + '.</div></div>';
      return;
    }
    var K = SH.KINDS[el.kind];
    var L = specs(el);
    var html = '<div class="prop-head"><b>' + K.label + '</b> <span class="hint">#' + (sel + 1) + ' in sewing order</span></div><div class="row">';
    L.forEach(function (sp) { html += field(sp, el); });
    html += '</div>';
    if (el.kind === 'curve') {
      html += '<div class="row"><span class="hint">Drag the round handles to shape the curve.</span>' +
        '<button class="btn small" id="sfAddPt">+ Point</button><button class="btn small" id="sfDelPt">− Point</button></div>';
    }
    if (el.kind === 'text') html += '<div class="hint" id="textWarn"></div>';
    html += '<div class="warn" id="satinWarn" hidden></div>';
    html += '<div class="row">' +
      '<button class="btn small" id="sfUp">Sew earlier</button>' +
      '<button class="btn small" id="sfDown">Sew later</button>' +
      '<button class="btn small" id="sfDup">Duplicate</button>' +
      '<button class="btn small danger" id="sfDel">Delete</button></div>';
    box.innerHTML = html;

    L.forEach(function (sp) {
      var id = 'sf_' + sp.key.replace('.', '_');
      var inp = $(id), num = $(id + '_n');
      var apply = function (raw, src) {
        var v = sp.type === 'check' ? raw : STRING_KEYS[sp.key] ? raw : parseFloat(raw);
        if (sp.type !== 'check' && !STRING_KEYS[sp.key] && isNaN(v)) return;
        set(el, sp.key, v);
        if (src !== num && num) num.value = v;
        if (src !== inp && inp && sp.type === 'range') inp.value = v;
        checks();
        if (sp.rerender) renderPanel(); else renderLayers();
        api.changed();
      };
      if (sp.type === 'check') inp.addEventListener('change', function () { apply(inp.checked); });
      else if (sp.type === 'select') inp.addEventListener('change', function () { apply(inp.value); });
      else {
        inp.addEventListener('input', function () { apply(inp.value, inp); });
        if (num) num.addEventListener('input', function () { apply(num.value, num); });
      }
    });
    checks();

    if (el.kind === 'curve') {
      $('sfAddPt').addEventListener('click', function () {
        var c = el.ctrl, a = c[c.length - 2], b = c[c.length - 1];
        c.push([round1(b[0] + (b[0] - a[0])), round1(b[1] + (b[1] - a[1]))]);
        api.changed();
      });
      $('sfDelPt').addEventListener('click', function () {
        if (el.ctrl.length > 2) { el.ctrl.pop(); api.changed(); }
      });
    }
    $('sfUp').addEventListener('click', function () { moveSel(-1); });
    $('sfDown').addEventListener('click', function () { moveSel(1); });
    $('sfDup').addEventListener('click', duplicate);
    $('sfDel').addEventListener('click', removeSelected);
  }

  function renderMulti(box, sl) {
    var threadOpts = S().threads.map(function (t, i) { return '<option value="' + i + '">' + (i + 1) + '. ' + api.esc(t.name) + '</option>'; }).join('');
    box.innerHTML = '<div class="prop-head"><b>' + sl.length + ' shapes selected</b></div>' +
      '<div class="hint">Align</div><div class="align-tools">' +
      [['left', 'Left'], ['hcenter', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'Middle'], ['bottom', 'Bottom'],
        ['hdist', 'Spread across'], ['vdist', 'Spread down'], ['hoop', 'Centre in hoop']].map(function (a) {
        return '<button class="btn small" data-align="' + a[0] + '">' + a[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="row"><label class="field">Thread for all <select id="multiThread"><option value="">—</option>' + threadOpts + '</select></label></div>' +
      '<div class="row"><button class="btn small" id="sfDup">Duplicate</button><button class="btn small danger" id="sfDel">Delete</button>' +
      '<button class="btn small ghost" id="sfNone">Clear selection</button></div>';
    box.querySelectorAll('[data-align]').forEach(function (b) { b.addEventListener('click', function () { align(b.dataset.align); }); });
    $('multiThread').addEventListener('change', function () {
      var v = $('multiThread').value;
      if (v === '') return;
      sl.forEach(function (i) { els()[i].thread = +v; });
      renderLayers(); api.changed();
    });
    $('sfDup').addEventListener('click', duplicate);
    $('sfDel').addEventListener('click', removeSelected);
    $('sfNone').addEventListener('click', function () { select(-1); renderPanel(); api.redraw(); });
  }

  function align(how) {
    var sl = selected();
    var boxes = sl.map(function (i) { return { i: i, b: selBounds(i) }; }).filter(function (o) { return o.b; });
    if (!boxes.length) return;
    var all = boxes.reduce(function (a, o) {
      return { minX: Math.min(a.minX, o.b.minX), maxX: Math.max(a.maxX, o.b.maxX), minY: Math.min(a.minY, o.b.minY), maxY: Math.max(a.maxY, o.b.maxY) };
    }, { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
    var mv = function (o, dx, dy) { var e = els()[o.i]; e.x = round1(e.x + dx); e.y = round1(e.y + dy); };
    if (how === 'hoop') {
      var dx0 = -(all.minX + all.maxX) / 2, dy0 = -(all.minY + all.maxY) / 2;
      boxes.forEach(function (o) { mv(o, dx0, dy0); });
    } else if (how === 'hdist' || how === 'vdist') {
      var h = how === 'hdist';
      boxes.sort(function (a, b) { return h ? (a.b.minX + a.b.maxX) - (b.b.minX + b.b.maxX) : (a.b.minY + a.b.maxY) - (b.b.minY + b.b.maxY); });
      var sizes = boxes.reduce(function (s, o) { return s + (h ? o.b.maxX - o.b.minX : o.b.maxY - o.b.minY); }, 0);
      var span = h ? all.maxX - all.minX : all.maxY - all.minY;
      var gap = boxes.length > 1 ? (span - sizes) / (boxes.length - 1) : 0;
      var at = h ? all.minX : all.minY;
      boxes.forEach(function (o) {
        if (h) mv(o, at - o.b.minX, 0); else mv(o, 0, at - o.b.minY);
        at += (h ? o.b.maxX - o.b.minX : o.b.maxY - o.b.minY) + gap;
      });
    } else {
      boxes.forEach(function (o) {
        var b = o.b;
        if (how === 'left') mv(o, all.minX - b.minX, 0);
        if (how === 'right') mv(o, all.maxX - b.maxX, 0);
        if (how === 'hcenter') mv(o, (all.minX + all.maxX) / 2 - (b.minX + b.maxX) / 2, 0);
        if (how === 'top') mv(o, 0, all.minY - b.minY);
        if (how === 'bottom') mv(o, 0, all.maxY - b.maxY);
        if (how === 'vcenter') mv(o, 0, (all.minY + all.maxY) / 2 - (b.minY + b.maxY) / 2);
      });
    }
    api.changed();
  }

  function checks() {
    var el = cur(), w = $('satinWarn');
    if (!el || !w) return;
    var g = SH.KINDS[el.kind].group;
    var wide = (el.stitch === 'satin' && (g === 'spine' || g === 'line' || g === 'text') && el.width > 9) || (el.stitch === 'split' && el.width > 18) ||
      (el.outline === 'satin' && el.outlineWidth > 9);
    var small = g === 'text' && el.stitch === 'satin' && el.size < 6;
    w.hidden = !wide && !small;
    if (wide) w.textContent = 'This satin is very wide, so its stitches will be long and loose. Use fill (tatami) or reduce the width.';
    else if (small) w.textContent = 'Satin letters under 6 mm tall are hard to sew cleanly. Use triple or running stitch, or make the text bigger.';
    var tw = $('textWarn');
    if (tw) {
      var missing = String(el.text || '').split('').filter(function (ch) { return !OS.font.supported(ch); });
      tw.textContent = missing.length ? 'Not in the font (shown as ?): ' + Array.from(new Set(missing)).join(' ') : '';
    }
  }

  function syncFields() {
    var el = cur();
    if (!el || selected().length > 1) return;
    ['x', 'y', 'rot', 'size', 'width'].forEach(function (k) {
      var a = $('sf_' + k), b = $('sf_' + k + '_n');
      if (a && document.activeElement !== a) a.value = el[k];
      if (b && document.activeElement !== b) b.value = el[k];
    });
  }

  function moveSel(d) {
    var a = els(), j = sel + d;
    if (j < 0 || j >= a.length) return;
    var t = a[sel]; a[sel] = a[j]; a[j] = t;
    select(j);
    renderPanel(); api.changed();
  }

  function duplicate() {
    var sl = selected().slice().sort(function (a, b) { return a - b; });
    if (!sl.length) return;
    var copies = sl.map(function (i) {
      var c = JSON.parse(JSON.stringify(els()[i]));
      c.id = SH.makeElement(c.kind).id;
      c.x = round1(c.x + 8); c.y = round1(c.y + 8);
      return c;
    });
    var start = els().length;
    copies.forEach(function (c) { els().push(c); });
    multi = copies.map(function (c, k) { return start + k; });
    sel = multi[multi.length - 1];
    renderPanel(); api.changed();
  }

  function removeSelected() {
    var sl = selected().slice().sort(function (a, b) { return b - a; });
    sl.forEach(function (i) { els().splice(i, 1); });
    select(-1);
    renderPanel(); api.changed();
  }

  function renderLayers() {
    var a = els(), th = S().threads;
    $('layerList').innerHTML = a.length ? a.map(function (el, i) {
      var t = th[el.thread] || {};
      var rep = el.repeat && el.repeat.type !== 'none'
        ? ' · ' + ({ radial: '×' + el.repeat.count + ' around', mirror: 'mirrored', linear: '×' + el.repeat.count + ' in a row' })[el.repeat.type] : '';
      var name = el.kind === 'text' ? '“' + api.esc(String(el.text || '').slice(0, 18)) + '”' : SH.KINDS[el.kind].label;
      var inMulti = multi.indexOf(i) >= 0;
      return '<div class="layer' + (i === sel ? ' on' : '') + (inMulti && multi.length > 1 ? ' multi' : '') + '" data-i="' + i + '" role="button" tabindex="0">' +
        '<input type="checkbox" class="pick" aria-label="Select layer ' + (i + 1) + '"' + (inMulti ? ' checked' : '') + '>' +
        '<span class="num">' + (i + 1) + '</span><i style="background:' + api.esc(t.hex || '#333') + '"></i>' +
        name + ' <span class="hint">' + STITCH_LABELS[el.stitch] + rep + '</span></div>';
    }).join('') : '<p class="hint">No shapes yet.</p>';
    $('layerList').querySelectorAll('.layer').forEach(function (row) {
      var i = +row.dataset.i;
      row.querySelector('.pick').addEventListener('click', function (e) {
        e.stopPropagation();
        select(i, true);
        renderPanel(); api.redraw();
      });
      row.addEventListener('click', function () { select(i); renderPanel(); api.redraw(); });
      row.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); renderPanel(); api.redraw(); } });
    });
  }

  function addShape(kind) {
    var el = SH.makeElement(kind, { thread: Math.min(S().threads.length - 1, Math.max(0, cur() ? cur().thread : 0)) });
    if (viewBox) { el.x = round1(viewBox.cx); el.y = round1(viewBox.cy); }
    els().push(el);
    select(els().length - 1);
    renderPanel();
    api.changed();
  }

  function importSvg(file) {
    file.text().then(function (txt) {
      var r = OS.svgImport.read(txt);
      var size = $('svgSize') ? +$('svgSize').value : 80; // longest side in mm; resize afterwards with the handles
      var out = OS.svgImport.toElements(r.items, { width: size || 80, threads: S().threads, maxThreads: api.maxThreads });
      if (!out.elements.length) { api.toast('No shapes found in that SVG.' + (r.skippedText ? ' Convert text to paths first.' : '')); return; }
      S().threads = out.threads;
      var start = els().length;
      out.elements.forEach(function (e) { els().push(e); });
      multi = out.elements.map(function (e, k) { return start + k; });
      sel = multi[multi.length - 1];
      viewBox = null;
      api.threadsChanged();
      renderPanel();
      api.changed();
      api.toast('Imported ' + out.elements.length + ' shape' + (out.elements.length === 1 ? '' : 's') +
        (out.added ? ', ' + out.added + ' new thread' + (out.added === 1 ? '' : 's') : '') +
        (r.skippedText ? '. Text in the SVG was skipped: convert it to paths, or use a Text shape.' : '.'));
    }).catch(function (e) { api.toast('Could not import that SVG: ' + e.message); });
  }

  function init(a) {
    api = a;
    var addHtml = Object.keys(SH.KINDS).filter(function (k) { return !SH.KINDS[k].hidden; }).map(function (k) {
      return '<button class="rail-btn" data-kind="' + k + '" title="Add ' + SH.KINDS[k].label.toLowerCase() + '">' +
        '<svg class="ic"><use href="#i-' + k + '"/></svg><span>' + SH.KINDS[k].label + '</span></button>';
    }).join('');
    ['addShapes', 'addShapesSheet'].forEach(function (id) {
      $(id).innerHTML = addHtml;
      $(id).querySelectorAll('[data-kind]').forEach(function (b) {
        b.addEventListener('click', function () { addShape(b.dataset.kind); $('addSheet').hidden = true; });
      });
    });
    ['svgFile', 'svgFile2', 'svgFileMenu'].forEach(function (id) {
      var inp = $(id);
      if (!inp) return;
      inp.addEventListener('change', function (e) {
        var f = e.target.files[0];
        $('addSheet').hidden = true;
        if (f) importSvg(f);
        e.target.value = '';
      });
    });
    $('fabAdd').addEventListener('click', function () { $('addSheet').hidden = !$('addSheet').hidden; });
    $('toolSelect').addEventListener('click', function () { select(-1); renderPanel(); api.redraw(); });
    $('sortByColour').addEventListener('click', function () {
      var arr = els(), first = {};
      arr.forEach(function (el, i) { if (!(el.thread in first)) first[el.thread] = i; });
      var selectedEls = selected().map(function (i) { return arr[i]; });
      var primary = cur();
      arr.sort(function (p, q) { return first[p.thread] - first[q.thread]; });
      multi = selectedEls.map(function (e) { return arr.indexOf(e); });
      sel = primary ? arr.indexOf(primary) : -1;
      renderPanel(); api.changed();
      api.toast('Shapes grouped by thread — fewer colour changes.');
    });
    $('loadExample').addEventListener('click', function () {
      S().shapes.elements = SH.defaults().elements;
      select(-1); viewBox = null; renderPanel(); api.changed();
    });
    $('zoomHoop').addEventListener('click', function () {
      showHoop = !showHoop; viewBox = null;
      $('zoomHoop').classList.toggle('on', showHoop);
      $('zoomHoop').title = showHoop ? 'Zoom to the design' : 'Show whole hoop';
      api.redraw();
    });
    $('zoomIn').addEventListener('click', function () { zoomBy(1 / 1.3); });
    $('zoomOut').addEventListener('click', function () { zoomBy(1.3); });
    $('zoomFit').addEventListener('click', function () { viewBox = null; api.redraw(); });
    var cv = $('preview');
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    renderPanel();
  }

  OS.shapeEditor = {
    init: init, view: view, overlay: overlay, key: key,
    refresh: function () {
      multi = multi.filter(function (i) { return i < els().length; });
      if (sel >= els().length) sel = multi.length ? multi[multi.length - 1] : -1;
      renderPanel();
    },
    deselect: function () { select(-1); viewBox = null; }
  };
})();
