/*
 * Open Stitch — cross-stitch motif painting on the main canvas.
 *
 * Edits the motif of the open border (border mode) or of a cross-stitch band
 * shape (Shapes mode); app.js says which through api.motifTarget().
 * Neighbouring repeats are shown faded on both sides, so the band's rhythm is
 * visible while painting.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, UI = OS.ui, $ = UI.$;
  var api = null;
  var ed = { tool: 'paint', paintThread: 0 };
  var geo = { ox: 0, oy: 0, cell: 20 };
  var hover = null;
  var canvas = null;

  function T() { return api.motifTarget(); }
  function M() { return T().motif; }
  function threads() { return api.state().threads; }
  function t(s, v) { return OS.i18n ? OS.i18n.t(s, v) : s; }

  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  function drawCell(ctx, x, y, cell, col, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = OS.render.shade(col, 0.62);
    ctx.fillRect(x, y, cell, cell);
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.4, cell * 0.17);
    ctx.lineCap = 'round';
    var p = cell * 0.2;
    ctx.beginPath();
    ctx.moveTo(x + p, y + p); ctx.lineTo(x + cell - p, y + cell - p);
    ctx.moveTo(x + cell - p, y + p); ctx.lineTo(x + p, y + cell - p);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function draw() {
    if (!canvas || !api || !api.paintView()) return;
    var wrap = canvas.parentElement;
    var W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = cssVar('--fabric') || '#f6f1e7';
    ctx.fillRect(0, 0, W, H);

    var m = M(), tg = T(), gap = Math.max(0, tg.gap | 0), th = threads();
    var margin = 36;
    var cell = Math.floor(Math.min((W - 2 * margin) / (m.w + 2 * (gap + m.w * 0.7)), (H - 2 * margin - 40) / m.h));
    var ghosts = true;
    if (cell < 9) { ghosts = false; cell = Math.floor(Math.min((W - 2 * margin) / m.w, (H - 2 * margin - 40) / m.h)); }
    cell = Math.max(5, Math.min(46, cell));
    var ox = Math.round((W - m.w * cell) / 2), oy = Math.round((H - m.h * cell) / 2) + 10;
    geo = { ox: ox, oy: oy, cell: cell };

    // faded neighbouring repeats
    if (ghosts) {
      [-1, 1].forEach(function (side) {
        var gx = ox + side * (m.w + gap) * cell;
        var mirror = tg.mirrorAlternate;
        for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
          var v = m.cells[y * m.w + (mirror ? m.w - 1 - x : x)];
          if (v < 0 || !th[v]) continue;
          drawCell(ctx, gx + x * cell, oy + y * cell, cell, th[v].hex, 0.28);
        }
      });
    }

    // the motif
    var ink = cssVar('--ink') || '#000';
    ctx.fillStyle = cssVar('--panel') || '#fff';
    ctx.globalAlpha = 0.55;
    ctx.fillRect(ox, oy, m.w * cell, m.h * cell);
    ctx.globalAlpha = 1;
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var v = m.cells[y * m.w + x];
      if (v < 0 || !th[v]) continue;
      drawCell(ctx, ox + x * cell, oy + y * cell, cell, th[v].hex, 1);
    }
    // grid
    ctx.lineWidth = 1;
    for (var gx2 = 0; gx2 <= m.w; gx2++) {
      ctx.strokeStyle = ink; ctx.globalAlpha = gx2 % 5 === 0 ? 0.3 : 0.1;
      ctx.beginPath(); ctx.moveTo(ox + gx2 * cell + 0.5, oy); ctx.lineTo(ox + gx2 * cell + 0.5, oy + m.h * cell); ctx.stroke();
    }
    for (var gy = 0; gy <= m.h; gy++) {
      ctx.globalAlpha = gy % 5 === 0 ? 0.3 : 0.1;
      ctx.beginPath(); ctx.moveTo(ox, oy + gy * cell + 0.5); ctx.lineTo(ox + m.w * cell, oy + gy * cell + 0.5); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // centre guides
    ctx.strokeStyle = 'rgba(220,60,60,0.55)';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(ox + m.w * cell / 2, oy - 8); ctx.lineTo(ox + m.w * cell / 2, oy + m.h * cell + 8);
    ctx.moveTo(ox - 8, oy + m.h * cell / 2); ctx.lineTo(ox + m.w * cell + 8, oy + m.h * cell / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // hovered square
    if (hover) {
      ctx.strokeStyle = cssVar('--sel') || '#2f6fed';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + hover[0] * cell + 1, oy + hover[1] * cell + 1, cell - 2, cell - 2);
      if ($('mirrorPaint').checked && hover[0] !== m.w - 1 - hover[0]) {
        ctx.globalAlpha = 0.5;
        ctx.strokeRect(ox + (m.w - 1 - hover[0]) * cell + 1, oy + hover[1] * cell + 1, cell - 2, cell - 2);
        ctx.globalAlpha = 1;
      }
    }
    // caption
    ctx.fillStyle = cssVar('--muted') || '#666';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    var mm = function (v) { return (v * (tg.cell || 2)).toFixed(0); };
    ctx.fillText(t('{w} × {h} squares · {mw} × {mh} mm per repeat', { w: m.w, h: m.h, mw: mm(m.w), mh: mm(m.h) }), W / 2, oy - 14);
    ctx.textAlign = 'start';
  }

  function cellAt(ev) {
    var r = canvas.getBoundingClientRect();
    var x = Math.floor((ev.clientX - r.left - geo.ox) / geo.cell), y = Math.floor((ev.clientY - r.top - geo.oy) / geo.cell);
    if (x < 0 || y < 0 || x >= M().w || y >= M().h) return null;
    return [x, y];
  }

  function setCell(x, y, v) {
    var m = M();
    m.cells[y * m.w + x] = v;
    if ($('mirrorPaint').checked) m.cells[y * m.w + (m.w - 1 - x)] = v;
  }

  function flood(x, y, v) {
    var m = M(), target = m.cells[y * m.w + x];
    if (target === v) return;
    var stack = [[x, y]];
    while (stack.length) {
      var p = stack.pop(), px = p[0], py = p[1];
      if (px < 0 || py < 0 || px >= m.w || py >= m.h) continue;
      if (m.cells[py * m.w + px] !== target) continue;
      m.cells[py * m.w + px] = v;
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
  }

  function resizeMotif(w, h) {
    w = Math.max(1, Math.min(60, w | 0)); h = Math.max(1, Math.min(60, h | 0));
    var m = M(), cells = [];
    // keep the design centred when resizing
    var dx = Math.floor((w - m.w) / 2), dy = Math.floor((h - m.h) / 2);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var sx = x - dx, sy = y - dy;
      cells.push(sx >= 0 && sy >= 0 && sx < m.w && sy < m.h ? m.cells[sy * m.w + sx] : -1);
    }
    T().setMotif({ w: w, h: h, cells: cells });
  }

  function syncTool() {
    document.querySelectorAll('[data-tool]').forEach(function (o) { o.classList.toggle('on', o.dataset.tool === ed.tool); });
  }
  function fillPresets() {
    var P = OS.motifs.PRESETS;
    $('presetSel').innerHTML = Object.keys(P).map(function (k) { return '<option value="' + k + '">' + t(P[k].name) + '</option>'; }).join('');
  }
  function syncSize() { $('motifW').value = M().w; $('motifH').value = M().h; }

  function init(a) {
    api = a;
    canvas = $('motifStage');
    var painting = false, paintValue = 0;
    canvas.addEventListener('pointerdown', function (ev) {
      var c = cellAt(ev);
      if (!c) return;
      ev.preventDefault();
      if (ed.tool === 'fill') {
        flood(c[0], c[1], ed.paintThread);
        if ($('mirrorPaint').checked) flood(M().w - 1 - c[0], c[1], ed.paintThread);
        draw(); api.changed();
        return;
      }
      var curV = M().cells[c[1] * M().w + c[0]];
      // tapping a square that already has the paint colour erases it
      paintValue = ed.tool === 'erase' || curV === ed.paintThread ? -1 : ed.paintThread;
      painting = true;
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      setCell(c[0], c[1], paintValue);
      draw();
    });
    canvas.addEventListener('pointermove', function (ev) {
      var c = cellAt(ev);
      var changedHover = String(c) !== String(hover);
      hover = c;
      if (painting && c && M().cells[c[1] * M().w + c[0]] !== paintValue) { setCell(c[0], c[1], paintValue); draw(); return; }
      if (changedHover) draw();
    });
    canvas.addEventListener('pointerleave', function () { hover = null; draw(); });
    function endPaint() { if (painting) { painting = false; api.changed(); } }
    canvas.addEventListener('pointerup', endPaint);
    canvas.addEventListener('pointercancel', endPaint);

    document.querySelectorAll('[data-tool]').forEach(function (b) {
      b.addEventListener('click', function () { ed.tool = b.dataset.tool; syncTool(); });
    });

    $('loadPreset').addEventListener('click', function () {
      var id = $('presetSel').value;
      T().setMotif(OS.motifs.build(id));
      T().setGap(OS.motifs.PRESETS[id].gap);
      syncSize(); draw(); api.changed();
    });
    $('motifW').addEventListener('change', function () { resizeMotif(+$('motifW').value, M().h); syncSize(); draw(); api.changed(); });
    $('motifH').addEventListener('change', function () { resizeMotif(M().w, +$('motifH').value); syncSize(); draw(); api.changed(); });
    $('flipH').addEventListener('click', function () {
      var m = M(), c = [];
      for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[y * m.w + (m.w - 1 - x)]);
      m.cells = c; draw(); api.changed();
    });
    $('flipV').addEventListener('click', function () {
      var m = M(), c = [];
      for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[(m.h - 1 - y) * m.w + x]);
      m.cells = c; draw(); api.changed();
    });
    $('clearMotif').addEventListener('click', function () {
      if (!UI.confirmInline(t('Clear the whole motif?'))) return;
      M().cells = M().cells.map(function () { return -1; });
      draw(); api.changed();
    });
    fillPresets();
  }

  OS.motifEditor = {
    init: init, draw: draw, syncTool: syncTool, syncSize: syncSize, fillPresets: fillPresets,
    setPaintThread: function (i) { ed.paintThread = i; ed.tool = 'paint'; syncTool(); },
    setTool: function (tl) { ed.tool = tl; syncTool(); },
    paintThread: function () { return ed.paintThread; }
  };
})();
