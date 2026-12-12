/*
 * Open Stitch — single-stroke lettering font.
 *
 * Glyphs are drawn on a grid where capitals run from y = 0 (top) to y = 10
 * (baseline), lowercase x-height is 4.5 and descenders reach 13. Each stroke
 * is a list of points; a stroke starting with '~' is smoothed into a curve
 * (closed if its first and last points match). `w` is the glyph width.
 */
(function (root) {
  'use strict';
  var G = root.OpenStitch.geometry;

  var GLYPHS = {
    ' ': { w: 3.2, s: [] },
    A: { w: 7, s: ['0,10 3.5,0 7,10', '1.3,6.5 5.7,6.5'] },
    B: { w: 6.2, s: ['0,0 0,10', '~0,0 3.8,0 5.6,1.3 5.6,3.7 3.8,5 0,5', '~0,5 4.2,5 6.2,6.5 6.2,8.5 4.2,10 0,10'] },
    C: { w: 6.6, s: ['~6.6,1.8 5,0.3 3.2,0 1,1.2 0,3.5 0,6.5 1,8.8 3.2,10 5,9.7 6.6,8.2'] },
    D: { w: 6.6, s: ['0,0 0,10', '~0,0 3,0 5.5,1.5 6.6,5 5.5,8.5 3,10 0,10'] },
    E: { w: 5.8, s: ['5.8,0 0,0 0,10 5.8,10', '0,5 4.6,5'] },
    F: { w: 5.6, s: ['5.6,0 0,0 0,10', '0,5 4.6,5'] },
    G: { w: 7, s: ['~6.6,1.8 5,0.3 3.2,0 1,1.2 0,3.5 0,6.5 1,8.8 3.2,10 5.2,9.6 6.8,8.3', '6.8,8.4 6.8,5.6 3.8,5.6'] },
    H: { w: 6.4, s: ['0,0 0,10', '6.4,0 6.4,10', '0,5 6.4,5'] },
    I: { w: 0, s: ['0,0 0,10'] },
    J: { w: 4.6, s: ['~4.6,0 4.6,7.2 3.7,9.4 2.2,10 0.8,9.4 0,7.8'] },
    K: { w: 6.2, s: ['0,0 0,10', '6,0 0,6.2', '2,4.3 6.2,10'] },
    L: { w: 5.4, s: ['0,0 0,10 5.4,10'] },
    M: { w: 8, s: ['0,10 0,0 4,7 8,0 8,10'] },
    N: { w: 6.6, s: ['0,10 0,0 6.6,10 6.6,0'] },
    O: { w: 7.2, s: ['~3.6,0 6.1,1.2 7.2,5 6.1,8.8 3.6,10 1.1,8.8 0,5 1.1,1.2 3.6,0'] },
    P: { w: 6, s: ['0,10 0,0', '~0,0 4,0 5.9,1.3 5.9,4 4,5.3 0,5.3'] },
    Q: { w: 7.2, s: ['~3.6,0 6.1,1.2 7.2,5 6.1,8.8 3.6,10 1.1,8.8 0,5 1.1,1.2 3.6,0', '4.3,7.2 7.2,10.6'] },
    R: { w: 6.2, s: ['0,10 0,0', '~0,0 4,0 5.9,1.3 5.9,4 4,5.3 0,5.3', '3,5.3 6.2,10'] },
    S: { w: 6.2, s: ['~6,1.5 4.5,0.2 2.8,0 0.9,0.8 0.3,2.6 1.6,4.2 4.6,5.4 6.1,7.2 5.4,9.2 3.4,10 1.4,9.7 0,8.4'] },
    T: { w: 7, s: ['0,0 7,0', '3.5,0 3.5,10'] },
    U: { w: 6.4, s: ['~0,0 0,3.5 0,6.8 1,9.2 3.2,10 5.4,9.2 6.4,6.8 6.4,3.5 6.4,0'] },
    V: { w: 7, s: ['0,0 3.5,10 7,0'] },
    W: { w: 9.4, s: ['0,0 2.3,10 4.7,2.6 7.1,10 9.4,0'] },
    X: { w: 6.6, s: ['0,0 6.6,10', '6.6,0 0,10'] },
    Y: { w: 6.8, s: ['0,0 3.4,5 6.8,0', '3.4,5 3.4,10'] },
    Z: { w: 6.4, s: ['0,0 6.4,0 0,10 6.4,10'] },

    a: { w: 4.8, s: ['~0.4,5.4 1.8,4.5 3.4,4.5 4.6,5.4 4.8,6.6 4.8,10', '~4.8,7.2 2.4,7.3 0.6,8 0.2,9.2 1.2,10 2.8,10 4.8,8.6'] },
    b: { w: 5.4, s: ['0,0 0,10', '~0,6.2 1.6,4.7 3.2,4.5 4.8,5.5 5.4,7.3 4.8,9.1 3.2,10 1.6,9.8 0,8.4'] },
    c: { w: 4.8, s: ['~4.8,5.6 3.4,4.5 1.6,4.7 0.3,6 0,7.3 0.4,8.8 1.6,9.9 3.4,10 4.8,9'] },
    d: { w: 5.4, s: ['5.4,0 5.4,10', '~5.4,6.2 3.8,4.7 2.2,4.5 0.6,5.5 0,7.3 0.6,9.1 2.2,10 3.8,9.8 5.4,8.4'] },
    e: { w: 5, s: ['~0.2,7.2 5,7.2 4.6,5.5 3.2,4.5 1.6,4.6 0.4,5.8 0,7.3 0.4,8.9 1.8,10 3.4,10 4.8,9.2'] },
    f: { w: 3.6, s: ['~3.8,0.4 2.6,0 1.6,0.4 1.2,1.8 1.2,10', '0,4.6 3.4,4.6'] },
    g: { w: 5.2, s: ['5.2,4.6 5.2,11', '~5.2,11 4.5,12.6 2.8,13 1,12.6 0.3,11.8', '~5.2,6.2 3.6,4.6 2,4.6 0.5,5.6 0,7.2 0.5,8.8 2,9.8 3.6,9.7 5.2,8.2'] },
    h: { w: 4.8, s: ['0,0 0,10', '~0,6.4 1.4,4.8 3,4.5 4.4,5.2 4.8,6.8 4.8,10'] },
    i: { w: 0, s: ['0,4.6 0,10', '0,2.4 0,3'] },
    j: { w: 1.6, s: ['~1.6,4.6 1.6,11.8 1,12.8 -0.6,13', '1.6,2.4 1.6,3'] },
    k: { w: 4.6, s: ['0,0 0,10', '4.4,4.6 0,8', '1.6,6.8 4.6,10'] },
    l: { w: 0, s: ['0,0 0,10'] },
    m: { w: 7.4, s: ['0,4.6 0,10', '~0,6.2 1.2,4.7 2.4,4.6 3.5,5.4 3.7,6.8 3.7,10', '~3.7,6.6 4.8,4.8 6.1,4.6 7.2,5.4 7.4,6.8 7.4,10'] },
    n: { w: 4.8, s: ['0,4.6 0,10', '~0,6.4 1.4,4.8 3,4.5 4.4,5.2 4.8,6.8 4.8,10'] },
    o: { w: 5.2, s: ['~2.6,4.5 4.4,5.3 5.2,7.25 4.4,9.2 2.6,10 0.8,9.2 0,7.25 0.8,5.3 2.6,4.5'] },
    p: { w: 5.4, s: ['0,4.6 0,13', '~0,6.2 1.6,4.7 3.2,4.5 4.8,5.5 5.4,7.3 4.8,9.1 3.2,10 1.6,9.8 0,8.4'] },
    q: { w: 5.4, s: ['5.4,4.6 5.4,13', '~5.4,6.2 3.8,4.7 2.2,4.5 0.6,5.5 0,7.3 0.6,9.1 2.2,10 3.8,9.8 5.4,8.4'] },
    r: { w: 2.9, s: ['0,4.6 0,10', '~0,6.6 1.2,5 2.4,4.5 3.6,4.7'] },
    s: { w: 4.6, s: ['~4.4,5.4 3.2,4.5 1.6,4.5 0.4,5.2 0.4,6.4 1.8,7.2 3.4,7.6 4.6,8.4 4.4,9.6 2.8,10 1.2,10 0,9.2'] },
    t: { w: 3.2, s: ['~1.2,1.8 1.2,8.8 1.8,9.8 3.2,10', '0,4.6 3,4.6'] },
    u: { w: 4.8, s: ['~0,4.6 0,8.2 0.6,9.6 2,10 3.4,9.7 4.8,8.2', '4.8,4.6 4.8,10'] },
    v: { w: 5, s: ['0,4.6 2.5,10 5,4.6'] },
    w: { w: 7.2, s: ['0,4.6 1.8,10 3.6,5.6 5.4,10 7.2,4.6'] },
    x: { w: 4.8, s: ['0,4.6 4.8,10', '4.8,4.6 0,10'] },
    y: { w: 5.2, s: ['0,4.6 2.6,10', '5.2,4.6 2.6,10 1.6,12.4 0.4,13'] },
    z: { w: 4.6, s: ['0,4.6 4.6,4.6 0,10 4.6,10'] },

    0: { w: 6, s: ['~3,0 5.3,1.4 6,5 5.3,8.6 3,10 0.7,8.6 0,5 0.7,1.4 3,0'] },
    1: { w: 2.8, s: ['0.4,2 2.8,0 2.8,10'] },
    2: { w: 6, s: ['~0.3,2.2 1.4,0.5 3.2,0 5,0.6 5.8,2.4 5,4.6 2.6,7.2 0,10', '0,10 6,10'] },
    3: { w: 6, s: ['~0.4,1.2 2.4,0 4.6,0.4 5.6,2.2 4.8,4.2 2.6,4.9', '~2.6,4.9 5,5.6 6,7.6 5,9.5 2.8,10 0.8,9.6 0,8.6'] },
    4: { w: 6.4, s: ['4.6,10 4.6,0 0,7 6.4,7'] },
    5: { w: 6, s: ['5.8,0 1,0 0.4,4.6', '~0.4,4.6 2.6,4 4.8,4.5 6,6.6 5.3,9 3,10 1,9.6 0,8.6'] },
    6: { w: 6, s: ['~5.4,0.8 3.6,0 1.6,0.8 0.3,3.4 0,6.4 0.8,9 3,10 5.2,9.2 6,7.2 5.2,5.2 3.2,4.5 1.2,5.2 0.1,6.8'] },
    7: { w: 6, s: ['0,0 6,0 2.2,10'] },
    8: { w: 6, s: ['~3,4.8 1,3.8 0.5,2.2 1.4,0.5 3,0 4.6,0.5 5.5,2.2 5,3.8 3,4.8 0.6,6 0,7.8 1,9.5 3,10 5,9.5 6,7.8 5.4,6 3,4.8'] },
    9: { w: 6, s: ['~5.9,3.2 4.8,4.8 2.8,5.4 0.8,4.6 0,2.6 0.9,0.7 2.9,0 4.9,0.7 5.9,3.2 5.7,6.6 4.6,9.2 2.6,10 0.6,9.3'] },

    '.': { w: 0, s: ['0,9.3 0,10'] },
    ',': { w: 0.8, s: ['0.8,9.2 0.8,10 0,11.4'] },
    ':': { w: 0, s: ['0,4.6 0,5.3', '0,9.3 0,10'] },
    ';': { w: 0.8, s: ['0.8,4.6 0.8,5.3', '0.8,9.2 0.8,10 0,11.4'] },
    '-': { w: 3.6, s: ['0,6.2 3.6,6.2'] },
    '_': { w: 6, s: ['0,11.2 6,11.2'] },
    '!': { w: 0, s: ['0,0 0,7', '0,9.3 0,10'] },
    '?': { w: 5.2, s: ['~0,2 1,0.4 2.8,0 4.6,0.6 5.2,2.2 4.4,3.8 2.6,5 2.6,7', '2.6,9.3 2.6,10'] },
    "'": { w: 0, s: ['0,0 0,2.8'] },
    '"': { w: 1.8, s: ['0,0 0,2.8', '1.8,0 1.8,2.8'] },
    '/': { w: 4.6, s: ['0,10 4.6,0'] },
    '+': { w: 5, s: ['0,5.6 5,5.6', '2.5,3.1 2.5,8.1'] },
    '=': { w: 5, s: ['0,4.4 5,4.4', '0,6.8 5,6.8'] },
    '(': { w: 2.2, s: ['~2.2,0 0.7,2.5 0,5 0.7,7.5 2.2,10'] },
    ')': { w: 2.2, s: ['~0,0 1.5,2.5 2.2,5 1.5,7.5 0,10'] },
    '&': { w: 6.6, s: ['~6.6,10 4.2,7.4 1.6,4.6 1,2.4 2,0.4 3.4,0.2 4.4,1.4 4.2,3 2.2,4.8 0.4,6.6 0,8.4 1,9.7 2.8,10 4.6,9.2 6.4,6.8'] },
    '#': { w: 6, s: ['2,0.8 1,10', '5,0.8 4,10', '0.2,3.6 6,3.6', '0,7.2 5.8,7.2'] },
    '@': { w: 8.6, s: ['~5.6,6.4 4.4,7.4 3.2,7 2.8,5.6 3.6,3.8 5,3.4 5.8,4.2 5.6,6.4 6,7.6 7.2,7.6 8.4,5.8 8.2,3.4 6.8,1.2 4.4,0.6 1.8,1.6 0.2,4.2 0.6,7.6 2.8,9.8 5.4,10 7.2,9.2'] }
  };

  // accented letters = base glyph + accent mark
  var ACCENTS = {
    acute: { lo: ['~@-0.6,3.4 @+1.2,1.8'], up: ['~@-0.6,-1.2 @+1.2,-2.8'] },
    grave: { lo: ['~@+0.6,3.4 @-1.2,1.8'], up: ['~@+0.6,-1.2 @-1.2,-2.8'] },
    circ: { lo: ['@-1.4,3.4 @+0,1.9 @+1.4,3.4'], up: ['@-1.6,-1.2 @+0,-2.8 @+1.6,-1.2'] },
    uml: { lo: ['@-1.2,2.4 @-1.2,3', '@+1.2,2.4 @+1.2,3'], up: ['@-1.4,-2.2 @-1.4,-1.4', '@+1.4,-2.2 @+1.4,-1.4'] },
    ced: { lo: ['~@+0,10 @+0,10.9 @+0.9,11.6 @+0.2,12.6 @-0.8,12.6'], up: ['~@+0,10 @+0,10.9 @+0.9,11.6 @+0.2,12.6 @-0.8,12.6'] }
  };
  var COMPOSED = {
    'é': ['e', 'acute'], 'è': ['e', 'grave'], 'ê': ['e', 'circ'], 'ë': ['e', 'uml'],
    'à': ['a', 'grave'], 'â': ['a', 'circ'], 'ä': ['a', 'uml'], 'á': ['a', 'acute'],
    'î': ['i', 'circ'], 'ï': ['i', 'uml'], 'í': ['i', 'acute'],
    'ô': ['o', 'circ'], 'ö': ['o', 'uml'], 'ó': ['o', 'acute'],
    'ù': ['u', 'grave'], 'û': ['u', 'circ'], 'ü': ['u', 'uml'], 'ú': ['u', 'acute'],
    'ç': ['c', 'ced'], 'ñ': ['n', 'circ'],
    'É': ['E', 'acute'], 'È': ['E', 'grave'], 'Ê': ['E', 'circ'], 'Ë': ['E', 'uml'],
    'À': ['A', 'grave'], 'Â': ['A', 'circ'], 'Ä': ['A', 'uml'], 'Ç': ['C', 'ced'],
    'Î': ['I', 'circ'], 'Ï': ['I', 'uml'], 'Ô': ['O', 'circ'], 'Ö': ['O', 'uml'],
    'Ù': ['U', 'grave'], 'Û': ['U', 'circ'], 'Ü': ['U', 'uml']
  };

  function glyph(ch) {
    if (GLYPHS[ch]) return GLYPHS[ch];
    var comp = COMPOSED[ch];
    if (comp && GLYPHS[comp[0]]) {
      var base = GLYPHS[comp[0]], upper = comp[0] === comp[0].toUpperCase();
      var cx = base.w / 2;
      var marks = ACCENTS[comp[1]][upper ? 'up' : 'lo'].map(function (s) {
        return s.replace(/@([+-][\d.]+)/g, function (m, d) { return String(+(cx + parseFloat(d)).toFixed(2)); });
      });
      return { w: base.w, s: base.s.concat(marks) };
    }
    return GLYPHS['?'];
  }

  function parseStroke(str) {
    var smooth = str.charAt(0) === '~';
    var pts = str.replace('~', '').trim().split(/\s+/).map(function (p) { return p.split(',').map(Number); });
    if (smooth && pts.length > 2) {
      var closed = pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
      pts = G.smooth(closed ? pts.slice(0, -1) : pts, closed, 8);
    }
    return pts;
  }

  /* ---------- styles ---------- */

  var SLANT = Math.tan(12 * Math.PI / 180);
  var SERIF = 0.9;
  var cache = {};

  // A glyph in a style: strokes in glyph units, plus its advance width.
  function styled(ch, style) {
    var key = style + '|' + ch;
    if (cache[key]) return cache[key];
    var g = glyph(ch);
    var strokes = g.s.map(parseStroke);
    var w = g.w;
    if (style === 'serif' && strokes.length) {
      var lower = ch !== ch.toUpperCase();
      var serifs = [], seen = {};
      strokes.forEach(function (st) {
        [[st[0], st[1]], [st[st.length - 1], st[st.length - 2]]].forEach(function (e) {
          var p = e[0], q = e[1];
          if (!q || Math.abs(p[1] - q[1]) <= Math.abs(p[0] - q[0])) return;   // only ends of upright strokes
          var at = Math.abs(p[1]) < 0.3 || Math.abs(p[1] - 10) < 0.3 || Math.abs(p[1] - 13) < 0.3 || (lower && Math.abs(p[1] - 4.5) < 0.3);
          if (!at) return;
          var k = p[0].toFixed(1) + ',' + p[1].toFixed(1);
          if (seen[k]) return;
          seen[k] = 1;
          serifs.push([[p[0] - SERIF, p[1]], [p[0] + SERIF, p[1]]]);
        });
      });
      if (serifs.length) {
        strokes = strokes.concat(serifs);
        var minX = Infinity, maxX = -Infinity;
        strokes.forEach(function (st) { st.forEach(function (p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); }); });
        var off = minX < 0 ? -minX : 0;
        if (off) strokes = strokes.map(function (st) { return st.map(function (p) { return [p[0] + off, p[1]]; }); });
        // the right-hand serifs may reach into the gap; only the left ones push the letter over
        w = w + off;
      }
    }
    if (style === 'italic') {
      strokes = strokes.map(function (st) { return st.map(function (p) { return [p[0] + (10 - p[1]) * SLANT, p[1]]; }); });
    }
    cache[key] = { w: w, strokes: strokes, prof: profile(strokes) };
    return cache[key];
  }

  /* ---------- kerning ---------- */

  // Leftmost and rightmost ink in 1-unit bands from the top of the capitals
  // (y = -4, accents) down to the descenders (y = 14).
  var B0 = -4, NB = 18;
  function profile(strokes) {
    var L = new Array(NB).fill(Infinity), R = new Array(NB).fill(-Infinity);
    strokes.forEach(function (st) {
      for (var i = 0; i < st.length; i++) {
        var a = st[i], b = st[i + 1] || a, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.4));
        for (var k = 0; k <= n; k++) {
          var x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
          var bi = Math.floor(y - B0);
          if (bi < 0 || bi >= NB) continue;
          if (x < L[bi]) L[bi] = x;
          if (x > R[bi]) R[bi] = x;
        }
      }
    });
    return { L: L, R: R };
  }

  // How much closer the right glyph may sit (glyph units): the narrowest
  // white space between the two, over neighbouring bands, minus a margin.
  function kern(a, b) {
    if (!a || !b || !a.strokes.length || !b.strokes.length) return 0;
    var free = Infinity, common = false;
    for (var i = 0; i < NB; i++) {
      if (a.prof.R[i] === -Infinity) continue;
      for (var j = Math.max(0, i - 1); j <= Math.min(NB - 1, i + 1); j++) {
        if (b.prof.L[j] === Infinity) continue;
        common = true;
        free = Math.min(free, (a.w - a.prof.R[i]) + b.prof.L[j]);
      }
    }
    if (!common) return 1;
    return Math.max(0, Math.min(2.2, free - 0.6));
  }

  /**
   * Lay out text. Returns { letters: [{ ch, strokes: [[ [x,y], ... ], ...] }], width, height }
   * in mm with the text centred horizontally on x = 0 and the baseline at y = 0.
   * Options: size, weight, spacing, arc, style ('block' | 'serif' | 'italic'), kerning (default on).
   */
  function layout(text, o) {
    o = o || {};
    var k = (o.size || 10) / 10;
    var style = STYLES[o.style] ? o.style : 'block';
    var gap = 0.24 * (o.size || 10) + (o.weight || 1) + (+o.spacing || 0);
    var x = 0, letters = [], prev = null;
    String(text || '').split('').forEach(function (ch) {
      var g = styled(ch, style);
      if (prev && o.kerning !== false && ch !== ' ' && prev.ch !== ' ') x -= kern(prev.g, g) * k;
      var strokes = g.strokes.map(function (st) {
        return st.map(function (p) { return [x + p[0] * k, (p[1] - 10) * k]; });
      });
      letters.push({ ch: ch, strokes: strokes });
      x += g.w * k + gap;
      prev = { ch: ch, g: g };
    });
    var total = Math.max(0, x - gap);
    var R = +o.arc || 0;
    letters.forEach(function (L) {
      L.strokes = L.strokes.map(function (st) {
        return st.map(function (p) {
          var px = p[0] - total / 2, py = p[1];
          if (!R) return [px, py];
          // wrap around a circle whose centre is R below the baseline
          var th = px / R, r = R - py;
          return [r * Math.sin(th), R - r * Math.cos(th)];
        });
      });
    });
    return { letters: letters, width: total, height: 13 * k };
  }

  var STYLES = { block: 'Block', serif: 'Serif', italic: 'Italic' };

  function supported(ch) { return !!(GLYPHS[ch] || COMPOSED[ch]); }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.font = { layout: layout, supported: supported, GLYPHS: GLYPHS, STYLES: STYLES, _kern: function (a, b, style) { return kern(styled(a, style || 'block'), styled(b, style || 'block')); } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
