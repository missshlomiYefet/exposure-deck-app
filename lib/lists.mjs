import fs from 'fs';
import { gemelList, pensionList } from './lookup.mjs';
const FILE = new URL('../data/lists.json', import.meta.url);
const MAX_AGE = 30 * 24 * 3600 * 1000;
const VERSION = 2;
let inflight = null;   // visitors arriving together share one download of the fund lists
export function loadLists(force = false) {
  if (!force && fs.existsSync(FILE)) {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (j.v === VERSION && Date.now() - j.time < MAX_AGE) return Promise.resolve(j);
  }
  if (!inflight) {
    inflight = (async () => {
      const j = { v: VERSION, time: Date.now(), gemel: await gemelList(), pension: await pensionList() };
      fs.mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(j));
      return j;
    })().finally(() => { inflight = null; });
  }
  return inflight;
}
