// Reads the product table (פירוט מוצרים פיננסיים) from the PDF using the position of every text item.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function parsePdf(buffer) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const items = tc.items.filter(t => t.str.trim()).map(t => ({
      s: t.str.trim(), x: t.transform[4], y: t.transform[5], w: t.width, c: t.transform[4] + t.width / 2,
    }));
    const res = tryTable(items);
    if (res) return res;
  }
  throw new Error('לא נמצאה בקובץ טבלת "פירוט מוצרים פיננסיים". ייתכן שהמבנה של הקובץ שונה.');
}

// Brackets in Hebrew PDFs often come out mirrored: "כללי ) מניות (" means "כללי (מניות)".
export const fixBrackets = s => s.replace(/\((\d+)(?![\d)])/g, '$1 (').replace(/\)\s*([^()]*?)\s*\(/g, '($1)').replace(/\s+/g, ' ').trim();

function tryTable(items) {
  const find = (txt, pred = () => true) => items.find(i => i.s.includes(txt) && pred(i));
  const hType = find('סוג המוצר'), hComp = find('חברה מנהלת'), hPlan = find('שם תוכנית ומסלול') || find('שם תוכנית');
  const hAmt = find('צבירה נוכחית');
  if (!hType || !hComp || !hPlan || !hAmt) return null;
  const headY = hType.y;
  const hIdx = items.find(i => i.s === '#' && Math.abs(i.y - headY) < 4);
  const hPlanNo = items.find(i => i.s === 'תוכנית' && Math.abs(i.y - headY) < 4 && i !== hPlan);
  const hFee = find('דמי ניהול', i => Math.abs(i.y - headY) < 4);
  if (!hIdx) return null;
  const cols = [
    ['idx', hIdx.c], ['type', hType.c], ['company', hComp.c], ['plan', hPlan.c],
    ...(hPlanNo ? [['planNo', hPlanNo.c]] : []), ['amount', hAmt.c], ...(hFee ? [['fee', hFee.c]] : []),
  ];
  const colOf = it => cols.reduce((best, c) => Math.abs(it.c - c[1]) < Math.abs(it.c - best[1]) ? c : best)[0];

  // row numbers must run 1, 2, 3...: other numbers further down the page can sit under the "#" column too
  const numbered = items.filter(i => /^\d{1,3}$/.test(i.s) && i.y < headY - 3 && Math.abs(i.c - hIdx.c) < 8)
    .sort((a, b) => b.y - a.y);
  const anchors = [];
  for (const i of numbered) if (!anchors.length || +i.s === +anchors[anchors.length - 1].s + 1) anchors.push(i);
  if (!anchors.length) return null;

  // the table ends at the "סה\"כ" line under the last row
  const last = anchors[anchors.length - 1];
  const lineAt = y => items.filter(i => Math.abs(i.y - y) < 4);
  const totalItem = items.filter(i => i.y < last.y - 4 && i.y > last.y - 80 && /^(סה|נזילה)/.test(i.s))
    .sort((a, b) => b.y - a.y)[0];
  const lastLow = totalItem ? totalItem.y + 6 : last.y - 20;

  const rows = anchors.map((a, k) => {
    const hi = a.y + 6, lo = k + 1 < anchors.length ? anchors[k + 1].y + 6 : lastLow;
    const inRow = items.filter(i => i !== a && i.y <= hi && i.y > lo);
    const by = {}; inRow.forEach(i => (by[colOf(i)] ||= []).push(i));
    const text = col => (by[col] || []).sort((p, q) => q.y - p.y > 3 ? 1 : (p.y - q.y > 3 ? -1 : q.x - p.x)).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();
    const cell = col => fixBrackets(text(col));
    const amtItem = (by.amount || []).find(i => /^[\d,]+(\.\d+)?$/.test(i.s));
    return { idx: +a.s, type: cell('type'), company: cell('company'), plan: cell('plan'), amount: amtItem ? +amtItem.s.replace(/,/g, '') : NaN };
  }).filter(r => r.type && Number.isFinite(r.amount));
  if (!rows.length) return null;

  let total = null;
  if (totalItem) {
    const nums = lineAt(totalItem.y).filter(i => /^\d[\d,]*$/.test(i.s));
    const t = nums.find(i => colOf(i) === 'amount') || nums[0];
    if (t) total = +t.s.replace(/,/g, '');
  }
  return { rows, total };
}
