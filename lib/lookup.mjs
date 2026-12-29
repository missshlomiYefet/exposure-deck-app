// Reads the two Capital Market Authority sites with a headless Chrome/Edge (the same clicks a person would do).
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import os from 'os';
import path from 'path';

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
export function findBrowser() {
  if (process.env.BROWSER_PATH && fs.existsSync(process.env.BROWSER_PATH)) return process.env.BROWSER_PATH;
  const p = CANDIDATES.find(fs.existsSync);
  if (!p) throw new Error('לא נמצא Chrome או Edge במחשב. אפשר להגדיר BROWSER_PATH.');
  return p;
}
let browserPromise = null;
export async function getBrowser() {
  // If the cached browser died (closed by the user, crashed, killed), start a fresh one.
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b && b.connected) return b;
    browserPromise = null;
    try { if (b) await b.close(); } catch {}
  }
  const p = puppeteer.launch({
    executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    userDataDir: path.join(os.tmpdir(), 'exposure-app-profile-' + process.pid + '-' + Date.now()),
  });
  browserPromise = p;
  p.catch(() => { if (browserPromise === p) browserPromise = null; });
  return p;
}
// New page that skips images, fonts and media (the numbers are plain text) to save memory on small servers.
async function newPage() {
  const pg = await (await getBrowser()).newPage();
  await pg.setRequestInterception(true);
  pg.on('request', r => { ['image', 'font', 'media'].includes(r.resourceType()) ? r.abort().catch(() => {}) : r.continue().catch(() => {}); });
  return pg;
}
export async function closeBrowser() { if (browserPromise) { const b = await browserPromise; browserPromise = null; await b.close(); } }

// Runs inside the page (or frame): finds the month header and the two exposure rows.
const EXTRACT = () => {
  const monthRe = /(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר) 20\d\d/;
  const rows = [...document.querySelectorAll('tr')].filter(r => !r.querySelector('tr'))
    .map(r => [...r.cells].map(c => c.innerText.trim().replace(/\s+/g, ' ')));
  const find = label => rows.find(c => c.length >= 8 && c[c.length - 1].includes(label) && c.slice(0, -1).some(x => /%/.test(x)));
  const stocks = find('חשיפה למניות'), fx = find('חשיפה למט');
  if (!stocks || !fx) return null;
  const n = stocks.length - 1;
  let months = (rows.find(c => c.length === stocks.length && c.filter(x => monthRe.test(x)).length >= 6) || []).filter(x => monthRe.test(x));
  if (months.length < 6) {
    months = [...document.querySelectorAll('td,th,span,div')]
      .filter(e => !e.children.length && e.innerText && e.innerText.trim().length < 20 && monthRe.test(e.innerText))
      .map(e => e.innerText.trim()).slice(0, n);
  }
  if (months.length < n) return null;        // monthly report not loaded yet (page still shows the multi-year view)
  const first = row => row.slice(0, -1).findIndex(x => /^-?\d+(\.\d+)?%$/.test(x));
  const i = first(stocks), j = first(fx);
  if (i < 0 || j < 0) return null;
  return { stocks: parseFloat(stocks[i]), fx: parseFloat(fx[j]), month: months[i] };
};

async function waitFor(fn, ms = 45000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = await fn(); if (r) return r; await new Promise(r => setTimeout(r, step)); }
  return null;
}

export async function gemelList() {
  const pg = await newPage();
  try {
    await pg.goto('https://gemelnet.cma.gov.il/views/perutHodshi.aspx?idGuf=880&OCHLUSIYA=1', { waitUntil: 'networkidle2', timeout: 90000 });
    const list = await pg.evaluate(() => [...document.querySelectorAll('#lbxGufimHidden option')].map(o => ({ id: o.value, name: o.text.trim() })));
    return list.filter(x => /^\d+$/.test(x.id) && x.name);
  } finally { await pg.close(); }
}
export async function pensionList() {
  const pg = await newPage();
  try {
    await pg.goto('https://pensyanet.cma.gov.il/Parameters/Index', { waitUntil: 'networkidle2', timeout: 90000 });
    const list = await pg.evaluate(() => jQuery('#funds_multi').data('kendoMultiSelect').dataSource.data().toJSON()
      .filter(d => (d.CategoryName === 'מסלולי קרנות חדשות' || d.CategoryName === 'קרנות חדשות') && !d.IsGroup)
      .map(d => ({ id: (d.CategoryName === 'קרנות חדשות' ? '1:' : '') + String(d.FundID), fundLevel: d.CategoryName === 'קרנות חדשות', name: d.FundName.replace(/\s*\[\d+\]\s*$/, '').trim() })));
    const seen = new Set(); return list.filter(x => !seen.has(x.id) && seen.add(x.id));
  } finally { await pg.close(); }
}

async function gemelExposure1(id) {
  const pg = await newPage();
  try {
    await pg.goto(`https://gemelnet.cma.gov.il/views/perutHodshi.aspx?idGuf=${id}&OCHLUSIYA=1`, { waitUntil: 'networkidle2', timeout: 90000 });
    const year = await pg.evaluate(() => { const o = [...document.querySelectorAll('#ddlbShana option')].find(o => /^\d{4}$/.test(o.text.trim())); return o && o.value; });
    if (!year) throw new Error('לא נמצאה רשימת שנים בדף הקופה');
    await pg.select('#ddlbShana', year);
    await Promise.all([pg.click('#cbDisplay')]);
    const r = await waitFor(async () => { try { return await pg.evaluate(EXTRACT); } catch { return null; } });
    if (!r) throw new Error('לא נמצאו שורות חשיפה בדוח');
    return r;
  } finally { await pg.close(); }
}
async function pensionExposure1(rawId) {
  const [pop, id] = String(rawId).includes(':') ? String(rawId).split(':') : ['1001', String(rawId)];
  const pg = await newPage();
  try {
    await pg.goto(`https://pensyanet.cma.gov.il/Parameters/ExternalReport?populationID=${pop}&entityID=${id}`, { waitUntil: 'networkidle2', timeout: 90000 });
    const r = await waitFor(async () => {
      for (const f of pg.frames()) { try { const x = await f.evaluate(EXTRACT); if (x) return x; } catch {} }
      return null;
    });
    if (!r) throw new Error('לא נמצאו שורות חשיפה בדוח');
    return r;
  } finally { await pg.close(); }
}

// One retry if the browser connection dropped mid-lookup.
const retry = fn => async id => {
  try { return await fn(id); }
  catch (e) { if (/closed|disconnected|Protocol error/i.test(e.message)) { browserPromise = null; return await fn(id); } throw e; }
};
export const gemelExposure = retry(gemelExposure1);
export const pensionExposure = retry(pensionExposure1);
