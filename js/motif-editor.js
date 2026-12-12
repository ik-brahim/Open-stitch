/*
 * Open Stitch — cross-stitch motif editor (border mode).
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, UI = OS.ui, $ = UI.$;
  var api = null;
  var ed = { tool: 'paint', paintThread: 0 };
  function S() { return api.state(); }
  

  var motifCanvas = $('motifCanvas');
  var cellPx = 20;

  function drawMotif() {
    var m = S().motif;
    var wrap = motifCanvas.parentElement;
    var avail = Math.max(160, wrap.clientWidth - 2);
    cellPx = Math.max(8, Math.min(30, Math.floor(avail / m.w)));
    var W = m.w * cellPx, H = m.h * cellPx;
    var dpr = window.devicePixelRatio || 1;
    motifCanvas.style.width = W + 'px';
    motifCanvas.style.height = H + 'px';
    motifCanvas.width = W * dpr;
    motifCanvas.height = H * dpr;
    var ctx = motifCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, W, H);
    for (var y = 0; y < m.h; y++) {
      for (var x = 0; x < m.w; x++) {
        var v = m.cells[y * m.w + x];
        if (v < 0) continue;
        var col = (S().threads[v] || {}).hex || '#333';
        ctx.fillStyle = OS.render.shade(col, 0.55);
        ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, cellPx * 0.16);
        ctx.lineCap = 'round';
        var p = cellPx * 0.2;
        ctx.beginPath();
        ctx.moveTo(x * cellPx + p, y * cellPx + p); ctx.lineTo((x + 1) * cellPx - p, (y + 1) * cellPx - p);
        ctx.moveTo((x + 1) * cellPx - p, y * cellPx + p); ctx.lineTo(x * cellPx + p, (y + 1) * cellPx - p);
        ctx.stroke();
      }
    }
    // grid
    ctx.lineWidth = 1;
    for (var gx = 0; gx <= m.w; gx++) {
      ctx.strokeStyle = gx % 5 === 0 ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.1)';
      ctx.beginPath(); ctx.moveTo(gx * cellPx + 0.5, 0); ctx.lineTo(gx * cellPx + 0.5, H); ctx.stroke();
    }
    for (var gy = 0; gy <= m.h; gy++) {
      ctx.strokeStyle = gy % 5 === 0 ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.1)';
      ctx.beginPath(); ctx.moveTo(0, gy * cellPx + 0.5); ctx.lineTo(W, gy * cellPx + 0.5); ctx.stroke();
    }
    // centre guides
    ctx.strokeStyle = 'rgba(220,60,60,0.45)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
    ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function cellAt(ev) {
    var r = motifCanvas.getBoundingClientRect();
    var x = Math.floor((ev.clientX - r.left) / cellPx), y = Math.floor((ev.clientY - r.top) / cellPx);
    if (x < 0 || y < 0 || x >= S().motif.w || y >= S().motif.h) return null;
    return [x, y];
  }

  function setCell(x, y, v) {
    var m = S().motif;
    m.cells[y * m.w + x] = v;
    if ($('mirrorPaint').checked) m.cells[y * m.w + (m.w - 1 - x)] = v;
  }

  function flood(x, y, v) {
    var m = S().motif, target = m.cells[y * m.w + x];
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
    var m = S().motif, cells = [];
    // keep the design centred when resizing
    var dx = Math.floor((w - m.w) / 2), dy = Math.floor((h - m.h) / 2);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var sx = x - dx, sy = y - dy;
      cells.push(sx >= 0 && sy >= 0 && sx < m.w && sy < m.h ? m.cells[sy * m.w + sx] : -1);
    }
    S().motif = { w: w, h: h, cells: cells };
  }
  function syncTool() {
    document.querySelectorAll('.seg [data-tool]').forEach(function (o) { o.classList.toggle('on', o.dataset.tool === ed.tool); });
  }
  function fillPresets() {
    var P = OS.motifs.PRESETS;
    $('presetSel').innerHTML = Object.keys(P).map(function (k) { return '<option value="' + k + '">' + P[k].name + '</option>'; }).join('');
  }

  function init(a) {
    api = a;
    var painting = false, paintValue = 0;
    motifCanvas.addEventListener('pointerdown', function (ev) {
      var c = cellAt(ev);
      if (!c) return;
      ev.preventDefault();
      if (ed.tool === 'fill') {
        flood(c[0], c[1], ed.paintThread);
        if ($('mirrorPaint').checked) flood(S().motif.w - 1 - c[0], c[1], ed.paintThread);
        drawMotif(); api.changed();
        return;
      }
      var curV = S().motif.cells[c[1] * S().motif.w + c[0]];
      // tapping a cell that already has the paint colour erases it
      paintValue = ed.tool === 'erase' || curV === ed.paintThread ? -1 : ed.paintThread;
      painting = true;
      motifCanvas.setPointerCapture(ev.pointerId);
      setCell(c[0], c[1], paintValue);
      drawMotif();
    });
    motifCanvas.addEventListener('pointermove', function (ev) {
      if (!painting) return;
      var c = cellAt(ev);
      if (!c) return;
      if (S().motif.cells[c[1] * S().motif.w + c[0]] === paintValue) return;
      setCell(c[0], c[1], paintValue);
      drawMotif();
    });
    function endPaint() { if (painting) { painting = false; api.changed(); } }
    motifCanvas.addEventListener('pointerup', endPaint);
    motifCanvas.addEventListener('pointercancel', endPaint);

    document.querySelectorAll('.seg [data-tool]').forEach(function (b) {
      b.addEventListener('click', function () {
        ed.tool = b.dataset.tool;
        document.querySelectorAll('.seg [data-tool]').forEach(function (o) { o.classList.toggle('on', o === b); });
      });
    });




    $('loadPreset').addEventListener('click', function () {
      var id = $('presetSel').value;
      S().motif = OS.motifs.build(id);
      S().layout.gap = OS.motifs.PRESETS[id].gap;
      $('gap').value = S().layout.gap;
      $('motifW').value = S().motif.w; $('motifH').value = S().motif.h;
      drawMotif(); api.changed();
    });

    $('motifW').addEventListener('change', function () { resizeMotif(+$('motifW').value, S().motif.h); $('motifW').value = S().motif.w; drawMotif(); api.changed(); });
    $('motifH').addEventListener('change', function () { resizeMotif(S().motif.w, +$('motifH').value); $('motifH').value = S().motif.h; drawMotif(); api.changed(); });

    $('flipH').addEventListener('click', function () {
      var m = S().motif, c = [];
      for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[y * m.w + (m.w - 1 - x)]);
      m.cells = c; drawMotif(); api.changed();
    });
    $('flipV').addEventListener('click', function () {
      var m = S().motif, c = [];
      for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[(m.h - 1 - y) * m.w + x]);
      m.cells = c; drawMotif(); api.changed();
    });
    $('clearMotif').addEventListener('click', function () {
      if (!UI.confirmInline('Clear the whole motif?')) return;
      S().motif.cells = S().motif.cells.map(function () { return -1; });
      drawMotif(); api.changed();
    });


    fillPresets();
  }

  OS.motifEditor = {
    init: init, draw: drawMotif, syncTool: syncTool,
    setPaintThread: function (i) { ed.paintThread = i; ed.tool = 'paint'; syncTool(); },
    paintThread: function () { return ed.paintThread; }
  };
})();
