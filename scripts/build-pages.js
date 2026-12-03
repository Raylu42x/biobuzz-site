// Builds the online (static) version of the site into _site/ for GitHub Pages: node scripts/build-pages.js
// Each page is copied to its pretty URL (/shot-tracker-v2 -> shot-tracker-v2.html, which Pages serves without the
// .html) with public/static.js added first, so the pages run with no server: data stays in the browser and leaves
// as CSV / zip downloads. The custom domain comes from CNAME at the repo root.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, '_site');
// same routes as PAGES in server.js
const PAGES = {
  'index.html': 'index.html',
  'timer.html': 'timer.html',
  'shot_tracker.html': 'shot-tracker.html',
  'shot_tracker_v2.html': 'shot-tracker-v2.html',
  'score.html': 'score.html',
  'cam.html': 'cam.html',
  'cam_review.html': 'cam-review.html',
  'split.html': 'split.html',
  'data.html': 'data.html',
};
const ASSETS = ['common.css', 'sync.js', 'cell.js', 'static.js'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const [src, dest] of Object.entries(PAGES)) {
  const html = fs.readFileSync(path.join(SRC, src), 'utf8');
  const tag = '<meta charset="utf-8">';
  if (!html.includes(tag)) throw new Error(`${src}: no ${tag} to put static.js after`);
  fs.writeFileSync(path.join(OUT, dest), html.replace(tag, `${tag}\n<script src="/static.js"></script>`));
}
for (const a of ASSETS) fs.copyFileSync(path.join(SRC, a), path.join(OUT, a));
fs.copyFileSync(path.join(OUT, 'index.html'), path.join(OUT, '404.html'));
if (fs.existsSync(path.join(ROOT, 'CNAME'))) fs.copyFileSync(path.join(ROOT, 'CNAME'), path.join(OUT, 'CNAME'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`built ${Object.keys(PAGES).length} pages into _site/`);
