/*
 * Open Stitch — Shapes mode editor: canvas selection and dragging, the
 * properties panel and the layer list.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, SH = OS.shapes;
  var $ = function (id) { return document.getElementById(id); };

  var api = null;           // provided by app.js
  var sel = -1;             // selected element index
  var drag = null;
  var showHoop = false;     // false: zoom to the design

  var STITCH_LABELS = {
    split: 'Split satin (with vein)', satin: 'Satin', tatami: 'Fill (tatami)',
    run: 'Outline only', bean: 'Triple line'
  };

  function S() { return api.state(); }
  function els() { return S().shapes.elements; }
  function cur() { return els()[sel] || null; }

  /* ---------- view ---------- */

  function view() {
    if (drag && drag.view) return drag.view; // keep the view still while dragging
    var hoop = S().hoop, w = 200, h = 200;
    if (hoop && hoop !== 'none') { var d = hoop.split('x').map(Number); w = d[0]; h = d[1]; }
    // keep the whole design visible even if it is bigger than the hoop
    var res = api.result(), b = res && res.cmds ? OS.dst.bounds(res.cmds) : null;
    var v = { minX: -w / 2, maxX: w / 2, minY: -h / 2, maxY: h / 2 };
    if (!showHoop) {
      // zoom to the design, at least 60 mm across
      if (!b) b = { minX: -30, maxX: 30, minY: -30, maxY: 30 };
      var cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
      var hw = Math.max(30, (b.maxX - b.minX) / 2 + 10), hh = Math.max(30, (b.maxY - b.minY) / 2 + 10);
      return { minX: cx - hw, maxX: cx + hw, minY: cy - hh, maxY: cy + hh, hoop: { w: w, h: h } };
    }
    if (b) {
      v.minX = Math.min(v.minX, b.minX - 5); v.maxX = Math.max(v.maxX, b.maxX + 5);
      v.minY = Math.min(v.minY, b.minY - 5); v.maxY = Math.max(v.maxY, b.maxY + 5);
    }
    v.hoop = { w: w, h: h };
    return v;
  }

  function overlay(ctx, X, Y, scale) {
    var v = view();
    ctx.save();
    // hoop and centre lines
    ctx.strokeStyle = 'rgba(60,50,40,0.35)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1;
    ctx.strokeRect(X(-v.hoop.w / 2), Y(-v.hoop.h / 2), v.hoop.w * scale, v.hoop.h * scale);
    ctx.strokeStyle = 'rgba(60,50,40,0.18)';
    ctx.beginPath();
    ctx.moveTo(X(0), Y(v.minY)); ctx.lineTo(X(0), Y(v.maxY));
    ctx.moveTo(X(v.minX), Y(0)); ctx.lineTo(X(v.maxX), Y(0));
    ctx.stroke();
    ctx.setLineDash([]);

    var res = api.result();
    if (sel >= 0 && res && res.hits) {
      ctx.strokeStyle = '#1b6ef3';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      res.hits.forEach(function (h) {
        if (h.el !== sel) return;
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
      // anchor point
      ctx.fillStyle = '#1b6ef3';
      ctx.beginPath(); ctx.arc(X(el.x), Y(el.y), 4, 0, Math.PI * 2); ctx.fill();
      // curve handles
      if (el.kind === 'curve') {
        handles(el).forEach(function (p) {
          ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 8, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#1b6ef3'; ctx.stroke();
        });
      }
    }
    ctx.restore();
  }

  function handles(el) {
    return OS.geometry.place(el.ctrl, { x: el.x, y: el.y, rot: el.rot });
  }
  function toLocal(el, p) {
    var q = OS.geometry.rotate([p[0] - el.x, p[1] - el.y], -(el.rot || 0) * Math.PI / 180);
    return [round1(q[0]), round1(q[1])];
  }
  function round1(v) { return Math.round(v * 10) / 10; }

  /* ---------- canvas interaction ---------- */

  function toMm(ev) {
    var cv = $('preview'), r = cv.getBoundingClientRect(), t = api.transform();
    return [(ev.clientX - r.left - t.ox) / t.scale, (ev.clientY - r.top - t.oy) / t.scale];
  }

  function onDown(ev) {
    if (!api.isShapes()) return;
    var p = toMm(ev), t = api.transform();
    var el = cur();
    if (el && el.kind === 'curve') {
      var hs = handles(el);
      for (var i = 0; i < hs.length; i++) {
        if (Math.hypot(hs[i][0] - p[0], hs[i][1] - p[1]) * t.scale < 16) {
          drag = { type: 'handle', i: i, view: view() };
          capture(ev);
          return;
        }
      }
    }
    var res = api.result();
    var hit = res && res.hits ? SH.hitTest(res.hits, p, 10 / t.scale) : -1;
    if (hit !== sel) { sel = hit; renderPanel(); }
    if (hit >= 0) {
      el = cur();
      drag = { type: 'move', start: p, x: el.x, y: el.y, moved: false, view: view() };
      capture(ev);
    }
    api.redraw();
  }
  function capture(ev) {
    ev.preventDefault();
    try { $('preview').setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  }

  var raf = null;
  function onMove(ev) {
    if (!drag) return;
    var p = toMm(ev), el = cur();
    if (!el) return;
    if (drag.type === 'move') {
      el.x = round1(drag.x + p[0] - drag.start[0]);
      el.y = round1(drag.y + p[1] - drag.start[1]);
      drag.moved = true;
    } else {
      el.ctrl[drag.i] = toLocal(el, p);
    }
    if (!raf) raf = requestAnimationFrame(function () { raf = null; api.regenerateNow(); syncXY(); });
  }
  function onUp() {
    if (!drag) return;
    drag = null;
    api.changed();
    api.redraw();
  }

  /* ---------- panel ---------- */

  function field(spec, el) {
    var v = get(el, spec.key);
    var id = 'sf_' + spec.key.replace('.', '_');
    var h = '<label class="field' + (spec.grow ? ' grow' : '') + '">' + spec.label;
    if (spec.type === 'select') {
      h += '<select id="' + id + '">' + spec.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>';
    } else if (spec.type === 'check') {
      return '<label class="check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + spec.label + '</label>';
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
    var sizeLabel = { spine: 'Length (mm)', area: el.kind === 'heart' ? 'Width (mm)' : 'Diameter (mm)', line: 'Diameter (mm)' }[g];
    var widthLabel = {
      leaf: 'Width (mm)', petal: 'Width (mm)', drop: 'Width (mm)', circle: 'Height (mm)', heart: 'Height (mm)',
      star: 'Inner diameter (mm)', ring: 'Band width (mm)', spiral: 'Thickness (mm)', curve: 'Thickness (mm)'
    }[el.kind];
    var hasRings = g !== 'line';
    var filled = el.stitch === 'tatami' || (el.stitch === 'satin' && g === 'area' && el.kind !== 'ring');
    var L = [
      { key: 'stitch', label: 'Stitch', type: 'select', grow: true, rerender: true, options: K.stitches.map(function (s) { return [s, STITCH_LABELS[s]]; }) },
      { key: 'thread', label: 'Thread', type: 'select', options: threadOpts }
    ];
    if (el.kind !== 'curve') L.push({ key: 'size', label: sizeLabel, type: 'range', min: 2, max: 200, step: 0.5 });
    L.push({ key: 'width', label: widthLabel, type: 'range', min: 0.5, max: g === 'line' ? 10 : 150, step: 0.1 });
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
    return L;
  }

  var NUMERIC = { thread: 1, outlineThread: 1 };

  function renderPanel() {
    var box = $('shapeProps');
    var el = cur();
    renderLayers();
    if (!el) {
      box.innerHTML = '<p class="hint">Tap a shape in the preview to edit it, or add one above.</p>';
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
        var v = sp.type === 'check' ? raw : (sp.type === 'select' && !NUMERIC[sp.key] && sp.key !== 'repeat.count') ? raw : parseFloat(raw);
        if (sp.type !== 'check' && sp.type !== 'select' && isNaN(v)) return;
        set(el, sp.key, v);
        if (src !== num && num) num.value = v;
        if (src !== inp && inp && sp.type === 'range') inp.value = v;
        satinCheck();
        if (sp.rerender) renderPanel(); else renderLayers();
        api.changed(true);
      };
      if (sp.type === 'check') inp.addEventListener('change', function () { apply(inp.checked); });
      else if (sp.type === 'select') inp.addEventListener('change', function () { apply(inp.value); });
      else {
        inp.addEventListener('input', function () { apply(inp.value, inp); });
        if (num) num.addEventListener('input', function () { apply(num.value, num); });
      }
    });
    satinCheck();

    if (el.kind === 'curve') {
      $('sfAddPt').addEventListener('click', function () {
        var c = el.ctrl, a = c[c.length - 2], b = c[c.length - 1];
        c.push([round1(b[0] + (b[0] - a[0])), round1(b[1] + (b[1] - a[1]))]);
        api.changed(true);
      });
      $('sfDelPt').addEventListener('click', function () {
        if (el.ctrl.length > 2) { el.ctrl.pop(); api.changed(true); }
      });
    }
    $('sfUp').addEventListener('click', function () { moveSel(-1); });
    $('sfDown').addEventListener('click', function () { moveSel(1); });
    $('sfDup').addEventListener('click', function () {
      var copy = JSON.parse(JSON.stringify(el));
      copy.id = SH.makeElement(el.kind).id;
      copy.x += 8; copy.y += 8;
      els().splice(sel + 1, 0, copy);
      sel++;
      renderPanel(); api.changed(true);
    });
    $('sfDel').addEventListener('click', function () {
      els().splice(sel, 1);
      sel = Math.min(sel, els().length - 1);
      if (!els().length) sel = -1;
      renderPanel(); api.changed(true);
    });
  }

  function satinCheck() {
    var el = cur(), w = $('satinWarn');
    if (!el || !w) return;
    var g = SH.KINDS[el.kind].group;
    var wide = (el.stitch === 'satin' && g !== 'area' && el.width > 9) || (el.stitch === 'split' && el.width > 18) ||
      (el.outline === 'satin' && el.outlineWidth > 9);
    w.hidden = !wide;
    if (wide) w.textContent = 'This satin is very wide, so its stitches will be long and loose. Use fill (tatami) or reduce the width.';
  }

  function syncXY() {
    var el = cur();
    if (!el) return;
    if ($('sf_x')) $('sf_x').value = el.x;
    if ($('sf_y')) $('sf_y').value = el.y;
  }

  function moveSel(d) {
    var a = els(), j = sel + d;
    if (j < 0 || j >= a.length) return;
    var t = a[sel]; a[sel] = a[j]; a[j] = t;
    sel = j;
    renderPanel(); api.changed(true);
  }

  function renderLayers() {
    var a = els(), th = S().threads;
    $('layerList').innerHTML = a.length ? a.map(function (el, i) {
      var t = th[el.thread] || {};
      var rep = el.repeat && el.repeat.type !== 'none'
        ? ' · ' + ({ radial: '×' + el.repeat.count + ' around', mirror: 'mirrored', linear: '×' + el.repeat.count + ' in a row' })[el.repeat.type] : '';
      return '<button class="layer' + (i === sel ? ' on' : '') + '" data-i="' + i + '">' +
        '<span class="num">' + (i + 1) + '</span><i style="background:' + (t.hex || '#333') + '"></i>' +
        SH.KINDS[el.kind].label + ' <span class="hint">' + STITCH_LABELS[el.stitch] + rep + '</span></button>';
    }).join('') : '<p class="hint">No shapes yet.</p>';
    $('layerList').querySelectorAll('.layer').forEach(function (b) {
      b.addEventListener('click', function () { sel = +b.dataset.i; renderPanel(); api.redraw(); });
    });
  }

  function addShape(kind) {
    var el = SH.makeElement(kind, { thread: Math.min(S().threads.length - 1, Math.max(0, cur() ? cur().thread : 0)) });
    els().push(el);
    sel = els().length - 1;
    renderPanel();
    api.changed(true);
  }

  function init(a) {
    api = a;
    $('addShapes').innerHTML = Object.keys(SH.KINDS).map(function (k) {
      return '<button class="btn small" data-kind="' + k + '">+ ' + SH.KINDS[k].label + '</button>';
    }).join('');
    $('addShapes').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () { addShape(b.dataset.kind); });
    });
    $('sortByColour').addEventListener('click', function () {
      var a2 = els(), first = {};
      a2.forEach(function (el, i) { if (!(el.thread in first)) first[el.thread] = i; });
      var selected = cur();
      a2.sort(function (p, q) { return first[p.thread] - first[q.thread]; });
      sel = selected ? a2.indexOf(selected) : -1;
      renderPanel(); api.changed(true);
      api.toast('Shapes grouped by thread — fewer colour changes.');
    });
    $('loadExample').addEventListener('click', function () {
      S().shapes.elements = SH.defaults().elements;
      sel = -1; renderPanel(); api.changed(true);
    });
    $('zoomHoop').addEventListener('click', function () {
      showHoop = !showHoop;
      $('zoomHoop').textContent = showHoop ? 'Zoom to design' : 'Show whole hoop';
      api.redraw();
    });
    var cv = $('preview');
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    renderPanel();
  }

  OS.shapeEditor = {
    init: init, view: view, overlay: overlay, refresh: function () { if (sel >= els().length) sel = -1; renderPanel(); },
    deselect: function () { sel = -1; }
  };
})();
