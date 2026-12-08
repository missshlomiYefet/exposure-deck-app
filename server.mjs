// Local web app: upload a PDF -> confirm fund matches -> fetch exposures -> download a Hebrew deck.
// Everything runs on this computer. Run: node server.mjs  (or double-click start.bat)
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parsePdf } from './lib/pdf.mjs';
import { loadLists } from './lib/lists.mjs';
import { makeGroups } from './lib/match.mjs';
import { gemelExposure, pensionExposure, closeBrowser } from './lib/lookup.mjs';
import { buildDeck } from './lib/deck.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 3000;
const LOGO_JPG = path.join(ROOT, 'data', 'logo.jpg'), LOGO_PNG = path.join(ROOT, 'data', 'logo.png');
const logoPath = () => [LOGO_PNG, LOGO_JPG].filter(fs.existsSync).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];

const body = req => new Promise((res, rej) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => res(Buffer.concat(c))); req.on('error', rej); });
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, 'public', 'index.html')));
    }
    if (req.method === 'GET' && url.pathname === '/sample.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(fs.readFileSync(path.join(ROOT, 'data', 'sample.pdf')));
    }
    if (req.method === 'GET' && url.pathname === '/logo') {
      const lp = logoPath(); if (!lp) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': lp.endsWith('png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(lp));
    }
    if (req.method === 'POST' && url.pathname === '/api/logo') {           // logo must be JPG or PNG; saved as data/logo.jpg
      const buf = await body(req);
      if (!buf.length) return json(res, 400, { error: 'קובץ ריק' });
      const isPng = buf[0] === 0x89 && buf[1] === 0x50;
      if (!isPng && !(buf[0] === 0xFF && buf[1] === 0xD8)) return json(res, 400, { error: 'הלוגו חייב להיות JPG או PNG' });
      fs.writeFileSync(isPng ? LOGO_PNG : LOGO_JPG, buf); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const buf = await body(req);
      const { rows, total } = await parsePdf(buf);
      const lists = await loadLists(false);
      const sum = rows.reduce((a, r) => a + r.amount, 0);
      return json(res, 200, { rows, total, sum, groups: makeGroups(rows, lists), listsDate: lists.time });
    }
    if (req.method === 'POST' && url.pathname === '/api/refresh-lists') {
      const l = await loadLists(true); return json(res, 200, { gemel: l.gemel.length, pension: l.pension.length });
    }
    if (req.method === 'POST' && url.pathname === '/api/exposure') {
      const { site, id } = JSON.parse((await body(req)).toString());
      const r = site === 'pension' ? await pensionExposure(id) : await gemelExposure(id);
      return json(res, 200, r);
    }
    if (req.method === 'POST' && url.pathname === '/api/build') {
      const cfg = JSON.parse((await body(req)).toString());
      const lp = logoPath(); if (!lp) return json(res, 400, { error: 'לא הועלה לוגו' });
      const buf = await buildDeck({ ...cfg, logo: lp });
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
      return res.end(buf);
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    console.error(e); json(res, 500, { error: String(e.message || e) });
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`האפליקציה פועלת: http://localhost:${PORT}`));
process.on('SIGINT', async () => { await closeBrowser(); process.exit(0); });
