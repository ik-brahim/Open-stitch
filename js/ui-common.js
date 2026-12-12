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

  // Minimal ZIP (stored, no compression) holding one file.
  function zipStore(name, data) {
    var crcTable = zipStore.t || (zipStore.t = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
      return t;
    })());
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    crc = (crc ^ 0xFFFFFFFF) >>> 0;
    var fname = new TextEncoder().encode(name);
    var local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, fname.length, true);
    var central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint32(16, crc, true); central.setUint32(20, data.length, true); central.setUint32(24, data.length, true);
    central.setUint16(28, fname.length, true);
    var centralOffset = 30 + fname.length + data.length;
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
    end.setUint32(12, 46 + fname.length, true); end.setUint32(16, centralOffset, true);
    return new Blob([local, fname, data, central, fname, end], { type: 'application/zip' });
  }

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
    download: download, zipStore: zipStore, num: num, chk: chk, sel: sel
  };
})();
