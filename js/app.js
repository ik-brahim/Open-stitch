/*
 * Open Stitch — user interface.
 */
(function () {
  'use strict';

  var OS = window.OpenStitch;
  var STORE_KEY = 'openstitch.project.v1';
  var MAX_THREADS = 12;
  var VIEWER_COLORS = ['#1f3a93', '#c0392b', '#2e9e5b', '#8e44ad', '#e67e22', '#16a085', '#2c3e50', '#d4ac0d', '#7f8c8d', '#b03a6f'];

  var $ = function (id) { return document.getElementById(id); };

  var state = load() || fresh();
  var ui = { tool: 'paint', paintThread: 0, viewer: null, result: null, sim: null, playing: false };

  /* ---------- persistence ---------- */

  function fresh() {
    var d = OS.generator.defaults();
    d.mode = 'border';
    d.shapes = OS.shapes.defaults();
    return d;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? sanitize(JSON.parse(raw)) : null;
    } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
  }

  // Merge a loaded project over defaults and repair anything out of range.
  function sanitize(p) {
    var d = fresh();
    if (!p || typeof p !== 'object') return d;
    var out = {
      name: typeof p.name === 'string' ? p.name : d.name,
      threads: Array.isArray(p.threads) && p.threads.length ? p.threads.slice(0, MAX_THREADS).map(function (t) {
        return { name: String(t.name || 'Thread'), hex: /^#[0-9a-f]{6}$/i.test(t.hex) ? t.hex : '#333333' };
      }) : d.threads,
      motif: p.motif && p.motif.w > 0 && p.motif.h > 0 && Array.isArray(p.motif.cells) && p.motif.cells.length === p.motif.w * p.motif.h ? p.motif : d.motif,
      layout: Object.assign({}, d.layout, p.layout || {}),
      frame: Object.assign({}, d.frame, p.frame || {}),
      outline: Object.assign({}, d.outline, p.outline || {}),
      stitch: Object.assign({}, d.stitch, p.stitch || {}),
      hoop: p.hoop || d.hoop,
      mode: p.mode === 'shapes' ? 'shapes' : 'border',
      shapes: d.shapes
    };
    out.layout.cycle = Object.assign({}, d.layout.cycle, (p.layout && p.layout.cycle) || {});
    var n = out.threads.length;
    var fix = function (i) { i = i | 0; return i >= 0 && i < n ? i : 0; };
    out.motif.cells = out.motif.cells.map(function (v) { return v >= 0 && v < n ? v : -1; });
    out.frame.thread = fix(out.frame.thread);
    out.outline.thread = fix(out.outline.thread);
    out.layout.cycle.thread = fix(out.layout.cycle.thread);
    out.layout.cycle.seq = (out.layout.cycle.seq || []).filter(function (i) { return i >= 0 && i < n; });
    if (p.shapes && Array.isArray(p.shapes.elements)) {
      var sh = Object.assign({}, d.shapes, p.shapes);
      sh.elements = p.shapes.elements.filter(function (el) { return el && OS.shapes.KINDS[el.kind]; }).map(function (el) {
        var base = OS.shapes.makeElement(el.kind);
        var m = Object.assign(base, el);
        m.repeat = Object.assign({}, base.repeat, el.repeat || {});
        ['x', 'y', 'rot', 'size', 'width', 'angle'].forEach(function (k) { m[k] = isFinite(+m[k]) ? +m[k] : base[k]; });
        m.thread = fix(m.thread);
        m.outlineThread = fix(m.outlineThread);
        if (m.kind === 'curve' && !(Array.isArray(m.ctrl) && m.ctrl.length >= 2)) m.ctrl = base.ctrl;
        return m;
      });
      out.shapes = sh;
    }
    return out;
  }

  /* ---------- generation + preview ---------- */

  var genTimer = null;
  function changed() {
    clearTimeout(genTimer);
    genTimer = setTimeout(function () { regenerate(); save(); }, 80);
  }

  function regenerate() {
    try {
      ui.result = isShapes() ? OS.shapes.generate(state) : OS.generator.generate(state);
    } catch (e) {
      console.error(e);
      ui.result = { cmds: [{ t: 'end' }], blocks: [] };
    }
    var s = OS.dst.stats(ui.result.cmds);
    ui.sim = null;
    $('simRange').max = s.stitches;
    $('simRange').value = s.stitches;
    if (!ui.viewer) showStats(s, ui.result.blocks.map(function (b) {
      var t = state.threads[b.thread] || {};
      return { label: b.label, hex: t.hex, thread: b.thread };
    }));
    drawPreview();
  }

  function current() {
    if (ui.viewer) return { cmds: ui.viewer.cmds, colorFor: function (i) { return VIEWER_COLORS[i % VIEWER_COLORS.length]; } };
    var blocks = ui.result ? ui.result.blocks : [];
    return {
      cmds: ui.result ? ui.result.cmds : [],
      colorFor: function (i) { var b = blocks[i]; return (b && state.threads[b.thread] && state.threads[b.thread].hex) || '#333'; }
    };
  }

  function drawPreview() {
    var c = current();
    var sim = $('simRange');
    var limit = +sim.value >= +sim.max ? null : +sim.value;
    var shapes = isShapes() && !ui.viewer;
    ui.transform = OS.render.draw($('preview'), c.cmds, {
      colorFor: c.colorFor,
      limit: limit,
      showJumps: $('showJumps').checked,
      view: shapes ? OS.shapeEditor.view() : null,
      overlay: shapes ? OS.shapeEditor.overlay : null,
      maxHeight: shapes ? Math.max(260, Math.min(window.innerHeight * (window.innerWidth < 700 ? 0.48 : 0.62), 640)) : Math.max(180, Math.min(window.innerHeight * 0.5, 520))
    });
  }

  function isShapes() { return state.mode === 'shapes'; }

  /* ---------- modes ---------- */

  function applyMode() {
    document.body.classList.toggle('mode-shapes', isShapes());
    document.body.classList.toggle('mode-border', !isShapes());
    document.querySelectorAll('.modes [data-set-mode]').forEach(function (b) {
      var on = b.dataset.setMode === state.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  document.querySelectorAll('.modes [data-set-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (state.mode === b.dataset.setMode) return;
      state.mode = b.dataset.setMode;
      closeViewer();
      applyMode();
      OS.shapeEditor.refresh();
      regenerate(); save();
    });
  });

  function showStats(s, blocks) {
    var minutes = s.stitches / 700;
    $('stats').innerHTML =
      '<span><b>' + s.width.toFixed(1) + ' × ' + s.height.toFixed(1) + '</b> mm</span>' +
      '<span><b>' + s.stitches.toLocaleString() + '</b> stitches</span>' +
      '<span><b>' + blocks.length + '</b> colour' + (blocks.length === 1 ? '' : 's') + '</span>' +
      '<span><b>' + s.trims + '</b> trims</span>' +
      '<span>≈ <b>' + Math.max(1, Math.round(minutes)) + '</b> min @ 700 spm</span>';

    $('blocks').innerHTML = blocks.map(function (b, i) {
      return '<span class="blk"><i style="background:' + b.hex + '"></i>' + (i + 1) + '. ' + escapeHtml(b.label) + '</span>';
    }).join('');

    var warn = $('hoopWarn');
    var hoop = ui.viewer ? 'none' : state.hoop;
    if (hoop && hoop !== 'none') {
      var hw = hoop.split('x').map(Number);
      var fits = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
      warn.hidden = fits;
      if (!fits) warn.textContent = 'Too big for a ' + hw[0] + ' × ' + hw[1] + ' mm hoop. Reduce repeats or cross size, or split the design.';
    } else warn.hidden = true;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  /* ---------- motif editor ---------- */

  var motifCanvas = $('motifCanvas');
  var cellPx = 20;

  function drawMotif() {
    var m = state.motif;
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
        var col = (state.threads[v] || {}).hex || '#333';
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
    if (x < 0 || y < 0 || x >= state.motif.w || y >= state.motif.h) return null;
    return [x, y];
  }

  function setCell(x, y, v) {
    var m = state.motif;
    m.cells[y * m.w + x] = v;
    if ($('mirrorPaint').checked) m.cells[y * m.w + (m.w - 1 - x)] = v;
  }

  function flood(x, y, v) {
    var m = state.motif, target = m.cells[y * m.w + x];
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

  var painting = false, paintValue = 0;
  motifCanvas.addEventListener('pointerdown', function (ev) {
    var c = cellAt(ev);
    if (!c) return;
    ev.preventDefault();
    if (ui.tool === 'fill') {
      flood(c[0], c[1], ui.paintThread);
      if ($('mirrorPaint').checked) flood(state.motif.w - 1 - c[0], c[1], ui.paintThread);
      drawMotif(); changed();
      return;
    }
    var curV = state.motif.cells[c[1] * state.motif.w + c[0]];
    // tapping a cell that already has the paint colour erases it
    paintValue = ui.tool === 'erase' || curV === ui.paintThread ? -1 : ui.paintThread;
    painting = true;
    motifCanvas.setPointerCapture(ev.pointerId);
    setCell(c[0], c[1], paintValue);
    drawMotif();
  });
  motifCanvas.addEventListener('pointermove', function (ev) {
    if (!painting) return;
    var c = cellAt(ev);
    if (!c) return;
    if (state.motif.cells[c[1] * state.motif.w + c[0]] === paintValue) return;
    setCell(c[0], c[1], paintValue);
    drawMotif();
  });
  function endPaint() { if (painting) { painting = false; changed(); } }
  motifCanvas.addEventListener('pointerup', endPaint);
  motifCanvas.addEventListener('pointercancel', endPaint);

  document.querySelectorAll('.seg [data-tool]').forEach(function (b) {
    b.addEventListener('click', function () {
      ui.tool = b.dataset.tool;
      document.querySelectorAll('.seg [data-tool]').forEach(function (o) { o.classList.toggle('on', o === b); });
    });
  });

  function resizeMotif(w, h) {
    w = Math.max(1, Math.min(60, w | 0)); h = Math.max(1, Math.min(60, h | 0));
    var m = state.motif, cells = [];
    // keep the design centred when resizing
    var dx = Math.floor((w - m.w) / 2), dy = Math.floor((h - m.h) / 2);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var sx = x - dx, sy = y - dy;
      cells.push(sx >= 0 && sy >= 0 && sx < m.w && sy < m.h ? m.cells[sy * m.w + sx] : -1);
    }
    state.motif = { w: w, h: h, cells: cells };
  }

  /* ---------- thread widgets ---------- */

  function threadOptions(sel, value) {
    sel.innerHTML = state.threads.map(function (t, i) {
      return '<option value="' + i + '">' + (i + 1) + '. ' + escapeHtml(t.name) + '</option>';
    }).join('');
    sel.value = String(value);
  }

  function renderThreadWidgets() {
    // paint chips
    if (ui.paintThread >= state.threads.length) ui.paintThread = 0;
    $('paintThreads').innerHTML = state.threads.map(function (t, i) {
      return '<button class="chip' + (i === ui.paintThread ? ' on' : '') + '" data-i="' + i + '" title="' + escapeHtml(t.name) + '">' +
        '<i style="background:' + t.hex + '"></i>' + (i + 1) + '</button>';
    }).join('');
    $('paintThreads').querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () { ui.paintThread = +b.dataset.i; ui.tool = 'paint'; syncTool(); renderThreadWidgets(); });
    });

    // cycle sequence chips
    var seq = state.layout.cycle.seq;
    $('cycleSeq').innerHTML = state.threads.map(function (t, i) {
      var pos = seq.indexOf(i);
      return '<button class="chip' + (pos >= 0 ? ' on' : '') + '" data-i="' + i + '">' +
        '<i style="background:' + t.hex + '"></i>' + (pos >= 0 ? '<b>' + (pos + 1) + '</b>' : '') + escapeHtml(t.name) + '</button>';
    }).join('');
    $('cycleSeq').querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = +b.dataset.i, p = seq.indexOf(i);
        if (p >= 0) seq.splice(p, 1); else seq.push(i);
        renderThreadWidgets(); changed();
      });
    });

    threadOptions($('cycleThread'), state.layout.cycle.thread);
    threadOptions($('frameThread'), state.frame.thread);
    threadOptions($('outlineThread'), state.outline.thread);

    // thread list editor
    $('threadList').innerHTML = state.threads.map(function (t, i) {
      return '<div class="thread-row" data-i="' + i + '">' +
        '<span class="num">' + (i + 1) + '</span>' +
        '<input type="color" value="' + t.hex + '" aria-label="Colour of thread ' + (i + 1) + '">' +
        '<input type="text" value="' + escapeHtml(t.name) + '" maxlength="24" aria-label="Name of thread ' + (i + 1) + '">' +
        (state.threads.length > 1 ? '<button class="btn small ghost danger" aria-label="Remove thread ' + (i + 1) + '">✕</button>' : '') +
        '</div>';
    }).join('');
    $('threadList').querySelectorAll('.thread-row').forEach(function (row) {
      var i = +row.dataset.i;
      row.querySelector('input[type=color]').addEventListener('input', function (e) {
        state.threads[i].hex = e.target.value; drawMotif(); changed();
      });
      row.querySelector('input[type=color]').addEventListener('change', renderThreadWidgets);
      row.querySelector('input[type=text]').addEventListener('change', function (e) {
        state.threads[i].name = e.target.value || ('Thread ' + (i + 1)); renderThreadWidgets(); changed();
      });
      var del = row.querySelector('button');
      if (del) del.addEventListener('click', function () { removeThread(i); });
    });
    $('addThread').disabled = state.threads.length >= MAX_THREADS;
    if (OS.shapeEditor && editorReady) OS.shapeEditor.refresh();
  }

  function removeThread(k) {
    var used = state.motif.cells.some(function (v) { return v === k; });
    if (used && !confirmInline('Thread ' + (k + 1) + ' is used in the motif. Remove it and clear those squares?')) return;
    state.threads.splice(k, 1);
    var remap = function (v) { return v === k ? -1 : v > k ? v - 1 : v; };
    var keep = function (v) { var r = remap(v); return r < 0 ? 0 : r; };
    state.motif.cells = state.motif.cells.map(remap);
    state.frame.thread = keep(state.frame.thread);
    state.outline.thread = keep(state.outline.thread);
    state.layout.cycle.thread = keep(state.layout.cycle.thread);
    state.layout.cycle.seq = state.layout.cycle.seq.map(remap).filter(function (v) { return v >= 0; });
    state.shapes.elements.forEach(function (el) { el.thread = keep(el.thread); el.outlineThread = keep(el.outlineThread); });
    OS.shapeEditor.refresh();
    renderThreadWidgets(); drawMotif(); changed();
  }

  // Simple two-tap confirmation that avoids blocking browser dialogs.
  var pendingConfirm = null;
  function confirmInline(msg) {
    if (pendingConfirm === msg) { pendingConfirm = null; return true; }
    pendingConfirm = msg;
    toast(msg + ' Tap again to confirm.');
    setTimeout(function () { if (pendingConfirm === msg) pendingConfirm = null; }, 4000);
    return false;
  }

  var toastTimer;
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3500);
  }

  function syncTool() {
    document.querySelectorAll('.seg [data-tool]').forEach(function (o) { o.classList.toggle('on', o.dataset.tool === ui.tool); });
  }

  /* ---------- form binding ---------- */

  function num(id, get, set) {
    var el = $(id);
    el.value = get();
    el.addEventListener('input', function () {
      var v = parseFloat(el.value);
      if (isNaN(v)) return;
      var min = el.min !== '' ? +el.min : -Infinity, max = el.max !== '' ? +el.max : Infinity;
      set(Math.max(min, Math.min(max, v)));
      changed();
    });
  }
  function chk(id, get, set, after) {
    var el = $(id);
    el.checked = !!get();
    el.addEventListener('change', function () { set(el.checked); if (after) after(); changed(); });
  }
  function sel(id, get, set) {
    var el = $(id);
    el.value = String(get());
    el.addEventListener('change', function () { set(el.value); changed(); });
  }

  function bindForm() {
    $('designName').value = state.name;
    num('cell', function () { return state.layout.cell; }, function (v) { state.layout.cell = v; });
    num('repeats', function () { return state.layout.repeats; }, function (v) { state.layout.repeats = Math.round(v); });
    num('gap', function () { return state.layout.gap; }, function (v) { state.layout.gap = Math.round(v); });
    chk('mirrorAlt', function () { return state.layout.mirrorAlternate; }, function (v) { state.layout.mirrorAlternate = v; });
    chk('cycleOn', function () { return state.layout.cycle.enabled; }, function (v) { state.layout.cycle.enabled = v; }, syncCycleBox);
    sel('cycleThread', function () { return state.layout.cycle.thread; }, function (v) { state.layout.cycle.thread = +v; });
    sel('frameType', function () { return state.frame.type; }, function (v) { state.frame.type = v; });
    sel('frameThread', function () { return state.frame.thread; }, function (v) { state.frame.thread = +v; });
    num('frameGap', function () { return state.frame.gap; }, function (v) { state.frame.gap = Math.round(v); });
    chk('outlineOn', function () { return state.outline.enabled; }, function (v) { state.outline.enabled = v; });
    num('outlineMargin', function () { return state.outline.margin; }, function (v) { state.outline.margin = v; });
    sel('outlineThread', function () { return state.outline.thread; }, function (v) { state.outline.thread = +v; });
    num('trimOver', function () { return state.stitch.trimOver; }, function (v) { state.stitch.trimOver = v; });
    num('runLength', function () { return state.stitch.runLength; }, function (v) { state.stitch.runLength = v; });
    chk('tie', function () { return state.stitch.tie; }, function (v) { state.stitch.tie = v; });
    sel('hoop', function () { return state.hoop; }, function (v) { state.hoop = v; });
    num('density', function () { return state.shapes.density; }, function (v) { state.shapes.density = v; });
    num('tatamiSpacing', function () { return state.shapes.tatamiSpacing; }, function (v) { state.shapes.tatamiSpacing = v; });
    num('tatamiLength', function () { return state.shapes.tatamiLength; }, function (v) { state.shapes.tatamiLength = v; });
    chk('underlay', function () { return state.shapes.underlay; }, function (v) { state.shapes.underlay = v; });
    $('motifW').value = state.motif.w;
    $('motifH').value = state.motif.h;
    syncCycleBox();
  }

  function refreshAll() {
    // re-sync every input from state (after load / reset)
    var ids = { cell: state.layout.cell, repeats: state.layout.repeats, gap: state.layout.gap, frameGap: state.frame.gap,
      outlineMargin: state.outline.margin, trimOver: state.stitch.trimOver, runLength: state.stitch.runLength,
      motifW: state.motif.w, motifH: state.motif.h, frameType: state.frame.type, hoop: state.hoop, designName: state.name,
      density: state.shapes.density, tatamiSpacing: state.shapes.tatamiSpacing, tatamiLength: state.shapes.tatamiLength };
    Object.keys(ids).forEach(function (k) { $(k).value = ids[k]; });
    $('mirrorAlt').checked = state.layout.mirrorAlternate;
    $('cycleOn').checked = state.layout.cycle.enabled;
    $('outlineOn').checked = state.outline.enabled;
    $('tie').checked = state.stitch.tie;
    $('underlay').checked = state.shapes.underlay;
    syncCycleBox();
    applyMode();
    OS.shapeEditor.deselect();
    OS.shapeEditor.refresh();
    renderThreadWidgets();
    drawMotif();
    regenerate();
    save();
  }

  function syncCycleBox() { $('cycleBox').hidden = !state.layout.cycle.enabled; }

  /* ---------- buttons ---------- */

  function fillPresets() {
    var P = OS.motifs.PRESETS;
    $('presetSel').innerHTML = Object.keys(P).map(function (k) { return '<option value="' + k + '">' + P[k].name + '</option>'; }).join('');
  }

  $('loadPreset').addEventListener('click', function () {
    var id = $('presetSel').value;
    state.motif = OS.motifs.build(id);
    state.layout.gap = OS.motifs.PRESETS[id].gap;
    $('gap').value = state.layout.gap;
    $('motifW').value = state.motif.w; $('motifH').value = state.motif.h;
    drawMotif(); changed();
  });

  $('motifW').addEventListener('change', function () { resizeMotif(+$('motifW').value, state.motif.h); $('motifW').value = state.motif.w; drawMotif(); changed(); });
  $('motifH').addEventListener('change', function () { resizeMotif(state.motif.w, +$('motifH').value); $('motifH').value = state.motif.h; drawMotif(); changed(); });

  $('flipH').addEventListener('click', function () {
    var m = state.motif, c = [];
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[y * m.w + (m.w - 1 - x)]);
    m.cells = c; drawMotif(); changed();
  });
  $('flipV').addEventListener('click', function () {
    var m = state.motif, c = [];
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) c.push(m.cells[(m.h - 1 - y) * m.w + x]);
    m.cells = c; drawMotif(); changed();
  });
  $('clearMotif').addEventListener('click', function () {
    if (!confirmInline('Clear the whole motif?')) return;
    state.motif.cells = state.motif.cells.map(function () { return -1; });
    drawMotif(); changed();
  });

  $('addThread').addEventListener('click', function () {
    if (state.threads.length >= MAX_THREADS) return;
    var i = state.threads.length;
    state.threads.push({ name: 'Thread ' + (i + 1), hex: VIEWER_COLORS[i % VIEWER_COLORS.length] });
    renderThreadWidgets(); changed();
  });

  $('designName').addEventListener('input', function () { state.name = $('designName').value; save(); });

  function fileBase() {
    return (state.name || 'design').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, '_') || 'design';
  }

  // Inside a claude.ai artifact the page cannot start downloads itself: it asks
  // the host through the `downloads` capability, which does not accept .dst,
  // so a DST file is handed over inside a .zip there.
  var ALLOWED_HOST_EXT = /\.(png|json|zip|txt|csv|svg|pdf)$/i;
  function download(blob, name) {
    var host = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads') : null;
    if (!host) return plainDownload(blob, name);
    host.then(function (dl) {
      if (!dl) return plainDownload(blob, name);
      var p = ALLOWED_HOST_EXT.test(name)
        ? Promise.resolve({ blob: blob, name: name })
        : blob.arrayBuffer().then(function (buf) {
          return { blob: zipStore(name, new Uint8Array(buf)), name: name.replace(/\.[^.]+$/, '') + '.zip' };
        });
      return p.then(function (f) {
        return dl.save({ filename: f.name, data: f.blob }).then(function () {
          if (f.name !== name) toast('Saved ' + f.name + ' — unzip it to get ' + name + '.');
        });
      });
    }).catch(function (err) {
      if (err && err.code === 'declined') return;
      toast('Could not save the file' + (err && err.message ? ': ' + err.message : '.'));
    });
  }

  // Minimal ZIP (stored, no compression) holding one file.
  function zipStore(name, data) {
    var crcTable = zipStore.t || (zipStore.t = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
      return t;
    })());
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    crc = (crc ^ 0xFFFFFFFF) >>> 0;
    var fname = new TextEncoder().encode(name);
    var local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, fname.length, true);
    var central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint32(16, crc, true); central.setUint32(20, data.length, true); central.setUint32(24, data.length, true);
    central.setUint16(28, fname.length, true);
    var centralOffset = 30 + fname.length + data.length;
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
    end.setUint32(12, 46 + fname.length, true); end.setUint32(16, centralOffset, true);
    return new Blob([local, fname, data, central, fname, end], { type: 'application/zip' });
  }

  function plainDownload(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  $('downloadDst').addEventListener('click', function () {
    if (ui.viewer) { toast('Close the viewer to export your own design.'); return; }
    regenerate();
    var s = OS.dst.stats(ui.result.cmds);
    if (!s.stitches) { toast('The design is empty — paint some squares first.'); return; }
    var bytes = OS.dst.encode(ui.result.cmds, { label: state.name || 'OpenStitch' });
    download(new Blob([bytes], { type: 'application/octet-stream' }), fileBase() + '.DST');
    if (!window.claude) toast('Saved ' + fileBase() + '.DST — ' + s.stitches.toLocaleString() + ' stitches.');
  });

  $('downloadPng').addEventListener('click', function () {
    var c = current();
    var cv = document.createElement('canvas');
    OS.render.draw(cv, c.cmds, { colorFor: c.colorFor, width: 2400, maxHeight: 2400, dpr: 1 });
    cv.toBlob(function (blob) { download(blob, (ui.viewer ? ui.viewer.name.replace(/\.dst$/i, '') : fileBase()) + '.png'); }, 'image/png');
  });

  $('saveProject').addEventListener('click', function () {
    download(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }), fileBase() + '.openstitch.json');
  });

  $('openProject').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    f.text().then(function (txt) {
      state = sanitize(JSON.parse(txt));
      closeViewer();
      refreshAll();
      toast('Opened ' + f.name);
    }).catch(function () { toast('That file is not an Open Stitch project.'); });
    e.target.value = '';
  });

  $('resetAll').addEventListener('click', function () {
    if (!confirmInline('Reset everything to the example design?')) return;
    state = OS.generator.defaults();
    refreshAll();
  });

  /* ---------- DST viewer ---------- */

  $('openDst').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    f.arrayBuffer().then(function (buf) {
      var d = OS.dst.decode(buf);
      ui.viewer = { name: f.name, cmds: d.cmds };
      $('viewerName').textContent = f.name + (d.label ? ' (' + d.label + ')' : '');
      $('viewerBar').hidden = false;
      var s = OS.dst.stats(d.cmds);
      var blocks = [];
      for (var i = 0; i < s.colors; i++) blocks.push({ label: 'Colour ' + (i + 1), hex: VIEWER_COLORS[i % VIEWER_COLORS.length] });
      $('simRange').max = s.stitches; $('simRange').value = s.stitches;
      showStats(s, blocks);
      drawPreview();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch(function (err) { toast('Could not read that file: ' + err.message); });
    e.target.value = '';
  });

  function closeViewer() {
    ui.viewer = null;
    $('viewerBar').hidden = true;
  }
  $('closeViewer').addEventListener('click', function () { closeViewer(); regenerate(); });

  /* ---------- stitch-out simulation ---------- */

  $('simRange').addEventListener('input', function () { stopPlay(); drawPreview(); });
  $('showJumps').addEventListener('change', drawPreview);

  var playRaf = null;
  function stopPlay() { if (playRaf) cancelAnimationFrame(playRaf); playRaf = null; $('playBtn').textContent = '▶'; }
  $('playBtn').addEventListener('click', function () {
    if (playRaf) { stopPlay(); return; }
    var r = $('simRange'), max = +r.max;
    if (+r.value >= max) r.value = 0;
    $('playBtn').textContent = '❚❚';
    var start = performance.now(), from = +r.value, dur = 8000 * (1 - from / Math.max(1, max));
    (function step(now) {
      var v = Math.min(max, Math.round(from + (max - from) * (now - start) / Math.max(1, dur)));
      r.value = v;
      drawPreview();
      if (v < max) playRaf = requestAnimationFrame(step); else stopPlay();
    })(start);
  });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { drawMotif(); drawPreview(); }, 120);
  });

  /* ---------- start ---------- */
  var editorReady = false;
  OS.shapeEditor.init({
    state: function () { return state; },
    result: function () { return ui.viewer ? null : ui.result; },
    transform: function () { return ui.transform || { scale: 1, ox: 0, oy: 0 }; },
    isShapes: function () { return isShapes() && !ui.viewer; },
    redraw: drawPreview,
    regenerateNow: regenerate,
    changed: changed,
    toast: toast,
    esc: escapeHtml
  });
  editorReady = true;
  fillPresets();
  bindForm();
  applyMode();
  renderThreadWidgets();
  drawMotif();
  regenerate();
})();
