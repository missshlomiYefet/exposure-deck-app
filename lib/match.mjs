// Decides which site a product belongs to and ranks the funds on that site whose name fits best.
const norm = s => s.replace(/["'״׳,()]/g, ' ').replace(/[-–־]/g, ' ').replace(/\s+/g, ' ').trim();
const toks = s => norm(s).split(' ').filter(Boolean);
const STOP = new Set(['מסלול', 'קרן', 'תוכנית', 'קופת', 'קופה', 'של', 'ו']);

export function siteOf(type) {
  if (/תקציבית/.test(type)) return 'none';
  if (/פנסיה/.test(type)) return 'pension';
  if (/השתלמות|גמל|תגמולים|פיצויים|חיסכון|חסכון|קופה מרכזית/.test(type)) return 'gemel';
  return 'none';
}
function typeTokens(type, site) {
  if (site === 'pension') return { must: ['פנסיה'], soft: /מקיפה/.test(type) ? ['מקיפה'] : [] };
  const must = [];
  if (/השתלמות/.test(type)) must.push('השתלמות');
  else if (/גמל להשקעה|להשקעה/.test(type)) must.push('גמל', 'להשקעה');
  else if (/תגמולים/.test(type)) must.push('תגמולים');
  else if (/ילד/.test(type)) must.push('ילד');
  else if (/פיצויים/.test(type)) must.push('פיצויים');
  return { must, soft: [] };
}

export function rank(group, site, funds) {
  const company = toks(group.company)[0];
  const compWords = new Set(toks(group.company));
  const { must, soft } = typeTokens(group.type, site);
  let hint = null, track;
  const target = group.plan.match(/יעד לפרישה\s*(\d{4})/);
  if (site === 'pension' && target) {
    if (+target[1] === 2050) track = ['לבני', '50', 'ומטה'];
    else { track = []; hint = `מסלול "${group.plan}": יש לבחור ידנית את מסלול הגיל המתאים.`; }
  } else {
    const skip = new Set([...compWords, ...must, ...soft, ...STOP, 'להשקעה', 'גמל']);
    track = toks(group.plan).filter(t => !skip.has(t));
  }
  const known = new Set([...compWords, ...must, ...soft, ...track, ...STOP]);
  const scored = [];
  for (const f of funds) {
    const name = f.name.replace(/^\d+\s+/, '');
    const nt = toks(name); const set = new Set(nt);
    if (!set.has(company)) continue;
    if (!must.every(m => set.has(m))) continue;
    const m = track.filter(t => set.has(t)).length;
    const extra = nt.filter(t => !known.has(t)).length;
    const score = 10 * m - 10 * (track.length - m) + soft.filter(t => set.has(t)).length * 2 - extra + (extra === 0 && m === track.length ? 20 : 0);
    scored.push({ id: f.id, name, score, full: m === track.length });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 8);
  let flag = null;
  if (hint) flag = hint;
  else if (!top.length) flag = 'לא נמצאה קופה מתאימה באתר.';
  else if (!top[0].full) flag = 'ההתאמה חלקית, כדאי לבדוק.';
  else if (top[1] && top[0].score - top[1].score < 5) flag = 'יש כמה קופות דומות, כדאי לבדוק.';
  return { candidates: top, selected: hint || !top.length ? '' : top[0].id, flag };
}

export function makeGroups(rows, lists) {
  const map = new Map();
  for (const r of rows) {
    const key = [r.type, r.company, r.plan].map(norm).join('|');
    if (!map.has(key)) map.set(key, { key, type: r.type, company: r.company, plan: r.plan, amounts: [] });
    map.get(key).amounts.push(r.amount);
  }
  return [...map.values()].map(g => {
    const site = siteOf(g.type);
    const res = site === 'none' ? { candidates: [], selected: '', flag: 'סוג המוצר לא נתמך באתרים (למשל ביטוח). אפשר להשאיר בלי נתונים.' } : rank(g, site, lists[site]);
    return { ...g, amount: g.amounts.reduce((a, b) => a + b, 0), site, ...res };
  });
}
