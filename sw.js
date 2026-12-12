/*
 * Open Stitch — offline support. Serves the app from a cache and refreshes
 * the cache in the background, so the app opens without a connection.
 */
var CACHE = 'openstitch-v6.0.0';
var FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png',
  'js/i18n.js', 'js/i18n-fr.js', 'js/colors.js',
  'js/motifs.js', 'js/dst.js', 'js/generator.js', 'js/geometry.js', 'js/fills.js', 'js/font.js', 'js/shapes.js',
  'js/formats.js', 'js/svg-import.js', 'js/tools.js', 'js/templates.js', 'js/split.js', 'js/render.js', 'js/ui-common.js',
  'js/motif-editor.js', 'js/shape-editor.js', 'js/projects.js', 'js/wizard.js', 'js/app.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok) c.put(e.request, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
