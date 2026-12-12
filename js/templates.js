/*
 * Open Stitch — starting templates for the "New design" guide, and machine
 * profiles.
 *
 * A template has a few simple fields (text, size, colours) and a build()
 * that turns them into a design on the project state.
 */
(function (root) {
  'use strict';
  var OS = root.OpenStitch;

  /* ---------- machine profiles ---------- */

  var PROFILES = {
    files: {
      label: 'Your machine (from your DST files)',
      note: 'Large commercial frame, DST, top-centre start, 2 mm split crosses, 5 mm placement lines',
      format: 'dst', origin: 'top-center', hoop: '510x420', cell: 2.0, split: true,
      trimJumps: 3, placementRun: 5, tatamiLength: 4.0, tie: true
    },
    tajima: {
      label: 'Commercial multi-needle (generic)',
      note: 'DST, centre start, 360 x 500 mm field',
      format: 'dst', origin: 'center', hoop: '360x500', cell: 2.0, split: true,
      trimJumps: 3, placementRun: 4, tatamiLength: 3.5, tie: true
    },
    brother: {
      label: 'Home machine — Brother / Baby Lock',
      note: 'PES, 130 x 180 mm hoop',
      format: 'pes', origin: 'center', hoop: '130x180', cell: 2.5, split: false,
      trimJumps: 3, placementRun: 3, tatamiLength: 3.5, tie: true
    },
    janome: {
      label: 'Home machine — Janome',
      note: 'JEF, 140 x 200 mm hoop',
      format: 'jef', origin: 'center', hoop: '140x200', cell: 2.5, split: false,
      trimJumps: 3, placementRun: 3, tatamiLength: 3.5, tie: true
    },
    bernina: {
      label: 'Home machine — Bernina',
      note: 'EXP, 145 x 255 mm hoop',
      format: 'exp', origin: 'center', hoop: '145x255', cell: 2.5, split: false,
      trimJumps: 3, placementRun: 3, tatamiLength: 3.5, tie: true
    }
  };

  function applyProfile(state, id) {
    var p = PROFILES[id];
    if (!p) return state;
    state.profile = id;
    state.exportFormat = p.format;
    state.hoop = p.hoop;
    state.stitch.origin = p.origin;
    state.stitch.trimJumps = p.trimJumps;
    state.stitch.placementRun = p.placementRun;
    state.stitch.tie = p.tie;
    state.layout.cell = p.cell;
    state.layout.split = p.split;
    if (state.shapes) state.shapes.tatamiLength = p.tatamiLength;
    return state;
  }

  /* ---------- helpers ---------- */

  // plain colour name for a thread (Brother / Janome names are on the operator sheet)
  var NAMES = [['Black', 0x222222], ['White', 0xf4f4f4], ['Grey', 0x888888], ['Red', 0xc0392b], ['Dark red', 0x8b1a1a],
    ['Pink', 0xe84a8a], ['Orange', 0xe67e22], ['Yellow', 0xf1c40f], ['Gold', 0xd4ac0d], ['Beige', 0xe8d8b0],
    ['Brown', 0x7b4a24], ['Green', 0x2e9e5b], ['Dark green', 0x1e5631], ['Lime', 0x8bc34a], ['Teal', 0x16a085],
    ['Sky blue', 0x5dade2], ['Blue', 0x2f6fed], ['Navy', 0x1f3a93], ['Purple', 0x8e44ad], ['Lilac', 0xb39ddb]];
  function threadName(hex) {
    var n = parseInt(String(hex).replace('#', ''), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var best = 'Thread', bd = Infinity;
    NAMES.forEach(function (e) {
      var R = (e[1] >> 16) & 255, Gc = (e[1] >> 8) & 255, B = e[1] & 255;
      var d = 0.3 * (r - R) * (r - R) + 0.59 * (g - Gc) * (g - Gc) + 0.11 * (b - B) * (b - B);
      if (d < bd) { bd = d; best = e[0]; }
    });
    var i18n = root.OpenStitch && root.OpenStitch.i18n;
    return i18n ? i18n.t(best) : best;
  }
  function threads(list) {
    return list.map(function (hex) { return { name: threadName(hex), hex: hex, code: '' }; });
  }
  var mk = function (kind, o) { return OS.shapes.makeElement(kind, o); };

  // Scale a list of elements about the origin.
  function scaleAll(els, k) {
    els.forEach(function (e) {
      e.x = +(e.x * k).toFixed(2); e.y = +(e.y * k).toFixed(2);
      e.size = +(e.size * k).toFixed(2);
      var g = OS.shapes.KINDS[e.kind].group;
      if (g === 'line' || g === 'text') e.width = +Math.min(8, Math.max(0.8, e.width * Math.sqrt(k))).toFixed(2);
      else e.width = +(e.width * k).toFixed(2);
      if (e.ctrl) e.ctrl = e.ctrl.map(function (p) { return [+(p[0] * k).toFixed(2), +(p[1] * k).toFixed(2)]; });
      if (e.arc) e.arc = +(e.arc * k).toFixed(1);
      if (e.repeat && e.repeat.type === 'linear') { e.repeat.dx *= k; e.repeat.dy *= k; }
    });
    return els;
  }

  function shapesDoc(state, els, colours) {
    state.mode = 'shapes';
    state.threads = threads(colours);
    state.shapes.elements = els;
    state.outline.enabled = false;
    state.outline.thread = 0;
    return state;
  }

  var C = { green: '#2e9e5b', purple: '#8e44ad', orange: '#e67e22', red: '#c0392b', navy: '#1f3a93', gold: '#d4ac0d', black: '#222222', pink: '#e84a8a', teal: '#16a085', white: '#f4f4f4' };

  /* ---------- templates ---------- */

  var TYPES = [
    { id: 'border', label: 'Cross-stitch border', desc: 'A motif repeated along a band, like your border files', icon: 'i-border' },
    { id: 'text', label: 'Name or text', desc: 'Lettering: a name, a badge or a monogram', icon: 'i-text' },
    { id: 'flower', label: 'Flowers & leaves', desc: 'Satin and fill motifs: daisy, wreath, neckline spray', icon: 'i-flower' },
    { id: 'artwork', label: 'Import artwork', desc: 'Turn an SVG drawing into stitches', icon: 'i-import' },
    { id: 'blank', label: 'Blank design', desc: 'Start from an empty canvas', icon: 'i-new' }
  ];

  var TEMPLATES = [];

  // Borders: one per motif preset
  Object.keys(OS.motifs.PRESETS).forEach(function (id) {
    var P = OS.motifs.PRESETS[id];
    TEMPLATES.push({
      id: 'border-' + id, type: 'border', name: P.name,
      params: { length: 400, colour1: C.green, colour2: C.purple, colour3: C.orange, alternate: id === 'star', frame: true },
      fields: [
        { key: 'length', label: 'Border length (mm)', type: 'range', min: 40, max: 600, step: 10 },
        { key: 'colour1', label: 'Main colour', type: 'color' },
        { key: 'alternate', label: 'Change colour on each repeat', type: 'check' },
        { key: 'colour2', label: 'Second colour', type: 'color', show: function (p) { return p.alternate; } },
        { key: 'colour3', label: 'Third colour', type: 'color', show: function (p) { return p.alternate; } },
        { key: 'frame', label: 'Frame rows top and bottom', type: 'check' }
      ],
      build: function (state, p) {
        state.mode = 'border';
        state.threads = threads([p.colour1, p.colour2, p.colour3, C.red, C.navy]);
        state.motif = OS.motifs.build(id);
        var cell = state.layout.cell || 2;
        var gap = P.gap;
        var unit = (state.motif.w + gap) * cell;
        state.layout.gap = gap;
        state.layout.repeats = Math.max(1, Math.floor((p.length + gap * cell) / unit));
        state.layout.cycle = { enabled: !!p.alternate, thread: 0, seq: [0, 1, 2] };
        state.frame = { type: p.frame ? 'cross' : 'none', thread: 3, gap: 1 };
        state.outline = { enabled: true, margin: 6, thread: 4 };
        return state;
      }
    });
  });

  TEMPLATES.push({
    id: 'text-name', type: 'text', name: 'Name',
    params: { text: 'Brahim', height: 25, colour: C.navy, style: 'satin', font: 'block' },
    fields: [
      { key: 'text', label: 'Text', type: 'text' },
      { key: 'height', label: 'Letter height (mm)', type: 'range', min: 6, max: 80, step: 1 },
      { key: 'font', label: 'Lettering style', type: 'select', options: [['block', 'Block'], ['serif', 'Serif'], ['italic', 'Italic']] },
      { key: 'colour', label: 'Colour', type: 'color' },
      { key: 'style', label: 'Stitch', type: 'select', options: [['satin', 'Satin (bold)'], ['bean', 'Triple line (thin)']] }
    ],
    build: function (state, p) {
      return shapesDoc(state, [mk('text', { text: p.text, size: p.height, width: Math.max(1, +(p.height * 0.11).toFixed(1)), stitch: p.style, thread: 0, fontStyle: p.font || 'block' })], [p.colour]);
    }
  });
  TEMPLATES.push({
    id: 'text-badge', type: 'text', name: 'Round badge',
    params: { text: 'OPEN STITCH', diameter: 70, colour: C.navy, ring: C.red },
    fields: [
      { key: 'text', label: 'Text on the arc', type: 'text' },
      { key: 'diameter', label: 'Badge diameter (mm)', type: 'range', min: 40, max: 200, step: 5 },
      { key: 'colour', label: 'Text colour', type: 'color' },
      { key: 'ring', label: 'Ring colour', type: 'color' }
    ],
    build: function (state, p) {
      // text baseline on a circle just outside the inner ring, letters pointing outwards
      var D = p.diameter, h = D * 0.1, R = D * 0.335;
      return shapesDoc(state, [
        mk('ring', { size: D, width: Math.max(2, D * 0.035), stitch: 'satin', thread: 1 }),
        mk('ring', { size: D * 0.62, width: Math.max(1.2, D * 0.02), stitch: 'satin', thread: 1 }),
        mk('star', { size: D * 0.32, width: D * 0.14, stitch: 'tatami', thread: 1 }),
        mk('text', { text: p.text, y: -R, size: h, width: Math.max(1, h * 0.12), arc: R, stitch: 'satin', thread: 0 })
      ], [p.colour, p.ring]);
    }
  });
  TEMPLATES.push({
    id: 'text-monogram', type: 'text', name: 'Monogram',
    params: { letter: 'B', name: 'Brahim', size: 60, colour: C.navy, ring: C.gold },
    fields: [
      { key: 'letter', label: 'Initial', type: 'text' },
      { key: 'name', label: 'Name underneath', type: 'text' },
      { key: 'size', label: 'Size (mm)', type: 'range', min: 30, max: 160, step: 5 },
      { key: 'colour', label: 'Letter colour', type: 'color' },
      { key: 'ring', label: 'Ring colour', type: 'color' }
    ],
    build: function (state, p) {
      var D = p.size;
      return shapesDoc(state, [
        mk('ring', { size: D, width: Math.max(1.5, D * 0.03), stitch: 'satin', thread: 1 }),
        mk('text', { text: String(p.letter || 'A').slice(0, 2), y: D * 0.2, size: D * 0.45, width: Math.max(1.5, D * 0.06), stitch: 'satin', thread: 0 }),
        mk('text', { text: p.name, y: D * 0.5 + D * 0.16, size: D * 0.12, width: Math.max(1, D * 0.014), stitch: 'satin', thread: 0 })
      ], [p.colour, p.ring]);
    }
  });
  TEMPLATES.push({
    id: 'text-two', type: 'text', name: 'Two lines',
    params: { line1: 'Open', line2: 'Stitch', height: 18, colour: C.red, colour2: C.navy },
    fields: [
      { key: 'line1', label: 'First line', type: 'text' },
      { key: 'line2', label: 'Second line', type: 'text' },
      { key: 'height', label: 'Letter height (mm)', type: 'range', min: 6, max: 60, step: 1 },
      { key: 'colour', label: 'First line colour', type: 'color' },
      { key: 'colour2', label: 'Second line colour', type: 'color' }
    ],
    build: function (state, p) {
      var h = p.height, w = Math.max(1, +(h * 0.11).toFixed(1));
      return shapesDoc(state, [
        mk('text', { text: p.line1, y: -h * 0.15, size: h, width: w, stitch: 'satin', thread: 0 }),
        mk('text', { text: p.line2, y: h * 1.45, size: h, width: w, stitch: 'satin', thread: 1 })
      ], [p.colour, p.colour2]);
    }
  });

  function flowerDaisy(k) {
    return scaleAll(OS.shapes.defaults().elements, k);
  }

  TEMPLATES.push({
    id: 'flower-daisy', type: 'flower', name: 'Daisy',
    params: { height: 100, petals: C.purple, centre: C.orange, leaves: C.green },
    fields: [
      { key: 'height', label: 'Height (mm)', type: 'range', min: 40, max: 400, step: 5 },
      { key: 'petals', label: 'Petals', type: 'color' },
      { key: 'centre', label: 'Centre', type: 'color' },
      { key: 'leaves', label: 'Stem and leaves', type: 'color' }
    ],
    build: function (state, p) {
      var els = flowerDaisy(p.height / 102);
      return shapesDoc(state, els, [p.leaves, p.petals, p.centre, C.red]);
    }
  });
  TEMPLATES.push({
    id: 'flower-wreath', type: 'flower', name: 'Leaf wreath',
    params: { diameter: 90, leaves: C.green, flowers: C.pink },
    fields: [
      { key: 'diameter', label: 'Diameter (mm)', type: 'range', min: 40, max: 400, step: 5 },
      { key: 'leaves', label: 'Leaves', type: 'color' },
      { key: 'flowers', label: 'Berries', type: 'color' }
    ],
    build: function (state, p) {
      var k = p.diameter / 90;
      var els = [
        mk('ring', { size: 70, width: 1.2, stitch: 'bean', thread: 0 }),
        mk('leaf', { x: 32, y: 0, rot: 65, size: 16, width: 7, bend: 0.3, stitch: 'split', thread: 0, repeat: { type: 'radial', count: 14 } }),
        mk('circle', { x: 0, y: -35, size: 4.5, width: 4.5, stitch: 'satin', thread: 1, repeat: { type: 'radial', count: 7 } })
      ];
      return shapesDoc(state, scaleAll(els, k), [p.leaves, p.flowers]);
    }
  });
  TEMPLATES.push({
    id: 'flower-spray', type: 'flower', name: 'Neckline spray',
    params: { width: 180, leaves: C.green, flowers: C.red },
    fields: [
      { key: 'width', label: 'Width (mm)', type: 'range', min: 60, max: 450, step: 10 },
      { key: 'leaves', label: 'Leaves', type: 'color' },
      { key: 'flowers', label: 'Flowers', type: 'color' }
    ],
    build: function (state, p) {
      var k = p.width / 180;
      var mirror = { type: 'mirror', count: 2 };
      var els = [
        mk('curve', { x: 0, y: 0, ctrl: [[8, -6], [30, 4], [55, 22], [85, 50]], width: 2, taper: true, stitch: 'satin', thread: 0, repeat: mirror }),
        mk('leaf', { x: 28, y: 3, rot: -40, size: 20, width: 9, bend: 0.3, stitch: 'split', thread: 0, repeat: mirror }),
        mk('leaf', { x: 50, y: 18, rot: 75, size: 18, width: 8, bend: -0.3, stitch: 'split', thread: 0, repeat: mirror }),
        mk('leaf', { x: 68, y: 33, rot: -15, size: 16, width: 7, bend: 0.3, stitch: 'split', thread: 0, repeat: mirror }),
        mk('petal', { x: 3, y: -6, rot: 0, size: 9, width: 6, stitch: 'satin', thread: 1, repeat: { type: 'radial', count: 6 } }),
        mk('circle', { x: 0, y: -6, size: 5, width: 5, stitch: 'satin', thread: 2 })
      ];
      // the 6 radial petals turn around the origin, so centre the flower there
      els[4].y = 0; els[5].y = 0;
      return shapesDoc(state, scaleAll(els, k), [p.leaves, p.flowers, C.gold]);
    }
  });
  TEMPLATES.push({
    id: 'flower-heart', type: 'flower', name: 'Heart & leaves',
    params: { size: 70, heart: C.red, leaves: C.green },
    fields: [
      { key: 'size', label: 'Size (mm)', type: 'range', min: 30, max: 300, step: 5 },
      { key: 'heart', label: 'Heart', type: 'color' },
      { key: 'leaves', label: 'Leaves', type: 'color' }
    ],
    build: function (state, p) {
      var k = p.size / 70;
      var els = [
        mk('leaf', { x: -14, y: 14, rot: 150, size: 22, width: 9, bend: 0.3, stitch: 'split', thread: 1, repeat: { type: 'mirror', count: 2 } }),
        mk('heart', { x: 0, y: -4, size: 44, width: 40, stitch: 'tatami', angle: 45, outline: 'satin', outlineThread: 0, outlineWidth: 1.8, thread: 0 })
      ];
      return shapesDoc(state, scaleAll(els, k), [p.heart, p.leaves]);
    }
  });

  TEMPLATES.push({
    id: 'artwork-svg', type: 'artwork', name: 'SVG drawing',
    params: { size: 80 },
    fields: [{ key: 'size', label: 'Size of the longest side (mm)', type: 'range', min: 20, max: 450, step: 5 }],
    needsFile: true,
    build: function (state, p, extra) {
      var out = OS.svgImport.toElements((extra && extra.items) || [], { width: p.size, threads: [], maxThreads: 12 });
      if (!out.threads.length) out.threads = threads([C.navy]);
      state.mode = 'shapes';
      state.threads = out.threads;
      state.shapes.elements = out.elements;
      state.outline.enabled = false;
      return state;
    }
  });
  TEMPLATES.push({
    id: 'blank-shapes', type: 'blank', name: 'Empty shapes canvas',
    params: {}, fields: [],
    build: function (state) { return shapesDoc(state, [], [C.navy, C.red, C.green, C.gold]); }
  });
  TEMPLATES.push({
    id: 'blank-border', type: 'blank', name: 'Empty cross-stitch grid',
    params: {}, fields: [],
    build: function (state) {
      state.mode = 'border';
      state.threads = threads([C.green, C.purple, C.orange, C.red, C.navy]);
      state.motif = { w: 12, h: 12, cells: new Array(144).fill(-1) };
      state.layout.repeats = 8;
      state.layout.cycle.enabled = false;
      state.frame.type = 'none';
      state.outline.enabled = false;
      return state;
    }
  });

  function list(type) { return TEMPLATES.filter(function (t) { return t.type === type; }); }
  function get(id) { return TEMPLATES.filter(function (t) { return t.id === id; })[0] || null; }
  function params(t) { return JSON.parse(JSON.stringify(t.params)); }

  // Build a template onto a copy of the state (does not touch the original).
  function build(state, t, p, extra) {
    var s = JSON.parse(JSON.stringify(state));
    if (!s.shapes) s.shapes = OS.shapes.defaults();
    s = t.build(s, p || params(t), extra) || s;
    s.name = (t.type === 'text' && p && (p.text || p.name || p.line1)) ? String(p.text || p.name || p.line1).slice(0, 40) : t.name;
    return s;
  }

  // Commands for a built state (for thumbnails and checks).
  function generate(s) {
    return s.mode === 'shapes' ? OS.shapes.generate(s) : OS.generator.generate(s);
  }

  OS.templates = { threadName: threadName, TYPES: TYPES, TEMPLATES: TEMPLATES, PROFILES: PROFILES, applyProfile: applyProfile, list: list, get: get, params: params, build: build, generate: generate, scaleAll: scaleAll };
})(typeof globalThis !== 'undefined' ? globalThis : this);
