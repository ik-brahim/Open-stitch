/*
 * Open Stitch — interface language (English, French).
 *
 * t('English text', {vars}) returns the French text when French is on.
 * Static text in the page is translated by matching its English wording,
 * so the HTML stays readable and nothing breaks if a phrase is missing.
 */
(function () {
  'use strict';
  var FR = {};
  var lang = 'en';
  var originals = new WeakMap();
  var ATTRS = ['title', 'aria-label', 'placeholder'];

  function fill(s, v) {
    return v ? String(s).replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }) : s;
  }
  function t(s, v) {
    var out = lang === 'fr' && FR[s] != null ? FR[s] : s;
    return fill(out, v);
  }

  // translate (or restore) every text node and label attribute under root
  function apply(root) {
    root = root || document.body;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!p || /SCRIPT|STYLE|TEXTAREA/.test(p.nodeName) || p.closest('[data-no-i18n]')) return NodeFilter.FILTER_REJECT;
        return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      var rec = originals.get(n);
      // text changed by the app since we last touched it: that is the new original
      if (!rec || rec.applied !== n.nodeValue) { rec = { orig: n.nodeValue }; originals.set(n, rec); }
      var key = rec.orig.trim();
      var tr = lang === 'fr' && FR[key] != null ? FR[key] : key;
      n.nodeValue = rec.orig.replace(key, tr);
      rec.applied = n.nodeValue;
    }
    root.querySelectorAll('*').forEach(function (el) {
      ATTRS.forEach(function (a) {
        if (!el.hasAttribute(a)) return;
        var store = el.__i18n || (el.__i18n = {});
        var cur = el.getAttribute(a);
        if (store[a] == null || store['_' + a] !== cur) store[a] = cur;
        store['_' + a] = t(store[a]);
        el.setAttribute(a, store['_' + a]);
      });
    });
    document.documentElement.lang = lang;
  }

  function set(l) { lang = l === 'fr' ? 'fr' : 'en'; apply(document.body); }
  function get() { return lang; }
  function detect() { return /^fr/i.test(navigator.language || '') ? 'fr' : 'en'; }
  function add(dict) { Object.keys(dict).forEach(function (k) { FR[k] = dict[k]; }); }

  window.OpenStitch = window.OpenStitch || {};
  window.OpenStitch.i18n = { t: t, set: set, get: get, apply: apply, detect: detect, add: add, FR: FR };
})();
