#!/usr/bin/env node
// Zero-dependency static file server:  npm start   ->  http://localhost:5173
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, 'public');
const os = require('node:os');
const PORT = Number(process.env.PORT) || 5173;
const LAN = process.argv.includes('--lan') || process.env.HOST === '0.0.0.0'; // --lan: reachable from your phone on the same Wi-Fi
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
};

http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403).end('Forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, HOST, () => {
  console.log(`Hanzi Trainer running at http://localhost:${PORT}`);
  if (LAN) {
    for (const list of Object.values(os.networkInterfaces()))
      for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  on your phone (same Wi-Fi): http://${i.address}:${PORT}`);
    console.log('  (over plain http a phone can use the app in its browser, but "Install" needs https: see docs/MOBILE.md)');
  }
});
