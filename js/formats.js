/*
 * Open Stitch — other machine formats: PES (Brother / Baby Lock), EXP
 * (Bernina / Melco) and JEF (Janome), plus readers for the viewer and tests.
 *
 * All writers take the internal command list (mm, y down) and the hex colour
 * of each colour block, centre the design on the origin and work in 0.1 mm.
 *
 * Written from the published descriptions of these formats; each one is
 * read back by its reader in the tests, but test-sew before production.
 */
(function (root) {
  'use strict';
  var DST = root.OpenStitch.dst;

  /* ---------- thread palettes (approximate RGB) ---------- */

  var PEC_COLORS = [
    ['Unknown', 0x1a0a94], ['Prussian Blue', 0x0e1f7c], ['Blue', 0x0a55a3], ['Teal Green', 0x008777], ['Cornflower Blue', 0x4b6baf],
    ['Red', 0xed171f], ['Reddish Brown', 0xd15c00], ['Magenta', 0x913697], ['Light Lilac', 0xe49acb], ['Lilac', 0x915fac],
    ['Mint Green', 0x9ed67d], ['Deep Gold', 0xe8a900], ['Orange', 0xfeba35], ['Yellow', 0xffff00], ['Lime Green', 0x70bc1f],
    ['Brass', 0xba9800], ['Silver', 0xa8a8a8], ['Russet Brown', 0x7d6f00], ['Cream Brown', 0xffffb3], ['Pewter', 0x4f5556],
    ['Black', 0x000000], ['Ultramarine', 0x0b3d91], ['Royal Purple', 0x770176], ['Dark Gray', 0x293133], ['Dark Brown', 0x2a1301],
    ['Deep Rose', 0xf64a8a], ['Light Brown', 0xb27624], ['Salmon Pink', 0xfcbbc5], ['Vermilion', 0xfe370f], ['White', 0xf0f0f0],
    ['Violet', 0x6a1c8a], ['Seacrest', 0xa8ddc4], ['Sky Blue', 0x2584bb], ['Pumpkin', 0xfeb343], ['Cream Yellow', 0xfff36b],
    ['Khaki', 0xd0a660], ['Clay Brown', 0xd15400], ['Leaf Green', 0x66ba49], ['Peacock Blue', 0x134a46], ['Gray', 0x878787],
    ['Warm Gray', 0xd8ccc6], ['Dark Olive', 0x435607], ['Linen', 0xfdd9de], ['Pink', 0xf993bc], ['Deep Green', 0x003822],
    ['Lavender', 0xb2afd4], ['Wisteria Violet', 0x686ab0], ['Beige', 0xefe3b9], ['Carmine', 0xf73866], ['Amber Red', 0xb54b64],
    ['Olive Green', 0x132b1a], ['Dark Fuchsia', 0xc70156], ['Tangerine', 0xfe9e32], ['Light Blue', 0xa8deeb], ['Emerald Green', 0x00673e],
    ['Purple', 0x4e2990], ['Moss Green', 0x2f7e20], ['Flesh Pink', 0xffcccc], ['Harvest Gold', 0xffd911], ['Electric Blue', 0x095ba6],
    ['Lemon Yellow', 0xf0f970], ['Fresh Green', 0xe3f35b], ['Applique Material', 0xff9900], ['Applique Position', 0xfff08d], ['Applique', 0xffc8c8]
  ];

  var JEF_COLORS = [
    null, ['Black', 0x000000], ['White', 0xffffff], ['Yellow', 0xffff17], ['Orange', 0xff6600], ['Olive Green', 0x2f5933],
    ['Green', 0x237336], ['Sky', 0x65c2c8], ['Purple', 0xab5a96], ['Pink', 0xf669a0], ['Red', 0xff0000],
    ['Brown', 0xb1704e], ['Blue', 0x0b2f84], ['Gold', 0xe4c35d], ['Dark Brown', 0x481a05], ['Pale Violet', 0xac9cc7],
    ['Pale Yellow', 0xfcf294], ['Pale Pink', 0xf999b7], ['Peach', 0xfab381], ['Beige', 0xc9a480], ['Wine Red', 0x970533],
    ['Pale Sky', 0xa0b8cc], ['Yellow Green', 0x7fc21c], ['Silver Gray', 0xe5e5e5], ['Gray', 0x889b9b], ['Pale Aqua', 0x98d6bd],
    ['Baby Blue', 0xb2e1e3], ['Powder Blue', 0x368ba0], ['Bright Blue', 0x4f83ab], ['Slate Blue', 0x386a91], ['Navy Blue', 0x071650]
  ];

  function rgb(hex) {
    var n = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(n) { return '#' + ('00000' + n.toString(16)).slice(-6); }

  // Nearest palette entry by a perceptually weighted RGB distance.
  function nearest(palette, hex, from) {
    var c = rgb(hex), best = from || 0, bd = Infinity;
    for (var i = from || 0; i < palette.length; i++) {
      if (!palette[i]) continue;
      var p = rgb(palette[i][1]);
      var rm = (c[0] + p[0]) / 2, dr = c[0] - p[0], dg = c[1] - p[1], db = c[2] - p[2];
      var d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* ---------- shared preparation ---------- */

  // Integer moves in 0.1 mm, y down, centred; long moves left whole.
  function prepare(cmds, origin) {
    var b = DST.bounds(cmds) || { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    var ox = (b.minX + b.maxX) / 2, oy = origin === 'top-center' ? b.minY : (b.minY + b.maxY) / 2;
    var out = [];
    cmds.forEach(function (c) {
      if (c.t === 'stitch' || c.t === 'jump') out.push({ t: c.t, x: Math.round((c.x - ox) * 10), y: Math.round((c.y - oy) * 10) });
      else out.push({ t: c.t });
    });
    return {
      moves: out,
      ext: { minX: Math.round((b.minX - ox) * 10), maxX: Math.round((b.maxX - ox) * 10), minY: Math.round((b.minY - oy) * 10), maxY: Math.round((b.maxY - oy) * 10) }
    };
  }

  // Split a move into pieces no longer than max on either axis.
  function pieces(dx, dy, max) {
    var n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / max)), out = [], px = 0, py = 0;
    for (var i = 1; i <= n; i++) {
      var nx = Math.round(dx * i / n), ny = Math.round(dy * i / n);
      out.push([nx - px, ny - py]); px = nx; py = ny;
    }
    return out;
  }

  function Bytes() { this.a = []; }
  Bytes.prototype.u8 = function (v) { this.a.push(v & 255); return this; };
  Bytes.prototype.s8 = function (v) { this.a.push(v & 255); return this; };
  Bytes.prototype.u16 = function (v) { this.a.push(v & 255, (v >> 8) & 255); return this; };
  Bytes.prototype.u16be = function (v) { this.a.push((v >> 8) & 255, v & 255); return this; };
  Bytes.prototype.u24 = function (v) { this.a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255); return this; };
  Bytes.prototype.i32 = function (v) { this.a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255); return this; };
  Bytes.prototype.f32 = function (v) { var b = new Uint8Array(new Float32Array([v]).buffer); for (var i = 0; i < 4; i++) this.a.push(b[i]); return this; };
  Bytes.prototype.str = function (s) { for (var i = 0; i < s.length; i++) this.a.push(s.charCodeAt(i) & 255); return this; };
  Bytes.prototype.set16 = function (pos, v) { this.a[pos] = v & 255; this.a[pos + 1] = (v >> 8) & 255; };
  Bytes.prototype.set24 = function (pos, v) { this.a[pos] = v & 255; this.a[pos + 1] = (v >> 8) & 255; this.a[pos + 2] = (v >> 16) & 255; };
  Bytes.prototype.set32 = function (pos, v) { for (var i = 0; i < 4; i++) this.a[pos + i] = (v >>> (8 * i)) & 255; };
  Bytes.prototype.out = function () { return new Uint8Array(this.a); };

  /* ---------- EXP (Melco / Bernina) ---------- */

  function writeEXP(cmds, opts) {
    var P = prepare(cmds, (opts || {}).origin), w = new Bytes(), x = 0, y = 0;
    P.moves.forEach(function (m) {
      if (m.t === 'stitch' || m.t === 'jump') {
        pieces(m.x - x, m.y - y, 127).forEach(function (d) {
          if (m.t === 'jump') w.u8(0x80).u8(0x04);
          w.s8(d[0]).s8(-d[1]);
        });
        x = m.x; y = m.y;
      } else if (m.t === 'trim') w.u8(0x80).u8(0x80).u8(0x07).u8(0x00);
      else if (m.t === 'color') w.u8(0x80).u8(0x01).u8(0x00).u8(0x00);
    });
    return w.out();
  }

  function readEXP(d) {
    var cmds = [], x = 0, y = 0, i = 0;
    var s8 = function (v) { return v > 127 ? v - 256 : v; };
    while (i + 1 < d.length) {
      var a = d[i], b = d[i + 1];
      if (a === 0x80) {
        if (b === 0x01) { cmds.push({ t: 'color' }); i += 4; continue; }
        if (b === 0x80) { cmds.push({ t: 'trim' }); i += 4; continue; }
        if (b === 0x02 || b === 0x04) {
          x += s8(d[i + 2]); y -= s8(d[i + 3]);
          cmds.push({ t: 'jump', x: x / 10, y: y / 10 }); i += 4; continue;
        }
        i += 2; continue;
      }
      x += s8(a); y -= s8(b);
      cmds.push({ t: 'stitch', x: x / 10, y: y / 10 });
      i += 2;
    }
    cmds.push({ t: 'end' });
    return { cmds: cmds };
  }

  /* ---------- PES (Brother) — version 1 with PEC section ---------- */

  function longForm(v, flag) { return 0x8000 | flag | (v & 0x0FFF); }

  function pecStitches(P) {
    var w = new Bytes(), x = 0, y = 0, colorTwo = true, jumping = true, trimmed = true, first = true;
    P.moves.forEach(function (m) {
      if (m.t === 'stitch') {
        var dx = m.x - x, dy = m.y - y;
        if (jumping) { w.u8(0).u8(0); jumping = false; }
        pieces(dx, dy, 2047).forEach(function (p) {
          if (p[0] > -64 && p[0] < 63 && p[1] > -64 && p[1] < 63) w.u8(p[0] & 0x7F).u8(p[1] & 0x7F);
          else w.u16be(longForm(p[0], 0)).u16be(longForm(p[1], 0));
        });
        x = m.x; y = m.y; first = false;
      } else if (m.t === 'jump') {
        var flag = trimmed && !first ? 0x2000 : 0x1000;
        pieces(m.x - x, m.y - y, 2047).forEach(function (p) {
          w.u16be(longForm(p[0], flag)).u16be(longForm(p[1], flag));
        });
        x = m.x; y = m.y; jumping = true;
      } else if (m.t === 'trim') {
        trimmed = true;
      } else if (m.t === 'color') {
        if (jumping) { w.u8(0).u8(0); jumping = false; }
        w.u8(0xFE).u8(0xB0).u8(colorTwo ? 2 : 1);
        colorTwo = !colorTwo;
      }
      if (m.t === 'stitch') trimmed = false;
    });
    w.u8(0xFF);
    return w.a;
  }

  // 48 x 38 one-bit thumbnail of the moves for which keep(blockIndex) is true.
  function pecIcon(P, keep) {
    var W = 48, H = 38, bits = new Uint8Array(W * H);
    var e = P.ext, sw = Math.max(1, e.maxX - e.minX), sh = Math.max(1, e.maxY - e.minY);
    var k = Math.min(38 / sw, 28 / sh);
    var ox = 5 + (38 - sw * k) / 2, oy = 5 + (28 - sh * k) / 2;
    var block = 0, px = null, py = null;
    P.moves.forEach(function (m) {
      if (m.t === 'color') { block++; px = null; return; }
      if (m.t !== 'stitch' && m.t !== 'jump') return;
      var X = ox + (m.x - e.minX) * k, Y = oy + (m.y - e.minY) * k;
      if (m.t === 'stitch' && px !== null && keep(block)) {
        var n = Math.ceil(Math.max(Math.abs(X - px), Math.abs(Y - py))) + 1;
        for (var i = 0; i <= n; i++) {
          var xx = Math.round(px + (X - px) * i / n), yy = Math.round(py + (Y - py) * i / n);
          if (xx >= 0 && yy >= 0 && xx < W && yy < H) bits[yy * W + xx] = 1;
        }
      }
      px = X; py = Y;
    });
    // frame
    for (var x = 2; x < W - 2; x++) { bits[1 * W + x] = 1; bits[(H - 2) * W + x] = 1; }
    for (var y = 2; y < H - 2; y++) { bits[y * W + 1] = 1; bits[y * W + W - 2] = 1; }
    var out = [];
    for (var r = 0; r < H; r++) for (var c = 0; c < 6; c++) {
      var v = 0;
      for (var b = 0; b < 8; b++) if (bits[r * W + c * 8 + b]) v |= 1 << b;
      out.push(v);
    }
    return out;
  }

  function writePES(cmds, colors, opts) {
    opts = opts || {};
    var P = prepare(cmds, opts.origin);
    var idx = colors.map(function (h) { return nearest(PEC_COLORS, h, 1); });
    var e = P.ext, width = e.maxX - e.minX, height = e.maxY - e.minY;
    var w = new Bytes();

    // --- PES header and design blocks ---
    w.str('#PES0001');
    var pecPos = w.a.length; w.i32(0);
    w.u16(1).u16(1).u16(1);          // scale to fit, hoop, one block object
    w.u16(0xFFFF).u16(0);
    pesString(w, 'CEmbOne');
    // CEmbOne: extents (zeros), transform and size
    for (var z = 0; z < 8; z++) w.u16(0);
    var transX = 350 + 1300 / 2 - width / 2, transY = 100 + height + 1800 / 2 - height / 2;
    w.f32(1).f32(0).f32(0).f32(1).f32(transX).f32(transY);
    w.u16(1).u16(0).u16(0).u16(width).u16(height);
    for (var z2 = 0; z2 < 8; z2++) w.u8(0);
    var segCountPos = w.a.length; w.u16(0);
    w.u16(0xFFFF).u16(0);
    pesString(w, 'CSewSeg');
    // CSewSeg: runs of stitches (flag 0) and jumps (flag 1), with colour log
    var sections = 0, colorLog = [], block = 0, prevCode = -1;
    var run = [], runFlag = 0, x = 0, y = 0;
    function flush() {
      if (!run.length) return;
      var code = idx[Math.min(block, idx.length - 1)] || 1;
      if (code !== prevCode) { colorLog.push([sections, code]); prevCode = code; }
      if (sections > 0) w.u16(0x8003);
      w.u16(runFlag).u16(code).u16(run.length);
      run.forEach(function (p) { w.u16((p[0] - e.minX) & 0xFFFF).u16((p[1] - e.maxY) & 0xFFFF); });
      sections++;
      run = [];
    }
    P.moves.forEach(function (m) {
      if (m.t === 'stitch' || m.t === 'jump') {
        var f = m.t === 'jump' ? 1 : 0;
        if (f !== runFlag) { var last = [x, y]; flush(); runFlag = f; run.push(last); }
        run.push([m.x, m.y]);
        x = m.x; y = m.y;
      } else if (m.t === 'color') {
        flush(); block++; run = [[x, y]]; runFlag = 0;
      }
    });
    flush();
    w.u16(colorLog.length);
    colorLog.forEach(function (c) { w.u16(c[0]).u16(c[1]); });
    w.u16(0).u16(0);
    w.set16(segCountPos, sections);

    // --- PEC section ---
    var pec = w.a.length;
    w.set32(pecPos, pec);
    var label = String(opts.label || 'OpenStitch').replace(/[^\x20-\x7E]/g, '_').slice(0, 16);
    w.str('LA:' + (label + '                ').slice(0, 16) + '\r');
    w.str('            ').u8(0xFF).u8(0x00).u8(6).u8(38);
    w.str('            ');
    w.u8(Math.max(0, idx.length - 1));
    idx.forEach(function (c) { w.u8(c); });
    while (w.a.length < pec + 512) w.u8(0x20);
    var blockStart = w.a.length;
    w.u16(0); var gOffPos = w.a.length; w.u24(0);
    w.u8(0x31).u8(0xFF).u8(0xF0);
    w.u16(width).u16(height).u16(0x1E0).u16(0x1B0);
    w.u16be(0x9000 | (-e.minX & 0x0FFF)).u16be(0x9000 | (-e.minY & 0x0FFF));
    pecStitches(P).forEach(function (v) { w.u8(v); });
    w.set24(gOffPos, w.a.length - blockStart);
    // thumbnails: whole design, then one per colour
    pecIcon(P, function () { return true; }).forEach(function (v) { w.u8(v); });
    idx.forEach(function (c, i) { pecIcon(P, function (b) { return b === i; }).forEach(function (v) { w.u8(v); }); });
    return w.out();
  }

  function pesString(w, s) { w.u16(s.length).str(s); }

  function readPEC(d, pec) {
    var nColors = d[pec + 48] + 1, colors = [];
    for (var c = 0; c < nColors; c++) {
      var e = PEC_COLORS[d[pec + 49 + c]] || PEC_COLORS[0];
      colors.push(toHex(e[1]));
    }
    var i = pec + 512 + 20, x = 0, y = 0, cmds = [];
    function val() {
      var b = d[i++];
      if (b & 0x80) {
        var v = ((b & 0x0F) << 8) | d[i++];
        if (v & 0x800) v -= 0x1000;
        return { v: v, flag: b & 0x30 };
      }
      return { v: b & 0x40 ? b - 0x80 : b, flag: 0 };
    }
    while (i < d.length) {
      if (d[i] === 0xFF) break;
      if (d[i] === 0xFE && d[i + 1] === 0xB0) { cmds.push({ t: 'color' }); i += 3; continue; }
      var a = val(), b = val();
      x += a.v; y += b.v;
      var flag = a.flag | b.flag;
      if (flag & 0x20) cmds.push({ t: 'trim' });
      cmds.push({ t: flag ? 'jump' : 'stitch', x: x / 10, y: y / 10 });
    }
    cmds.push({ t: 'end' });
    return { cmds: cmds, colors: colors };
  }

  function readPES(d) {
    var head = String.fromCharCode.apply(null, d.subarray(0, 4));
    if (head === '#PEC') return readPEC(d, 8);
    if (head !== '#PES') throw new Error('Not a PES file');
    var pec = d[8] | (d[9] << 8) | (d[10] << 16) | (d[11] << 24);
    return readPEC(d, pec);
  }

  /* ---------- JEF (Janome) ---------- */

  var JEF_HOOPS = [[550, 550], [250, 250], [700, 1000], [1000, 1000]]; // half sizes, 0.1 mm

  function writeJEF(cmds, colors, opts) {
    var P = prepare(cmds, (opts || {}).origin), e = P.ext;
    var idx = colors.map(function (h) { return nearest(JEF_COLORS, h, 1); });
    var n = idx.length;
    var body = new Bytes(), x = 0, y = 0, points = 1;
    P.moves.forEach(function (m) {
      if (m.t === 'stitch' || m.t === 'jump') {
        pieces(m.x - x, m.y - y, 127).forEach(function (d) {
          if (m.t === 'jump') { body.u8(0x80).u8(0x02); points++; }
          body.s8(d[0]).s8(-d[1]); points++;
        });
        x = m.x; y = m.y;
      } else if (m.t === 'trim') { body.u8(0x80).u8(0x02).u8(0).u8(0); points += 2; }
      else if (m.t === 'color') { body.u8(0x80).u8(0x01).u8(0).u8(0); points += 2; }
    });
    body.u8(0x80).u8(0x10);

    var halfW = Math.max(-e.minX, e.maxX), halfH = Math.max(-e.minY, e.maxY);
    var w = new Bytes();
    w.i32(0x74 + n * 8).i32(0x14);
    var t = new Date(), p2 = function (v) { return ('0' + v).slice(-2); };
    w.str(t.getFullYear() + p2(t.getMonth() + 1) + p2(t.getDate()) + p2(t.getHours()) + p2(t.getMinutes()) + p2(t.getSeconds()));
    w.u8(0).u8(0);
    w.i32(n).i32(points);
    var hoop = halfW <= 250 && halfH <= 250 ? 1 : halfW <= 550 && halfH <= 550 ? 0 : halfW <= 630 && halfH <= 550 ? 3 : 2;
    w.i32(hoop);
    w.i32(halfW).i32(halfH).i32(halfW).i32(halfH);
    JEF_HOOPS.forEach(function (h) {
      var dx = h[0] - halfW, dy = h[1] - halfH;
      if (dx >= 0 && dy >= 0) w.i32(dx).i32(dy).i32(dx).i32(dy);
      else w.i32(-1).i32(-1).i32(-1).i32(-1);
    });
    idx.forEach(function (c) { w.i32(c); });
    idx.forEach(function () { w.i32(0x0D); });
    w.a = w.a.concat(body.a);
    return w.out();
  }

  function readJEF(d) {
    var off = d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24);
    var nColors = d[24] | (d[25] << 8);
    var colors = [];
    for (var c = 0; c < nColors; c++) {
      var ci = d[0x74 + c * 4];
      colors.push(toHex((JEF_COLORS[ci] || JEF_COLORS[1])[1]));
    }
    var i = off, x = 0, y = 0, cmds = [], prevJump = false;
    var s8 = function (v) { return v > 127 ? v - 256 : v; };
    while (i + 1 < d.length) {
      if (d[i] === 0x80) {
        var cmd = d[i + 1];
        if (cmd === 0x10) break;
        var dx = s8(d[i + 2]), dy = s8(d[i + 3]);
        i += 4;
        if (cmd === 0x01) { cmds.push({ t: 'color' }); continue; }
        if (dx === 0 && dy === 0) { cmds.push({ t: 'trim' }); continue; }
        x += dx; y -= dy;
        cmds.push({ t: 'jump', x: x / 10, y: y / 10 });
        continue;
      }
      x += s8(d[i]); y -= s8(d[i + 1]); i += 2;
      cmds.push({ t: 'stitch', x: x / 10, y: y / 10 });
    }
    cmds.push({ t: 'end' });
    return { cmds: cmds, colors: colors };
  }

  /* ---------- registry ---------- */

  var FORMATS = {
    dst: { label: 'DST — Tajima (most commercial machines)', ext: 'DST' },
    pes: { label: 'PES — Brother / Baby Lock', ext: 'pes' },
    exp: { label: 'EXP — Bernina / Melco', ext: 'exp' },
    jef: { label: 'JEF — Janome', ext: 'jef' }
  };

  function write(fmt, cmds, colors, opts) {
    opts = opts || {};
    if (fmt === 'pes') return writePES(cmds, colors, opts);
    if (fmt === 'exp') return writeEXP(cmds, opts);
    if (fmt === 'jef') return writeJEF(cmds, colors, opts);
    return DST.encode(cmds, opts);
  }

  function read(name, buf) {
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var ext = String(name).split('.').pop().toLowerCase();
    if (ext === 'pes' || ext === 'pec') return readPES(d);
    if (ext === 'exp') return readEXP(d);
    if (ext === 'jef') return readJEF(d);
    var r = DST.decode(d);
    return { cmds: r.cmds, label: r.label };
  }

  // Brother / Janome thread names nearest to a colour, for the operator sheet.
  function threadNames(hex) {
    return { brother: PEC_COLORS[nearest(PEC_COLORS, hex, 1)][0], janome: JEF_COLORS[nearest(JEF_COLORS, hex, 1)][0] };
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.formats = { FORMATS: FORMATS, write: write, read: read, threadNames: threadNames, PEC_COLORS: PEC_COLORS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
