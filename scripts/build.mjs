#!/usr/bin/env node
/*
 * Production build: copies the app into dist/ and stamps a build id on every
 * script, style sheet and icon URL (?v=<build>) so browsers and Cloudflare
 * can cache them for a year, while a new release is fetched at once.
 *
 *   node scripts/build.mjs            → dist/
 *   BUILD_ID=abc node scripts/build.mjs
 *
 * No dependencies.
 */
import { promises as fs } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(root, process.env.OUT_DIR || 'dist');
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));

function gitSha() {
  try { return execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return ''; }
}
const sha = process.env.GIT_SHA || gitSha();
const build = (process.env.BUILD_ID || [pkg.version, sha || Date.now().toString(36)].join('-')).replace(/[^\w.-]/g, '');

const COPY = ['index.html', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'css', 'js', 'icons'];

async function copy(src, dst) {
  const st = await fs.stat(src);
  if (st.isDirectory()) {
    await fs.mkdir(dst, { recursive: true });
    for (const f of await fs.readdir(src)) await copy(path.join(src, f), path.join(dst, f));
  } else {
    await fs.copyFile(src, dst);
  }
}

async function list(dir, base = '') {
  const res = [];
  for (const f of (await fs.readdir(path.join(out, dir, base))).sort()) {
    const rel = path.posix.join(base, f);
    const st = await fs.stat(path.join(out, dir, rel));
    if (st.isDirectory()) res.push(...await list(dir, rel));
    else res.push(path.posix.join(dir, rel));
  }
  return res;
}

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });
for (const f of COPY) await copy(path.join(root, f), path.join(out, f));

const v = (u) => `${u}?v=${build}`;

// index.html: versioned asset URLs, build id for the app
let html = await fs.readFile(path.join(out, 'index.html'), 'utf8');
html = html.replace(/(src|href)="((?:js|css|icons)\/[^"?]+)"/g, (m, attr, u) => `${attr}="${v(u)}"`);
html = html.replace('<html', `<html data-build="${build}"`);
await fs.writeFile(path.join(out, 'index.html'), html);

// manifest icons
const man = JSON.parse(await fs.readFile(path.join(out, 'manifest.webmanifest'), 'utf8'));
(man.icons || []).forEach((i) => { i.src = v(i.src); });
await fs.writeFile(path.join(out, 'manifest.webmanifest'), JSON.stringify(man, null, 2) + '\n');

// service worker: the exact URLs the page will ask for
const assets = [...await list('js'), ...await list('css'), ...await list('icons')];
const files = ['./', 'index.html', 'manifest.webmanifest', ...assets.map(v)];
let sw = await fs.readFile(path.join(out, 'sw.js'), 'utf8');
sw = sw.replace(/var BUILD = '[^']*';/, `var BUILD = '${build}';`);
sw = sw.replace(/var FILES = \[[\s\S]*?\];/, `var FILES = ${JSON.stringify(files, null, 2)};`);
await fs.writeFile(path.join(out, 'sw.js'), sw);

// every script the page loads must be in the cache list
for (const m of html.matchAll(/src="(js\/[^"]+)"/g)) {
  if (!files.includes(m[1])) throw new Error(`index.html loads ${m[1]}, which is not in the build`);
}

await fs.writeFile(path.join(out, 'version.json'), JSON.stringify({
  name: pkg.name, version: pkg.version, build, commit: sha || null, builtAt: new Date().toISOString()
}, null, 2) + '\n');

console.log(`Built ${pkg.name} ${build} → ${path.relative(root, out) || out} (${files.length} cached files)`);
