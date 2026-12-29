// Web app: upload a PDF -> confirm fund matches -> fetch exposures -> download a Hebrew deck.
// Local:  node server.mjs  (or start.bat)  -> http://localhost:3456, listens on this computer only.
// Public: PUBLIC_MODE=1 (set in the Dockerfile) -> listens on all interfaces, with request limits.
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { parsePdf } from './lib/pdf.mjs';
import { loadLists } from './lib/lists.mjs';
import { makeGroups } from './lib/match.mjs';
import { gemelExposure, pensionExposure, closeBrowser } from './lib/lookup.mjs';
import { buildDeck } from './lib/deck.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = process.env.PUBLIC_MODE === '1';
const PORT = +process.env.PORT || (PUBLIC ? 3000 : 3456);
const HOST = process.env.HOST || (PUBLIC ? '0.0.0.0' : '127.0.0.1');
const LOGO_JPG = path.join(ROOT, 'data', 'logo.jpg'), LOGO_PNG = path.join(ROOT, 'data', 'logo.png');
// Local convenience only: a logo file in data/ is used when the browser sends none. Never used in public mode.
const localLogo = () => PUBLIC ? null : [LOGO_PNG, LOGO_JPG].filter(fs.existsSync).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const MAX_PDF = 10 * 1024 * 1024, MAX_JSON = 6 * 1024 * 1024;
const body = (req, max) => new Promise((res, rej) => {
  const c = []; let n = 0;
  req.on('data', d => { n += d.length; if (n > max) { rej(new HttpError(413, 'הקובץ גדול מדי')); req.destroy(); } else c.push(d); });
  req.on('end', () => res(Buffer.concat(c))); req.on('error', rej);
});
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

// ---- limits (public mode): per-IP rate limit and a small queue so a few visitors can't exhaust the machine's memory
const hits = new Map();
function rateLimit(req, key, max, windowMs = 10 * 60 * 1000) {
  if (!PUBLIC) return;
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = key + '|' + ip, now = Date.now();
  const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'יותר מדי בקשות. נסו שוב בעוד כמה דקות.');
  arr.push(now); hits.set(k, arr);
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 600000)) hits.delete(k); }, 60000).unref();
function limiter(maxActive, maxQueue = 20) {
  let active = 0; const q = [];
  const next = () => { if (active < maxActive && q.length) { active++; q.shift()(); } };
  return async fn => {
    if (active >= maxActive && q.length >= maxQueue) throw new HttpError(503, 'השרת עמוס כרגע. נסו שוב בעוד דקה.');
    await new Promise(r => { q.push(r); next(); });
    try { return await fn(); } finally { active--; next(); }
  };
}
const lookupSlot = limiter(+process.env.MAX_LOOKUPS || 2), parseSlot = limiter(2), buildSlot = limiter(2);

function logoFromData(dataUrl) {            // data URL sent by the browser -> temp file
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const isPng = buf[0] === 0x89 && buf[1] === 0x50, isJpg = buf[0] === 0xFF && buf[1] === 0xD8;
  if (!isPng && !isJpg) throw new HttpError(400, 'הלוגו חייב להיות JPG או PNG');
  const f = path.join(os.tmpdir(), 'logo-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2) + (isPng ? '.png' : '.jpg'));
  fs.writeFileSync(f, buf); return f;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'GET' && url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, 'public', 'index.html')));
    }
    if (req.method === 'GET' && url.pathname === '/sample.pdf') {
      const f = path.join(ROOT, 'data', 'sample.pdf'); if (PUBLIC || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(fs.readFileSync(f));
    }
    if (req.method === 'GET' && url.pathname === '/logo') {
      const lp = localLogo(); if (!lp) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': lp.endsWith('png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(lp));
    }
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      rateLimit(req, 'parse', 30);
      const buf = await body(req, MAX_PDF);
      return await parseSlot(async () => {
        const { rows, total } = await parsePdf(buf);
        const lists = await loadLists(false);
        const sum = rows.reduce((a, r) => a + r.amount, 0);
        json(res, 200, { rows, total, sum, groups: makeGroups(rows, lists), listsDate: lists.time });
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/refresh-lists') {
      if (PUBLIC) throw new HttpError(403, 'הרשימות מתרעננות אוטומטית בשרת');
      const l = await loadLists(true); return json(res, 200, { gemel: l.gemel.length, pension: l.pension.length });
    }
    if (req.method === 'POST' && url.pathname === '/api/exposure') {
      rateLimit(req, 'exposure', 150);
      const { site, id } = JSON.parse((await body(req, 10_000)).toString());
      if (!(site === 'pension' ? /^(1:)?\d{1,8}$/ : /^\d{1,8}$/).test(String(id))) throw new HttpError(400, 'מזהה קופה לא תקין');
      const r = await lookupSlot(() => site === 'pension' ? pensionExposure(String(id)) : gemelExposure(String(id)));
      return json(res, 200, r);
    }
    if (req.method === 'POST' && url.pathname === '/api/build') {
      rateLimit(req, 'build', 30);
      const { logoData, ...cfg } = JSON.parse((await body(req, MAX_JSON)).toString());
      const tmp = logoFromData(logoData), lp = tmp || localLogo();
      if (!lp) throw new HttpError(400, 'לא הועלה לוגו');
      try {
        const buf = await buildSlot(() => buildDeck({ ...cfg, logo: lp }));
        res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
        return res.end(buf);
      } finally { if (tmp) fs.rm(tmp, () => {}); }
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) json(res, e.code || 500, { error: e instanceof HttpError ? e.message : String(e.message || e) });
  }
});
server.requestTimeout = 5 * 60 * 1000;
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `הפורט ${PORT} תפוס על ידי תוכנה אחרת. סגרו אותה והפעילו שוב.` : e); process.exit(1); });
server.listen(PORT, HOST, () => console.log(`האפליקציה פועלת: http://localhost:${PORT}${PUBLIC ? ' (מצב ציבורי)' : ''}`));
const stop = async () => { await closeBrowser().catch(() => {}); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
