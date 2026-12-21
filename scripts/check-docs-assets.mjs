import { readdirSync, readFileSync } from 'node:fs';

// These two paths are fixed build outputs. Manifest values are compared against
// the directory inventory and never used to open a filesystem path.
const manifest = JSON.parse(readFileSync('docs/.vitepress/dist/hashmap.json', 'utf8'));
const pages = Object.entries(manifest);
const assets = new Set(
  readdirSync('docs/.vitepress/dist/assets', { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name),
);
const normalized = new Map([...assets].map((name) => [name.toLowerCase(), name]));

if (pages.length === 0) throw new Error('No pages found in the VitePress build manifest.');

const missing = [];
for (const [page, hash] of pages) {
  const stem = `${page}.${hash}`;
  const full = normalized.get(`${stem}.js`.toLowerCase());
  if (!full || !assets.has(`${full.slice(0, -3)}.lean.js`)) missing.push(stem);
}

if (missing.length > 0) {
  throw new Error(
    `Missing VitePress page modules (${missing.length}): ${missing.slice(0, 10).join(', ')}`,
  );
}
console.log(`VitePress page preload check passed (${pages.length} links).`);
