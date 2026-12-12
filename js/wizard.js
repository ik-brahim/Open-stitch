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
    OS.render.draw(cv, r.cmds, { colorFor: colorFor(s, r), width: wpx, height: hpx, pad: 10, fabric: api.fabric() });
  }

  function stepsHtml() {
    return STEPS.map(function (n, i) {
      return '<li class="' + (i === w.step ? 'on' : i < w.step ? 'done' : '') + '"><b>' + (i < w.step ? '✓' : i + 1) + '</b>' + n + '</li>';
    }).join('');
  }

  function foot(buttons) {
    $('wzFoot').innerHTML = buttons.map(function (b) {
      if (b === 'spacer') return '<span class="spacer"></span>';
      return '<button class="btn ' + (b.cls || '') + '" data-wz="' + b.act + '">' + (b.icon ? svgIcon(b.icon) : '') + esc(b.label) + '</button>';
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
  }

  function render() {
    $('wzSteps').innerHTML = stepsHtml();
    $('wzBack').style.visibility = w.step > 0 ? 'visible' : 'hidden';
    var body = $('wzBody');
    if (w.step === 0) {
      $('wzTitle').textContent = 'What do you want to make?';
      body.innerHTML = '<div class="type-grid">' + T.TYPES.map(function (t) {
        return '<button class="card-btn" data-type="' + t.id + '">' + svgIcon(t.icon) + '<b>' + esc(t.label) + '</b><small>' + esc(t.desc) + '</small></button>';
      }).join('') + '</div>';
      body.querySelectorAll('[data-type]').forEach(function (b) {
        b.addEventListener('click', function () { w.type = b.dataset.type; w.step = 1; render(); });
      });
      foot([]);
      return;
    }
    if (w.step === 1) {
      $('wzTitle').textContent = 'Choose a starting point';
      var list = T.list(w.type);
      body.innerHTML = '<div class="tpl-grid">' + list.map(function (t) {
        if (t.needsFile) {
          return '<label class="card-btn" data-tpl="' + t.id + '">' + svgIcon('i-import') + '<b>Choose an SVG file…</b>' +
            '<small>Filled shapes become fill stitches, lines become satin or triple lines. Convert text to paths first.</small>' +
            '<input type="file" accept=".svg,image/svg+xml" hidden></label>';
        }
        return '<button class="card-btn" data-tpl="' + t.id + '"><canvas></canvas><b>' + esc(t.name) + '</b></button>';
      }).join('') + '</div>';
      body.querySelectorAll('[data-tpl]').forEach(function (b) {
        var t = T.get(b.dataset.tpl);
        var cv = b.querySelector('canvas');
        if (cv) requestAnimationFrame(function () {
          try { var s = T.build(api.state(), t, T.params(t)); drawThumb(cv, s, T.generate(s)); } catch (e) { /* thumbnail only */ }
        });
        var input = b.querySelector('input[type=file]');
        if (input) {
          input.addEventListener('change', function () {
            var f = input.files[0];
            if (!f) return;
            f.text().then(function (txt) {
              var r = OS.svgImport.read(txt);
              if (!r.items.length) { api.toast('No shapes found in that SVG.' + (r.skippedText ? ' Convert text to paths first.' : '')); return; }
              w.tpl = t; w.params = T.params(t); w.extra = { items: r.items }; w.step = 2; render();
            }).catch(function (e) { api.toast('Could not read that SVG: ' + e.message); });
          });
          return;
        }
        b.addEventListener('click', function () {
          w.tpl = t; w.params = T.params(t); w.extra = null;
          if (w.type === 'blank') { build(); finish(); return; }
          w.step = 2; render();
        });
      });
      foot([]);
      return;
    }
    if (w.step === 2) {
      $('wzTitle').textContent = 'Make it yours';
      body.innerHTML = '<div class="custom-grid"><canvas id="wzPreview"></canvas><div id="wzFields"></div></div>';
      renderFields();
      refreshPreview();
      foot([{ act: 'editor', label: 'Open in editor', icon: 'i-design' }, 'spacer', { act: 'next', label: 'Next: check', cls: 'primary', icon: 'i-chevron' }]);
      return;
    }
    if (w.step === 3) {
      $('wzTitle').textContent = 'Check before sewing';
      build();
      var s = OS.dst.stats(w.result.cmds);
      var hoop = api.state().hoop, fit = true, hw = null;
      if (hoop && hoop !== 'none') {
        hw = hoop.split('x').map(Number);
        fit = (s.width <= hw[0] && s.height <= hw[1]) || (s.width <= hw[1] && s.height <= hw[0]);
      }
      var warns = [];
      if (!fit) warns.push('It is ' + s.width.toFixed(0) + ' × ' + s.height.toFixed(0) + ' mm: too big for your ' + hw[0] + ' × ' + hw[1] + ' mm frame. Go back and make it smaller.');
      if (!s.stitches) warns.push('The design is empty.');
      body.innerHTML = '<div class="custom-grid"><canvas id="wzPreview"></canvas><div>' +
        '<div class="summary">' +
        '<div><b>' + s.width.toFixed(0) + ' × ' + s.height.toFixed(0) + ' mm</b><span>size</span></div>' +
        '<div><b>' + s.stitches.toLocaleString() + '</b><span>stitches</span></div>' +
        '<div><b>' + w.result.blocks.length + '</b><span>colour stops</span></div>' +
        '<div><b>≈ ' + Math.max(1, Math.round(s.stitches / 700)) + ' min</b><span>sewing time at 700 spm</span></div>' +
        '</div>' +
        (warns.length ? '<div class="warn">' + warns.map(esc).join('<br>') + '</div>' : '<p class="hint fit-ok">' + svgIcon('i-check') + ' Fits your ' + (hw ? hw[0] + ' × ' + hw[1] + ' mm frame' : 'machine') + '.</p>') +
        (w.built.mode === 'shapes' ? '<label class="field">Fabric<select id="wzFabric"></select></label>' : '') +
        '<p class="hint">Colours, in sewing order:</p><div class="blocks">' + w.result.blocks.map(function (b, i) {
          var t = w.built.threads[b.thread] || {};
          return '<div class="blk"><span class="n">' + (i + 1) + '</span><i style="background:' + esc(t.hex || '#333') + '"></i>' + esc(b.label) + '</div>';
        }).join('') + '</div></div></div>';
      var fab = $('wzFabric');
      if (fab) {
        var F = OS.tools.FABRICS;
        fab.innerHTML = Object.keys(F).map(function (k) { return '<option value="' + k + '">' + esc(F[k].label) + '</option>'; }).join('');
        fab.value = api.state().fabric && F[api.state().fabric] ? api.state().fabric : 'woven';
        fab.addEventListener('change', function () { api.setFabric(fab.value); build(); refreshPreview(); });
      }
      refreshPreview();
      foot([{ act: 'editor', label: 'Open in editor', icon: 'i-design' }, 'spacer', { act: 'next', label: 'Next: export', cls: 'primary', icon: 'i-chevron' }]);
      return;
    }
    if (w.step === 4) {
      $('wzTitle').textContent = 'Export for your machine';
      build();
      var F2 = OS.formats.FORMATS;
      body.innerHTML = '<div class="custom-grid"><canvas id="wzPreview"></canvas><div>' +
        '<label class="field">Machine format<select id="wzFormat">' + Object.keys(F2).map(function (k) {
          return '<option value="' + k + '">' + esc(F2[k].label) + '</option>';
        }).join('') + '</select></label>' +
        '<p class="hint">Download the design file for the machine, and the operator sheet with the colour order to print or keep on your phone.</p>' +
        '<div class="row"><button class="btn primary" data-wz2="download">' + svgIcon('i-export') + 'Download design</button>' +
        '<button class="btn" data-wz2="sheet">' + svgIcon('i-sheet') + 'Operator sheet</button></div>' +
        '<p class="hint" style="margin-top:14px">You can keep editing it: it is saved in My designs.</p></div></div>';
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
      if (f.type === 'text') html += '<label class="field">' + esc(f.label) + '<input id="' + id + '" value="' + esc(v) + '" maxlength="60"></label>';
      else if (f.type === 'color') html += '<label class="color-field"><input type="color" id="' + id + '" value="' + esc(v) + '">' + esc(f.label) + '</label>';
      else if (f.type === 'check') html += '<label class="check"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + esc(f.label) + '</label>';
      else if (f.type === 'select') html += '<label class="field">' + esc(f.label) + '<select id="' + id + '">' + f.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select></label>';
      else html += '<label class="field">' + esc(f.label) + '<span class="range-row"><input type="range" id="' + id + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + v + '">' +
        '<input type="number" id="' + id + '_n" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + v + '"></span></label>';
    });
    if (!w.tpl.fields.length) html = '<p class="hint">Nothing to set here.</p>';
    box.innerHTML = html;
    w.tpl.fields.forEach(function (f) {
      var el = $('wzf_' + f.key), n = $('wzf_' + f.key + '_n');
      if (!el) return;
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
