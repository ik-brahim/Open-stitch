/*
 * Open Stitch — canvas preview of a command list.
 */
(function (root) {
  'use strict';

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var t = amt < 0 ? 0 : 255, k = Math.abs(amt);
    r = Math.round(r + (t - r) * k); g = Math.round(g + (t - g) * k); b = Math.round(b + (t - b) * k);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  /**
   * Draw cmds into canvas.
   * opts: colorFor(blockIndex) -> '#rrggbb', limit (number of stitches to show),
   *       showJumps, maxHeight (css px), fabric colour.
   */
  function draw(canvas, cmds, opts) {
    opts = opts || {};
    var dpr = opts.dpr || root.devicePixelRatio || 1;
    var cssW = opts.width || (canvas.parentElement && canvas.parentElement.clientWidth) || 600;
    var b = null;
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c.t !== 'stitch' && !(opts.showJumps && c.t === 'jump')) continue;
      if (!b) b = { minX: c.x, maxX: c.x, minY: c.y, maxY: c.y };
      else {
        b.minX = Math.min(b.minX, c.x); b.maxX = Math.max(b.maxX, c.x);
        b.minY = Math.min(b.minY, c.y); b.maxY = Math.max(b.maxY, c.y);
      }
    }
    if (opts.view) b = opts.view;
    if (!b) b = { minX: 0, maxX: 10, minY: 0, maxY: 10 };
    var dw = Math.max(1, b.maxX - b.minX), dh = Math.max(1, b.maxY - b.minY);
    var R = opts.rulers ? 20 : 0;          // ruler band size in css px
    var pad = (opts.pad == null ? 12 : opts.pad) + R;
    var cssH, scale;
    if (opts.height) {
      // fixed canvas (app stage): fit the view inside it
      cssH = Math.max(80, Math.round(opts.height));
      scale = Math.min((cssW - 2 * pad + R) / dw, (cssH - 2 * pad + R) / dh);
    } else {
      var maxH = opts.maxHeight || 420;
      scale = Math.min((cssW - 2 * pad) / dw, (maxH - 2 * pad) / dh);
      cssH = Math.max(80, Math.round(dh * scale + 2 * pad));
    }
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = opts.fabric || '#f6f1e7';
    ctx.fillRect(0, 0, cssW, cssH);
    if (opts.realistic) {
      // woven fabric texture
      ctx.fillStyle = weave(ctx, opts.fabric || '#f6f1e7');
      ctx.fillRect(0, 0, cssW, cssH);
    }

    var ox = R + (cssW - R - dw * scale) / 2 - b.minX * scale;
    var oy = R + (cssH - R - dh * scale) / 2 - b.minY * scale;
    var X = function (x) { return ox + x * scale; };
    var Y = function (y) { return oy + y * scale; };

    var lw = Math.max(0.8, (opts.realistic ? 0.5 : 0.42) * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    var limit = opts.limit == null ? Infinity : opts.limit;
    var block = 0, x = null, y = null, penDown = false, count = 0;
    var segs = [];           // current block segments [x0,y0,x1,y1]
    var jumps = [];
    var last = null;

    function flush() {
      if (!segs.length) return;
      var col = (opts.colorFor && opts.colorFor(block)) || '#333333';
      if (opts.realistic) {
        // soft shadow, rounded thread body, darker edges and a highlight along the twist
        ctx.save();
        ctx.translate(lw * 0.22, lw * 0.32);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.lineWidth = lw * 1.25;
        strokeSegs();
        ctx.restore();
        ctx.strokeStyle = shade(col, -0.32);
        ctx.lineWidth = lw * 1.05;
        strokeSegs();
        ctx.strokeStyle = col;
        ctx.lineWidth = lw * 0.78;
        strokeSegs();
        if (lw > 1.6) {
          ctx.save();
          ctx.translate(-lw * 0.12, -lw * 0.14);
          ctx.strokeStyle = shade(col, 0.42);
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = lw * 0.24;
          strokeSegs();
          ctx.restore();
        }
        segs = [];
        return;
      }
      // thread body
      ctx.strokeStyle = shade(col, -0.25);
      ctx.lineWidth = lw * 1.15;
      strokeSegs();
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      strokeSegs();
      // sheen
      if (lw > 2) {
        ctx.strokeStyle = shade(col, 0.35);
        ctx.lineWidth = lw * 0.3;
        strokeSegs();
      }
      segs = [];
    }
    function strokeSegs() {
      ctx.beginPath();
      for (var k = 0; k < segs.length; k++) {
        ctx.moveTo(segs[k][0], segs[k][1]);
        ctx.lineTo(segs[k][2], segs[k][3]);
      }
      ctx.stroke();
    }

    for (var j = 0; j < cmds.length && count < limit; j++) {
      var cm = cmds[j];
      if (cm.t === 'color') { flush(); block++; penDown = false; continue; }
      if (cm.t === 'trim') { penDown = false; continue; }
      if (cm.t === 'end') break;
      if (cm.t === 'jump') {
        if (x !== null && opts.showJumps) jumps.push([X(x), Y(y), X(cm.x), Y(cm.y)]);
        x = cm.x; y = cm.y; penDown = true; // DST: next stitch starts from here
        continue;
      }
      if (x !== null && penDown) segs.push([X(x), Y(y), X(cm.x), Y(cm.y)]);
      x = cm.x; y = cm.y; penDown = true; count++;
      last = [X(x), Y(y)];
    }
    flush();

    if (jumps.length) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(200,0,0,0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      jumps.forEach(function (s) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); });
      ctx.stroke();
      ctx.restore();
    }

    if (opts.overlay) opts.overlay(ctx, X, Y, scale);
    if (R) rulers(ctx, cssW, cssH, R, ox, oy, scale, opts.theme || {});

    if (last && limit !== Infinity) {
      ctx.fillStyle = '#e11';
      ctx.beginPath();
      ctx.arc(last[0], last[1], 4, 0, Math.PI * 2);
      ctx.fill();
    }
    return { scale: scale, ox: ox, oy: oy };
  }

  // small repeating weave pattern in the fabric colour
  var weaveCache = {};
  function weave(ctx, base) {
    if (weaveCache[base]) return ctx.createPattern(weaveCache[base], 'repeat');
    var c = document.createElement('canvas');
    c.width = c.height = 6;
    var x = c.getContext('2d');
    x.fillStyle = base; x.fillRect(0, 0, 6, 6);
    x.fillStyle = 'rgba(0,0,0,0.05)';
    x.fillRect(0, 0, 6, 1); x.fillRect(0, 3, 6, 1);
    x.fillStyle = 'rgba(255,255,255,0.05)';
    x.fillRect(0, 0, 1, 6); x.fillRect(3, 0, 1, 6);
    x.fillStyle = 'rgba(0,0,0,0.035)';
    x.fillRect(1, 1, 1, 1); x.fillRect(4, 4, 1, 1);
    weaveCache[base] = c;
    return ctx.createPattern(c, 'repeat');
  }

  // mm rulers along the top and left edges
  function rulers(ctx, W, H, R, ox, oy, scale, th) {
    var bg = th.ruler || '#f7f8fa', ink = th.muted || '#6a6f78', line = th.line || '#e1e3e7';
    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, R); ctx.fillRect(0, 0, R, H);
    ctx.strokeStyle = line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, R + 0.5); ctx.lineTo(W, R + 0.5); ctx.moveTo(R + 0.5, 0); ctx.lineTo(R + 0.5, H); ctx.stroke();
    // pick a label step that keeps labels ~60 px apart
    var steps = [1, 2, 5, 10, 20, 50, 100, 200, 500], major = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) if (steps[i] * scale >= 60) { major = steps[i]; break; }
    var minor = major / (major % 5 === 0 ? 5 : 2);
    ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'top';
    var x0 = Math.floor((R - ox) / scale / minor) * minor, x1 = (W - ox) / scale;
    ctx.beginPath();
    for (var x = x0; x <= x1; x += minor) {
      var px = Math.round(ox + x * scale) + 0.5;
      if (px < R) continue;
      var isMajor = Math.abs(x / major - Math.round(x / major)) < 1e-6;
      ctx.moveTo(px, R); ctx.lineTo(px, R - (isMajor ? 8 : 4));
      if (isMajor) ctx.fillText(String(Math.round(x)), px + 2, 2);
    }
    var y0 = Math.floor((R - oy) / scale / minor) * minor, y1 = (H - oy) / scale;
    for (var y = y0; y <= y1; y += minor) {
      var py = Math.round(oy + y * scale) + 0.5;
      if (py < R) continue;
      var isM = Math.abs(y / major - Math.round(y / major)) < 1e-6;
      ctx.moveTo(R, py); ctx.lineTo(R - (isM ? 8 : 4), py);
      if (isM) { ctx.save(); ctx.translate(2, py + 2); ctx.rotate(Math.PI / 2); ctx.textBaseline = 'bottom'; ctx.fillText(String(Math.round(y)), 0, 0); ctx.restore(); }
    }
    ctx.stroke();
    ctx.fillStyle = bg; ctx.fillRect(0, 0, R, R);
    ctx.fillStyle = ink; ctx.fillText('mm', 2, 5);
    ctx.restore();
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.render = { draw: draw, shade: shade };
})(typeof globalThis !== 'undefined' ? globalThis : this);
