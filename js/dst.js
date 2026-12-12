/*
 * Open Stitch — Tajima DST reader / writer.
 *
 * Internal design format (shared by the whole app): an array of commands
 *   { t: 'stitch' | 'jump' | 'trim' | 'color' | 'end', x, y }
 * where x / y are ABSOLUTE positions in millimetres, x to the right and
 * y DOWN (screen orientation). 'trim', 'color' and 'end' carry no position.
 *
 * DST stores relative moves in 0.1 mm units, y UP, at most ±121 per record,
 * encoded as balanced ternary across three bytes.
 */
(function (root) {
  'use strict';

  var MAX_MOVE = 121;          // largest single move in 0.1 mm
  var HEADER_SIZE = 512;

  // bit positions for each ternary digit, per byte: [plusBit, minusBit]
  // byte 0: x ±1 (b0,b1), x ±9 (b2,b3), y ±9 (b5,b4), y ±1 (b7,b6)
  // byte 1: x ±3 (b0,b1), x ±27 (b2,b3), y ±27 (b5,b4), y ±3 (b7,b6)
  // byte 2: x ±81 (b2,b3), y ±81 (b5,b4)
  var X_BITS = [[0, 0, 1], [1, 0, 1], [0, 2, 3], [1, 2, 3], [2, 2, 3]]; // [byte, plus, minus] for 1,3,9,27,81
  var Y_BITS = [[0, 7, 6], [1, 7, 6], [0, 5, 4], [1, 5, 4], [2, 5, 4]];

  function toTernary(v) {
    // balanced ternary digits (-1, 0, 1) for 1,3,9,27,81
    var d = [];
    for (var i = 0; i < 5; i++) {
      var r = ((v % 3) + 3) % 3;
      if (r === 2) r = -1;
      d.push(r);
      v = (v - r) / 3;
    }
    return d;
  }

  function encodeRecord(dx, dy, flags) {
    // dx, dy in 0.1 mm, DST orientation (y up). flags: 0x00 stitch, 0x80 jump, 0xC0 colour change
    if (Math.abs(dx) > MAX_MOVE || Math.abs(dy) > MAX_MOVE) throw new Error('DST move too large');
    var b = [0, 0, 0x03 | flags];
    var tx = toTernary(dx), ty = toTernary(dy);
    for (var i = 0; i < 5; i++) {
      if (tx[i] === 1) b[X_BITS[i][0]] |= 1 << X_BITS[i][1];
      if (tx[i] === -1) b[X_BITS[i][0]] |= 1 << X_BITS[i][2];
      if (ty[i] === 1) b[Y_BITS[i][0]] |= 1 << Y_BITS[i][1];
      if (ty[i] === -1) b[Y_BITS[i][0]] |= 1 << Y_BITS[i][2];
    }
    return b;
  }

  function decodeMove(b0, b1, b2) {
    var bit = function (v, n) { return (v >> n) & 1; };
    var x = 0, y = 0, w = [1, 3, 9, 27, 81], bytes = [b0, b1, b2];
    for (var i = 0; i < 5; i++) {
      x += w[i] * (bit(bytes[X_BITS[i][0]], X_BITS[i][1]) - bit(bytes[X_BITS[i][0]], X_BITS[i][2]));
      y += w[i] * (bit(bytes[Y_BITS[i][0]], Y_BITS[i][1]) - bit(bytes[Y_BITS[i][0]], Y_BITS[i][2]));
    }
    return [x, y];
  }

  function pad(s, n, right) {
    s = String(s);
    while (s.length < n) s = right ? s + ' ' : ' ' + s;
    return s.slice(0, n);
  }
  function signed(v) { return (v < 0 ? '-' : '+') + pad(Math.abs(v), 5); }

  /**
   * Encode commands to a DST file.
   * Options: label (string, max 16 chars), center (bool, default true: design
   * placed on the origin), origin ('center' or 'top-center'), trimJumps.
   * Returns a Uint8Array.
   */
  function encode(cmds, opts) {
    opts = opts || {};
    var recs = [];
    var colorChanges = 0;

    // offset so the design centre sits on the machine origin
    var ox = 0, oy = 0;
    // machine origin: the design centre (default) or the top-centre point
    if (opts.center !== false) {
      var b = bounds(cmds);
      if (b) { ox = (b.minX + b.maxX) / 2; oy = opts.origin === 'top-center' ? b.minY : (b.minY + b.maxY) / 2; }
    }

    var cx = 0, cy = 0; // current position, 0.1 mm, DST orientation
    var minX = 0, maxX = 0, minY = 0, maxY = 0;

    function track() {
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
    }

    function moveTo(tx, ty, flags) {
      var dx = tx - cx, dy = ty - cy;
      var steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / MAX_MOVE));
      var sx = cx, sy = cy;
      for (var i = 1; i <= steps; i++) {
        var nx = sx + Math.round(dx * i / steps), ny = sy + Math.round(dy * i / steps);
        recs.push(encodeRecord(nx - cx, ny - cy, flags));
        cx = nx; cy = ny; track();
      }
    }

    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c.t === 'stitch' || c.t === 'jump') {
        var tx = Math.round((c.x - ox) * 10);
        var ty = Math.round(-(c.y - oy) * 10);
        if (c.t === 'stitch' && tx === cx && ty === cy) continue; // zero-length stitch: skip
        moveTo(tx, ty, c.t === 'jump' ? 0x80 : 0x00);
      } else if (c.t === 'trim') {
        // Tajima convention: a run of jumps is read as a trim (most machines
        // trim after 2-3 jumps; set opts.trimJumps to match yours). Net movement zero.
        var tj = Math.max(1, Math.min(8, opts.trimJumps == null ? 3 : opts.trimJumps | 0));
        for (var q = 0; q < tj; q++) {
          // +2, -2, +2, -2 ... and a zero move last when the count is odd
          var step = (tj % 2 === 1 && q === tj - 1) ? 0 : (q % 2 === 0 ? 2 : -2);
          recs.push(encodeRecord(step, step, 0x80));
        }
      } else if (c.t === 'color') {
        recs.push(encodeRecord(0, 0, 0xC0));
        colorChanges++;
      } else if (c.t === 'end') {
        break;
      }
    }
    recs.push([0x00, 0x00, 0xF3]);

    var label = String(opts.label || 'OpenStitch').replace(/[^\x20-\x7E]/g, '_');
    var head =
      'LA:' + pad(label, 16, true) + '\r' +
      'ST:' + pad(recs.length, 7) + '\r' +
      'CO:' + pad(colorChanges, 3) + '\r' +
      '+X:' + pad(maxX, 5) + '\r' +
      '-X:' + pad(-minX, 5) + '\r' +
      '+Y:' + pad(maxY, 5) + '\r' +
      '-Y:' + pad(-minY, 5) + '\r' +
      'AX:' + signed(cx) + '\r' +
      'AY:' + signed(cy) + '\r' +
      'MX:+    0\r' +
      'MY:+    0\r' +
      'PD:******\r' + '\x1a';

    var out = new Uint8Array(HEADER_SIZE + recs.length * 3);
    out.fill(0x20, 0, HEADER_SIZE);
    for (var h = 0; h < head.length; h++) out[h] = head.charCodeAt(h);
    for (var r = 0; r < recs.length; r++) {
      out[HEADER_SIZE + r * 3] = recs[r][0];
      out[HEADER_SIZE + r * 3 + 1] = recs[r][1];
      out[HEADER_SIZE + r * 3 + 2] = recs[r][2];
    }
    return out;
  }

  /**
   * Decode a DST file (ArrayBuffer or Uint8Array) into
   * { label, header, cmds } with cmds in the internal format (mm, y down).
   * Runs of 2+ consecutive jumps are reported as a 'trim' followed by the jumps.
   */
  function decode(buf) {
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (d.length < HEADER_SIZE) throw new Error('File too small to be a DST file');
    var headText = '';
    for (var h = 0; h < HEADER_SIZE && d[h] !== 0x1a; h++) headText += String.fromCharCode(d[h]);
    var header = {};
    headText.split('\r').forEach(function (line) {
      var m = /^([A-Z+\-]{2}):(.*)$/.exec(line);
      if (m) header[m[1]] = m[2].trim();
    });

    var cmds = [];
    var x = 0, y = 0, i = HEADER_SIZE, jumpRun = [];
    function flushJumps() {
      if (jumpRun.length >= 2) cmds.push({ t: 'trim' });
      for (var k = 0; k < jumpRun.length; k++) cmds.push(jumpRun[k]);
      jumpRun = [];
    }
    while (i + 3 <= d.length) {
      var b0 = d[i], b1 = d[i + 1], b2 = d[i + 2];
      i += 3;
      if ((b2 & 0xF3) === 0xF3) break; // end
      var m = decodeMove(b0, b1, b2);
      x += m[0]; y += m[1];
      if ((b2 & 0xC3) === 0xC3) {
        flushJumps();
        cmds.push({ t: 'color' });
        if (m[0] || m[1]) cmds.push({ t: 'jump', x: x / 10, y: -y / 10 });
      } else if (b2 & 0x80) {
        jumpRun.push({ t: 'jump', x: x / 10, y: -y / 10 });
      } else {
        flushJumps();
        cmds.push({ t: 'stitch', x: x / 10, y: -y / 10 });
      }
    }
    flushJumps();
    cmds.push({ t: 'end' });
    return { label: (header.LA || '').trim(), header: header, cmds: cmds };
  }

  function bounds(cmds) {
    var b = null;
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c.t !== 'stitch') continue;
      if (!b) b = { minX: c.x, maxX: c.x, minY: c.y, maxY: c.y };
      else {
        if (c.x < b.minX) b.minX = c.x; if (c.x > b.maxX) b.maxX = c.x;
        if (c.y < b.minY) b.minY = c.y; if (c.y > b.maxY) b.maxY = c.y;
      }
    }
    return b;
  }

  /** Summary numbers for a command list. */
  function stats(cmds) {
    // colours = number of colour blocks that actually contain stitches
    var s = { stitches: 0, jumps: 0, trims: 0, colors: 0, width: 0, height: 0 };
    var inBlock = false;
    for (var i = 0; i < cmds.length; i++) {
      var t = cmds[i].t;
      if (t === 'stitch') { s.stitches++; if (!inBlock) { s.colors++; inBlock = true; } }
      else if (t === 'jump') s.jumps++;
      else if (t === 'trim') s.trims++;
      else if (t === 'color') inBlock = false;
    }
    var b = bounds(cmds);
    if (b) { s.width = b.maxX - b.minX; s.height = b.maxY - b.minY; s.bounds = b; }
    return s;
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.dst = { encode: encode, decode: decode, stats: stats, bounds: bounds, _encodeRecord: encodeRecord, _decodeMove: decodeMove };
})(typeof globalThis !== 'undefined' ? globalThis : this);
