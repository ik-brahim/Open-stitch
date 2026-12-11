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
    var pad = 12;
    var maxH = opts.maxHeight || 420;
    var scale = Math.min((cssW - 2 * pad) / dw, (maxH - 2 * pad) / dh);
    var cssH = Math.max(80, Math.round(dh * scale + 2 * pad));
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = opts.fabric || '#f6f1e7';
    ctx.fillRect(0, 0, cssW, cssH);

    var ox = (cssW - dw * scale) / 2 - b.minX * scale;
    var oy = (cssH - dh * scale) / 2 - b.minY * scale;
    var X = function (x) { return ox + x * scale; };
    var Y = function (y) { return oy + y * scale; };

    var lw = Math.max(0.8, 0.42 * scale);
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

    if (last && limit !== Infinity) {
      ctx.fillStyle = '#e11';
      ctx.beginPath();
      ctx.arc(last[0], last[1], 4, 0, Math.PI * 2);
      ctx.fill();
    }
    return { scale: scale, ox: ox, oy: oy };
  }

  root.OpenStitch = root.OpenStitch || {};
  root.OpenStitch.render = { draw: draw, shade: shade };
})(typeof globalThis !== 'undefined' ? globalThis : this);
