#!/usr/bin/env node
/**
 * Generates the app icons in public/icons/ from the 汉 stroke outlines (no font needed).
 * Optional step (the PNGs are already included). Needs sharp:  npm i --no-save sharp && node scripts/make-icons.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');
fs.mkdirSync(out, { recursive: true });

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'public/data/strokes.js'), 'utf8'), ctx);
const strokes = ctx.window.STROKES['汉'].s;

const RED = '#c0392b';
function svg(size, { rounded, glyph }) {
  const box = size * glyph, off = (size - box) / 2;
  const paths = strokes.map((d) => `<path d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${rounded ? size * 0.22 : 0}" fill="${RED}"/>
  <svg x="${off}" y="${off}" width="${box}" height="${box}" viewBox="0 0 1024 1024">
    <g transform="scale(1,-1) translate(0,-900)" fill="#fff">${paths}</g>
  </svg></svg>`;
}
const png = (name, size, opts) => sharp(Buffer.from(svg(size, opts))).png().toFile(path.join(out, name));

await png('icon-192.png', 192, { rounded: true, glyph: 0.68 });
await png('icon-512.png', 512, { rounded: true, glyph: 0.68 });
await png('icon-maskable-512.png', 512, { rounded: false, glyph: 0.56 }); // glyph stays inside the 80% safe zone
await png('apple-touch-icon.png', 180, { rounded: false, glyph: 0.62 });   // iOS rounds the corners itself
fs.writeFileSync(path.join(out, 'icon.svg'), svg(512, { rounded: true, glyph: 0.68 }));
console.log('icons written to', out);
