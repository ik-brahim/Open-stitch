/*
 * Open Stitch — larger browser storage for things that can grow, such as
 * version history: a small promise-based key–value store on IndexedDB, with
 * a fallback to memory when IndexedDB is not available (some private modes).
 *
 *   OS.store.get(key) → Promise<value | undefined>
 *   OS.store.set(key, value) → Promise
 *   OS.store.del(key) → Promise
 *   OS.store.keys(prefix) → Promise<string[]>
 *   OS.store.persist() → Promise<boolean>   ask the browser not to evict our data
 *   OS.store.usage() → Promise<{ used, quota, persisted } | null>
 */
(function () {
  'use strict';
  var DB = 'openstitch', STORE = 'kv', mem = new Map(), dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok) {
      try {
        if (!window.indexedDB) return ok(null);
        var rq = indexedDB.open(DB, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE); };
        rq.onsuccess = function () { ok(rq.result); };
        rq.onerror = function () { ok(null); };
        rq.onblocked = function () { ok(null); };
      } catch (e) { ok(null); }
    });
    return dbp;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      if (!db) return fn(null);
      return new Promise(function (ok, fail) {
        var t = db.transaction(STORE, mode), st = t.objectStore(STORE), out;
        Promise.resolve(fn(st)).then(function (r) { out = r; });
        t.oncomplete = function () { ok(out && out.__req ? out.__req.result : out); };
        t.onerror = function () { fail(t.error); };
        t.onabort = function () { fail(t.error || new Error('Storage write was cancelled.')); };
      });
    });
  }
  function req(r) { return { __req: r }; }

  function get(key) {
    return tx('readonly', function (st) { return st ? req(st.get(key)) : mem.get(key); });
  }
  function set(key, value) {
    return tx('readwrite', function (st) { if (st) st.put(value, key); else mem.set(key, value); });
  }
  function del(key) {
    return tx('readwrite', function (st) { if (st) st.delete(key); else mem.delete(key); });
  }
  function keys(prefix) {
    return tx('readonly', function (st) {
      if (!st) return Array.from(mem.keys());
      return req(st.getAllKeys());
    }).then(function (all) {
      return (all || []).map(String).filter(function (k) { return !prefix || k.indexOf(prefix) === 0; });
    });
  }

  function persist() {
    try {
      if (!navigator.storage || !navigator.storage.persist) return Promise.resolve(false);
      return navigator.storage.persisted().then(function (p) { return p || navigator.storage.persist(); }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function usage() {
    try {
      if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
      return Promise.all([navigator.storage.estimate(), navigator.storage.persisted ? navigator.storage.persisted() : false])
        .then(function (r) { return { used: r[0].usage || 0, quota: r[0].quota || 0, persisted: !!r[1] }; })
        .catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  window.OpenStitch.store = { get: get, set: set, del: del, keys: keys, persist: persist, usage: usage, available: function () { return open().then(function (d) { return !!d; }); } };
})();
