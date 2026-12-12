/*
 * Open Stitch — Shapes mode editor.
 *
 * Canvas: click to select, Shift-click to add, drag on empty space to select
 * an area, drag to move, handles to rotate / resize / stretch, double-click
 * text to edit it in place, right-click or long-press for a shape menu.
 * Pan with the Pan tool, Space + drag, the middle button or one finger;
 * zoom with the wheel, pinch or + / − / 0.
 * Panel: grouped properties with colour swatches, layers, SVG import.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, SH = OS.shapes, G = OS.geometry;
  var $ = function (id) { return document.getElementById(id); };
  function t(s, v) { return OS.i18n ? OS.i18n.t(s, v) : s; }

  var api = null;
  var sel = -1;             // primary selected element
  var multi = [];           // all selected elements (includes sel)
  var drag = null;
  var showHoop = false;     // false: zoom to the design
  var viewBox = null;       // user zoom / pan, null = automatic
  var lastView = null;
  var pointers = {};
  var hoverEl = -1;
  var tool = 'select';      // 'select' or 'hand'
  var spaceDown = false;
  var longPress = null;
  var openGroups = { shape: true, position: false, fill: true, outline: false, repeat: false, band: true };

  var STITCH_LABELS = {
    split: 'Split satin (with vein)', satin: 'Satin', tatami: 'Fill (tatami)',
    run: 'Running / outline only', bean: 'Triple line', cross: 'Cross-stitch'
  };
  var BLUE = '#2f6fed';

  function S() { return api.state(); }
  function els() { return S().shapes.elements; }
  function cur() { return els()[sel] || null; }
  function selected() { return multi.filter(function (i) { return els()[i]; }); }
  function snapOn() { return $('snapGrid') && $('snapGrid').checked; }
  function snap(v) { return snapOn() ? Math.round(v * 2) / 2 : round1(v); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function kindLabel(el) { return t(SH.KINDS[el.kind].label); }

  function select(i, add) {
    if (i < 0) { sel = -1; multi = []; announce(); return; }
    if (add) {
      var p = multi.indexOf(i);
      if (p >= 0) { multi.splice(p, 1); sel = multi.length ? multi[multi.length - 1] : -1; announce(); return; }
      multi.push(i); sel = i; announce(); return;
    }
    sel = i; multi = [i];
    announce();
  }

  function announce() {
    var live = $('live');
    if (!live) return;
    var sl = selected();
    if (!sl.length) live.textContent = t('Nothing selected');
    else if (sl.length > 1) live.textContent = t('{n} shapes selected', { n: sl.length });
    else {
      var el = cur();
      live.textContent = t('{kind} selected, {n} of {total}', { kind: el.kind === 'text' ? '“' + el.text + '”' : kindLabel(el), n: sel + 1, total: els().length });
    }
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

  function visibleBox() {
    var tr = api.transform(), cv = $('preview');
    var w = cv.clientWidth, h = cv.clientHeight;
    var x0 = (0 - tr.ox) / tr.scale, x1 = (w - tr.ox) / tr.scale, y0 = (0 - tr.oy) / tr.scale, y1 = (h - tr.oy) / tr.scale;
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

  /* ---------- geometry of the selection ---------- */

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

  function stretchable(el) {
    var g = SH.KINDS[el.kind].group;
    return g === 'area' || g === 'spine';
  }

  // handle positions in mm (world); side handles follow the shape's own axes
  function handlePositions(tr) {
    var el = cur();
    if (!el || selected().length !== 1) return null;
    var b = selBounds(sel);
    if (!b) return null;
    var pad = 6 / tr.scale;
    var out = {
      box: b,
      scale: [b.maxX + pad, b.maxY + pad],
      rotate: [(b.minX + b.maxX) / 2, b.minY - 26 / tr.scale],
      centre: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]
    };
    if (stretchable(el)) {
      var a = (el.rot || 0) * Math.PI / 180, ux = [Math.cos(a), Math.sin(a)], uy = [-Math.sin(a), Math.cos(a)];
      var c = out.centre;
      // reach of the box along each local axis
      var hx = Math.abs((b.maxX - b.minX) / 2 * ux[0]) + Math.abs((b.maxY - b.minY) / 2 * ux[1]);
      var hy = Math.abs((b.maxX - b.minX) / 2 * uy[0]) + Math.abs((b.maxY - b.minY) / 2 * uy[1]);
      out.sideX = [c[0] + ux[0] * (hx + pad), c[1] + ux[1] * (hx + pad)];
      out.sideY = [c[0] + uy[0] * (hy + pad), c[1] + uy[1] * (hy + pad)];
      out.ux = ux; out.uy = uy;
    }
    return out;
  }

  /* ---------- overlay ---------- */

  function outlineHit(ctx, X, Y, h) {
    ctx.beginPath();
    (h.rings || []).forEach(function (r) {
      r.forEach(function (p, i) { if (i) ctx.lineTo(X(p[0]), Y(p[1])); else ctx.moveTo(X(p[0]), Y(p[1])); });
      ctx.closePath();
    });
    if (h.line) h.line.forEach(function (p, i) { if (i) ctx.lineTo(X(p[0]), Y(p[1])); else ctx.moveTo(X(p[0]), Y(p[1])); });
    ctx.stroke();
  }

  function overlay(ctx, X, Y, scale) {
    var v = lastView || view();
    var res = api.result();
    ctx.save();
    ctx.strokeStyle = 'rgba(120,110,100,0.45)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1;
    ctx.strokeRect(X(-v.hoop.w / 2), Y(-v.hoop.h / 2), v.hoop.w * scale, v.hoop.h * scale);
    ctx.strokeStyle = 'rgba(120,110,100,0.22)';
    ctx.beginPath();
    ctx.moveTo(X(0), Y(-5000)); ctx.lineTo(X(0), Y(5000));
    ctx.moveTo(X(-5000), Y(0)); ctx.lineTo(X(5000), Y(0));
    ctx.stroke();
    ctx.setLineDash([]);

    var sl = selected();
    // hover highlight
    if (res && res.hits && hoverEl >= 0 && sl.indexOf(hoverEl) < 0 && !drag) {
      ctx.strokeStyle = 'rgba(47,111,237,0.45)';
      ctx.lineWidth = 2;
      res.hits.forEach(function (h) { if (h.el === hoverEl) outlineHit(ctx, X, Y, h); });
    }
    if (sl.length && res && res.hits) {
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      res.hits.forEach(function (h) {
        if (sl.indexOf(h.el) < 0) return;
        ctx.strokeStyle = h.el === sel ? BLUE : 'rgba(47,111,237,0.55)';
        outlineHit(ctx, X, Y, h);
      });
      ctx.setLineDash([]);
      var el = cur();
      if (el && sl.length === 1) {
        var hp = handlePositions({ scale: scale });
        if (hp) {
          ctx.strokeStyle = 'rgba(47,111,237,0.5)';
          ctx.lineWidth = 1;
          ctx.strokeRect(X(hp.box.minX), Y(hp.box.minY), (hp.box.maxX - hp.box.minX) * scale, (hp.box.maxY - hp.box.minY) * scale);
          ctx.beginPath(); ctx.moveTo(X(hp.centre[0]), Y(hp.box.minY)); ctx.lineTo(X(hp.rotate[0]), Y(hp.rotate[1])); ctx.stroke();
          handleDot(ctx, X(hp.scale[0]), Y(hp.scale[1]), 'square');
          handleDot(ctx, X(hp.rotate[0]), Y(hp.rotate[1]), 'round');
          if (hp.sideX) {
            handleDot(ctx, X(hp.sideX[0]), Y(hp.sideX[1]), 'bar');
            handleDot(ctx, X(hp.sideY[0]), Y(hp.sideY[1]), 'bar');
          }
        }
        ctx.fillStyle = BLUE;
        ctx.beginPath(); ctx.arc(X(el.x), Y(el.y), 3.5, 0, Math.PI * 2); ctx.fill();
        if (el.kind === 'curve') handles(el).forEach(function (p) { handleDot(ctx, X(p[0]), Y(p[1]), 'round'); });
      }
    }
    ctx.restore();
  }

  function handleDot(ctx, x, y, shape) {
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (shape === 'square') ctx.rect(x - 7, y - 7, 14, 14);
    else if (shape === 'bar') ctx.rect(x - 5, y - 5, 10, 10);
    else ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  function handles(el) { return G.place(el.ctrl, { x: el.x, y: el.y, rot: el.rot }); }
  function toLocal(el, p) {
    var q = G.rotate([p[0] - el.x, p[1] - el.y], -(el.rot || 0) * Math.PI / 180);
    return [round1(q[0]), round1(q[1])];
  }

  /* ---------- canvas interaction ---------- */

  function toMm(ev) {
    var cv = $('preview'), r = cv.getBoundingClientRect(), tr = api.transform();
    return [(ev.clientX - r.left - tr.ox) / tr.scale, (ev.clientY - r.top - tr.oy) / tr.scale];
  }
  function toPx(p) { var tr = api.transform(); return [tr.ox + p[0] * tr.scale, tr.oy + p[1] * tr.scale]; }
  function near(a, b, px, tr) { return Math.hypot(a[0] - b[0], a[1] - b[1]) * tr.scale < px; }
  function hitAt(p) {
    var res = api.result(), tr = api.transform();
    return res && res.hits ? SH.hitTest(res.hits, p, 10 / tr.scale) : -1;
  }

  function onDown(ev) {
    if (!api.isShapes()) return;
    hideCtx();
    commitInline();
    pointers[ev.pointerId] = [ev.clientX, ev.clientY];
    var ids = Object.keys(pointers);
    cancelLongPress();
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      drag = { type: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vb: viewBox || visibleBox() };
      capture(ev);
      return;
    }
    if (ev.button === 2) return; // context menu handles it
    var p = toMm(ev), tr = api.transform();
    // pan: Pan tool, Space, middle button
    if (tool === 'hand' || spaceDown || ev.button === 1) { startPan(ev); return; }
    var el = cur();
    var hp = handlePositions(tr);
    if (hp && near(hp.scale, p, 14, tr)) {
      drag = { type: 'scale', c: hp.centre, d0: Math.max(0.5, G.dist(hp.centre, p)), el: JSON.parse(JSON.stringify(el)), view: view() };
      capture(ev); return;
    }
    if (hp && hp.sideX && near(hp.sideX, p, 12, tr)) {
      drag = { type: 'stretch', axis: 'x', u: hp.ux, c: hp.centre, d0: proj(p, hp.centre, hp.ux), el: JSON.parse(JSON.stringify(el)), view: view() };
      capture(ev); return;
    }
    if (hp && hp.sideY && near(hp.sideY, p, 12, tr)) {
      drag = { type: 'stretch', axis: 'y', u: hp.uy, c: hp.centre, d0: proj(p, hp.centre, hp.uy), el: JSON.parse(JSON.stringify(el)), view: view() };
      capture(ev); return;
    }
    if (hp && near(hp.rotate, p, 14, tr)) {
      drag = { type: 'rotate', c: [el.x, el.y], a0: Math.atan2(p[1] - el.y, p[0] - el.x), rot0: el.rot || 0, view: view() };
      capture(ev); return;
    }
    if (el && el.kind === 'curve' && selected().length === 1) {
      var hs = handles(el);
      for (var i = 0; i < hs.length; i++) {
        if (near(hs[i], p, 16, tr)) { drag = { type: 'handle', i: i, view: view() }; capture(ev); return; }
      }
    }
    var hit = hitAt(p);
    var additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    if (hit < 0) {
      if (ev.pointerType === 'touch') {
        // one finger on empty space: pan (two fingers zoom)
        if (!additive) { select(-1); renderPanel(); }
        startPan(ev);
        return;
      }
      if (!additive) select(-1);
      renderPanel();
      drag = { type: 'marquee', start: [ev.clientX, ev.clientY], p0: p, additive: additive, base: multi.slice(), view: view() };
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
        orig: selected().map(function (k) { return { i: k, x: els()[k].x, y: els()[k].y }; })
      };
      capture(ev);
      if (ev.pointerType === 'touch') {
        var cx = ev.clientX, cy = ev.clientY;
        longPress = setTimeout(function () {
          if (drag && drag.type === 'move' && !drag.moved) { drag = null; showCtx(cx, cy, hit); }
        }, 550);
      }
    }
    api.redraw();
  }

  function proj(p, c, u) { return Math.max(0.5, Math.abs((p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1])); }

  function startPan(ev) {
    drag = { type: 'pan', start: [ev.clientX, ev.clientY], vb: viewBox || visibleBox(), moved: false };
    capture(ev);
    $('preview').style.cursor = 'grabbing';
  }

  function capture(ev) {
    ev.preventDefault();
    try { $('preview').setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  }
  function cancelLongPress() { if (longPress) { clearTimeout(longPress); longPress = null; } }

  var raf = null;
  function regen() {
    if (!raf) raf = requestAnimationFrame(function () { raf = null; api.regenerateNow(); syncFields(); });
  }

  var hoverRaf = null;
  function onMove(ev) {
    if (pointers[ev.pointerId]) pointers[ev.pointerId] = [ev.clientX, ev.clientY];
    if (api.isShapes() && api.cursor) api.cursor(toMm(ev));
    if (!drag) {
      // hover highlight (mouse only)
      if (ev.pointerType === 'mouse' && api.isShapes() && !hoverRaf) {
        var mm = toMm(ev);
        hoverRaf = requestAnimationFrame(function () {
          hoverRaf = null;
          var h = hitAt(mm);
          $('preview').style.cursor = tool === 'hand' || spaceDown ? 'grab' : h >= 0 ? 'move' : 'default';
          if (h !== hoverEl) { hoverEl = h; api.redraw(); }
        });
      }
      return;
    }
    var tr = api.transform();
    if (drag.type === 'pinch') {
      var ids = Object.keys(pointers);
      if (ids.length < 2) return;
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      var f = drag.d0 / d;
      viewBox = {
        cx: drag.vb.cx - (m[0] - drag.m0[0]) / tr.scale, cy: drag.vb.cy - (m[1] - drag.m0[1]) / tr.scale,
        hw: Math.max(3, drag.vb.hw * f), hh: Math.max(3, drag.vb.hh * f)
      };
      api.redraw();
      return;
    }
    if (drag.type === 'pan') {
      var dx = (ev.clientX - drag.start[0]) / tr.scale, dy = (ev.clientY - drag.start[1]) / tr.scale;
      if (Math.abs(ev.clientX - drag.start[0]) + Math.abs(ev.clientY - drag.start[1]) > 3) drag.moved = true;
      if (drag.moved) {
        viewBox = { cx: drag.vb.cx - dx, cy: drag.vb.cy - dy, hw: drag.vb.hw, hh: drag.vb.hh };
        api.redraw();
      }
      return;
    }
    if (drag.type === 'marquee') {
      var r = $('canvasWrap').getBoundingClientRect();
      var x0 = Math.min(drag.start[0], ev.clientX) - r.left, y0 = Math.min(drag.start[1], ev.clientY) - r.top;
      var w = Math.abs(ev.clientX - drag.start[0]), h = Math.abs(ev.clientY - drag.start[1]);
      var mq = $('marquee');
      mq.hidden = w + h < 4;
      mq.style.left = x0 + 'px'; mq.style.top = y0 + 'px'; mq.style.width = w + 'px'; mq.style.height = h + 'px';
      drag.p1 = toMm(ev);
      return;
    }
    var p = toMm(ev), el = cur();
    if (!el) return;
    if (drag.type === 'move') {
      var mx = p[0] - drag.start[0], my = p[1] - drag.start[1];
      if (Math.abs(mx) + Math.abs(my) > 0.3) { drag.moved = true; cancelLongPress(); }
      if (!drag.moved) return;
      drag.orig.forEach(function (o) { var e = els()[o.i]; e.x = snap(o.x + mx); e.y = snap(o.y + my); });
    } else if (drag.type === 'handle') {
      el.ctrl[drag.i] = toLocal(el, p);
    } else if (drag.type === 'rotate') {
      var ang = Math.atan2(p[1] - drag.c[1], p[0] - drag.c[0]);
      var rr = drag.rot0 + (ang - drag.a0) * 180 / Math.PI;
      rr = ((rr + 540) % 360) - 180;
      el.rot = snapOn() ? Math.round(rr / 5) * 5 : Math.round(rr);
    } else if (drag.type === 'scale') {
      applyScale(el, drag.el, Math.max(0.05, G.dist(drag.c, p) / drag.d0));
    } else if (drag.type === 'stretch') {
      var f2 = Math.max(0.05, proj(p, drag.c, drag.u) / drag.d0);
      var key = drag.axis === 'x' ? 'size' : 'width';
      el[key] = Math.max(0.5, Math.round(drag.el[key] * f2 * 10) / 10);
    }
    regen();
  }

  // Resize an element by factor f, starting from a copy of its original values.
  function applyScale(el, orig, f) {
    var g = SH.KINDS[el.kind].group;
    var r2 = function (v) { return Math.max(0.5, Math.round(v * f * 10) / 10); };
    if (el.kind === 'curve') {
      el.ctrl = orig.ctrl.map(function (q) { return [round1(q[0] * f), round1(q[1] * f)]; });
    } else if (g === 'band') {
      el.cell = Math.max(0.8, Math.round(orig.cell * f * 20) / 20);
    } else if (g === 'text' || g === 'line') {
      el.size = r2(orig.size);
    } else {
      el.size = r2(orig.size);
      el.width = r2(orig.width);
    }
  }

  function onUp(ev) {
    delete pointers[ev.pointerId];
    cancelLongPress();
    $('preview').style.cursor = '';
    if (!drag) return;
    var d = drag;
    drag = null;
    if (d.type === 'marquee') {
      $('marquee').hidden = true;
      if (d.p1) {
        var box = { minX: Math.min(d.p0[0], d.p1[0]), maxX: Math.max(d.p0[0], d.p1[0]), minY: Math.min(d.p0[1], d.p1[1]), maxY: Math.max(d.p0[1], d.p1[1]) };
        var hitList = [];
        els().forEach(function (e, i) {
          var b = selBounds(i);
          if (b && b.minX >= box.minX && b.maxX <= box.maxX && b.minY >= box.minY && b.maxY <= box.maxY) hitList.push(i);
        });
        multi = d.additive ? d.base.concat(hitList.filter(function (i) { return d.base.indexOf(i) < 0; })) : hitList;
        sel = multi.length ? multi[multi.length - 1] : -1;
        announce();
        renderPanel();
      }
      api.redraw();
      return;
    }
    var wasView = d.type === 'pan' || d.type === 'pinch';
    var moved = d.type !== 'move' || d.moved;
    if (!wasView && moved) api.changed();
    api.redraw();
  }

  function onWheel(ev) {
    if (!api.isShapes()) return;
    ev.preventDefault();
    zoomBy(ev.deltaY > 0 ? 1.15 : 1 / 1.15, toMm(ev));
  }

  /* ---------- context menu ---------- */

  function showCtx(clientX, clientY, idx) {
    if (idx >= 0 && multi.indexOf(idx) < 0) { select(idx); renderPanel(); api.redraw(); }
    var sl = selected();
    if (!sl.length) return;
    var el = cur();
    var items = [];
    if (sl.length === 1 && el.kind === 'text') items.push(['edit', 'i-text', t('Edit text')]);
    if (sl.length === 1 && el.kind === 'band') items.push(['paint', 'i-brush', t('Paint motif')]);
    items.push(['dup', 'i-copy', t('Duplicate')], ['up', 'i-chevron', t('Sew earlier')], ['down', 'i-chevron', t('Sew later')], ['del', 'i-trash', t('Delete')]);
    var m = $('ctxMenu');
    m.innerHTML = items.map(function (it) {
      return '<button role="menuitem" data-c="' + it[0] + '"><svg class="ic"><use href="#' + it[1] + '"/></svg>' + it[2] + '</button>';
    }).join('') + '<hr><div class="menu-label">' + t('Colour') + '</div><div class="sw-row"></div>';
    var row = OS.colors.swatchRow(S().threads, sl.length === 1 ? el.thread : -1, function (i) {
      sl.forEach(function (k) { els()[k].thread = i; });
      hideCtx(); renderPanel(); api.changed();
    }, t('Colour'));
    m.querySelector('.sw-row').appendChild(row);
    m.hidden = false;
    var wr = $('stage').getBoundingClientRect();
    var x = Math.min(clientX - wr.left, wr.width - m.offsetWidth - 8), y = Math.min(clientY - wr.top, wr.height - m.offsetHeight - 8);
    m.style.left = Math.max(8, x) + 'px'; m.style.top = Math.max(8, y) + 'px';
    m.querySelectorAll('[data-c]').forEach(function (b) {
      b.addEventListener('click', function () {
        hideCtx();
        var c = b.dataset.c;
        if (c === 'edit') startInline(sel);
        else if (c === 'paint') api.editBand(cur());
        else if (c === 'dup') duplicate();
        else if (c === 'up') moveSel(-1);
        else if (c === 'down') moveSel(1);
        else if (c === 'del') removeSelected();
      });
    });
    var first = m.querySelector('button');
    if (first) first.focus();
  }
  function hideCtx() { var m = $('ctxMenu'); if (m) m.hidden = true; }

  /* ---------- inline text editing ---------- */

  var inlineIdx = -1;
  function startInline(idx) {
    var el = els()[idx];
    if (!el || el.kind !== 'text') return;
    var b = selBounds(idx);
    if (!b) return;
    var inp = $('inlineText');
    var tl = toPx([b.minX, b.minY]), br = toPx([b.maxX, b.maxY]);
    inp.value = el.text;
    inp.hidden = false;
    inp.style.left = Math.max(8, tl[0]) + 'px';
    inp.style.top = Math.max(8, (tl[1] + br[1]) / 2 - 17) + 'px';
    inp.style.width = Math.max(140, br[0] - tl[0]) + 'px';
    inlineIdx = idx;
    inp.focus(); inp.select();
  }
  function commitInline() {
    var inp = $('inlineText');
    if (!inp || inp.hidden || inlineIdx < 0) return;
    var el = els()[inlineIdx];
    inp.hidden = true;
    if (el && el.kind === 'text' && el.text !== inp.value) { el.text = inp.value; renderPanel(); api.changed(); }
    inlineIdx = -1;
  }

  /* ---------- keyboard ---------- */

  function setTool(tl) {
    tool = tl;
    $('toolSelect').classList.toggle('on', tl === 'select');
    $('toolHand').classList.toggle('on', tl === 'hand');
  }

  function key(e) {
    if (!e.ctrlKey && !e.metaKey) {
      if (e.key === '+' || e.key === '=') { zoomBy(1 / 1.3); return; }
      if (e.key === '-' || e.key === '_') { zoomBy(1.3); return; }
      if (e.key === '0') { viewBox = null; api.redraw(); return; }
      if (e.key === 'h' || e.key === 'H') { setTool('hand'); return; }
      if (e.key === 'v' || e.key === 'V') { setTool('select'); return; }
      if (e.key === ']' || e.key === '[') {
        var n = els().length;
        if (!n) return;
        var next = sel < 0 ? 0 : (sel + (e.key === ']' ? 1 : -1) + n) % n;
        select(next); renderPanel(); api.redraw();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'F2') && cur() && cur().kind === 'text') { e.preventDefault(); startInline(sel); return; }
      if (e.key === 'ContextMenu' && cur()) {
        var b = selBounds(sel), r = $('preview').getBoundingClientRect(), pp = toPx([b.maxX, b.minY]);
        showCtx(r.left + pp[0], r.top + pp[1], sel);
        return;
      }
    }
    var sl = selected();
    if (e.key === 'Escape') { select(-1); hideCtx(); renderPanel(); api.redraw(); return; }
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
    var lbl = t(spec.label);
    if (spec.type === 'swatch') return '<div class="field wide">' + lbl + '<div id="' + id + '"></div></div>';
    if (spec.type === 'button') return '<div class="field wide"><button class="btn small" id="' + id + '"><svg class="ic"><use href="#' + spec.icon + '"/></svg>' + lbl + '</button></div>';
    var h = '<label class="field' + (spec.grow ? ' grow' : '') + (spec.type === 'text' ? ' wide' : '') + '">' + lbl;
    if (spec.type === 'select') {
      h += '<select id="' + id + '">' + spec.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + t(o[1]) + '</option>';
      }).join('') + '</select>';
    } else if (spec.type === 'check') {
      return '<label class="check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + lbl + '</label>';
    } else if (spec.type === 'text') {
      h += '<input type="text" id="' + id + '" maxlength="200" value="' + api.esc(v == null ? '' : v) + '">';
    } else if (spec.type === 'range') {
      h += '<span class="range-row"><input type="range" id="' + id + '" min="' + spec.min + '" max="' + spec.max + '" step="' + spec.step + '" value="' + v + '" aria-label="' + api.esc(lbl) + '">' +
        '<input type="number" id="' + id + '_n" min="' + spec.min + '" max="' + spec.max + '" step="' + spec.step + '" value="' + v + '" aria-label="' + api.esc(lbl) + '"></span>';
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
    var rt = (el.repeat || {}).type;
    var L = [];
    if (g === 'band') {
      L.push(
        { key: 'paint', label: 'Paint motif on the canvas', type: 'button', icon: 'i-brush', group: 'band' },
        { key: 'repeats', label: 'Repeats', type: 'range', min: 1, max: 60, step: 1, group: 'band' },
        { key: 'cell', label: 'Cross size (mm)', type: 'range', min: 1, max: 6, step: 0.1, group: 'band' },
        { key: 'gap', label: 'Gap (squares)', type: 'range', min: 0, max: 20, step: 1, group: 'band', expert: true },
        { key: 'split', label: 'Split diagonals at the centre', type: 'check', group: 'band', expert: true },
        { key: 'mirrorAlternate', label: 'Mirror every second repeat', type: 'check', group: 'band', expert: true },
        { key: 'cycle.enabled', label: 'Change colour on each repeat', type: 'check', group: 'band', rerender: true },
        { key: 'frameType', label: 'Top & bottom frame', type: 'select', group: 'band', rerender: true, options: [['none', 'None'], ['line', 'Running line'], ['triple', 'Triple (bean) line'], ['cross', 'Row of crosses'], ['checker', 'Dotted crosses']] }
      );
      if (el.frameType && el.frameType !== 'none') L.push({ key: 'frameThread', label: 'Frame colour', type: 'swatch', group: 'band' });
      if (el.cycle && el.cycle.enabled) L.push({ key: 'cycle.seq', label: 'Colour order (tap in order)', type: 'sequence', group: 'band' });
    } else {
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
      if (g === 'text') {
        L.push({ key: 'text', label: 'Text', type: 'text', group: 'shape' });
        L.push({ key: 'fontStyle', label: 'Lettering style', type: 'select', group: 'shape', options: [['block', 'Block'], ['serif', 'Serif'], ['italic', 'Italic']] });
      }
      L.push({ key: 'thread', label: 'Colour', type: 'swatch', group: 'shape' });
      L.push({ key: 'stitch', label: 'Stitch', type: 'select', grow: true, rerender: true, group: 'shape', options: K.stitches.map(function (s) { return [s, STITCH_LABELS[s]]; }) });
      if (el.kind !== 'curve') L.push({ key: 'size', label: sizeLabel, type: 'range', min: g === 'text' ? 3 : 2, max: g === 'text' ? 80 : 300, step: 0.5, group: 'shape' });
      var showWidth = !((g === 'text' || g === 'line') && el.stitch !== 'satin');
      if (showWidth) L.push({ key: 'width', label: widthLabel, type: 'range', min: 0.5, max: g === 'line' || g === 'text' ? 10 : 300, step: 0.1, group: 'shape' });
      if (g === 'text') {
        L.push({ key: 'arc', label: 'Arc radius (mm, 0 = straight)', type: 'range', min: -300, max: 300, step: 1, group: 'shape' });
        L.push({ key: 'spacing', label: 'Letter spacing (mm)', type: 'range', min: -3, max: 15, step: 0.1, group: 'shape', expert: true });
        L.push({ key: 'kerning', label: 'Kerning (fit letter pairs like AV, To)', type: 'check', group: 'shape', expert: true });
      }
      if (g === 'spine') L.push({ key: 'bend', label: 'Bend', type: 'range', min: -1, max: 1, step: 0.05, group: 'shape', expert: true });
      if (el.kind === 'star') L.push({ key: 'points', label: 'Points', type: 'range', min: 3, max: 16, step: 1, group: 'shape' });
      if (el.kind === 'spiral') L.push({ key: 'turns', label: 'Turns', type: 'range', min: 0.25, max: 5, step: 0.25, group: 'shape' });
      if (g === 'line' && el.stitch === 'satin') L.push({ key: 'taper', label: 'Taper the ends', type: 'check', group: 'shape', expert: true });
      if (filled) L.push({ key: 'angle', label: 'Stitch angle (°)', type: 'range', min: -90, max: 90, step: 5, group: 'fill', expert: true });
      if (hasRings) {
        L.push({ key: 'outline', label: 'Outline', type: 'select', rerender: true, group: 'outline', options: [['none', 'None'], ['run', 'Running'], ['bean', 'Triple'], ['satin', 'Satin border']] });
        if (el.outline && el.outline !== 'none') {
          L.push({ key: 'outlineThread', label: 'Outline colour', type: 'swatch', group: 'outline' });
          if (el.outline === 'satin') L.push({ key: 'outlineWidth', label: 'Border width (mm)', type: 'range', min: 0.8, max: 5, step: 0.1, group: 'outline' });
        }
      }
    }
    L.push({ key: 'rot', label: 'Rotation (°)', type: 'range', min: -180, max: 180, step: 1, group: 'position' });
    L.push({ key: 'x', label: 'X (mm)', type: 'number', step: 0.5, group: 'position', expert: true }, { key: 'y', label: 'Y (mm)', type: 'number', step: 0.5, group: 'position', expert: true });
    L.push({ key: 'repeat.type', label: 'Repeat', type: 'select', rerender: true, group: 'repeat', expert: true, options: [['none', 'No repeat'], ['radial', 'Around the centre'], ['mirror', 'Mirror left / right'], ['linear', 'In a row']] });
    if (rt === 'radial' || rt === 'linear') L.push({ key: 'repeat.count', label: 'Copies', type: 'range', min: 2, max: 36, step: 1, group: 'repeat' });
    if (rt === 'linear') L.push({ key: 'repeat.dx', label: 'Step X (mm)', type: 'number', step: 0.5, group: 'repeat', expert: true }, { key: 'repeat.dy', label: 'Step Y (mm)', type: 'number', step: 0.5, group: 'repeat', expert: true });
    if (api.easy()) L = L.filter(function (sp) { return !sp.expert; });
    return L;
  }

  var GROUPS = [['band', 'Cross-stitch band'], ['shape', 'Shape & stitch'], ['fill', 'Fill'], ['outline', 'Outline'], ['position', 'Position'], ['repeat', 'Repeat']];
  var STRING_KEYS = { fontStyle: true, stitch: 1, outline: 1, 'repeat.type': 1, text: 1, frameType: 1 };

  function renderPanel() {
    var box = $('shapeProps');
    var sl = selected();
    renderLayers();
    if (sl.length > 1) { renderMulti(box, sl); return; }
    var el = cur();
    if (!el) {
      box.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-select"/></svg><div><b>' + t('Nothing selected') + '</b></div>' +
        '<div>' + t(window.innerWidth <= 860 ? 'Tap a shape on the canvas to edit it, or add one with the + button.' : 'Click a shape on the canvas to edit it, or add one from the tool bar.') + '</div></div>';
      return;
    }
    var L = specs(el);
    var html = '<div class="prop-head"><b>' + (el.kind === 'text' ? api.esc('“' + el.text + '”') : kindLabel(el)) + '</b> <span class="hint">' + t('#{n} in sewing order', { n: sel + 1 }) + '</span></div>';
    GROUPS.forEach(function (gr) {
      var items = L.filter(function (sp) { return sp.group === gr[0]; });
      if (!items.length) return;
      html += '<details class="group" data-g="' + gr[0] + '"' + (openGroups[gr[0]] ? ' open' : '') + '><summary>' + t(gr[1]) + '</summary><div class="row">';
      items.forEach(function (sp) { html += sp.type === 'sequence' ? '<div class="field wide">' + t(sp.label) + '<div id="sf_seq"></div></div>' : field(sp, el); });
      html += '</div></details>';
    });
    if (el.kind === 'curve') {
      html += '<div class="row"><span class="hint">' + t('Drag the round handles to shape the curve.') + '</span>' +
        '<button class="btn small" id="sfAddPt">' + t('+ Point') + '</button><button class="btn small" id="sfDelPt">' + t('− Point') + '</button></div>';
    }
    if (el.kind === 'text') html += '<div class="hint" id="textWarn"></div>';
    html += '<div class="warn" id="satinWarn" hidden></div>';
    html += '<div class="row" style="margin-top:8px">' +
      '<button class="btn small" id="sfDup"><svg class="ic"><use href="#i-copy"/></svg>' + t('Duplicate') + '</button>' +
      '<button class="btn small x-only" id="sfUp">' + t('Sew earlier') + '</button>' +
      '<button class="btn small x-only" id="sfDown">' + t('Sew later') + '</button>' +
      '<button class="btn small danger" id="sfDel"><svg class="ic"><use href="#i-trash"/></svg>' + t('Delete') + '</button></div>';
    box.innerHTML = html;
    box.querySelectorAll('details.group').forEach(function (d) {
      d.addEventListener('toggle', function () { openGroups[d.dataset.g] = d.open; });
    });

    L.forEach(function (sp) {
      var id = 'sf_' + sp.key.replace('.', '_');
      if (sp.type === 'swatch') {
        $(id).appendChild(OS.colors.swatchRow(S().threads, get(el, sp.key), function (i) {
          set(el, sp.key, i); renderLayers(); api.changed();
        }, t(sp.label)));
        return;
      }
      if (sp.type === 'sequence') {
        renderSequence(el);
        return;
      }
      if (sp.type === 'button') {
        $(id).addEventListener('click', function () { api.editBand(el); });
        return;
      }
      var inp = $(id), num = $(id + '_n');
      var apply = function (raw, src) {
        var v = sp.type === 'check' ? raw : STRING_KEYS[sp.key] ? raw : parseFloat(raw);
        if (sp.type !== 'check' && !STRING_KEYS[sp.key] && isNaN(v)) return;
        set(el, sp.key, v);
        if (src !== num && num) num.value = v;
        if (src !== inp && inp && sp.type === 'range') inp.value = v;
        checks();
        if (sp.rerender) renderPanel(); else renderLayers();
        if (sp.key === 'text') { var hd = $('shapeProps').querySelector('.prop-head b'); if (hd) hd.textContent = '“' + v + '”'; }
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

  // colour order chips for a band that changes colour on each repeat
  function renderSequence(el) {
    var seq = el.cycle.seq = el.cycle.seq || [];
    var box = $('sf_seq');
    box.className = 'threads-pick';
    box.innerHTML = S().threads.map(function (th, i) {
      var pos = seq.indexOf(i);
      return '<button class="chip' + (pos >= 0 ? ' on' : '') + '" data-i="' + i + '"><i style="background:' + api.esc(th.hex) + '"></i>' +
        (pos >= 0 ? '<b>' + (pos + 1) + '</b>' : '') + api.esc(th.name) + '</button>';
    }).join('');
    box.querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = +b.dataset.i, p = seq.indexOf(i);
        if (p >= 0) seq.splice(p, 1); else seq.push(i);
        if (seq.length) el.cycle.thread = el.cycle.thread == null ? seq[0] : el.cycle.thread;
        renderSequence(el); api.changed();
      });
    });
  }

  function renderMulti(box, sl) {
    box.innerHTML = '<div class="prop-head"><b>' + t('{n} shapes selected', { n: sl.length }) + '</b></div>' +
      '<div class="hint">' + t('Align') + '</div><div class="align-tools">' +
      [['left', 'Left'], ['hcenter', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'Middle'], ['bottom', 'Bottom'],
        ['hdist', 'Spread across'], ['vdist', 'Spread down'], ['hoop', 'Centre in hoop']].map(function (a) {
        return '<button class="btn small" data-align="' + a[0] + '">' + t(a[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="field wide">' + t('Colour for all') + '<div id="multiColour"></div></div>' +
      '<div class="row"><button class="btn small" id="sfDup"><svg class="ic"><use href="#i-copy"/></svg>' + t('Duplicate') + '</button>' +
      '<button class="btn small danger" id="sfDel"><svg class="ic"><use href="#i-trash"/></svg>' + t('Delete') + '</button>' +
      '<button class="btn small ghost" id="sfNone">' + t('Clear selection') + '</button></div>';
    box.querySelectorAll('[data-align]').forEach(function (b) { b.addEventListener('click', function () { align(b.dataset.align); }); });
    $('multiColour').appendChild(OS.colors.swatchRow(S().threads, -1, function (i) {
      sl.forEach(function (k) { els()[k].thread = i; });
      renderLayers(); api.changed();
    }, t('Colour for all')));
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
    if (wide) w.textContent = t('This satin is very wide, so its stitches will be long and loose. Use fill (tatami) or reduce the width.');
    else if (small) w.textContent = t('Satin letters under 6 mm tall are hard to sew cleanly. Use triple or running stitch, or make the text bigger.');
    var tw = $('textWarn');
    if (tw) {
      var missing = String(el.text || '').split('').filter(function (ch) { return !OS.font.supported(ch); });
      tw.textContent = missing.length ? t('Not in the font (shown as ?): {chars}', { chars: Array.from(new Set(missing)).join(' ') }) : '';
    }
  }

  function syncFields() {
    var el = cur();
    if (!el || selected().length > 1) return;
    ['x', 'y', 'rot', 'size', 'width', 'cell'].forEach(function (k) {
      var a = $('sf_' + k), b = $('sf_' + k + '_n');
      var v = typeof el[k] === 'number' ? Math.round(el[k] * 100) / 100 : el[k];
      if (a && document.activeElement !== a) a.value = v;
      if (b && document.activeElement !== b) b.value = v;
    });
  }

  function moveSel(d) {
    var a = els(), j = sel + d;
    if (j < 0 || j >= a.length) return;
    var tmp = a[sel]; a[sel] = a[j]; a[j] = tmp;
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
    announce();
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
      var tt = th[el.thread] || {};
      var rep = el.repeat && el.repeat.type !== 'none'
        ? ' · ' + t({ radial: '×{n} around', mirror: 'mirrored', linear: '×{n} in a row' }[el.repeat.type], { n: el.repeat.count }) : '';
      var name = el.kind === 'text' ? '“' + api.esc(String(el.text || '').slice(0, 18)) + '”' : kindLabel(el);
      var inMulti = multi.indexOf(i) >= 0;
      return '<div class="layer' + (i === sel ? ' on' : '') + (inMulti && multi.length > 1 ? ' multi' : '') + '" data-i="' + i + '" role="button" tabindex="0" aria-pressed="' + inMulti + '">' +
        '<input type="checkbox" class="pick" aria-label="' + api.esc(t('Select layer {n}', { n: i + 1 })) + '"' + (inMulti ? ' checked' : '') + '>' +
        '<span class="num">' + (i + 1) + '</span><i style="background:' + api.esc(tt.hex || '#333') + '"></i>' +
        name + ' <span class="hint">' + t(STITCH_LABELS[el.stitch] || '') + rep + '</span></div>';
    }).join('') : '<p class="hint">' + t('No shapes yet.') + '</p>';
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
    if (kind === 'text') el.text = t('Text');
    if (viewBox) { el.x = round1(viewBox.cx); el.y = round1(viewBox.cy); }
    els().push(el);
    select(els().length - 1);
    setTool('select');
    renderPanel();
    api.changed();
    if (api.onFirstEdit) api.onFirstEdit();
  }

  function importSvg(file) {
    file.text().then(function (txt) {
      var r = OS.svgImport.read(txt);
      var size = $('svgSize') ? +$('svgSize').value : 80; // longest side in mm; resize afterwards with the handles
      var out = OS.svgImport.toElements(r.items, { width: size || 80, threads: S().threads, maxThreads: api.maxThreads });
      if (!out.elements.length) { api.toast(t('No shapes found in that SVG.') + (r.skippedText ? ' ' + t('Convert text to paths first.') : '')); return; }
      S().threads = out.threads;
      var start = els().length;
      out.elements.forEach(function (e) { els().push(e); });
      multi = out.elements.map(function (e, k) { return start + k; });
      sel = multi[multi.length - 1];
      viewBox = null;
      api.threadsChanged();
      renderPanel();
      api.changed();
      api.toast(t('Imported {n} shapes.', { n: out.elements.length }) + (r.skippedText ? ' ' + t('Text in the SVG was skipped: convert it to paths, or use a Text shape.') : ''));
    }).catch(function (e) { api.toast(t('Could not import that SVG:') + ' ' + e.message); });
  }

  function renderAddButtons() {
    var addHtml = Object.keys(SH.KINDS).filter(function (k) { return !SH.KINDS[k].hidden; }).map(function (k) {
      var lbl = t(SH.KINDS[k].label);
      return '<button class="rail-btn" data-kind="' + k + '" title="' + api.esc(t('Add {kind}', { kind: lbl.toLowerCase() })) + '">' +
        '<svg class="ic"><use href="#i-' + k + '"/></svg><span>' + api.esc(k === 'band' ? t('Band') : lbl) + '</span></button>';
    }).join('');
    ['addShapes', 'addShapesSheet'].forEach(function (id) {
      $(id).innerHTML = addHtml;
      $(id).querySelectorAll('[data-kind]').forEach(function (b) {
        b.addEventListener('click', function () { addShape(b.dataset.kind); $('addSheet').hidden = true; });
      });
    });
  }

  function init(a) {
    api = a;
    renderAddButtons();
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
    $('toolSelect').addEventListener('click', function () { setTool('select'); });
    $('toolHand').addEventListener('click', function () { setTool('hand'); });
    $('sortByColour').addEventListener('click', function () {
      var arr = els(), first = {};
      arr.forEach(function (el, i) { if (!(el.thread in first)) first[el.thread] = i; });
      var selectedEls = selected().map(function (i) { return arr[i]; });
      var primary = cur();
      arr.sort(function (p, q) { return first[p.thread] - first[q.thread]; });
      multi = selectedEls.map(function (e) { return arr.indexOf(e); });
      sel = primary ? arr.indexOf(primary) : -1;
      renderPanel(); api.changed();
      api.toast(t('Shapes grouped by colour — fewer colour changes.'));
    });
    $('loadExample').addEventListener('click', function () {
      S().shapes.elements = SH.defaults().elements;
      select(-1); viewBox = null; renderPanel(); api.changed();
    });
    $('zoomHoop').addEventListener('click', function () {
      showHoop = !showHoop; viewBox = null;
      $('zoomHoop').classList.toggle('on', showHoop);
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
    cv.addEventListener('pointerleave', function () { if (hoverEl >= 0) { hoverEl = -1; api.redraw(); } });
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('contextmenu', function (e) {
      if (!api.isShapes()) return;
      e.preventDefault();
      showCtx(e.clientX, e.clientY, hitAt(toMm(e)));
    });
    cv.addEventListener('dblclick', function (e) {
      if (!api.isShapes()) return;
      var h = hitAt(toMm(e));
      if (h >= 0 && els()[h].kind === 'text') { select(h); renderPanel(); startInline(h); }
      else if (h >= 0 && els()[h].kind === 'band') { select(h); renderPanel(); api.editBand(els()[h]); }
    });
    var inp = $('inlineText');
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commitInline(); cv.focus(); }
      if (e.key === 'Escape') { inp.hidden = true; inlineIdx = -1; cv.focus(); }
      e.stopPropagation();
    });
    inp.addEventListener('blur', commitInline);
    document.addEventListener('keydown', function (e) {
      if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName) && api.isShapes()) { spaceDown = true; e.preventDefault(); }
    });
    document.addEventListener('keyup', function (e) { if (e.code === 'Space') spaceDown = false; });
    document.addEventListener('pointerdown', function (e) { if (!$('ctxMenu').contains(e.target) && e.target !== cv) hideCtx(); });
    renderPanel();
  }

  OS.shapeEditor = {
    init: init, view: view, overlay: overlay, key: key, renderAddButtons: renderAddButtons,
    refresh: function () {
      multi = multi.filter(function (i) { return i < els().length; });
      if (sel >= els().length) sel = multi.length ? multi[multi.length - 1] : -1;
      renderPanel();
    },
    deselect: function () { select(-1); viewBox = null; },
    selectedEl: cur
  };
})();
