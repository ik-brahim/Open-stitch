/*
 * Open Stitch — runs in <head> before the first paint: applies the saved
 * theme and interface level so the page doesn't flash. (A separate file so
 * the Content Security Policy can forbid inline scripts.)
 */
(function () {
  'use strict';
  try {
    var p = JSON.parse(localStorage.getItem('openstitch.prefs') || '{}');
    if (p.theme === 'light' || p.theme === 'dark') document.documentElement.setAttribute('data-theme', p.theme);
    document.documentElement.setAttribute('data-ui', p.ui === 'expert' ? 'expert' : 'easy');
  } catch (e) { document.documentElement.setAttribute('data-ui', 'easy'); }
})();
