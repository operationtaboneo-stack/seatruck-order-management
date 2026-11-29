#!/usr/bin/env node
/**
 * Bangun tampilan web untuk GitHub Pages dari file Apps Script di src/.
 *  - src/Index.html: tag <?!= include('Css') ?> / <?!= include('Script') ?> diisi isi file-nya
 *  - window.SEATRUCK_API_URL diisi dari pages.config.json (URL /exec Apps Script)
 * Hasil: _site/index.html (+ .nojekyll). Dipakai oleh .github/workflows/pages.yml.
 *
 * Jalankan lokal: node tools/build-pages.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const out = path.join(root, '_site');

const config = JSON.parse(fs.readFileSync(path.join(root, 'pages.config.json'), 'utf8'));
const apiUrl = process.env.SEATRUCK_API_URL || config.apiUrl;
if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(apiUrl || '')) {
  console.error('apiUrl tidak valid di pages.config.json: ' + apiUrl);
  process.exit(1);
}

let html = fs.readFileSync(path.join(src, 'Index.html'), 'utf8');
html = html.replace(/<\?!=\s*include\('(\w+)'\);?\s*\?>/g, (m, name) => {
  const file = path.join(src, name + '.html');
  if (!fs.existsSync(file)) {
    console.error('File include tidak ditemukan: ' + file);
    process.exit(1);
  }
  const body = fs.readFileSync(file, 'utf8');
  if (name === 'Script') {
    return '<script>window.SEATRUCK_API_URL = ' + JSON.stringify(apiUrl) + ';</script>\n' + body;
  }
  return body;
});
html = html.replace(/[ \t]*<base target="_top">\r?\n?/, ''); // hanya relevan di dalam iframe Apps Script

if (html.indexOf('<?') !== -1) {
  console.error('Masih ada tag template Apps Script (<? ... ?>) yang belum diproses di Index.html.');
  process.exit(1);
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
// ikon, manifest, dll. dari assets/ ke akar situs
const assets = path.join(root, 'assets');
if (fs.existsSync(assets)) fs.readdirSync(assets).forEach((f) => fs.copyFileSync(path.join(assets, f), path.join(out, f)));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('OK: _site/index.html (' + Math.round(html.length / 1024) + ' KB), API: ' + apiUrl);
