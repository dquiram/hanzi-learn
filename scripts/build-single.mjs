#!/usr/bin/env node
/** Inlines CSS, JS and data into one file: dist/hanzi-trainer.html (works by double-clicking, no server needed). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
let html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
html = html.replace(/<!-- pwa:start -->[\s\S]*?<!-- pwa:end -->\n?/, '').replace(/<link rel="icon" type="image\/svg\+xml" href="icons\/icon.svg">\n?\s*/, '');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/, (_, href) => `<style>\n${fs.readFileSync(path.join(pub, href), 'utf8')}\n</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
  const code = fs.readFileSync(path.join(pub, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script>\n${code}\n</script>`;
});
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist', 'hanzi-trainer.html');
fs.writeFileSync(out, html);
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(2) + ' MB');
