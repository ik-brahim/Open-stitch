/*
 * Open Stitch — application: state, persistence, undo/redo, preview,
 * modes, threads, settings, export, machine test and viewer.
 */
(function () {
  'use strict';

  var OS = window.OpenStitch, UI = OS.ui, $ = UI.$, esc = UI.esc, toast = UI.toast;
  var STORE_KEY = 'openstitch.project.v1';
  var MAX_THREADS = 12;
  var VIEWER_COLORS = ['#1f3a93', '#c0392b', '#2e9e5b', '#8e44ad', '#e67e22', '#16a085', '#2c3e50', '#d4ac0d', '#7f8c8d', '#b03a6f'];
  var SHAPE_SETTINGS = ['density', 'tatamiSpacing', 'tatamiLength', 'pullComp', 'underlayType', 'knockdown'];

  var state = load() || fresh();
  var ui = { viewer: null, result: null, transform: null };

  /* ---------- persistence ---------- */

  function fresh() {
    var d = OS.generator.defaults();
    d.mode = 'border';
    d.shapes = OS.shapes.defaults();
    d.stitch.trimJumps = 3;
    d.exportFormat = 'dst';
    d.fabric = 'woven';
    d.customFabric = null;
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
        return { name: String(t.name || 'Thread'), hex: /^#[0-9a-f]{6}$/i.test(t.hex) ? t.hex : '#333333', code: t.code ? String(t.code).slice(0, 24) : '' };
      }) : d.threads,
      motif: p.motif && p.motif.w > 0 && p.motif.h > 0 && Array.isArray(p.motif.cells) && p.motif.cells.length === p.motif.w * p.motif.h ? p.motif : d.motif,
      layout: Object.assign({}, d.layout, p.layout || {}),
      frame: Object.assign({}, d.frame, p.frame || {}),
      outline: Object.assign({}, d.outline, p.outline || {}),
      stitch: Object.assign({}, d.stitch, p.stitch || {}),
      hoop: p.hoop || d.hoop,
      mode: p.mode === 'shapes' ? 'shapes' : 'border',
      shapes: d.shapes,
      exportFormat: OS.formats.FORMATS[p.exportFormat] ? p.exportFormat : 'dst',
      fabric: typeof p.fabric === 'string' ? p.fabric : '',
      customFabric: p.customFabric && typeof p.customFabric === 'object' ? p.customFabric : null
    };
    out.layout.cycle = Object.assign({}, d.layout.cycle, (p.layout && p.layout.cycle) || {});
    var n = out.threads.length;
    var fix = function (i) { i = i | 0; return i >= 0 && i < n ? i : 0; };
    out.motif.cells = out.motif.cells.map(function (v) { return v >= 0 && v < n ? v : -1; });
    out.frame.thread = fix(out.frame.thread);
    out.outline.thread = fix(out.outline.thread);
    out.layout.cycle.thread = fix(out.layout.cycle.thread);
    out.layout.cycle.seq = (out.layout.cycle.seq || []).filter(function (i) { return i >= 0 && i < n; });
    if (p.shapes && typeof p.shapes === 'object') {
      var sh = Object.assign({}, d.shapes, p.shapes);
      if (p.shapes.underlay === false && !p.shapes.underlayType) sh.underlayType = 'none';
      sh.underlay = true;
      sh.elements = (Array.isArray(p.shapes.elements) ? p.shapes.elements : []).filter(function (el) {
        return el && OS.shapes.KINDS[el.kind];
      }).map(function (el) {
        var base = OS.shapes.makeElement(el.kind);
        var m = Object.assign(base, el);
        m.repeat = Object.assign({}, base.repeat, el.repeat || {});
        ['x', 'y', 'rot', 'size', 'width', 'angle'].forEach(function (k) { m[k] = isFinite(+m[k]) ? +m[k] : base[k]; });
        m.thread = fix(m.thread);
        m.outlineThread = fix(m.outlineThread);
        if (m.kind === 'curve' && !(Array.isArray(m.ctrl) && m.ctrl.length >= 2)) m.ctrl = base.ctrl;
        if ((m.kind === 'poly' || m.kind === 'path') && !Array.isArray(m.pts)) m.pts = base.pts;
        if (m.kind === 'text') m.text = String(m.text == null ? '' : m.text).slice(0, 200);
        return m;
      });
      out.shapes = sh;
    }
    out.stitch.trimJumps = Math.max(1, Math.min(8, (out.stitch.trimJumps | 0) || 3));
    return out;
  }

  /* ---------- undo / redo ---------- */

  var hist = { past: [], future: [], last: null, timer: null };
  function recordHistory(now) {
    clearTimeout(hist.timer);
    var take = function () {
      var snap = JSON.stringify(state);
      if (snap === hist.last) return;
      if (hist.last !== null) { hist.past.push(hist.last); if (hist.past.length > 150) hist.past.shift(); }
      hist.last = snap;
      hist.future = [];
      syncUndo();
    };
    if (now) take(); else hist.timer = setTimeout(take, 350);
  }
  function restore(snap) {
    state = sanitize(JSON.parse(snap));
    refreshAll(true);
    // compare future edits against the restored (normalised) state
    hist.last = JSON.stringify(state);
    syncUndo();
  }
  function undo() {
    recordHistory(true);
    if (!hist.past.length) return;
    hist.future.push(hist.last);
    restore(hist.past.pop());
  }
  function redo() {
    if (!hist.future.length) return;
    hist.past.push(hist.last);
    restore(hist.future.pop());
  }
  function syncUndo() {
    $('undoBtn').disabled = !hist.past.length && JSON.stringify(state) === hist.last;
    $('redoBtn').disabled = !hist.future.length;
  }

  /* ---------- generation + preview ---------- */

  var genTimer = null;
  function changed() {
    clearTimeout(genTimer);
    genTimer = setTimeout(function () { regenerate(); save(); recordHistory(); }, 80);
    $('undoBtn').disabled = false;
  }

  function regenerate() {
    try {
      ui.result = isShapes() ? OS.shapes.generate(state) : OS.generator.generate(state);
    } catch (e) {
      console.error(e);
      ui.result = { cmds: [{ t: 'end' }], blocks: [] };
    }
    var s = OS.dst.stats(ui.result.cmds);
    $('simRange').max = s.stitches;
    $('simRange').value = s.stitches;
    if (!ui.viewer) showStats(s, ui.result.blocks.map(function (b) {
      var t = state.threads[b.thread] || {};
      return { label: b.label, hex: t.hex, thread: b.thread };
    }));
    drawPreview();
  }

  function current() {
    if (ui.viewer) {
      var vc = ui.viewer.colors;
      return { cmds: ui.viewer.cmds, colorFor: function (i) { return (vc && vc[i]) || VIEWER_COLORS[i % VIEWER_COLORS.length]; } };
    }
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
      regenerate(); save(); recordHistory(true);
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
      return '<span class="blk"><i style="background:' + esc(b.hex || '#333') + '"></i>' + (i + 1) + '. ' + esc(b.label) + '</span>';
    }).join('');

    var warn = $('hoopWarn');
    var hoop = ui.viewer ? 'none' : state.hoop;
    if (hoop && hoop !== 'none') {
      var hw = hoop.split('x').map(Number);
      var fits = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
      warn.hidden = fits;
      if (!fits) warn.textContent = 'Too big for a ' + hw[0] + ' × ' + hw[1] + ' mm hoop. Make it smaller or choose a bigger hoop.';
    } else warn.hidden = true;
  }

  /* ---------- threads ---------- */

  function threadOptions(sel, value) {
    sel.innerHTML = state.threads.map(function (t, i) {
      return '<option value="' + i + '">' + (i + 1) + '. ' + esc(t.name) + '</option>';
    }).join('');
    sel.value = String(value);
  }

  function renderThreadWidgets() {
    var pt = OS.motifEditor.paintThread();
    if (pt >= state.threads.length) { pt = 0; OS.motifEditor.setPaintThread(0); }
    $('paintThreads').innerHTML = state.threads.map(function (t, i) {
      return '<button class="chip' + (i === pt ? ' on' : '') + '" data-i="' + i + '" title="' + esc(t.name) + '">' +
        '<i style="background:' + esc(t.hex) + '"></i>' + (i + 1) + '</button>';
    }).join('');
    $('paintThreads').querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () { OS.motifEditor.setPaintThread(+b.dataset.i); renderThreadWidgets(); });
    });

    var seq = state.layout.cycle.seq;
    $('cycleSeq').innerHTML = state.threads.map(function (t, i) {
      var pos = seq.indexOf(i);
      return '<button class="chip' + (pos >= 0 ? ' on' : '') + '" data-i="' + i + '">' +
        '<i style="background:' + esc(t.hex) + '"></i>' + (pos >= 0 ? '<b>' + (pos + 1) + '</b>' : '') + esc(t.name) + '</button>';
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

    $('threadList').innerHTML = state.threads.map(function (t, i) {
      return '<div class="thread-row" data-i="' + i + '">' +
        '<span class="num">' + (i + 1) + '</span>' +
        '<input type="color" value="' + esc(t.hex) + '" aria-label="Colour of thread ' + (i + 1) + '">' +
        '<input type="text" class="tname" value="' + esc(t.name) + '" maxlength="24" aria-label="Name of thread ' + (i + 1) + '">' +
        '<input type="text" class="tcode" value="' + esc(t.code || '') + '" maxlength="24" placeholder="Code" aria-label="Brand code of thread ' + (i + 1) + '">' +
        (state.threads.length > 1 ? '<button class="btn small ghost danger" aria-label="Remove thread ' + (i + 1) + '">✕</button>' : '') +
        '</div>';
    }).join('');
    $('threadList').querySelectorAll('.thread-row').forEach(function (row) {
      var i = +row.dataset.i;
      row.querySelector('input[type=color]').addEventListener('input', function (e) {
        state.threads[i].hex = e.target.value; OS.motifEditor.draw(); changed();
      });
      row.querySelector('input[type=color]').addEventListener('change', renderThreadWidgets);
      row.querySelector('.tname').addEventListener('change', function (e) {
        state.threads[i].name = e.target.value || ('Thread ' + (i + 1)); renderThreadWidgets(); changed();
      });
      row.querySelector('.tcode').addEventListener('change', function (e) {
        state.threads[i].code = e.target.value.trim(); changed();
      });
      var del = row.querySelector('button');
      if (del) del.addEventListener('click', function () { removeThread(i); });
    });
    $('addThread').disabled = state.threads.length >= MAX_THREADS;
    if (editorReady) OS.shapeEditor.refresh();
  }

  function removeThread(k) {
    var used = state.motif.cells.some(function (v) { return v === k; }) ||
      state.shapes.elements.some(function (el) { return el.thread === k || el.outlineThread === k; });
    if (used && !UI.confirmInline('Thread ' + (k + 1) + ' is in use. Remove it anyway?')) return;
    state.threads.splice(k, 1);
    var remap = function (v) { return v === k ? -1 : v > k ? v - 1 : v; };
    var keep = function (v) { var r = remap(v); return r < 0 ? 0 : r; };
    state.motif.cells = state.motif.cells.map(remap);
    state.frame.thread = keep(state.frame.thread);
    state.outline.thread = keep(state.outline.thread);
    state.layout.cycle.thread = keep(state.layout.cycle.thread);
    state.layout.cycle.seq = state.layout.cycle.seq.map(remap).filter(function (v) { return v >= 0; });
    state.shapes.elements.forEach(function (el) { el.thread = keep(el.thread); el.outlineThread = keep(el.outlineThread); });
    renderThreadWidgets(); OS.motifEditor.draw(); changed();
  }

  /* ---------- settings ---------- */

  function bindForm() {
    var c = changed;
    $('designName').value = state.name;
    UI.num('cell', function () { return state.layout.cell; }, function (v) { state.layout.cell = v; }, c);
    UI.num('repeats', function () { return state.layout.repeats; }, function (v) { state.layout.repeats = Math.round(v); }, c);
    UI.num('gap', function () { return state.layout.gap; }, function (v) { state.layout.gap = Math.round(v); }, c);
    UI.chk('mirrorAlt', function () { return state.layout.mirrorAlternate; }, function (v) { state.layout.mirrorAlternate = v; }, c);
    UI.chk('cycleOn', function () { return state.layout.cycle.enabled; }, function (v) { state.layout.cycle.enabled = v; }, function () { syncCycleBox(); c(); });
    UI.sel('cycleThread', function () { return state.layout.cycle.thread; }, function (v) { state.layout.cycle.thread = +v; }, c);
    UI.sel('frameType', function () { return state.frame.type; }, function (v) { state.frame.type = v; }, c);
    UI.sel('frameThread', function () { return state.frame.thread; }, function (v) { state.frame.thread = +v; }, c);
    UI.num('frameGap', function () { return state.frame.gap; }, function (v) { state.frame.gap = Math.round(v); }, c);
    UI.chk('outlineOn', function () { return state.outline.enabled; }, function (v) { state.outline.enabled = v; }, c);
    UI.num('outlineMargin', function () { return state.outline.margin; }, function (v) { state.outline.margin = v; }, c);
    UI.sel('outlineThread', function () { return state.outline.thread; }, function (v) { state.outline.thread = +v; }, c);
    UI.num('trimOver', function () { return state.stitch.trimOver; }, function (v) { state.stitch.trimOver = v; }, c);
    UI.num('runLength', function () { return state.stitch.runLength; }, function (v) { state.stitch.runLength = v; }, c);
    UI.num('trimJumps', function () { return state.stitch.trimJumps; }, function (v) { state.stitch.trimJumps = Math.round(v); }, c);
    UI.chk('tie', function () { return state.stitch.tie; }, function (v) { state.stitch.tie = v; }, c);
    UI.sel('hoop', function () { return state.hoop; }, function (v) { state.hoop = v; }, c);
    var custom = function () { state.fabric = ''; $('fabric').value = ''; c(); };
    UI.num('density', function () { return state.shapes.density; }, function (v) { state.shapes.density = v; }, custom);
    UI.num('tatamiSpacing', function () { return state.shapes.tatamiSpacing; }, function (v) { state.shapes.tatamiSpacing = v; }, custom);
    UI.num('tatamiLength', function () { return state.shapes.tatamiLength; }, function (v) { state.shapes.tatamiLength = v; }, custom);
    UI.num('pullComp', function () { return state.shapes.pullComp; }, function (v) { state.shapes.pullComp = v; }, custom);
    UI.sel('underlayType', function () { return state.shapes.underlayType; }, function (v) { state.shapes.underlayType = v; }, custom);
    UI.chk('knockdown', function () { return state.shapes.knockdown; }, function (v) { state.shapes.knockdown = v; }, custom);
    UI.chk('cutUnder', function () { return state.shapes.cutUnder; }, function (v) { state.shapes.cutUnder = v; }, c);
    UI.sel('exportFormat', function () { return state.exportFormat; }, function (v) { state.exportFormat = v; }, function () { save(); syncExportLabel(); });
    $('fabric').addEventListener('change', function () { applyFabric($('fabric').value); });
    $('motifW').value = state.motif.w;
    $('motifH').value = state.motif.h;
    syncCycleBox();
  }

  function fillFabrics() {
    var F = OS.tools.FABRICS;
    var opts = '<option value="">Custom</option>' + Object.keys(F).map(function (k) {
      return '<option value="' + k + '">' + esc(F[k].label) + '</option>';
    }).join('');
    if (state.customFabric) opts += '<option value="mine">My machine (saved)</option>';
    $('fabric').innerHTML = opts;
    $('fabric').value = state.fabric || '';
  }

  function applyFabric(id) {
    var src = id === 'mine' ? state.customFabric : OS.tools.FABRICS[id];
    state.fabric = id;
    if (src) {
      SHAPE_SETTINGS.forEach(function (k) { if (src[k] !== undefined) state.shapes[k] = src[k]; });
      if (src.trimJumps) state.stitch.trimJumps = src.trimJumps;
      syncSettingFields();
      toast((id === 'mine' ? 'My machine' : src.label) + ': settings applied. Sew the machine test to fine-tune.');
    }
    changed();
  }

  function syncSettingFields() {
    ['density', 'tatamiSpacing', 'tatamiLength', 'pullComp'].forEach(function (k) { $(k).value = state.shapes[k]; });
    $('underlayType').value = state.shapes.underlayType;
    $('knockdown').checked = !!state.shapes.knockdown;
    $('cutUnder').checked = state.shapes.cutUnder !== false;
    $('trimJumps').value = state.stitch.trimJumps;
  }

  function refreshAll(fromHistory) {
    var ids = { cell: state.layout.cell, repeats: state.layout.repeats, gap: state.layout.gap, frameGap: state.frame.gap,
      outlineMargin: state.outline.margin, trimOver: state.stitch.trimOver, runLength: state.stitch.runLength,
      motifW: state.motif.w, motifH: state.motif.h, frameType: state.frame.type, hoop: state.hoop, designName: state.name,
      exportFormat: state.exportFormat };
    Object.keys(ids).forEach(function (k) { $(k).value = ids[k]; });
    $('mirrorAlt').checked = state.layout.mirrorAlternate;
    $('cycleOn').checked = state.layout.cycle.enabled;
    $('outlineOn').checked = state.outline.enabled;
    $('tie').checked = state.stitch.tie;
    syncSettingFields();
    fillFabrics();
    syncCycleBox();
    syncExportLabel();
    applyMode();
    if (!fromHistory) OS.shapeEditor.deselect();
    OS.shapeEditor.refresh();
    renderThreadWidgets();
    OS.motifEditor.draw();
    regenerate();
    save();
    if (!fromHistory) recordHistory(true);
  }

  function syncCycleBox() { $('cycleBox').hidden = !state.layout.cycle.enabled; }

  $('addThread').addEventListener('click', function () {
    if (state.threads.length >= MAX_THREADS) return;
    var i = state.threads.length;
    state.threads.push({ name: 'Thread ' + (i + 1), hex: VIEWER_COLORS[i % VIEWER_COLORS.length], code: '' });
    renderThreadWidgets(); changed();
  });

  $('designName').addEventListener('input', function () { state.name = $('designName').value; save(); });

  /* ---------- export ---------- */

  function fileBase() {
    return (state.name || 'design').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, '_') || 'design';
  }
  function formatExt(fmt) { return (OS.formats.FORMATS[fmt] || OS.formats.FORMATS.dst).ext; }
  function syncExportLabel() { $('downloadDst').textContent = 'Download .' + formatExt(state.exportFormat); }

  function blockColors(result) {
    return result.blocks.map(function (b) { return (state.threads[b.thread] || {}).hex || '#333333'; });
  }

  function exportBytes(cmds, colors, label) {
    return OS.formats.write(state.exportFormat, cmds, colors, { label: label || state.name || 'OpenStitch', trimJumps: state.stitch.trimJumps });
  }

  $('downloadDst').addEventListener('click', function () {
    if (ui.viewer) { toast('Close the viewer to export your own design.'); return; }
    regenerate();
    var s = OS.dst.stats(ui.result.cmds);
    if (!s.stitches) { toast('The design is empty.'); return; }
    var name = fileBase() + '.' + formatExt(state.exportFormat);
    UI.download(new Blob([exportBytes(ui.result.cmds, blockColors(ui.result))], { type: 'application/octet-stream' }), name);
    if (!window.claude) toast('Saved ' + name + ' — ' + s.stitches.toLocaleString() + ' stitches.');
  });

  $('downloadPng').addEventListener('click', function () {
    var c = current();
    var cv = document.createElement('canvas');
    OS.render.draw(cv, c.cmds, { colorFor: c.colorFor, width: 2400, maxHeight: 2400, dpr: 1 });
    cv.toBlob(function (blob) { UI.download(blob, (ui.viewer ? ui.viewer.name.replace(/\.[^.]+$/, '') : fileBase()) + '.png'); }, 'image/png');
  });

  $('downloadSheet').addEventListener('click', function () {
    if (ui.viewer) { toast('Close the viewer to make a sheet for your own design.'); return; }
    regenerate();
    var r = ui.result, s = OS.dst.stats(r.cmds);
    var fab = state.fabric === 'mine' ? 'My machine' : (OS.tools.FABRICS[state.fabric] || {}).label || 'Custom';
    var notes = [];
    if (isShapes()) {
      notes.push('Fabric settings: ' + fab + ' — satin density ' + state.shapes.density + ' mm, fill spacing ' + state.shapes.tatamiSpacing +
        ' mm, pull comp ' + state.shapes.pullComp + ' mm, underlay ' + state.shapes.underlayType + (state.shapes.knockdown ? ', knockdown' : '') + '.');
    }
    notes.push('Trims: ' + state.stitch.trimJumps + ' jumps per trim (DST). Hoop check: ' + (state.hoop === 'none' ? 'off' : state.hoop.replace('x', ' × ') + ' mm') + '.');
    var cv = document.createElement('canvas');
    OS.tools.operatorSheet(cv, {
      title: state.name || 'Design',
      file: fileBase() + '.' + formatExt(state.exportFormat),
      format: OS.formats.FORMATS[state.exportFormat].label,
      stats: s,
      blocks: r.blocks.map(function (b) {
        var t = state.threads[b.thread] || {};
        return { hex: t.hex || '#333333', label: b.label, code: t.code || '' };
      }),
      cmds: r.cmds,
      colorFor: current().colorFor,
      notes: notes
    });
    cv.toBlob(function (blob) { UI.download(blob, fileBase() + '-sheet.png'); }, 'image/png');
  });

  $('saveProject').addEventListener('click', function () {
    UI.download(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }), fileBase() + '.openstitch.json');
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
    if (!UI.confirmInline('Reset everything to the example designs?')) return;
    state = fresh();
    refreshAll();
  });

  /* ---------- machine test ---------- */

  function calibrationDesign() {
    var c = OS.tools.calibration(state, $('calSize').value);
    var r = OS.shapes.generate(c.project);
    return { result: r, legend: c.legend, colors: r.blocks.map(function (b) { return (state.threads[b.thread] || {}).hex; }) };
  }

  $('calLegend').innerHTML = OS.tools.calibration(state, 'standard').legend.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('');

  $('calPreview').addEventListener('click', function () {
    var d = calibrationDesign();
    showViewer('Machine test (' + $('calSize').value + ')', d.result.cmds, d.colors);
  });
  $('calDownload').addEventListener('click', function () {
    var d = calibrationDesign();
    var name = 'open-stitch-test-' + $('calSize').value + '.' + formatExt(state.exportFormat);
    UI.download(new Blob([exportBytes(d.result.cmds, d.colors, 'MACHINE TEST')], { type: 'application/octet-stream' }), name);
  });
  $('saveMine').addEventListener('click', function () {
    var mine = { trimJumps: state.stitch.trimJumps };
    SHAPE_SETTINGS.forEach(function (k) { mine[k] = state.shapes[k]; });
    state.customFabric = mine;
    state.fabric = 'mine';
    fillFabrics();
    changed();
    toast('Saved as "My machine". Pick it under Fabric any time.');
  });

  /* ---------- viewer ---------- */

  function showViewer(name, cmds, colors) {
    ui.viewer = { name: name, cmds: cmds, colors: colors || null };
    $('viewerName').textContent = name;
    $('viewerBar').hidden = false;
    var s = OS.dst.stats(cmds);
    var blocks = [];
    for (var i = 0; i < s.colors; i++) blocks.push({ label: 'Colour ' + (i + 1), hex: (colors && colors[i]) || VIEWER_COLORS[i % VIEWER_COLORS.length] });
    $('simRange').max = s.stitches; $('simRange').value = s.stitches;
    showStats(s, blocks);
    drawPreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('openDst').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    f.arrayBuffer().then(function (buf) {
      var d = OS.formats.read(f.name, buf);
      showViewer(f.name + (d.label ? ' (' + d.label + ')' : ''), d.cmds, d.colors);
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

  /* ---------- keyboard and resize ---------- */

  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    var mod = e.ctrlKey || e.metaKey;
    if (mod && !typing && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && !typing && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if (typing || !isShapes() || ui.viewer) return;
    OS.shapeEditor.key(e);
  });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { OS.motifEditor.draw(); drawPreview(); }, 120);
  });

  /* ---------- start ---------- */

  var editorReady = false;
  var api = {
    state: function () { return state; },
    result: function () { return ui.viewer ? null : ui.result; },
    transform: function () { return ui.transform || { scale: 1, ox: 0, oy: 0 }; },
    isShapes: function () { return isShapes() && !ui.viewer; },
    redraw: drawPreview,
    regenerateNow: regenerate,
    changed: changed,
    threadsChanged: renderThreadWidgets,
    toast: toast,
    esc: esc,
    maxThreads: MAX_THREADS
  };
  OS.motifEditor.init(api);
  OS.shapeEditor.init(api);
  editorReady = true;
  fillFabrics();
  bindForm();
  syncExportLabel();
  applyMode();
  renderThreadWidgets();
  OS.motifEditor.draw();
  regenerate();
  recordHistory(true);
  syncUndo();
})();
