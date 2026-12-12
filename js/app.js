/*
 * Open Stitch — application shell: preferences (theme, Easy / Expert),
 * projects, undo/redo, stage and status bar, panels and sheets, threads,
 * machine settings, export, dialogs, viewer, offline install, shortcuts.
 */
(function () {
  'use strict';

  var OS = window.OpenStitch, UI = OS.ui, $ = UI.$, esc = UI.esc, toast = UI.toast;
  var t = OS.i18n.t;
  var MAX_THREADS = 12;
  var VIEWER_COLORS = ['#1f3a93', '#c0392b', '#2e9e5b', '#8e44ad', '#e67e22', '#16a085', '#2c3e50', '#d4ac0d', '#7f8c8d', '#b03a6f'];
  var SHAPE_SETTINGS = ['density', 'tatamiSpacing', 'tatamiLength', 'pullComp', 'underlayType', 'knockdown'];
  var root = document.documentElement;

  /* ---------- preferences ---------- */

  var prefs = (function () {
    var d = { theme: 'auto', ui: 'easy', lang: OS.i18n.detect(), realistic: true, tourDone: false };
    try { return Object.assign(d, JSON.parse(localStorage.getItem('openstitch.prefs') || '{}')); }
    catch (e) { return d; }
  })();
  OS.i18n.set(prefs.lang);
  function savePrefs() { try { localStorage.setItem('openstitch.prefs', JSON.stringify(prefs)); } catch (e) { /* ignore */ } }
  function applyPrefs() {
    if (prefs.theme === 'light' || prefs.theme === 'dark') root.setAttribute('data-theme', prefs.theme);
    else root.removeAttribute('data-theme');
    root.setAttribute('data-ui', prefs.ui === 'expert' ? 'expert' : 'easy');
    document.querySelectorAll('.ui-switch [data-ui]').forEach(function (b) {
      var on = b.dataset.ui === prefs.ui;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $('themeSel').value = prefs.theme;
    $('uiSel').value = prefs.ui;
    $('langSel').value = prefs.lang;
    $('realView').classList.toggle('on', prefs.realistic !== false);
    var tg = document.querySelector('[data-act=toggleUi]');
    if (tg) tg.lastChild.textContent = t(prefs.ui === 'easy' ? 'Switch to Expert' : 'Switch to Easy');
  }

  // re-render everything that holds translated text
  function setLang(l) {
    prefs.lang = l === 'fr' ? 'fr' : 'en';
    savePrefs();
    OS.i18n.set(prefs.lang);
    applyPrefs();
    OS.motifEditor.fillPresets();
    OS.shapeEditor.renderAddButtons();
    fillProfiles(); fillFabrics();
    $('calLegend').innerHTML = OS.tools.calibration(state, 'standard').legend.map(function (l2) { return '<li>' + esc(t(l2)) + '</li>'; }).join('');
    renderThreadWidgets();
    renderPalettes();
    OS.shapeEditor.refresh();
    regenerate();
  }
  function setUi(level) {
    prefs.ui = level === 'expert' ? 'expert' : 'easy';
    savePrefs(); applyPrefs();
    OS.shapeEditor.refresh();
    drawPreview(); showCurrentStats();
    toast(t(prefs.ui === 'expert' ? 'Expert mode: every tool and setting.' : 'Easy mode: just the essentials.'));
  }
  function isEasy() { return prefs.ui !== 'expert'; }

  /* ---------- project state ---------- */

  function fresh() {
    var d = OS.generator.defaults();
    d.name = t('My design');
    d.threads.forEach(function (th) { th.name = t(th.name); });
    d.mode = 'border';
    d.shapes = OS.shapes.defaults();
    d.exportFormat = 'dst';
    d.fabric = 'woven';
    d.customFabric = null;
    d.profile = 'files';
    OS.templates.applyProfile(d, 'files');
    return d;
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
      hoop: typeof p.hoop === 'string' && /^(none|\d+x\d+)$/.test(p.hoop) ? p.hoop : d.hoop,
      mode: p.mode === 'shapes' ? 'shapes' : 'border',
      shapes: d.shapes,
      exportFormat: OS.formats.FORMATS[p.exportFormat] ? p.exportFormat : d.exportFormat,
      fabric: typeof p.fabric === 'string' ? p.fabric : '',
      customFabric: p.customFabric && typeof p.customFabric === 'object' ? p.customFabric : null,
      profile: typeof p.profile === 'string' ? p.profile : ''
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
        if (m.kind === 'text') {
          m.text = String(m.text == null ? '' : m.text).slice(0, 200);
          if (!OS.font.STYLES[m.fontStyle]) m.fontStyle = 'block';
        }
        if (m.kind === 'band') {
          if (!(m.motif && m.motif.w > 0 && m.motif.h > 0 && Array.isArray(m.motif.cells) && m.motif.cells.length === m.motif.w * m.motif.h)) m.motif = OS.motifs.build('star');
          m.motif.cells = m.motif.cells.map(function (v) { return v >= 0 && v < n ? v : -1; });
          m.cycle = Object.assign({ enabled: false, thread: 0, seq: [] }, m.cycle || {});
          m.cycle.seq = (m.cycle.seq || []).filter(function (i) { return i >= 0 && i < n; });
          m.frameThread = fix(m.frameThread);
        }
        return m;
      });
      out.shapes = sh;
    }
    out.stitch.trimJumps = Math.max(1, Math.min(8, (out.stitch.trimJumps | 0) || 3));
    if (out.stitch.origin !== 'center' && out.stitch.origin !== 'top-center') out.stitch.origin = 'center';
    return out;
  }

  OS.projects.migrate();
  var currentId = OS.projects.current();
  var firstRun = false;
  var state = currentId ? sanitize(OS.projects.load(currentId)) : null;
  if (!state || !currentId) {
    var recent = OS.projects.list()[0];
    if (recent) { currentId = recent.id; state = sanitize(OS.projects.load(recent.id)); OS.projects.setCurrent(currentId); }
    else { state = fresh(); currentId = OS.projects.create(state); firstRun = true; }
  }
  var ui = { viewer: null, result: null, transform: null };

  var saveTimer = null;
  function save() {
    $('savedState').textContent = t('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var ok = OS.projects.save(currentId, state);
      $('savedState').textContent = t(ok ? 'Saved' : 'Not saved (storage blocked)');
      if (ok && !ui.persistAsked) { ui.persistAsked = true; OS.store.persist(); }
      if (!ok && !ui.saveWarned) {
        ui.saveWarned = true;
        toast(t('This browser would not save the design: its storage is full or blocked. Back up your designs from My designs.'));
      }
      if (ok) ui.saveWarned = false;
    }, 250);
  }

  /* ---------- version history ---------- */

  // Versions live in IndexedDB (OS.store): they can grow far beyond what
  // localStorage holds. Writes are queued so quick exports don't race.
  var MAX_VERSIONS = 30, vQueue = Promise.resolve();
  function versionsKey(id) { return 'v:' + id; }
  function versions(id) {
    return OS.store.get(versionsKey(id || currentId)).then(function (l) { return Array.isArray(l) ? l : []; }).catch(function () { return []; });
  }
  function addVersion(name, snapshot, exported) {
    var id = currentId, snap = snapshot || JSON.parse(JSON.stringify(state));
    vQueue = vQueue.then(function () {
      return versions(id).then(function (list) {
        // exporting the same design in several formats keeps one version
        if (exported && list[0] && list[0].exported && JSON.stringify(list[0].state) === JSON.stringify(snap)) {
          if (list[0].files.indexOf(exported) < 0) list[0].files.push(exported);
          list[0].name = t('Exported {file}', { file: list[0].files.join(', ') });
          list[0].time = Date.now();
        } else {
          list.unshift({ name: name, time: Date.now(), state: snap, exported: !!exported, files: exported ? [exported] : [] });
        }
        return OS.store.set(versionsKey(id), list.slice(0, MAX_VERSIONS));
      });
    }).catch(function () { toast(t('Could not save the version: browser storage is full or blocked.')); });
    return vQueue;
  }
  // v5 kept versions in localStorage: move them over once
  function migrateVersions() {
    var moved = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('openstitch.v.') === 0) moved.push(k);
      }
    } catch (e) { return; }
    moved.forEach(function (k) {
      var list;
      try { list = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { list = []; }
      OS.store.set(versionsKey(k.slice('openstitch.v.'.length)), list).then(function () {
        try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
      });
    });
  }
  function openHistory() {
    return vQueue.then(function () { return versions(); }).then(function (list) {
      $('versionList').innerHTML = list.length ? list.map(function (v, i) {
        return '<div class="version"><b>' + esc(v.name) + '</b><small>' + new Date(v.time).toLocaleString() + '</small>' +
          '<button class="btn small" data-v="' + i + '">' + esc(t('Restore')) + '</button></div>';
      }).join('') : '<p class="hint">' + esc(t('No saved versions yet.')) + '</p>';
      $('versionList').querySelectorAll('[data-v]').forEach(function (b) {
        b.addEventListener('click', function () {
          var v = list[+b.dataset.v];
          if (!v) return;
          addVersion(t('Before restoring “{name}”', { name: v.name }));
          state = sanitize(v.state);
          hist.past = []; hist.future = []; hist.last = null;
          refreshAll();
          $('historyDlg').close();
          toast(t('Restored “{name}”.', { name: v.name }));
        });
      });
      if (!$('historyDlg').open) { $('versionName').value = ''; $('historyDlg').showModal(); }
    });
  }
  $('saveVersion').addEventListener('click', function () {
    addVersion($('versionName').value.trim() || t('Version of {date}', { date: new Date().toLocaleString() }));
    $('versionName').value = '';
    openHistory();
  });

  // Replace the open design with a new one (from the guide or a file).
  function adopt(newState, asNew) {
    state = sanitize(newState);
    if (asNew !== false) currentId = OS.projects.create(state);
    OS.projects.setCurrent(currentId);
    closeViewer();
    hist.past = []; hist.future = []; hist.last = null;
    refreshAll();
  }

  function openProject(id) {
    var s = OS.projects.load(id);
    if (!s) { toast('That design could not be opened.'); return; }
    currentId = id;
    OS.projects.setCurrent(id);
    state = sanitize(s);
    closeViewer();
    hist.past = []; hist.future = []; hist.last = null;
    refreshAll();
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

  /* ---------- generation, stage and status ---------- */

  var genTimer = null;
  function changed() {
    clearTimeout(genTimer);
    genTimer = setTimeout(function () { regenerate(); save(); recordHistory(); maybeHint(); }, 80);
    $('undoBtn').disabled = false;
  }

  // Easy mode: after a few edits, suggest exporting
  function maybeHint() {
    ui.edits = (ui.edits || 0) + 1;
    if (!isEasy() || ui.hintDone || ui.edits < 3 || ui.viewer || ui.paint) return;
    if (!ui.result || !OS.dst.stats(ui.result.cmds).stitches) return;
    $('exportHint').hidden = false;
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
    if (!ui.viewer) showStats(s, designBlocks());
    drawPreview();
  }

  function designBlocks() {
    var per = OS.tools.stitchesPerBlock(ui.result.cmds);
    return ui.result.blocks.map(function (b, i) {
      var th = state.threads[b.thread] || {};
      return { label: b.label, hex: th.hex, thread: b.thread, stitches: per[i] || 0 };
    });
  }
  function showCurrentStats() {
    var c = current();
    var s = OS.dst.stats(c.cmds);
    if (ui.viewer) showStats(s, viewerBlocks(s)); else showStats(s, designBlocks());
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

  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function themeColors() { return { ruler: cssVar('--ruler'), muted: cssVar('--muted'), line: cssVar('--line') }; }

  function drawPreview() {
    var c = current();
    var sim = $('simRange');
    var limit = +sim.value >= +sim.max ? null : +sim.value;
    var shapes = isShapes() && !ui.viewer;
    var wrap = $('canvasWrap');
    ui.transform = OS.render.draw($('preview'), c.cmds, {
      colorFor: c.colorFor,
      limit: limit,
      showJumps: $('showJumps').checked,
      view: shapes ? OS.shapeEditor.view() : null,
      overlay: shapes ? OS.shapeEditor.overlay : null,
      width: wrap.clientWidth, height: wrap.clientHeight,
      pad: shapes ? 14 : 28,
      rulers: !isEasy(),
      theme: themeColors(),
      fabric: cssVar('--fabric'),
      realistic: prefs.realistic !== false
    });
    if (ui.paint) OS.motifEditor.draw();
    $('simCount').textContent = (limit == null ? (+sim.max).toLocaleString() : limit.toLocaleString() + ' / ' + (+sim.max).toLocaleString()) + ' st';
  }

  function isShapes() { return state.mode === 'shapes'; }

  function showStats(s, blocks) {
    var minutes = Math.max(1, Math.round(s.stitches / 700));
    var hoop = ui.viewer ? 'none' : state.hoop, fitHtml = '';
    var warn = $('hoopWarn');
    if (hoop && hoop !== 'none' && s.stitches) {
      var hw = hoop.split('x').map(Number);
      var fits = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
      fitHtml = '<span class="' + (fits ? 'fit-ok' : 'fit-bad') + '">' + (fits ? '✓ ' + t('fits') + ' ' : '✕ ' + t('too big for') + ' ') + hw[0] + ' × ' + hw[1] + '</span>';
      warn.hidden = fits || ui.paint;
      if (!fits) warn.textContent = t('Too big for the {w} × {h} mm frame. Make it smaller, pick another frame in the Machine tab, or export it in several hoopings.', { w: hw[0], h: hw[1] });
    } else warn.hidden = true;
    $('stats').innerHTML =
      '<span><b>' + s.width.toFixed(1) + ' × ' + s.height.toFixed(1) + '</b> mm</span>' +
      '<span><b>' + s.stitches.toLocaleString() + '</b> ' + t('stitches') + '</span>' +
      '<span><b>' + blocks.length + '</b> ' + t(blocks.length === 1 ? 'colour' : 'colours') + '</span>' +
      '<span class="x-only"><b>' + s.trims + '</b> ' + t('trims') + '</span>' +
      '<span>≈ <b>' + minutes + '</b> min</span>' + fitHtml;
    $('blocks').innerHTML = blocks.length ? blocks.map(function (b, i) {
      return '<div class="blk"><span class="n">' + (i + 1) + '</span><i style="background:' + esc(b.hex || '#333') + '"></i>' + esc(t(b.label)) +
        (b.stitches != null ? '<span class="c">' + b.stitches.toLocaleString() + ' st</span>' : '') + '</div>';
    }).join('') : '<p class="hint">' + t('Nothing to sew yet.') + '</p>';
    $('formatChip').textContent = (OS.formats.FORMATS[state.exportFormat] || {}).ext ? '.' + OS.formats.FORMATS[state.exportFormat].ext.toUpperCase() : '';
    $('preview').setAttribute('aria-label', t('Design preview: {w} × {h} mm, {n} stitches, {c} colours', {
      w: s.width.toFixed(0), h: s.height.toFixed(0), n: s.stitches.toLocaleString(), c: blocks.length }));
  }

  /* ---------- modes, tabs and sheets ---------- */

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
      $('cursorPos').textContent = '';
      setPaint(false);
      closeViewer();
      applyMode();
      OS.shapeEditor.refresh();
      regenerate(); save(); recordHistory(true);
      requestAnimationFrame(drawPreview);
    });
  });

  function showTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.tab === name); });
    document.querySelectorAll('.pane').forEach(function (p) { p.classList.toggle('on', p.dataset.pane === name); });
    document.querySelectorAll('.mobilebar [data-mtab]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mtab === name && document.body.classList.contains('sheet-open'));
    });
    if (name === 'design') requestAnimationFrame(OS.motifEditor.draw);
  }
  document.querySelectorAll('.tab').forEach(function (t) { t.addEventListener('click', function () { showTab(t.dataset.tab); }); });
  document.querySelectorAll('.mobilebar [data-mtab]').forEach(function (b) {
    b.addEventListener('click', function () {
      var pane = document.querySelector('.pane.on');
      var open = document.body.classList.contains('sheet-open');
      if (open && pane && pane.dataset.pane === b.dataset.mtab) { document.body.classList.remove('sheet-open'); }
      else { document.body.classList.add('sheet-open'); }
      showTab(b.dataset.mtab);
      $('addSheet').hidden = true;
    });
  });
  $('sheetHandle').addEventListener('click', function () { document.body.classList.remove('sheet-open'); showTab(document.querySelector('.pane.on').dataset.pane); });
  // tapping the canvas on a phone tucks the sheet away
  $('canvasWrap').addEventListener('pointerdown', function () {
    if (window.innerWidth <= 860 && document.body.classList.contains('sheet-open') && !isShapes()) {
      document.body.classList.remove('sheet-open'); showTab(document.querySelector('.pane.on').dataset.pane);
    }
  });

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
    ['cycleThread', 'frameThread', 'outlineThread'].forEach(function (id) { OS.colors.enhanceSelect($(id), state.threads); });

    $('threadList').innerHTML = state.threads.map(function (th, i) {
      return '<div class="thread-row" data-i="' + i + '">' +
        '<span class="num">' + (i + 1) + '</span>' +
        '<button class="sw-btn" style="background:' + esc(th.hex) + '" aria-label="' + esc(t('Change the colour of thread {n}', { n: i + 1 })) + '"></button>' +
        '<input type="text" class="tname" value="' + esc(th.name) + '" maxlength="24" aria-label="' + esc(t('Name of thread {n}', { n: i + 1 })) + '">' +
        '<input type="text" class="tcode x-only" value="' + esc(th.code || '') + '" maxlength="24" placeholder="' + esc(t('Code')) + '" aria-label="' + esc(t('Brand code of thread {n}', { n: i + 1 })) + '">' +
        (state.threads.length > 1 ? '<button class="ibtn del" aria-label="' + esc(t('Remove thread {n}', { n: i + 1 })) + '"><svg class="ic"><use href="#i-trash"/></svg></button>' : '') +
        '</div>';
    }).join('');
    $('threadList').querySelectorAll('.thread-row').forEach(function (row) {
      var i = +row.dataset.i;
      var swb = row.querySelector('.sw-btn');
      swb.addEventListener('click', function () {
        OS.colors.popover(swb, state.threads[i].hex, function (c) {
          var old = state.threads[i];
          // keep a name the user typed; rename automatic colour names
          var auto = !old.name || old.name === OS.templates.threadName(old.hex) || /^Thread \d+$/.test(old.name);
          old.hex = c;
          if (auto) old.name = t(OS.templates.threadName(c));
          renderThreadWidgets(); OS.motifEditor.draw(); changed();
        });
      });
      row.querySelector('.tname').addEventListener('change', function (e) {
        state.threads[i].name = e.target.value || ('Thread ' + (i + 1)); renderThreadWidgets(); changed();
      });
      row.querySelector('.tcode').addEventListener('change', function (e) { state.threads[i].code = e.target.value.trim(); changed(); });
      var del = row.querySelector('.del');
      if (del) del.addEventListener('click', function () { removeThread(i); });
    });
    $('addThread').disabled = state.threads.length >= MAX_THREADS;
    if (editorReady) OS.shapeEditor.refresh();
  }

  function removeThread(k) {
    var used = state.motif.cells.some(function (v) { return v === k; }) ||
      state.shapes.elements.some(function (el) { return el.thread === k || el.outlineThread === k; });
    if (used && !UI.confirmInline(t('Thread {n} is in use. Remove it anyway?', { n: k + 1 }))) return;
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

  $('addThread').addEventListener('click', function () {
    if (state.threads.length >= MAX_THREADS) return;
    var i = state.threads.length;
    var hex = VIEWER_COLORS[i % VIEWER_COLORS.length];
    state.threads.push({ name: t(OS.templates.threadName(hex)), hex: hex, code: '' });
    renderThreadWidgets(); changed();
  });

  function renderPalettes() {
    OS.colors.renderPalettes($('paletteList'), function (p) {
      p.colors.forEach(function (c, i) {
        if (i < state.threads.length) state.threads[i] = { name: t(OS.templates.threadName(c)), hex: c, code: '' };
      });
      renderThreadWidgets(); OS.motifEditor.draw(); changed();
      toast(t('Palette applied to your threads.'));
    });
  }
  $('savePalette').addEventListener('click', function () {
    OS.colors.savePalette((state.name || t('My design')) + ' — ' + new Date().toLocaleDateString(), state.threads.map(function (th) { return th.hex; }));
    renderPalettes();
    toast(t('Palette saved.'));
  });

  /* ---------- settings ---------- */

  function bindForm() {
    var c = changed;
    var custom = function () { state.fabric = ''; $('fabric').value = ''; c(); };
    var machine = function () { state.profile = ''; $('profile').value = ''; $('profileNote').textContent = t('Custom settings.'); c(); };
    UI.num('cell', function () { return state.layout.cell; }, function (v) { state.layout.cell = v; }, c);
    UI.num('repeats', function () { return state.layout.repeats; }, function (v) { state.layout.repeats = Math.round(v); }, c);
    UI.num('gap', function () { return state.layout.gap; }, function (v) { state.layout.gap = Math.round(v); }, c);
    UI.chk('split', function () { return state.layout.split !== false; }, function (v) { state.layout.split = v; }, c);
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
    UI.num('placementRun', function () { return state.stitch.placementRun; }, function (v) { state.stitch.placementRun = v; }, machine);
    UI.num('trimJumps', function () { return state.stitch.trimJumps; }, function (v) { state.stitch.trimJumps = Math.round(v); }, machine);
    UI.sel('origin', function () { return state.stitch.origin; }, function (v) { state.stitch.origin = v; }, machine);
    UI.chk('tie', function () { return state.stitch.tie; }, function (v) { state.stitch.tie = v; }, c);
    UI.sel('hoop', function () { return state.hoop; }, function (v) { state.hoop = v; }, function () { OS.shapeEditor.refresh(); c(); });
    UI.num('density', function () { return state.shapes.density; }, function (v) { state.shapes.density = v; }, custom);
    UI.num('tatamiSpacing', function () { return state.shapes.tatamiSpacing; }, function (v) { state.shapes.tatamiSpacing = v; }, custom);
    UI.num('tatamiLength', function () { return state.shapes.tatamiLength; }, function (v) { state.shapes.tatamiLength = v; }, custom);
    UI.num('pullComp', function () { return state.shapes.pullComp; }, function (v) { state.shapes.pullComp = v; }, custom);
    UI.sel('underlayType', function () { return state.shapes.underlayType; }, function (v) { state.shapes.underlayType = v; }, custom);
    UI.chk('knockdown', function () { return state.shapes.knockdown; }, function (v) { state.shapes.knockdown = v; }, custom);
    UI.chk('cutUnder', function () { return state.shapes.cutUnder; }, function (v) { state.shapes.cutUnder = v; }, c);
    $('fabric').addEventListener('change', function () { applyFabric($('fabric').value); });
    $('profile').addEventListener('change', function () { applyProfileId($('profile').value); });
    $('designName').addEventListener('input', function () { state.name = $('designName').value; save(); });
    syncCycleBox();
  }

  function fillFabrics() {
    var F = OS.tools.FABRICS;
    var opts = '<option value="">' + esc(t('Custom')) + '</option>' + Object.keys(F).map(function (k) {
      return '<option value="' + k + '">' + esc(t(F[k].label)) + '</option>';
    }).join('');
    if (state.customFabric) opts += '<option value="mine">' + esc(t('My machine (saved)')) + '</option>';
    $('fabric').innerHTML = opts;
    $('fabric').value = state.fabric || '';
  }
  function fillProfiles() {
    var P = OS.templates.PROFILES;
    $('profile').innerHTML = '<option value="">' + esc(t('Custom')) + '</option>' + Object.keys(P).map(function (k) {
      return '<option value="' + k + '">' + esc(t(P[k].label)) + '</option>';
    }).join('');
    $('profile').value = state.profile || '';
    $('profileNote').textContent = state.profile && P[state.profile] ? t(P[state.profile].note) + '.' : t('Custom settings.');
    // make sure the frame list has the project's frame
    var hs = $('hoop');
    if (state.hoop !== 'none' && !hs.querySelector('option[value="' + state.hoop + '"]')) {
      var o = document.createElement('option');
      o.value = state.hoop; o.textContent = state.hoop.replace('x', ' × ') + ' mm';
      hs.appendChild(o);
    }
  }

  function applyFabric(id) {
    var src = id === 'mine' ? state.customFabric : OS.tools.FABRICS[id];
    state.fabric = id;
    if (src) {
      SHAPE_SETTINGS.forEach(function (k) { if (src[k] !== undefined) state.shapes[k] = src[k]; });
      if (src.trimJumps) state.stitch.trimJumps = src.trimJumps;
      syncSettingFields();
    }
    changed();
  }

  function applyProfileId(id) {
    if (!id) return;
    OS.templates.applyProfile(state, id);
    fillProfiles();
    syncSettingFields();
    refreshFieldsFromState();
    OS.shapeEditor.refresh();
    changed();
    toast(t(OS.templates.PROFILES[id].label) + ' — ' + t('settings applied.'));
  }

  function syncSettingFields() {
    ['density', 'tatamiSpacing', 'tatamiLength', 'pullComp'].forEach(function (k) { $(k).value = state.shapes[k]; });
    $('underlayType').value = state.shapes.underlayType;
    $('knockdown').checked = !!state.shapes.knockdown;
    $('cutUnder').checked = state.shapes.cutUnder !== false;
    $('trimJumps').value = state.stitch.trimJumps;
  }

  function refreshFieldsFromState() {
    var ids = { cell: state.layout.cell, repeats: state.layout.repeats, gap: state.layout.gap, frameGap: state.frame.gap,
      outlineMargin: state.outline.margin, trimOver: state.stitch.trimOver, runLength: state.stitch.runLength,
      placementRun: state.stitch.placementRun, origin: state.stitch.origin,
      motifW: state.motif.w, motifH: state.motif.h, frameType: state.frame.type, hoop: state.hoop, designName: state.name,
      exportFormat: state.exportFormat };
    Object.keys(ids).forEach(function (k) { $(k).value = ids[k]; });
    $('split').checked = state.layout.split !== false;
    $('mirrorAlt').checked = state.layout.mirrorAlternate;
    $('cycleOn').checked = state.layout.cycle.enabled;
    $('outlineOn').checked = state.outline.enabled;
    $('tie').checked = state.stitch.tie;
  }

  function refreshAll(fromHistory) {
    fillProfiles();
    refreshFieldsFromState();
    syncSettingFields();
    fillFabrics();
    syncCycleBox();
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

  /* ---------- export ---------- */

  function fileBase(name) {
    return (name || state.name || 'design').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, '_') || 'design';
  }
  function formatExt(fmt) { return (OS.formats.FORMATS[fmt] || OS.formats.FORMATS.dst).ext; }
  function colorsOf(s, result) { return result.blocks.map(function (b) { return (s.threads[b.thread] || {}).hex || '#333333'; }); }

  function exportBytes(s, cmds, colors, label) {
    return OS.formats.write(s.exportFormat || 'dst', cmds, colors, {
      label: label || s.name || 'OpenStitch', trimJumps: s.stitch.trimJumps, origin: s.stitch.origin
    });
  }

  function exportDesign(s, result, nameOverride) {
    var st = OS.dst.stats(result.cmds);
    if (!st.stitches) { toast(t('The design is empty.')); return; }
    var name = nameOverride || (fileBase(s.name) + '.' + formatExt(s.exportFormat));
    UI.download(new Blob([exportBytes(s, result.cmds, colorsOf(s, result))], { type: 'application/octet-stream' }), name);
    if (s === state) addVersion(t('Exported {file}', { file: name }), null, name);
    $('exportHint').hidden = true; ui.hintDone = true;
    if (!window.claude) toast(t('Saved {file} — {n} stitches.', { file: name, n: st.stitches.toLocaleString() }));
  }

  function exportSheet(s, result) {
    sheetCanvas(s, result).toBlob(function (blob) { UI.download(blob, fileBase(s.name) + '-sheet.png'); }, 'image/png');
  }

  function sheetCanvas(s, result, o) {
    o = o || {};
    var st = OS.dst.stats(result.cmds);
    var fab = t(s.fabric === 'mine' ? 'My machine' : (OS.tools.FABRICS[s.fabric] || {}).label || 'Custom');
    var notes = [];
    if (s.mode === 'shapes') {
      notes.push(t('Fabric: {fabric} — satin density {d} mm, fill spacing {f} mm, pull compensation {p} mm, underlay {u}.', {
        fabric: fab, d: s.shapes.density, f: s.shapes.tatamiSpacing, p: s.shapes.pullComp, u: t(s.shapes.underlayType) }) + (s.shapes.knockdown ? ' ' + t('Knockdown layer.') : ''));
    } else {
      notes.push(t('Cross-stitch: {c} mm squares, {r} repeats.', { c: s.layout.cell, r: s.layout.repeats }) + (s.layout.split !== false ? ' ' + t('Diagonals split at the centre.') : ''));
    }
    notes.push(t('Start point: {o}. Trims: {j} jumps (DST). Frame: {f}.', {
      o: t(s.stitch.origin === 'top-center' ? 'top centre' : 'centre'), j: s.stitch.trimJumps,
      f: s.hoop === 'none' ? t('not checked') : s.hoop.replace('x', ' × ') + ' mm' }));
    if (o.notes) notes = o.notes.concat(notes);
    var cv = document.createElement('canvas');
    var blocks = result.blocks;
    OS.tools.operatorSheet(cv, {
      title: o.title || s.name || t('Design'),
      file: o.file || fileBase(s.name) + '.' + formatExt(s.exportFormat),
      format: t(OS.formats.FORMATS[s.exportFormat].label),
      stats: st,
      blocks: blocks.map(function (b) {
        var th = s.threads[b.thread] || {};
        return { hex: th.hex || '#333333', label: t(b.label), code: th.code || '' };
      }),
      cmds: result.cmds,
      colorFor: function (i) { var b = blocks[i]; return (b && s.threads[b.thread] && s.threads[b.thread].hex) || '#333'; },
      notes: notes
    });
    return cv;
  }

  /* ---------- several hoopings ---------- */

  function hoopSize(s) { return s.hoop === 'none' ? null : s.hoop.split('x').map(Number); }
  function splitPlan() {
    var hw = hoopSize(state);
    if (!hw) return null;
    var key = JSON.stringify([state.hoop, $('splitMarks').checked, ui.result.cmds.length, OS.dst.stats(ui.result.cmds).stitches, hist.last && hist.last.length]);
    if (ui.split && ui.split.key === key) return ui.split.plan;
    var plan = OS.split.plan(ui.result.cmds, ui.result.blocks, {
      w: hw[0], h: hw[1], marks: $('splitMarks').checked, trimOver: state.stitch.trimOver
    });
    ui.split = { key: key, plan: plan };
    return plan;
  }
  function drawSplit(cv, plan, w, h, dpr) {
    var hw = hoopSize(state);
    var fw0 = plan.rotated ? hw[1] : hw[0], fh0 = plan.rotated ? hw[0] : hw[1];
    var view = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    plan.parts.forEach(function (p) {
      var cx = (p.bounds.minX + p.bounds.maxX) / 2, cy = (p.bounds.minY + p.bounds.maxY) / 2;
      view.minX = Math.min(view.minX, cx - fw0 / 2); view.maxX = Math.max(view.maxX, cx + fw0 / 2);
      view.minY = Math.min(view.minY, cy - fh0 / 2 - 8); view.maxY = Math.max(view.maxY, cy + fh0 / 2);
    });
    OS.render.draw(cv, ui.result.cmds, {
      colorFor: current().colorFor, width: w, height: h, pad: 10, fabric: cssVar('--fabric') || '#f7f4ee', realistic: true, dpr: dpr, view: view,
      overlay: function (ctx, X, Y, scale) {
        var b = plan.bounds;
        ctx.save();
        ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#d0452f';
        plan.xs.forEach(function (x) { ctx.beginPath(); ctx.moveTo(X(x), Y(b.minY) - 10); ctx.lineTo(X(x), Y(b.maxY) + 10); ctx.stroke(); });
        plan.ys.forEach(function (y) { ctx.beginPath(); ctx.moveTo(X(b.minX) - 10, Y(y)); ctx.lineTo(X(b.maxX) + 10, Y(y)); ctx.stroke(); });
        ctx.setLineDash([]);
        var fw = plan.rotated ? hw[1] : hw[0], fh = plan.rotated ? hw[0] : hw[1];
        plan.parts.forEach(function (p, i) {
          var cx = (p.bounds.minX + p.bounds.maxX) / 2, cy = (p.bounds.minY + p.bounds.maxY) / 2;
          ctx.strokeStyle = 'rgba(40,90,200,.55)'; ctx.lineWidth = 1;
          ctx.strokeRect(X(cx - fw / 2), Y(cy - fh / 2), fw * scale, fh * scale);
          ctx.strokeStyle = '#285ac8'; ctx.lineWidth = 1.5;
          p.marks.forEach(function (m) {
            var a = OS.split.MARK;
            ctx.beginPath(); ctx.moveTo(X(m[0] - a), Y(m[1])); ctx.lineTo(X(m[0] + a), Y(m[1]));
            ctx.moveTo(X(m[0]), Y(m[1] - a)); ctx.lineTo(X(m[0]), Y(m[1] + a)); ctx.stroke();
          });
          var r = 11, by = Math.max(Y(cy - fh / 2) + r + 4, Y(p.bounds.minY) - r - 6);
          ctx.fillStyle = '#285ac8'; ctx.beginPath(); ctx.arc(X(cx), by, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(i + 1), X(cx), by);
        });
        ctx.restore();
      }
    });
  }
  function showSplit(fits, s) {
    var box = $('splitBox');
    var plan = !fits && s.stitches ? splitPlan() : null;
    box.hidden = !plan;
    if (!plan) return;
    if (!plan.parts.length) {
      $('splitText').textContent = plan.fits ? '' : t('Even split into hoopings, this design is too big for the frame. Pick a bigger frame or make it smaller.');
      $('splitDownload').disabled = true; $('splitPreview').hidden = true;
      return;
    }
    $('splitDownload').disabled = false; $('splitPreview').hidden = false;
    $('splitText').textContent = t('It can be sewn in {n} hoopings, split where the fewest stitches cross.', { n: plan.parts.length }) +
      (plan.rotated ? ' ' + t('Each file is turned a quarter turn to use the long side of the hoop.') : '');
    requestAnimationFrame(function () {
      var cv = $('splitPreview'), r = cv.getBoundingClientRect();
      drawSplit(cv, plan, r.width || 520, 170, Math.max(2, window.devicePixelRatio || 1));
    });
  }
  $('splitMarks').addEventListener('change', function () { showSplit(false, OS.dst.stats(ui.result.cmds)); });
  $('splitDownload').addEventListener('click', function () {
    var plan = splitPlan();
    if (!plan || !plan.parts.length) return;
    var s = state, n = plan.parts.length, base = fileBase(s.name), ext = formatExt(s.exportFormat);
    var files = [], pending = [];
    var B = plan.bounds;
    plan.parts.forEach(function (p, i) {
      var fname = base + '_' + (i + 1) + 'of' + n + '.' + ext;
      var res = { cmds: p.fileCmds, blocks: p.blocks };
      files.push({ name: fname, data: exportBytes(s, p.fileCmds, colorsOf(s, res), (s.name || 'OpenStitch') + ' ' + (i + 1) + '/' + n) });
      var notes = [t('Hooping {i} of {n}. Hoop centre: {x} mm from the left and {y} mm from the top of the whole design.', {
        i: i + 1, n: n,
        x: ((p.bounds.minX + p.bounds.maxX) / 2 - B.minX).toFixed(0),
        y: ((p.bounds.minY + p.bounds.maxY) / 2 - B.minY).toFixed(0) })];
      if (i > 0 && p.blocks[0] && p.blocks[0].label === 'Registration marks') notes.push(t('The machine first sews the registration marks, then stops: check that they sit on the marks from the previous hooping before you go on.'));
      if (i < n - 1 && p.blocks[p.blocks.length - 1].label === 'Registration marks') notes.push(t('The last colour stop sews the marks for the next hooping. Pull the marks out once everything is sewn.'));
      if (plan.rotated) notes.push(t('The design is turned a quarter turn in this file.'));
      var cv = sheetCanvas(s, res, { title: (s.name || t('Design')) + ' — ' + t('hooping {i} of {n}', { i: i + 1, n: n }), file: fname, notes: notes });
      pending.push(new Promise(function (ok) { cv.toBlob(function (b) { b.arrayBuffer().then(function (buf) { ok({ name: base + '_' + (i + 1) + 'of' + n + '-sheet.png', data: new Uint8Array(buf) }); }); }, 'image/png'); }));
    });
    var ov = document.createElement('canvas');
    drawSplit(ov, plan, 1600, 700, 1);
    pending.push(new Promise(function (ok) { ov.toBlob(function (b) { b.arrayBuffer().then(function (buf) { ok({ name: base + '-hoopings.png', data: new Uint8Array(buf) }); }); }, 'image/png'); }));
    Promise.all(pending).then(function (extra) {
      UI.download(UI.zipFiles(files.concat(extra)), base + '-hoopings.zip');
      addVersion(t('Exported {file}', { file: base + '-hoopings.zip' }), null, base + '-hoopings.zip');
      if (!window.claude) toast(t('Saved {file} — {n} hoopings.', { file: base + '-hoopings.zip', n: n }));
    });
  });

  function openExport() {
    if (ui.viewer) { toast(t('Close the viewer to export your own design.')); return; }
    $('exportHint').hidden = true; ui.hintDone = true;
    regenerate();
    var s = OS.dst.stats(ui.result.cmds);
    var hoopTxt = state.hoop === 'none' ? '' : state.hoop.replace('x', ' × ') + ' mm';
    var fits = true;
    if (state.hoop !== 'none') {
      var hw = state.hoop.split('x').map(Number);
      fits = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
    }
    $('exportSummary').innerHTML =
      '<div><b>' + s.width.toFixed(1) + ' × ' + s.height.toFixed(1) + '</b><span>mm</span></div>' +
      '<div><b>' + s.stitches.toLocaleString() + '</b><span>' + t('stitches') + '</span></div>' +
      '<div><b>' + ui.result.blocks.length + '</b><span>' + t('colour stops') + '</span></div>' +
      '<div><b>≈ ' + Math.max(1, Math.round(s.stitches / 700)) + ' min</b><span>' + t('at 700 stitches/min') + '</span></div>';
    $('exportWarn').hidden = fits && s.stitches > 0;
    $('exportWarn').textContent = !s.stitches ? t('The design is empty.') : t('Too big for the {frame} frame.', { frame: hoopTxt });
    $('exportFormat').value = state.exportFormat;
    $('exportName').value = fileBase() + '.' + formatExt(state.exportFormat);
    $('exportDlg').showModal();
    showSplit(fits, s);
    requestAnimationFrame(function () {
      var cv = $('exportThumb'), r = cv.getBoundingClientRect();
      OS.render.draw(cv, ui.result.cmds, { colorFor: current().colorFor, width: r.width || 300, height: r.height || 225, pad: 10, fabric: cssVar('--fabric'), realistic: true, dpr: Math.max(2, window.devicePixelRatio || 1) });
    });
  }

  $('exportBtn').addEventListener('click', openExport);
  $('exportFormat').addEventListener('change', function () {
    state.exportFormat = $('exportFormat').value;
    $('exportName').value = fileBase($('exportName').value.replace(/\.[^.]+$/, '')) + '.' + formatExt(state.exportFormat);
    save(); showCurrentStats();
    ui.split = null;
  });
  $('downloadDst').addEventListener('click', function () {
    var name = $('exportName').value.trim() || (fileBase() + '.' + formatExt(state.exportFormat));
    if (!/\.[A-Za-z]{3}$/.test(name)) name += '.' + formatExt(state.exportFormat);
    exportDesign(state, ui.result, name.replace(/[^A-Za-z0-9 _.-]+/g, ''));
  });
  $('downloadSheet').addEventListener('click', function () { exportSheet(state, ui.result); });
  $('downloadPng').addEventListener('click', function () {
    var c = current();
    var cv = document.createElement('canvas');
    OS.render.draw(cv, c.cmds, { colorFor: c.colorFor, width: 2400, maxHeight: 2400, dpr: 1 });
    cv.toBlob(function (blob) { UI.download(blob, (ui.viewer ? ui.viewer.name.replace(/\.[^.]+$/, '') : fileBase()) + '.png'); }, 'image/png');
  });

  /* ---------- machine test ---------- */

  function calibrationDesign() {
    var c = OS.tools.calibration(state, $('calSize').value);
    var r = OS.shapes.generate(c.project);
    return { result: r, colors: r.blocks.map(function (b) { return (state.threads[b.thread] || {}).hex; }) };
  }
  $('calLegend').innerHTML = OS.tools.calibration(state, 'standard').legend.map(function (l) { return '<li>' + esc(t(l)) + '</li>'; }).join('');
  $('calPreview').addEventListener('click', function () {
    var d = calibrationDesign();
    showViewer('Machine test (' + $('calSize').value + ')', d.result.cmds, d.colors);
  });
  $('calDownload').addEventListener('click', function () {
    var d = calibrationDesign();
    var name = 'open-stitch-test-' + $('calSize').value + '.' + formatExt(state.exportFormat);
    UI.download(new Blob([exportBytes(state, d.result.cmds, d.colors, 'MACHINE TEST')], { type: 'application/octet-stream' }), name);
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

  function viewerBlocks(s) {
    var blocks = [], colors = ui.viewer.colors, per = OS.tools.stitchesPerBlock(ui.viewer.cmds);
    for (var i = 0; i < s.colors; i++) blocks.push({ label: t('Colour {n}', { n: i + 1 }), hex: (colors && colors[i]) || VIEWER_COLORS[i % VIEWER_COLORS.length], stitches: per[i] || 0 });
    return blocks;
  }
  function showViewer(name, cmds, colors) {
    setPaint(false);
    ui.viewer = { name: name, cmds: cmds, colors: colors || null };
    $('viewerName').textContent = name;
    $('viewerBar').hidden = false;
    $('stage').classList.add('viewing');
    var s = OS.dst.stats(cmds);
    $('simRange').max = s.stitches; $('simRange').value = s.stitches;
    showStats(s, viewerBlocks(s));
    requestAnimationFrame(drawPreview);
  }
  $('openDst').addEventListener('change', function (e) {
    var f = e.target.files[0];
    closeMenu();
    if (!f) return;
    f.arrayBuffer().then(function (buf) {
      var d = OS.formats.read(f.name, buf);
      showViewer(f.name + (d.label ? ' (' + d.label + ')' : ''), d.cmds, d.colors);
    }).catch(function (err) { toast(t('Could not read that file:') + ' ' + err.message); });
    e.target.value = '';
  });
  function closeViewer() {
    ui.viewer = null;
    $('viewerBar').hidden = true;
    $('stage').classList.remove('viewing');
  }
  $('closeViewer').addEventListener('click', function () { closeViewer(); regenerate(); requestAnimationFrame(drawPreview); });

  /* ---------- stitch-out simulation ---------- */

  $('simRange').addEventListener('input', function () { stopPlay(); drawPreview(); });
  $('showJumps').addEventListener('change', drawPreview);
  var playRaf = null;
  function setPlayIcon(playing) { $('playBtn').innerHTML = '<svg class="ic"><use href="#i-' + (playing ? 'pause' : 'play') + '"/></svg>'; }
  function stopPlay() { if (playRaf) cancelAnimationFrame(playRaf); playRaf = null; setPlayIcon(false); }
  $('playBtn').addEventListener('click', function () {
    if (playRaf) { stopPlay(); return; }
    var r = $('simRange'), max = +r.max;
    if (+r.value >= max) r.value = 0;
    setPlayIcon(true);
    var start = performance.now(), from = +r.value, dur = 8000 * (1 - from / Math.max(1, max));
    (function step(now) {
      var v = Math.min(max, Math.round(from + (max - from) * (now - start) / Math.max(1, dur)));
      r.value = v;
      drawPreview();
      if (v < max) playRaf = requestAnimationFrame(step); else stopPlay();
    })(start);
  });

  /* ---------- menu and dialogs ---------- */

  function closeMenu() { $('mainMenu').hidden = true; }
  $('menuBtn').addEventListener('click', function (e) { e.stopPropagation(); $('mainMenu').hidden = !$('mainMenu').hidden; });
  document.addEventListener('click', function (e) { if (!$('mainMenu').hidden && !$('mainMenu').contains(e.target)) closeMenu(); });
  // a mobile-friendly Easy / Expert toggle at the top of the menu
  var tog = document.createElement('button');
  tog.setAttribute('role', 'menuitem'); tog.dataset.act = 'toggleUi';
  tog.innerHTML = '<svg class="ic"><use href="#i-sun"/></svg><span></span>';
  $('mainMenu').insertBefore(tog, $('mainMenu').firstChild);

  function doAct(a) {
    closeMenu();
    if (a === 'new') { closeDialogs(); OS.wizard.open(); }
    else if (a === 'projects') openProjects();
    else if (a === 'saveProject') UI.download(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }), fileBase() + '.openstitch.json');
    else if (a === 'test') { showTab('machine'); document.body.classList.add('sheet-open'); showTab('machine'); }
    else if (a === 'settings') $('settingsDlg').showModal();
    else if (a === 'help') $('helpDlg').showModal();
    else if (a === 'install' && installEvt) { installEvt.prompt(); installEvt = null; $('installItem').hidden = true; }
    else if (a === 'toggleUi') setUi(isEasy() ? 'expert' : 'easy');
    else if (a === 'history') openHistory();
  }
  document.querySelectorAll('[data-act]').forEach(function (b) {
    if (b.tagName === 'BUTTON') b.addEventListener('click', function () { doAct(b.dataset.act); });
  });
  $('newBtn').addEventListener('click', function () { doAct('new'); });
  $('projectsBtn').addEventListener('click', function () { doAct('projects'); });

  function closeDialogs() { document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); }); }
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); }); // click on the backdrop
    d.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { d.close(); }); });
  });

  $('openProject').addEventListener('change', function (e) {
    var f = e.target.files[0];
    closeMenu();
    if (!f) return;
    f.text().then(function (txt) {
      adopt(JSON.parse(txt));
      toast(t('Opened {file}', { file: f.name }));
    }).catch(function () { toast('That file is not an Open Stitch project.'); });
    e.target.value = '';
  });

  $('resetAll').addEventListener('click', function () {
    if (!UI.confirmInline(t('Reset this design to the example?'))) return;
    var name = state.name;
    state = fresh(); state.name = name;
    refreshAll();
    $('settingsDlg').close();
  });

  $('themeSel').addEventListener('change', function () { prefs.theme = $('themeSel').value; savePrefs(); applyPrefs(); requestAnimationFrame(redrawAll); });
  $('uiSel').addEventListener('change', function () { setUi($('uiSel').value); });
  $('langSel').addEventListener('change', function () { setLang($('langSel').value); });
  $('replayTour').addEventListener('click', function () { $('settingsDlg').close(); prefs.tourDone = false; savePrefs(); startTour(); });
  $('realView').addEventListener('click', function () {
    prefs.realistic = prefs.realistic === false;
    savePrefs(); applyPrefs(); drawPreview();
  });
  $('exportHint').addEventListener('click', openExport);
  document.querySelectorAll('.ui-switch [data-ui]').forEach(function (b) {
    b.addEventListener('click', function () { if (prefs.ui !== b.dataset.ui) setUi(b.dataset.ui); });
  });
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onScheme = function () { if (prefs.theme === 'auto') redrawAll(); };
    if (mq.addEventListener) mq.addEventListener('change', onScheme); else if (mq.addListener) mq.addListener(onScheme);
  }
  function redrawAll() { OS.motifEditor.draw(); drawPreview(); }

  function openProjects() {
    var list = OS.projects.list();
    $('projectGrid').innerHTML = list.map(function (p) {
      return '<div class="card-btn project-card' + (p.id === currentId ? ' on' : '') + '" data-id="' + esc(p.id) + '">' +
        '<canvas></canvas><b>' + esc(p.name || t('Untitled')) + '</b><small>' + t(p.mode === 'shapes' ? 'Shapes' : 'Border') + ' · ' +
        new Date(p.updated).toLocaleDateString() + '</small>' +
        '<div class="acts"><button class="ibtn" data-pa="open" title="Open" aria-label="Open"><svg class="ic"><use href="#i-folder"/></svg></button>' +
        '<button class="ibtn" data-pa="dup" title="Duplicate" aria-label="Duplicate"><svg class="ic"><use href="#i-copy"/></svg></button>' +
        '<button class="ibtn" data-pa="del" title="Delete" aria-label="Delete"><svg class="ic"><use href="#i-trash"/></svg></button></div></div>';
    }).join('') || '<p class="hint">' + t('No designs yet.') + '</p>';
    if (!$('projectsDlg').open) $('projectsDlg').showModal();
    showStorage();
    $('projectGrid').querySelectorAll('.project-card').forEach(function (card, i) {
      var id = card.dataset.id;
      // draw thumbnails one by one so the dialog opens at once
      setTimeout(function () {
        try {
          var s = sanitize(OS.projects.load(id));
          var r = s.mode === 'shapes' ? OS.shapes.generate(s) : OS.generator.generate(s);
          var cv = card.querySelector('canvas'), rc = cv.getBoundingClientRect();
          OS.render.draw(cv, r.cmds, { colorFor: function (k) { var b = r.blocks[k]; return (b && s.threads[b.thread] && s.threads[b.thread].hex) || '#333'; }, width: rc.width || 180, height: rc.height || 135, pad: 8, fabric: cssVar('--fabric'), realistic: true, dpr: Math.max(2, window.devicePixelRatio || 1) });
        } catch (e) { /* thumbnail only */ }
      }, 30 * i);
      card.addEventListener('click', function (e) {
        var b = e.target.closest('[data-pa]');
        var a = b ? b.dataset.pa : 'open';
        if (a === 'open') { $('projectsDlg').close(); openProject(id); }
        else if (a === 'dup') { OS.projects.duplicate(id); openProjects(); }
        else if (a === 'del') {
          if (id === currentId) { toast('Open another design before deleting this one.'); return; }
          if (!UI.confirmInline(t('Delete this design?'))) return;
          OS.projects.remove(id); OS.store.del(versionsKey(id)); openProjects();
        }
      });
    });
  }

  function mb(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' kB'; }
  function showStorage() {
    OS.store.usage().then(function (u) {
      var n = OS.projects.list().length;
      $('storageInfo').textContent = u ? t('{n} designs · {used} used of {quota} available in this browser{p}', {
        n: n, used: mb(u.used), quota: mb(u.quota), p: u.persisted ? ' · ' + t('kept even when space runs low') : '' }) : '';
    });
  }

  /* ---------- backup of every design ---------- */

  $('backupAll').addEventListener('click', function () {
    var list = OS.projects.list();
    Promise.all(list.map(function (p) { return versions(p.id); })).then(function (vs) {
      var data = {
        app: 'open-stitch', kind: 'backup', format: 1, exportedAt: new Date().toISOString(),
        build: document.documentElement.dataset.build || 'dev',
        designs: list.map(function (p, i) { return { name: p.name, updated: p.updated, state: OS.projects.load(p.id), versions: vs[i] }; })
          .filter(function (d) { return d.state; }),
        palettes: OS.colors.saved ? OS.colors.saved() : [],
        prefs: prefs
      };
      var name = 'open-stitch-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      UI.download(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
      toast(t('Backed up {n} designs to {file}.', { n: data.designs.length, file: name }));
    });
  });
  $('backupFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then(function (txt) {
      var data = JSON.parse(txt);
      if (!data || data.app !== 'open-stitch' || data.kind !== 'backup' || !Array.isArray(data.designs)) throw new Error(t('That file is not an Open Stitch backup.'));
      var added = 0, failed = 0, jobs = [];
      data.designs.forEach(function (d) {
        if (!d || !d.state) return;
        var id = OS.projects.add(sanitize(d.state));
        if (!id) { failed++; return; }
        added++;
        if (Array.isArray(d.versions) && d.versions.length) jobs.push(OS.store.set(versionsKey(id), d.versions.slice(0, MAX_VERSIONS)));
      });
      if (Array.isArray(data.palettes) && OS.colors.mergeSaved) OS.colors.mergeSaved(data.palettes);
      return Promise.all(jobs).then(function () {
        openProjects();
        renderPalettes();
        toast(failed ? t('Restored {n} designs; {m} did not fit in this browser’s storage.', { n: added, m: failed }) : t('Restored {n} designs.', { n: added }));
      });
    }).catch(function (err) { toast(err && err.message && /backup/.test(err.message) ? err.message : t('Could not read that backup.')); });
  });

  /* ---------- painting motifs on the stage ---------- */

  // target of the motif editor: the border (border mode) or a band shape
  function motifTarget() {
    var el = ui.bandEl;
    if (el) {
      return {
        motif: el.motif, setMotif: function (m) { el.motif = m; }, gap: el.gap, setGap: function (g) { el.gap = g; },
        cell: el.cell, mirrorAlternate: el.mirrorAlternate
      };
    }
    return {
      motif: state.motif, setMotif: function (m) { state.motif = m; }, gap: state.layout.gap,
      setGap: function (g) { state.layout.gap = g; $('gap').value = g; }, cell: state.layout.cell, mirrorAlternate: state.layout.mirrorAlternate
    };
  }

  function setPaint(on) {
    ui.paint = !!on;
    if (!on) ui.bandEl = null;
    $('stage').classList.toggle('painting', ui.paint);
    $('motifStage').hidden = !ui.paint;
    document.body.classList.toggle('band-edit', !!ui.bandEl);
    $('bandBanner').hidden = !ui.bandEl;
    document.querySelectorAll('#stageView [data-view]').forEach(function (b) {
      var onb = (b.dataset.view === 'paint') === ui.paint;
      b.classList.toggle('on', onb); b.setAttribute('aria-selected', onb);
    });
    $('exportHint').hidden = true;
    if (ui.paint) {
      OS.motifEditor.syncSize();
      showTab('design');
      requestAnimationFrame(OS.motifEditor.draw);
    } else {
      regenerate();
      OS.shapeEditor.refresh();
    }
  }
  document.querySelectorAll('#stageView [data-view]').forEach(function (b) {
    b.addEventListener('click', function () { setPaint(b.dataset.view === 'paint'); });
  });
  function editBand(el) {
    if (!el || el.kind !== 'band') return;
    ui.bandEl = el;
    setPaint(true);
  }
  $('bandDone').addEventListener('click', function () { setPaint(false); });

  /* ---------- phone sheet: drag the handle to resize ---------- */

  (function () {
    var h = $('sheetHandle'), start = null;
    h.addEventListener('pointerdown', function (e) {
      start = { y: e.clientY, h: $('inspector').getBoundingClientRect().height };
      try { h.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
    });
    h.addEventListener('pointermove', function (e) {
      if (!start) return;
      var nh = Math.max(120, Math.min(window.innerHeight * 0.9, start.h + (start.y - e.clientY)));
      document.documentElement.style.setProperty('--sheet-h', nh + 'px');
    });
    var end = function (e) {
      if (!start) return;
      var moved = Math.abs(e.clientY - start.y);
      var hNow = $('inspector').getBoundingClientRect().height;
      start = null;
      if (moved < 6 || hNow < 170) {
        document.body.classList.remove('sheet-open');
        document.documentElement.style.removeProperty('--sheet-h');
        var pane = document.querySelector('.pane.on');
        if (pane) showTab(pane.dataset.pane);
      }
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
  })();

  /* ---------- first-use tour ---------- */

  var tour = null;
  function tourSteps() {
    var phone = window.innerWidth <= 860;
    var steps = [];
    if (isShapes()) steps.push({ el: phone ? '#fabAdd' : '#addShapes', side: phone ? 'top' : 'right', text: 'Add shapes, text and cross-stitch bands from here. Click a shape on the canvas to select it.' });
    else steps.push({ el: '#stageView', side: 'bottom', text: 'Switch to Paint motif to draw the cross-stitch squares on the big canvas.' });
    steps.push({ el: phone ? '#mobilebar' : '.tabs', side: phone ? 'top' : 'left', text: 'Change the selected shape, the colours and the machine settings in these panels.' });
    steps.push({ el: '#exportBtn', side: 'bottom', text: 'When it looks right, export the file for your machine and its colour sheet.' });
    if (!phone) steps.push({ el: '.ui-switch', side: 'bottom', text: 'Need more control? Expert mode shows every tool and setting.' });
    return steps;
  }
  function startTour() {
    if (document.querySelector('dialog[open]')) return;
    tour = { steps: tourSteps(), i: 0 };
    showTourStep();
  }
  function showTourStep() {
    document.querySelectorAll('.tour-glow').forEach(function (e) { e.classList.remove('tour-glow'); });
    if (!tour || tour.i >= tour.steps.length) { endTour(); return; }
    var st = tour.steps[tour.i], target = document.querySelector(st.el), box = $('tour');
    if (!target || !target.getBoundingClientRect().width) { tour.i++; showTourStep(); return; }
    target.classList.add('tour-glow');
    $('tourText').textContent = t(st.text);
    $('tourStep').textContent = (tour.i + 1) + ' / ' + tour.steps.length;
    $('tourNext').textContent = t(tour.i === tour.steps.length - 1 ? 'Done' : 'Next');
    box.hidden = false;
    box.dataset.side = st.side;
    var r = target.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight, x, y;
    if (st.side === 'right') { x = r.right + 12; y = r.top; }
    else if (st.side === 'left') { x = r.left - bw - 12; y = r.top; }
    else if (st.side === 'top') { x = r.left + r.width / 2 - 40; y = r.top - bh - 12; }
    else { x = r.right - bw; y = r.bottom + 12; }
    box.style.left = Math.max(8, Math.min(window.innerWidth - bw - 8, x)) + 'px';
    box.style.top = Math.max(8, Math.min(window.innerHeight - bh - 8, y)) + 'px';
  }
  function endTour() {
    document.querySelectorAll('.tour-glow').forEach(function (e) { e.classList.remove('tour-glow'); });
    $('tour').hidden = true;
    tour = null;
    prefs.tourDone = true; savePrefs();
  }
  $('tourNext').addEventListener('click', function () { if (tour) { tour.i++; showTourStep(); } });
  $('tourSkip').addEventListener('click', endTour);

  /* ---------- keyboard ---------- */

  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    var mod = e.ctrlKey || e.metaKey;
    if (document.querySelector('dialog[open]')) return;
    if (mod && (e.key === 'e' || e.key === 'E')) { e.preventDefault(); openExport(); return; }
    if (mod && !typing && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && !typing && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if (typing || ui.viewer) return;
    if (ui.paint && e.key === 'Escape') { setPaint(false); return; }
    if (!isShapes() || ui.paint) {
      var tools = { b: 'paint', e: 'erase', g: 'fill' };
      if (!mod && tools[e.key]) OS.motifEditor.setTool(tools[e.key]);
      return;
    }
    OS.shapeEditor.key(e);
  });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redrawAll, 100);
  });
  if (window.ResizeObserver) new ResizeObserver(function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawPreview, 30); }).observe($('canvasWrap'));

  /* ---------- install (PWA) ---------- */

  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; $('installItem').hidden = false; });
  try {
    var framed = window.top !== window.self;
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !framed) {
      // a new release installs in the background; offer to switch to it
      // reload only when the person asked for the new version (the very first
      // install also changes the controller, and must not reload the page)
      var wantReload = false, reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!wantReload || reloading) return;
        reloading = true;
        save();
        setTimeout(function () { location.reload(); }, 300);
      });
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        function offer(w) {
          if (!w || !navigator.serviceWorker.controller) return;
          $('updateBar').hidden = false;
          $('updateNow').onclick = function () { wantReload = true; $('updateNow').disabled = true; w.postMessage({ type: 'activate' }); };
          $('updateLater').onclick = function () { $('updateBar').hidden = true; };
        }
        if (reg.waiting) offer(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var w = reg.installing;
          if (!w) return;
          w.addEventListener('statechange', function () { if (w.state === 'installed') offer(w); });
        });
        // check for a new release every hour while the app stays open
        setInterval(function () { reg.update().catch(function () { /* offline */ }); }, 3600 * 1000);
      }).catch(function () { /* offline support is optional */ });
    }
  } catch (e) { /* framed in a sandbox: no service worker */ }

  /* ---------- start ---------- */

  var editorReady = false;
  var api = {
    state: function () { return state; },
    result: function () { return ui.viewer ? null : ui.result; },
    transform: function () { return ui.transform || { scale: 1, ox: 0, oy: 0 }; },
    isShapes: function () { return isShapes() && !ui.viewer; },
    easy: isEasy,
    redraw: drawPreview,
    regenerateNow: regenerate,
    changed: changed,
    threadsChanged: renderThreadWidgets,
    cursor: function (p) { $('cursorPos').textContent = 'x ' + p[0].toFixed(1) + '  y ' + p[1].toFixed(1) + ' mm'; },
    toast: toast,
    esc: esc,
    maxThreads: MAX_THREADS,
    fabric: function () { return cssVar('--fabric'); },
    adopt: adopt,
    exportDesign: exportDesign,
    exportSheet: exportSheet,
    setFabric: function (id) { applyFabric(id); fillFabrics(); },
    motifTarget: motifTarget,
    paintView: function () { return !!ui.paint; },
    editBand: editBand,
    onFirstEdit: function () {},
    afterGuide: function () { if (!prefs.tourDone) setTimeout(startTour, 400); },
    setFormat: function (f) { state.exportFormat = f; save(); }
  };
  OS.i18n.set(prefs.lang);
  applyPrefs();
  OS.colors.init();
  migrateVersions();
  $('buildInfo').textContent = 'Open Stitch ' + (document.documentElement.dataset.build || 'dev');
  OS.motifEditor.init(api);
  OS.shapeEditor.init(api);
  OS.wizard.init(api);
  editorReady = true;
  fillProfiles();
  fillFabrics();
  bindForm();
  refreshFieldsFromState();
  applyMode();
  renderThreadWidgets();
  OS.motifEditor.draw();
  regenerate();
  recordHistory(true);
  syncUndo();
  $('savedState').textContent = t('Saved');
  renderPalettes();
  requestAnimationFrame(drawPreview);
  if (firstRun && isEasy()) OS.wizard.open();
  else if (!prefs.tourDone) setTimeout(startTour, 700);
})();
