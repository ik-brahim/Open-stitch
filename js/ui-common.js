/*
 * Open Stitch — small shared UI helpers: escaping, toasts, two-tap
 * confirmation, downloads (direct or through the claude.ai host) and form
 * bindings.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }


  // Simple two-tap confirmation that avoids blocking browser dialogs.
  var pendingConfirm = null;
  function confirmInline(msg) {
    if (pendingConfirm === msg) { pendingConfirm = null; return true; }
    pendingConfirm = msg;
    toast(msg + ' ' + (window.OpenStitch.i18n ? window.OpenStitch.i18n.t('Tap again to confirm.') : 'Tap again to confirm.'));
    setTimeout(function () { if (pendingConfirm === msg) pendingConfirm = null; }, 4000);
    return false;
  }

  var toastTimer;
  function tr(s, v) { var i = window.OpenStitch.i18n; return i ? i.t(s, v) : s.replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? v[k] : m; }); }
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = window.OpenStitch.i18n ? window.OpenStitch.i18n.t(msg) : msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3500);
  }

  // Inside a claude.ai artifact the page cannot start downloads itself: it asks
  // the host through the `downloads` capability, which does not accept .dst,
  // so a DST file is handed over inside a .zip there.
  var ALLOWED_HOST_EXT = /\.(png|json|zip|txt|csv|svg|pdf)$/i;
  function download(blob, name) {
    var host = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads') : null;
    if (!host) return plainDownload(blob, name);
    host.then(function (dl) {
      if (!dl) return plainDownload(blob, name);
      var p = ALLOWED_HOST_EXT.test(name)
        ? Promise.resolve({ blob: blob, name: name })
        : blob.arrayBuffer().then(function (buf) {
          return { blob: zipStore(name, new Uint8Array(buf)), name: name.replace(/\.[^.]+$/, '') + '.zip' };
        });
      return p.then(function (f) {
        return dl.save({ filename: f.name, data: f.blob }).then(function () {
          if (f.name !== name) toast(tr('Saved {zip} — unzip it to get {file}.', { zip: f.name, file: name }));
        });
      });
    }).catch(function (err) {
      if (err && err.code === 'declined') return;
      toast(tr('Could not save the file.') + (err && err.message ? ' ' + err.message : ''));
    });
  }

  // Minimal ZIP (stored, no compression).
  function crc32(data) {
    var tb = crc32.t || (crc32.t = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
      return t;
    })());
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < data.length; i++) crc = tb[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  // files: [{ name, data: Uint8Array }]
  function zipFiles(files) {
    var parts = [], central = [], offset = 0, centralSize = 0;
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach(function (f) {
      var fname = new TextEncoder().encode(f.name), data = f.data, crc = crc32(data);
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, fname.length, true);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, fname.length, true); c.setUint32(42, offset, true);
      parts.push(local, fname, data);
      central.push(c, fname);
      offset += 30 + fname.length + data.length;
      centralSize += 46 + fname.length;
    });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
  }
  function zipStore(name, data) { return zipFiles([{ name: name, data: data }]); }

  function plainDownload(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- form binding ---------- */

  // Bind a number input: get() gives the value, set(v) stores it, then after().
  function num(id, get, set, after) {
    var el = $(id);
    el.value = get();
    el.addEventListener('input', function () {
      var v = parseFloat(el.value);
      if (isNaN(v)) return;
      var min = el.min !== '' ? +el.min : -Infinity, max = el.max !== '' ? +el.max : Infinity;
      set(Math.max(min, Math.min(max, v)));
      if (after) after();
    });
  }
  function chk(id, get, set, after) {
    var el = $(id);
    el.checked = !!get();
    el.addEventListener('change', function () { set(el.checked); if (after) after(); });
  }
  function sel(id, get, set, after) {
    var el = $(id);
    el.value = String(get());
    el.addEventListener('change', function () { set(el.value); if (after) after(); });
  }

  window.OpenStitch.ui = {
    $: $, esc: escapeHtml, toast: toast, confirmInline: confirmInline,
    download: download, zipStore: zipStore, zipFiles: zipFiles, num: num, chk: chk, sel: sel
  };
})();
