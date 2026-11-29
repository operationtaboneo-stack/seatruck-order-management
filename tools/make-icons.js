#!/usr/bin/env node
/**
 * Membuat ikon aplikasi (favicon) dari logo Seatruck Order tanpa pustaka tambahan.
 * Menulis ke assets/: favicon.svg, favicon.png (64), apple-touch-icon.png (180), icon-192.png, icon-512.png.
 * Jalankan: node tools/make-icons.js   (hanya perlu saat logo diubah)
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const out = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });

/* ---------- SVG ---------- */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f8f5b"/><stop offset="1" stop-color="#0f3d2a"/></linearGradient></defs>
  <rect width="64" height="64" rx="15" fill="url(#g)"/>
  <g transform="translate(9 9) scale(1.15)" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="20" cy="20" r="17" stroke-width="3.6"/>
    <path d="M11.5 22.5h17l-2.4 4.6H13.9z" fill="#fff" stroke-width="1.4"/>
    <path d="M15.5 22.5v-4.2h6.3l2.2 4.2" stroke-width="2.2"/>
    <path d="M18.5 18.3v-3" stroke-width="2.2"/>
    <path d="M10.5 30.8c1.6 1.2 3.2 1.2 4.8 0s3.2-1.2 4.8 0 3.2 1.2 4.8 0 3.2-1.2 4.8 0" stroke="#7fd1a1" stroke-width="2.2"/>
  </g>
</svg>
`;
fs.writeFileSync(path.join(out, 'favicon.svg'), svg);

/* ---------- raster (supersampling) ---------- */
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function inPoly(px, py, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const hull = [[11.5, 22.5], [28.5, 22.5], [26.1, 27.1], [13.9, 27.1]];
const cabin = [[15.5, 22.5], [15.5, 18.3], [21.8, 18.3], [24, 22.5]];
const mast = [[18.5, 18.3], [18.5, 15.3]];
const wave = [];
for (let x = 10.5; x <= 29.6; x += 0.4) wave.push([x, 30.8 + 0.95 * Math.sin((2 * Math.PI * (x - 10.5)) / 9.6)]);
function polyDist(px, py, pts) {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distSeg(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}
/** warna logo pada titik (koordinat logo 0..40), atau null */
function logoColor(x, y) {
  if (Math.abs(Math.hypot(x - 20, y - 20) - 17) <= 1.8) return [255, 255, 255];
  if (inPoly(x, y, hull)) return [255, 255, 255];
  if (polyDist(x, y, cabin) <= 1.1 || polyDist(x, y, mast) <= 1.1) return [255, 255, 255];
  if (polyDist(x, y, wave) <= 1.1) return [127, 209, 161];
  return null;
}
function inRoundRect(x, y, s, r) {
  if (x < 0 || y < 0 || x > s || y > s) return false;
  const cx = x < r ? r : (x > s - r ? s - r : x), cy = y < r ? r : (y > s - r ? s - r : y);
  return Math.hypot(x - cx, y - cy) <= r;
}
function render(size) {
  const SS = 4, buf = Buffer.alloc(size * size * 4);
  const r = size * (15 / 64), scale = (size / 64) * 1.15, off = (size / 64) * 9;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS, y = py + (sy + 0.5) / SS;
          if (!inRoundRect(x, y, size, r)) continue;
          const t = (x + y) / (2 * size);
          let col = [47 + (15 - 47) * t, 143 + (61 - 143) * t, 91 + (42 - 91) * t];
          const lc = logoColor((x - off) / scale, (y - off) / scale);
          if (lc) col = lc;
          R += col[0]; G += col[1]; B += col[2]; A += 1;
        }
      }
      const i = (py * size + px) * 4, n = SS * SS;
      if (A) { buf[i] = Math.round(R / A); buf[i + 1] = Math.round(G / A); buf[i + 2] = Math.round(B / A); buf[i + 3] = Math.round((A / n) * 255); }
    }
  }
  return buf;
}
/* ---------- PNG encoder ---------- */
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
[['favicon.png', 64], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]].forEach(([name, size]) => {
  fs.writeFileSync(path.join(out, name), png(size, render(size)));
  console.log('OK assets/' + name);
});
