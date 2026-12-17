#!/usr/bin/env node
/**
 * Generate 640x400 WebP thumbnails for every RallyCall map style centered on Nashik
 * (lat 19.9975, lon 73.7898, zoom 15.2, pitch 50) using headless Edge / Chromium.
 * Saves outputs to img/map-styles/<id>.webp (quality 80, compressed under 40 KB).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'img', 'map-styles');
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
};

let reportData = null;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && (req.url === '/__save_thumb' || req.url === '/__report')) {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const payload = JSON.parse(raw);
      if (req.url === '/__save_thumb') {
        const buf = Buffer.from(payload.dataUrl.split(',')[1], 'base64');
        fs.writeFileSync(path.join(OUT_DIR, `${payload.id}.webp`), buf);
      } else {
        reportData = payload;
      }
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  const reqPath = (req.url || '/').split('?')[0];
  const filePath = path.join(ROOT, reqPath === '/' ? 'index.html' : reqPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const browser = process.env.BROWSER_BIN || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const child = spawn(browser, [
    '--headless=new',
    '--no-sandbox',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0',
    `http://127.0.0.1:${port}/tools/render_thumbs.html`,
  ]);

  const deadline = setInterval(() => {
    if (reportData) {
      clearInterval(deadline);
      child.kill();
      server.close();
      console.log(JSON.stringify(reportData, null, 2));
    }
  }, 400);

  setTimeout(() => {
    if (!reportData) {
      clearInterval(deadline);
      child.kill();
      server.close();
      process.exitCode = 1;
    }
  }, 35000);
});
