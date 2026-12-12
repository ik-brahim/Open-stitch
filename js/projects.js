/*
 * Open Stitch — the "My designs" library: several projects kept in this
 * browser's storage, with an in-memory fallback when storage is blocked.
 */
(function () {
  'use strict';
  var INDEX = 'openstitch.projects', CURRENT = 'openstitch.current', ITEM = 'openstitch.p.', LEGACY = 'openstitch.project.v1';
  var mem = {};

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] == null ? null : mem[k]; } }
  function set(k, v) {
    try { localStorage.setItem(k, v); return true; } catch (e) { mem[k] = v; return false; }
  }
  function del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }

  function index() {
    try { var a = JSON.parse(get(INDEX) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeIndex(a) { set(INDEX, JSON.stringify(a)); }
  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  // first run of v4: turn the single saved design of v1–v3 into a project
  function migrate() {
    if (index().length) return;
    var legacy = get(LEGACY);
    if (!legacy) return;
    var id = newId();
    set(ITEM + id, legacy);
    var name = 'My design';
    try { name = JSON.parse(legacy).name || name; } catch (e) { /* keep default */ }
    writeIndex([{ id: id, name: name, updated: Date.now(), mode: 'border' }]);
    set(CURRENT, id);
  }

  function list() {
    return index().slice().sort(function (a, b) { return b.updated - a.updated; });
  }
  function load(id) {
    try { return JSON.parse(get(ITEM + id)); } catch (e) { return null; }
  }
  function save(id, state) {
    var ok = set(ITEM + id, JSON.stringify(state));
    var a = index(), found = false;
    a.forEach(function (p) {
      if (p.id === id) { p.name = state.name || 'Untitled'; p.updated = Date.now(); p.mode = state.mode; found = true; }
    });
    if (!found) a.push({ id: id, name: state.name || 'Untitled', updated: Date.now(), mode: state.mode });
    writeIndex(a);
    return ok;
  }
  function create(state) {
    var id = newId();
    save(id, state);
    setCurrent(id);
    return id;
  }
  function remove(id) {
    del(ITEM + id);
    if (get(LEGACY)) del(LEGACY);
    writeIndex(index().filter(function (p) { return p.id !== id; }));
    if (current() === id) del(CURRENT);
  }
  function duplicate(id) {
    var s = load(id);
    if (!s) return null;
    s.name = (s.name || 'Untitled') + ' copy';
    var nid = newId();
    save(nid, s);
    return nid;
  }
  // add a design under a new id (restoring a backup); returns the id
  function add(state) {
    var id = newId();
    return save(id, state) ? id : null;
  }
  function current() { return get(CURRENT); }
  function setCurrent(id) { set(CURRENT, id); }

  window.OpenStitch.projects = {
    migrate: migrate, list: list, load: load, save: save, create: create, remove: remove,
    duplicate: duplicate, current: current, setCurrent: setCurrent, add: add
  };
})();
