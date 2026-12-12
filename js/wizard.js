/*
 * Open Stitch — "New design" guide: type → template → customise → check →
 * export. In Easy mode it is the main way to start; Expert users can jump to
 * the editor from any step after choosing a template.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch, T = OS.templates;
  var $ = function (id) { return document.getElementById(id); };
  var api = null;
  var STEPS = ['Type', 'Template', 'Customise', 'Check', 'Export'];
  var w = null;   // { step, type, tpl, params, extra, built, result }

  function esc(s) { return api.esc(s); }
  function t(s, v) { return OS.i18n.t(s, v); }
  var TIPS = {
    border: 'Tip: each repeat is the motif plus the gap. Change the length and the number of repeats follows. You can paint your own motif later in the editor.',
    text: 'Tip: satin letters need at least 6 mm of height. For smaller text, choose the triple line.',
    flower: 'Tip: the leaves use split satin, which leaves a vein down the middle. Colours can be changed one by one in the editor.',
    artwork: 'Tip: simple drawings with flat colours work best. Each colour becomes a thread.'
  };
  function svgIcon(id) { return '<svg class="ic"><use href="#' + id + '"/></svg>'; }

  function open(type) {
    w = { step: 0, type: null, tpl: null, params: null, extra: null, built: null, result: null };
    if (type) { w.type = type; w.step = 1; }
    render();
    if (!$('wizard').open) $('wizard').showModal();
  }
  function close() { if ($('wizard').open) $('wizard').close(); }

  function build() {
    w.built = T.build(api.state(), w.tpl, w.params, w.extra);
    w.result = T.generate(w.built);
  }

  function colorFor(s, r) {
    return function (i) { var b = r.blocks[i]; return (b && s.threads[b.thread] && s.threads[b.thread].hex) || '#333'; };
  }

  function drawThumb(cv, s, r) {
    var rect = cv.getBoundingClientRect();
    var wpx = Math.max(120, rect.width || 200), hpx = Math.max(90, rect.height || wpx * 0.75);
    OS.render.draw(cv, r.cmds, { colorFor: colorFor(s, r), width: wpx, height: hpx, pad: 10, fabric: api.fabric(), realistic: true, dpr: Math.max(2, window.devicePixelRatio || 1) });
  }

  function stepsHtml() {
    return STEPS.map(function (n, i) {
      return '<li class="' + (i === w.step ? 'on' : i < w.step ? 'done' : '') + '"><b>' + (i < w.step ? '✓' : i + 1) + '</b>' + t(n) + '</li>';
    }).join('');
  }

  function foot(buttons) {
    $('wzFoot').innerHTML = buttons.map(function (b) {
      if (b === 'spacer') return '<span class="spacer"></span>';
      return '<button class="btn ' + (b.cls || '') + '" data-wz="' + b.act + '">' + (b.icon ? svgIcon(b.icon) : '') + esc(t(b.label)) + '</button>';
    }).join('');
    $('wzFoot').querySelectorAll('[data-wz]').forEach(function (el) {
      el.addEventListener('click', function () { act(el.dataset.wz); });
    });
  }

  function act(a) {
    if (a === 'next') { w.step++; render(); }
    else if (a === 'editor') { finish(); }
    else if (a === 'download') { build(); api.exportDesign(w.built, w.result); }
    else if (a === 'sheet') { build(); api.exportSheet(w.built, w.result); }
    else if (a === 'done') { finish(); }
  }

  function finish() {
    if (!w.built) build();
    api.adopt(w.built);
    close();
    if (api.afterGuide) api.afterGuide();
  }

  function render() {
    $('wzSteps').innerHTML = stepsHtml();
    $('wzBack').style.visibility = w.step > 0 ? 'visible' : 'hidden';
    var body = $('wzBody');
    if (w.step === 0) {
      $('wzTitle').textContent = t('What do you want to make?');
      body.innerHTML = '<div class="type-grid">' + T.TYPES.map(function (ty) {
        return '<button class="card-btn" data-type="' + ty.id + '">' + svgIcon(ty.icon) + '<b>' + esc(t(ty.label)) + '</b><small>' + esc(t(ty.desc)) + '</small></button>';
      }).join('') + '</div>';
      body.querySelectorAll('[data-type]').forEach(function (b) {
        b.addEventListener('click', function () { w.type = b.dataset.type; w.step = 1; render(); });
      });
      foot([]);
      return;
    }
    if (w.step === 1) {
      $('wzTitle').textContent = t('Choose a starting point');
      var list = T.list(w.type);
      body.innerHTML = '<div class="tpl-grid">' + list.map(function (tp) {
        if (tp.needsFile) {
          return '<label class="card-btn" data-tpl="' + tp.id + '">' + svgIcon('i-import') + '<b>' + esc(t('Choose an SVG file…')) + '</b>' +
            '<small>' + esc(t('Filled shapes become fill stitches, lines become satin or triple lines. Convert text to paths first.')) + '</small>' +
            '<input type="file" accept=".svg,image/svg+xml" hidden></label>';
        }
        return '<button class="card-btn" data-tpl="' + tp.id + '"><canvas></canvas><b>' + esc(t(tp.name)) + '</b></button>';
      }).join('') + '</div>';
      body.querySelectorAll('[data-tpl]').forEach(function (b) {
        var tpl = T.get(b.dataset.tpl);
        var cv = b.querySelector('canvas');
        if (cv) requestAnimationFrame(function () {
          try { var s = T.build(api.state(), tpl, T.params(tpl)); drawThumb(cv, s, T.generate(s)); } catch (e) { /* thumbnail only */ }
        });
        var input = b.querySelector('input[type=file]');
        if (input) {
          input.addEventListener('change', function () {
            var f = input.files[0];
            if (!f) return;
            f.text().then(function (txt) {
              var r = OS.svgImport.read(txt);
              if (!r.items.length) { api.toast(t('No shapes found in that SVG.') + (r.skippedText ? ' ' + t('Convert text to paths first.') : '')); return; }
              w.tpl = tpl; w.params = T.params(tpl); w.extra = { items: r.items }; w.step = 2; render();
            }).catch(function (e) { api.toast(t('Could not import that SVG:') + ' ' + e.message); });
          });
          return;
        }
        b.addEventListener('click', function () {
          w.tpl = tpl; w.params = T.params(tpl); w.extra = null;
          if (w.type === 'blank') { build(); finish(); return; }
          w.step = 2; render();
        });
      });
      foot([]);
      return;
    }
    if (w.step === 2) {
      $('wzTitle').textContent = t('Make it yours');
      body.innerHTML = '<div class="custom-grid"><div><canvas id="wzPreview"></canvas><div class="blocks" id="wzColours" style="margin-top:12px"></div></div>' +
        '<div><div id="wzFields"></div>' + (TIPS[w.type] ? '<p class="hint tip">' + esc(t(TIPS[w.type])) + '</p>' : '') + '</div></div>';
      renderFields();
      refreshPreview();
      foot([{ act: 'editor', label: 'Open in editor', icon: 'i-design' }, 'spacer', { act: 'next', label: 'Next: check', cls: 'primary', icon: 'i-chevron' }]);
      return;
    }
    if (w.step === 3) {
      $('wzTitle').textContent = t('Check before sewing');
      build();
      var s = OS.dst.stats(w.result.cmds);
      var hoop = api.state().hoop, fit = true, hw = null;
      if (hoop && hoop !== 'none') {
        hw = hoop.split('x').map(Number);
        fit = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
      }
      var warns = [];
      if (!fit) warns.push(t('It is {w} × {h} mm: too big for your {fw} × {fh} mm frame. Go back and make it smaller, or export it in several hoopings from the editor.', { w: s.width.toFixed(0), h: s.height.toFixed(0), fw: hw[0], fh: hw[1] }));
      if (!s.stitches) warns.push(t('The design is empty.'));
      body.innerHTML = '<div class="custom-grid"><canvas id="wzPreview"></canvas><div>' +
        '<div class="summary">' +
        '<div><b>' + s.width.toFixed(0) + ' × ' + s.height.toFixed(0) + ' mm</b><span>' + t('size') + '</span></div>' +
        '<div><b>' + s.stitches.toLocaleString() + '</b><span>' + t('stitches') + '</span></div>' +
        '<div><b>' + w.result.blocks.length + '</b><span>' + t('colour stops') + '</span></div>' +
        '<div><b>≈ ' + Math.max(1, Math.round(s.stitches / 700)) + ' min</b><span>' + t('sewing time at 700 spm') + '</span></div>' +
        '</div>' +
        (warns.length ? '<div class="warn">' + warns.map(esc).join('<br>') + '</div>' : '<p class="hint fit-ok">' + svgIcon('i-check') + ' ' + (hw ? t('Fits your {w} × {h} mm frame.', { w: hw[0], h: hw[1] }) : t('Fits your machine.')) + '</p>') +
        (w.built.mode === 'shapes' ? '<label class="field">' + t('Fabric') + '<select id="wzFabric"></select></label>' : '') +
        '<p class="hint">' + t('Colours, in sewing order:') + '</p><div class="blocks">' + w.result.blocks.map(function (b, i) {
          var th = w.built.threads[b.thread] || {};
          return '<div class="blk"><span class="n">' + (i + 1) + '</span><i style="background:' + esc(th.hex || '#333') + '"></i>' + esc(t(b.label)) + '</div>';
        }).join('') + '</div></div></div>';
      var fab = $('wzFabric');
      if (fab) {
        var F = OS.tools.FABRICS;
        fab.innerHTML = Object.keys(F).map(function (k) { return '<option value="' + k + '">' + esc(t(F[k].label)) + '</option>'; }).join('');
        fab.value = api.state().fabric && F[api.state().fabric] ? api.state().fabric : 'woven';
        fab.addEventListener('change', function () { api.setFabric(fab.value); build(); refreshPreview(); });
      }
      refreshPreview();
      foot([{ act: 'editor', label: 'Open in editor', icon: 'i-design' }, 'spacer', { act: 'next', label: 'Next: export', cls: 'primary', icon: 'i-chevron' }]);
      return;
    }
    if (w.step === 4) {
      $('wzTitle').textContent = t('Export for your machine');
      build();
      var F2 = OS.formats.FORMATS;
      body.innerHTML = '<div class="custom-grid"><canvas id="wzPreview"></canvas><div>' +
        '<label class="field">' + t('Machine format') + '<select id="wzFormat">' + Object.keys(F2).map(function (k) {
          return '<option value="' + k + '">' + esc(t(F2[k].label)) + '</option>';
        }).join('') + '</select></label>' +
        '<p class="hint">' + t('Download the design file for the machine, and the operator sheet with the colour order to print or keep on your phone.') + '</p>' +
        '<div class="row"><button class="btn primary" data-wz2="download">' + svgIcon('i-export') + t('Download design') + '</button>' +
        '<button class="btn" data-wz2="sheet">' + svgIcon('i-sheet') + t('Operator sheet') + '</button></div>' +
        '<p class="hint" style="margin-top:14px">' + t('You can keep editing it: it is saved in My designs.') + '</p></div></div>';
      $('wzFormat').value = api.state().exportFormat || 'dst';
      $('wzFormat').addEventListener('change', function () { api.setFormat($('wzFormat').value); });
      body.querySelectorAll('[data-wz2]').forEach(function (b) { b.addEventListener('click', function () { act(b.dataset.wz2); }); });
      refreshPreview();
      foot([{ act: 'done', label: 'Open in editor', cls: 'primary', icon: 'i-design' }]);
    }
  }

  function renderFields() {
    var box = $('wzFields'), p = w.params;
    var html = '';
    w.tpl.fields.forEach(function (f) {
      if (f.show && !f.show(p)) return;
      var id = 'wzf_' + f.key, v = p[f.key];
      var lbl = t(f.label);
      if (f.type === 'text') html += '<label class="field">' + esc(lbl) + '<input id="' + id + '" value="' + esc(v) + '" maxlength="60"></label>';
      else if (f.type === 'color') html += '<div class="color-field"><button type="button" class="sw-btn" id="' + id + '" style="background:' + esc(v) + '" aria-label="' + esc(lbl) + '"></button>' + esc(lbl) + '</div>';
      else if (f.type === 'check') html += '<label class="check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + esc(lbl) + '</label>';
      else if (f.type === 'select') html += '<label class="field">' + esc(lbl) + '<select id="' + id + '">' + f.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(t(o[1])) + '</option>';
      }).join('') + '</select></label>';
      else html += '<label class="field">' + esc(lbl) + '<span class="range-row"><input type="range" id="' + id + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + v + '">' +
        '<input type="number" id="' + id + '_n" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + v + '"></span></label>';
    });
    if (!w.tpl.fields.length) html = '<p class="hint">' + t('Nothing to set here.') + '</p>';
    box.innerHTML = html;
    w.tpl.fields.forEach(function (f) {
      var el = $('wzf_' + f.key), n = $('wzf_' + f.key + '_n');
      if (!el) return;
      if (f.type === 'color') {
        el.addEventListener('click', function () {
          OS.colors.popover(el, p[f.key], function (c) { p[f.key] = c; el.style.background = c; schedule(); });
        });
        return;
      }
      var on = function (src) {
        var v = f.type === 'check' ? el.checked : (f.type === 'range' ? parseFloat(src.value) : src.value);
        if (f.type === 'range' && isNaN(v)) return;
        p[f.key] = v;
        if (f.type === 'range') { if (src === el && n) n.value = v; else el.value = v; }
        if (f.type === 'check') renderFields();
        schedule();
      };
      el.addEventListener(f.type === 'check' || f.type === 'select' ? 'change' : 'input', function () { on(el); });
      if (n) n.addEventListener('input', function () { on(n); });
    });
  }

  var timer = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(refreshPreview, 120); }
  function refreshPreview() {
    var cv = $('wzPreview');
    if (!cv) return;
    build();
    requestAnimationFrame(function () { drawThumb(cv, w.built, w.result); });
    var col = $('wzColours');
    if (col) col.innerHTML = w.result.blocks.map(function (b, i) {
      var th = w.built.threads[b.thread] || {};
      return '<div class="blk"><span class="n">' + (i + 1) + '</span><i style="background:' + esc(th.hex || '#333') + '"></i>' + esc(t(b.label)) + '</div>';
    }).join('');
  }

  function init(a) {
    api = a;
    $('wzClose').addEventListener('click', close);
    $('wzBack').addEventListener('click', function () {
      if (w.step > 0) { w.step--; if (w.step === 1 && w.type === 'artwork') w.extra = null; render(); }
    });
    $('wizard').addEventListener('cancel', function () { /* Esc closes the guide */ });
  }

  OS.wizard = { init: init, open: open, close: close };
})();
