import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../docs/.vitepress/dist/', import.meta.url));
const leanPreload =
  /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="[^"]*\/assets\/([\w.-]+\.lean\.js)"/g;
const missing = new Set();
let checked = 0;

for (const file of readdirSync(dist, { recursive: true })) {
  if (!file.endsWith('.html')) continue;

  for (const [, asset] of readFileSync(join(dist, file), 'utf8').matchAll(leanPreload)) {
    checked += 1;
    if (!existsSync(join(dist, 'assets', asset))) missing.add(asset);
  }
}

if (checked === 0) throw new Error('No VitePress page preload links found in the docs build.');
if (missing.size > 0) {
  throw new Error(
    `Missing VitePress page modules (${missing.size}): ${[...missing].slice(0, 10).join(', ')}`,
  );
}
console.log(`VitePress page preload check passed (${checked} links).`);
