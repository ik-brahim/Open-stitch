/*
 * Open Stitch — offline support.
 *
 * Pages are fetched from the network first (so a new release shows up on the
 * next visit) and fall back to the cache when offline. Scripts, styles and
 * icons come from the cache: in a production build their URLs carry the
 * build id (?v=…), so a new release always fetches fresh copies.
 *
 * scripts/build.mjs replaces BUILD and the file list below.
 */
var BUILD = 'dev';
var FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png',
  'js/boot.js', 'js/i18n.js', 'js/i18n-fr.js', 'js/colors.js', 'js/store.js',
  'js/motifs.js', 'js/dst.js', 'js/generator.js', 'js/geometry.js', 'js/fills.js', 'js/font.js', 'js/shapes.js',
  'js/formats.js', 'js/svg-import.js', 'js/tools.js', 'js/templates.js', 'js/split.js', 'js/render.js', 'js/ui-common.js',
  'js/motif-editor.js', 'js/shape-editor.js', 'js/projects.js', 'js/wizard.js', 'js/app.js'
];
var CACHE = 'openstitch-' + BUILD;
var NO_CACHE = /\/(version\.json|healthz)$/;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
});

// the page asks for the new version once the person agrees to reload
self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'activate') self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return /^openstitch-/.test(k) && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || NO_CACHE.test(url.pathname)) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('index.html', copy); });
      }
      return res;
    }).catch(function () {
      return caches.open(CACHE).then(function (c) { return c.match('index.html'); });
    }));
    return;
  }

  // unbuilt source: always try the network so edits show up
  if (BUILD === 'dev') {
    e.respondWith(fetch(req).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
    return;
  }

  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
        return res;
      });
    });
  }));
});
