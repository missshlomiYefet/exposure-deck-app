import fs from 'fs';
import { gemelList, pensionList } from './lookup.mjs';
const FILE = new URL('../data/lists.json', import.meta.url);
const MAX_AGE = 30 * 24 * 3600 * 1000;
export async function loadLists(force = false) {
  if (!force && fs.existsSync(FILE)) {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (Date.now() - j.time < MAX_AGE) return j;
  }
  const j = { time: Date.now(), gemel: await gemelList(), pension: await pensionList() };
  fs.writeFileSync(FILE, JSON.stringify(j));
  return j;
}
