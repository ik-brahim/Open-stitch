/*
 * Open Stitch — colour helpers for the interface: swatch pickers that stand
 * in for thread drop-downs, a colour popover, and the palette library.
 */
(function () {
  'use strict';
  var OS = window.OpenStitch;
  var $ = function (id) { return document.getElementById(id); };
  function t(s, v) { return OS.i18n ? OS.i18n.t(s, v) : s; }
  function esc(s) { return OS.ui.esc(s); }

  var PRESETS = [
    '#1b1b1b', '#4a4a4a', '#8a8a8a', '#c8c8c8', '#f4f4f4', '#fff3d6', '#e8d8b0', '#c9a27a',
    '#7b4a24', '#4b2a14', '#8b1a1a', '#c0392b', '#e5533c', '#f08a5d', '#e67e22', '#f5a623',
    '#f1c40f', '#fff176', '#d4ac0d', '#a3b818', '#8bc34a', '#2e9e5b', '#1e5631', '#16a085',
    '#5dade2', '#2f6fed', '#1f3a93', '#0b1f5c', '#8e44ad', '#b39ddb', '#e84a8a', '#f8bbd0'
  ];

  var PALETTES = [
    { name: 'Classic', colors: ['#2e9e5b', '#8e44ad', '#e67e22', '#c0392b', '#1f3a93', '#d4ac0d'] },
    { name: 'Moroccan', colors: ['#1f3a93', '#c0392b', '#d4ac0d', '#1e5631', '#e67e22', '#4b2a14'] },
    { name: 'Pastel', colors: ['#a8d8b9', '#b39ddb', '#f8bbd0', '#fff176', '#90caf9', '#ffccbc'] },
    { name: 'Earth', colors: ['#7b4a24', '#a3b818', '#c9a27a', '#4b2a14', '#1e5631', '#e8d8b0'] },
    { name: 'Bright', colors: ['#e5533c', '#f5a623', '#f1c40f', '#2e9e5b', '#2f6fed', '#e84a8a'] },
    { name: 'Blue & white', colors: ['#0b1f5c', '#1f3a93', '#5dade2', '#f4f4f4', '#2f6fed', '#c8c8c8'] },
    { name: 'Black & gold', colors: ['#1b1b1b', '#d4ac0d', '#8a8a8a', '#fff3d6', '#4a4a4a', '#c9a27a'] }
  ];

  var KEY = 'openstitch.palettes';
  function saved() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function saveAll(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* ignore */ } }

  /*
   * Swatch row for choosing one of the project's threads.
   * Replaces the look of a <select class="sw-src"> placed just before it.
   */
  function swatchRow(threads, value, onPick, label) {
    var div = document.createElement('div');
    div.className = 'swatches';
    div.setAttribute('role', 'radiogroup');
    if (label) div.setAttribute('aria-label', label);
    div.innerHTML = threads.map(function (th, i) {
      return '<button type="button" class="sw' + (+value === i ? ' on' : '') + '" role="radio" aria-checked="' + (+value === i) + '" data-i="' + i +
        '" style="background:' + esc(th.hex) + '" title="' + (i + 1) + '. ' + esc(th.name) + '" aria-label="' + (i + 1) + '. ' + esc(th.name) + '"></button>';
    }).join('');
    div.querySelectorAll('.sw').forEach(function (b) {
      b.addEventListener('click', function () {
        div.querySelectorAll('.sw').forEach(function (o) { o.classList.toggle('on', o === b); o.setAttribute('aria-checked', o === b); });
        onPick(+b.dataset.i);
      });
    });
    return div;
  }

  // Put a swatch row after a hidden <select class="sw-src"> and keep them in step.
  function enhanceSelect(sel, threads) {
    var next = sel.nextElementSibling;
    if (next && next.classList.contains('swatches')) next.remove();
    var row = swatchRow(threads, sel.value, function (i) {
      sel.value = String(i);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, sel.closest('.field') ? sel.closest('.field').firstChild.textContent.trim() : '');
    sel.insertAdjacentElement('afterend', row);
  }

  /* ---------- popover ---------- */

  var popCb = null;
  function popover(anchor, current, onPick) {
    var pop = $('colorPop');
    $('colorGrid').innerHTML = PRESETS.map(function (c) {
      return '<button type="button" style="background:' + c + '" data-c="' + c + '" aria-label="' + c + '"' + (c === current ? ' class="on"' : '') + '></button>';
    }).join('');
    $('colorCustom').value = /^#[0-9a-f]{6}$/i.test(current) ? current : '#000000';
    popCb = onPick;
    pop.hidden = false;
    var r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var x = Math.min(window.innerWidth - w - 8, Math.max(8, r.left));
    var y = r.bottom + 6 + h > window.innerHeight ? r.top - h - 6 : r.bottom + 6;
    pop.style.left = x + 'px'; pop.style.top = Math.max(8, y) + 'px';
    $('colorGrid').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () { pick(b.dataset.c); });
    });
  }
  function pick(c) { var cb = popCb; closePop(); if (cb) cb(c); }
  function closePop() { $('colorPop').hidden = true; popCb = null; }

  function init() {
    $('colorCustom').addEventListener('change', function () { pick($('colorCustom').value); });
    document.addEventListener('pointerdown', function (e) {
      var pop = $('colorPop');
      if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('.sw-btn')) closePop();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
  }

  /* ---------- palette library ---------- */

  function renderPalettes(container, onApply) {
    var mine = saved();
    var html = PALETTES.map(function (p, i) { return paletteRow(t(p.name), p.colors, 'b' + i, false); }).join('') +
      mine.map(function (p, i) { return paletteRow(p.name, p.colors, 's' + i, true); }).join('');
    container.innerHTML = html;
    container.querySelectorAll('.palette').forEach(function (row) {
      row.addEventListener('click', function (e) {
        var id = row.dataset.p;
        if (e.target.closest('.del')) {
          var list = saved(); list.splice(+id.slice(1), 1); saveAll(list);
          renderPalettes(container, onApply);
          return;
        }
        var p = id[0] === 'b' ? PALETTES[+id.slice(1)] : saved()[+id.slice(1)];
        if (p) onApply(p);
      });
    });
  }
  function paletteRow(name, colors, id, deletable) {
    return '<div class="palette" role="button" tabindex="0" data-p="' + id + '"><span class="dots">' +
      colors.slice(0, 8).map(function (c) { return '<i style="background:' + esc(c) + '"></i>'; }).join('') +
      '</span><span class="name">' + esc(name) + '</span>' +
      (deletable ? '<button class="ibtn del" aria-label="' + esc(t('Delete palette')) + '"><svg class="ic"><use href="#i-trash"/></svg></button>' : '') + '</div>';
  }
  // palettes from a backup: add the ones not already saved
  function mergeSaved(list) {
    var cur = saved(), have = {};
    cur.forEach(function (p) { have[JSON.stringify(p.colors)] = 1; });
    (list || []).forEach(function (p) {
      if (p && Array.isArray(p.colors) && p.colors.every(function (c) { return /^#[0-9a-f]{6}$/i.test(c); }) && !have[JSON.stringify(p.colors)]) {
        cur.push({ name: String(p.name || '').slice(0, 60), colors: p.colors.slice(0, 24) });
        have[JSON.stringify(p.colors)] = 1;
      }
    });
    saveAll(cur);
  }

  function savePalette(name, colors) {
    var list = saved();
    list.push({ name: name, colors: colors });
    saveAll(list.slice(-20));
  }

  OS.colors = {
    PRESETS: PRESETS, PALETTES: PALETTES, swatchRow: swatchRow, enhanceSelect: enhanceSelect,
    popover: popover, closePop: closePop, init: init, renderPalettes: renderPalettes, savePalette: savePalette,
    saved: saved, mergeSaved: mergeSaved
  };
})();
