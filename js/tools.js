/*
 * Open Stitch — machine test (calibration) file and operator sheet.
 */
(function (root) {
  'use strict';
  var OS = root.OpenStitch;
  function t(s, v) { return OS.i18n ? OS.i18n.t(s, v) : s.replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? v[k] : m; }); }

  /* ---------- calibration ---------- */

  /*
   * A Shapes project that sews swatches for satin density, pull compensation,
   * fill row spacing, curves, trims and small text, each labelled, so the
   * best values for a machine and fabric can be read off the sewn sample.
   * size: 'standard' (about 145 x 110 mm) or 'small' (fits a 100 x 100 hoop).
   */
  function calibration(state, size) {
    var mk = OS.shapes.makeElement;
    var A = 0, B = state.threads.length > 1 ? 1 : 0;
    var els = [], legend = [];
    var small = size === 'small';
    var tj = state.stitch.trimJumps == null ? 3 : state.stitch.trimJumps;

    function label(text, x, y, h) { els.push(mk('text', { text: t(text), x: x, y: y, size: h || (small ? 3 : 4), width: 0.5, stitch: 'run', thread: B })); }
    function bar(x, y, len, o) {
      els.push(mk('curve', Object.assign({ x: x, y: y, ctrl: [[0, -len / 2], [0, len / 2]], width: 5, stitch: 'satin', taper: false, thread: A }, o)));
    }
    function square(x, y, side, o) {
      var h = side / 2;
      els.push(mk('poly', Object.assign({ x: x, y: y, pts: [[[-h, -h], [h, -h], [h, h], [-h, h]]], baseW: side, baseH: side, size: side, width: side, stitch: 'tatami', angle: 45, thread: A }, o)));
    }
    function ruler(x, y) { els.push(mk('curve', { x: x, y: y, ctrl: [[-2.5, 0], [2.5, 0]], width: 1, stitch: 'run', thread: B })); }

    if (!small) {
      label('OPEN STITCH MACHINE TEST', 0, -55, 5);
      label('SATIN DENSITY (mm)', -40, -45);
      [0.30, 0.35, 0.40, 0.45, 0.50].forEach(function (d, i) {
        var x = -70 + i * 15;
        bar(x, -29, 20, { density: d });
        label(d.toFixed(2), x, -13);
      });
      label('PULL COMP (mm)', 37, -45);
      [0, 0.15, 0.30, 0.45].forEach(function (c, i) {
        var x = 15 + i * 15;
        bar(x, -29, 20, { pullComp: c });
        ruler(x, -17);
        label(String(c), x, -9);
      });
      label('FILL ROW SPACING (mm)', -36, 1);
      [[0.40, null], [0.45, null], [0.55, null], [0.45, 'none']].forEach(function (f, i) {
        var x = -62 + i * 26;
        square(x, 16, 20, { fillSpacing: f[0], underlayType: f[1] || undefined });
        label(f[1] ? 'NO UL' : f[0].toFixed(2), x, 32);
      });
      els.push(mk('spiral', { x: 58, y: 15, size: 24, width: 3, stitch: 'satin', turns: 1.6, taper: false, thread: A }));
      label('CURVES', 58, 32);
      [-60, -40, -20].forEach(function (x) { els.push(mk('ring', { x: x, y: 45, size: 7, width: 1.6, stitch: 'satin', thread: A })); });
      label(t('TRIMS ({n} JUMPS)', { n: tj }), -40, 55);
      els.push(mk('text', { text: 'Abc 123', x: 30, y: 48, size: 8, width: 1.1, stitch: 'satin', thread: A }));
      label('TEXT 8 mm', 30, 55);
    } else {
      label('OPEN STITCH TEST', 0, -40, 4);
      [0.30, 0.40, 0.50].forEach(function (d, i) {
        var x = -38 + i * 10;
        bar(x, -26, 14, { density: d, width: 4 });
        label(d.toFixed(1), x, -15);
      });
      [0, 0.2, 0.4].forEach(function (c, i) {
        var x = 14 + i * 12;
        bar(x, -26, 14, { pullComp: c });
        ruler(x, -17);
        label(String(c), x, -11);
      });
      [[0.40], [0.55]].forEach(function (f, i) {
        var x = -30 + i * 22;
        square(x, 6, 16, { fillSpacing: f[0] });
        label(f[0].toFixed(2), x, 19);
      });
      els.push(mk('spiral', { x: 30, y: 6, size: 16, width: 2.5, stitch: 'satin', turns: 1.5, taper: false, thread: A }));
      [-30, -15, 0].forEach(function (x) { els.push(mk('ring', { x: x, y: 30, size: 6, width: 1.5, stitch: 'satin', thread: A })); });
      label(t('TRIMS {n}', { n: tj }), 26, 31);
    }

    legend.push(
      'Satin density: pick the bar that covers the fabric without bulging. Smaller numbers are denser.',
      'Pull compensation: each bar should sew as wide as the 5 mm running line below it. Pick the closest.',
      'Fill spacing: pick the square that covers without puckering. "No UL" shows the effect of underlay.',
      'Curves: the spiral should stay smooth on its inside edge, without piled-up stitches.',
      'Trims: the machine should cut the thread between the small rings. If it does not, raise "Jumps per trim".',
      'Text: letters should be clean and readable at 8 mm.',
      'Sew it on the fabric you will use, with the same stabiliser, then enter the best values in Stitch settings.'
    );

    // swatches first, then all labels: two colour stops in total
    els.sort(function (a, b) { return a.thread - b.thread; });

    var project = {
      threads: state.threads, stitch: Object.assign({}, state.stitch), outline: { enabled: false },
      shapes: Object.assign({}, state.shapes, { elements: els, cutUnder: false, knockdown: false })
    };
    return { project: project, legend: legend };
  }

  /* ---------- operator sheet ---------- */

  // Stitch count of each colour block.
  function stitchesPerBlock(cmds) {
    var out = [0], b = 0, any = false;
    cmds.forEach(function (c) {
      if (c.t === 'color') { if (any) { out.push(0); b++; any = false; } }
      else if (c.t === 'stitch') { out[b]++; any = true; }
    });
    if (!any && out.length > 1) out.pop();
    return out;
  }

  /*
   * Draw an A4 (150 dpi) operator sheet on a canvas.
   * info: { title, file, format, stats, blocks: [{hex, name, code, label}], cmds, colorFor, notes }
   */
  function operatorSheet(canvas, info) {
    var W = 1240, H = 1754, M = 80;
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#23201c';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.fillText(info.title || 'Design', M, M + 30);
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillStyle = '#6f675d';
    var s = info.stats;
    ctx.fillText((info.file || '') + '   ·   ' + (info.format || '') + '   ·   ' + new Date().toLocaleDateString(), M, M + 70);
    ctx.fillStyle = '#23201c';
    ctx.font = '26px system-ui, sans-serif';
    var line = s.width.toFixed(1) + ' × ' + s.height.toFixed(1) + ' mm      ' + s.stitches.toLocaleString() + ' ' + t('stitches') + '      ' +
      info.blocks.length + ' ' + t('colour stops') + '      ' + s.trims + ' ' + t('trims') + '      ≈ ' + Math.max(1, Math.round(s.stitches / 700)) + ' min · 700 ' + t('stitches/min');
    ctx.fillText(line, M, M + 120);

    // preview
    var pv = document.createElement('canvas');
    OS.render.draw(pv, info.cmds, { colorFor: info.colorFor, width: W - 2 * M, maxHeight: 760, dpr: 1, fabric: '#f7f4ee', realistic: true });
    var top = M + 150;
    ctx.drawImage(pv, M, top);
    var y = top + pv.height + 50;

    // colour stops
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText(t('Colour stops'), M, y);
    y += 20;
    var per = stitchesPerBlock(info.cmds);
    ctx.font = '22px system-ui, sans-serif';
    var cols = [M, M + 60, M + 140, M + 470, M + 700, M + 930];
    ctx.fillStyle = '#6f675d';
    ['#', '', t('Thread'), t('Your code'), 'Brother / Janome', t('Stitches')].forEach(function (h, i) { ctx.fillText(h, cols[i], y + 30); });
    y += 44;
    info.blocks.forEach(function (b, i) {
      if (y > H - 160) return;
      ctx.fillStyle = i % 2 ? '#ffffff' : '#f6f3ee';
      ctx.fillRect(M - 10, y - 4, W - 2 * M + 20, 44);
      ctx.fillStyle = '#23201c';
      ctx.fillText(String(i + 1), cols[0], y + 28);
      ctx.fillStyle = b.hex; ctx.fillRect(cols[1], y + 4, 50, 30);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.strokeRect(cols[1], y + 4, 50, 30);
      ctx.fillStyle = '#23201c';
      ctx.fillText(clip(ctx, b.label || b.name || '', 320), cols[2], y + 28);
      ctx.fillText(clip(ctx, b.code || '—', 220), cols[3], y + 28);
      var n = OS.formats ? OS.formats.threadNames(b.hex) : null;
      ctx.fillText(n ? clip(ctx, n.brother + ' / ' + n.janome, 220) : '', cols[4], y + 28);
      ctx.fillText((per[i] || 0).toLocaleString(), cols[5], y + 28);
      y += 46;
    });
    y += 20;
    ctx.fillStyle = '#6f675d';
    ctx.font = '20px system-ui, sans-serif';
    (info.notes || []).forEach(function (n) {
      wrap(ctx, n, W - 2 * M).forEach(function (ln) { if (y < H - 90) { ctx.fillText(ln, M, y); y += 30; } });
    });
    ctx.fillText(t('Made with Open Stitch. Brother / Janome names are the nearest catalogue colours, for reference only.'), M, H - 50);
  }

  function wrap(ctx, text, w) {
    var words = String(text).split(' '), lines = [], line = '';
    words.forEach(function (wd) {
      var t = line ? line + ' ' + wd : wd;
      if (ctx.measureText(t).width > w && line) { lines.push(line); line = wd; } else line = t;
    });
    if (line) lines.push(line);
    return lines;
  }

  function clip(ctx, text, w) {
    text = String(text);
    if (ctx.measureText(text).width <= w) return text;
    while (text.length > 1 && ctx.measureText(text + '…').width > w) text = text.slice(0, -1);
    return text + '…';
  }

  /* ---------- fabric presets ---------- */

  // Starting points only; the calibration file is how to fine-tune them.
  var FABRICS = {
    woven: { label: 'Woven cotton / twill', density: 0.40, tatamiSpacing: 0.45, tatamiLength: 3.5, pullComp: 0.15, underlayType: 'center', knockdown: false },
    denim: { label: 'Denim / canvas', density: 0.40, tatamiSpacing: 0.42, tatamiLength: 3.5, pullComp: 0.15, underlayType: 'center', knockdown: false },
    knit: { label: 'Knit / T-shirt', density: 0.42, tatamiSpacing: 0.45, tatamiLength: 3.0, pullComp: 0.30, underlayType: 'zigzag', knockdown: false },
    pique: { label: 'Polo piqué', density: 0.40, tatamiSpacing: 0.42, tatamiLength: 3.0, pullComp: 0.25, underlayType: 'zigzag', knockdown: false },
    fleece: { label: 'Fleece / sweatshirt', density: 0.40, tatamiSpacing: 0.42, tatamiLength: 3.0, pullComp: 0.25, underlayType: 'edge', knockdown: true },
    towel: { label: 'Towel / terry', density: 0.36, tatamiSpacing: 0.40, tatamiLength: 3.0, pullComp: 0.25, underlayType: 'edge', knockdown: true },
    leather: { label: 'Leather / vinyl', density: 0.50, tatamiSpacing: 0.55, tatamiLength: 4.0, pullComp: 0.10, underlayType: 'center', knockdown: false }
  };

  OS.tools = { calibration: calibration, operatorSheet: operatorSheet, stitchesPerBlock: stitchesPerBlock, FABRICS: FABRICS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
