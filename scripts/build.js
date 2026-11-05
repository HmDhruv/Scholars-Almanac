#!/usr/bin/env node
/**
 * `npm run build` — the project has no bundler, so "building" means proving the
 * thing that would be deployed is complete and parseable:
 *   1. every source file the server and the page need is present
 *   2. every JavaScript file parses (node --check)
 *   3. the page's asset links point at files that exist
 *   4. every schema migration is non-empty and numbered
 * Exits 1 on the first class of failure so CI and deploys can gate on it.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const problems = [];
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

/* 1. required files */
const REQUIRED = [
  'package.json',
  'server/index.js',
  'server/db.js',
  'server/api.js',
  'server/data.js',
  'server/compute.js',
  'server/auth.js',
  'server/tracker.js',
  'server/limit.js',
  'db/migrate.js',
  'public/index.html',
  'public/app.js',
  'public/styles.css',
];
for (const file of REQUIRED) {
  if (!fs.existsSync(path.join(ROOT, file))) problems.push(`missing file: ${file}`);
}

/* 2. syntax check every JavaScript file */
const JS_DIRS = ['server', 'db', 'public', 'scripts', 'test'];
const jsFiles = [];
for (const dir of JS_DIRS) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) continue;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js')) jsFiles.push(path.join(full, entry.name));
  }
}
for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    const detail = String(err.stderr || err.message).split('\n').slice(0, 4).join('\n');
    problems.push(`syntax error in ${rel(file)}\n    ${detail}`);
  }
}

/* 3. the page must reference assets that exist */
const htmlPath = path.join(ROOT, 'public/index.html');
if (fs.existsSync(htmlPath)) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  for (const m of html.matchAll(/(?:href|src)="\/([^"?#]+)"/g)) {
    if (m[1].startsWith('api/')) continue; // server routes, not static files
    const asset = path.join(ROOT, 'public', m[1]);
    if (!fs.existsSync(asset)) problems.push(`index.html references /${m[1]} but public/${m[1]} is missing`);
  }
}

/* 4. migrations must be real, ordered SQL */
const dbDir = path.join(ROOT, 'db');
const sqlFiles = fs.existsSync(dbDir) ? fs.readdirSync(dbDir).filter((f) => f.endsWith('.sql')).sort() : [];
if (!sqlFiles.length) problems.push('no schema migrations found in db/');
for (const file of sqlFiles) {
  if (!/^\d{3}_/.test(file)) problems.push(`migration ${file} should be named NNN_name.sql so it sorts predictably`);
  const sql = fs.readFileSync(path.join(dbDir, file), 'utf8').trim();
  if (sql.length < 40) problems.push(`migration ${file} looks empty`);
}

if (problems.length) {
  console.error(`build failed — ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
const assets = REQUIRED.filter((f) => f.startsWith('public/'))
  .map((f) => `${rel(path.join(ROOT, f))} ${kb(fs.statSync(path.join(ROOT, f)).size)}`)
  .join(', ');
console.log(`build ok — ${jsFiles.length} JS files parsed, ${sqlFiles.length} migrations (${sqlFiles.join(', ')}), assets: ${assets}`);
