// Weekly tidy helper: node tools/check-catalog.mjs items.json
// items.json: [{ id, household_id, name, category, created_at }] from the items table.
// Prints, per household, items with no picture of their own, items sharing a picture, and names that may be duplicates.
import fs from 'node:fs';
import { pictureFor } from '../itemicons.js';
import { stripNorm, transKey } from '../categories.js';
import { sameKey } from '../same.js';

function lev(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
    p = c;
  }
  return p[b.length];
}
const items = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const homes = Map.groupBy(items, i => i.household_id);
let n = 0;
for (const list of homes.values()) {
  console.log(`\n== household ${++n}: ${list.length} items`);
  const show = i => `${i.name} [${i.category}, ${String(i.created_at).slice(0, 10)}]`;
  for (const i of list) if (!pictureFor(i)) console.log('NO PICTURE  ', show(i));
  for (const [pic, g] of Map.groupBy(list.filter(i => pictureFor(i)), i => pictureFor(i))) if (g.length > 1) console.log('SHARED', pic, ' ', g.map(show).join(' | '));
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const [x, y] = [list[a], list[b]], [nx, ny] = [stripNorm(x.name), stripNorm(y.name)];
    const near = Math.min(nx.length, ny.length) >= 4 && lev(nx, ny) <= (Math.min(nx.length, ny.length) >= 8 ? 2 : 1);
    const linked = (sameKey(x.name) && sameKey(x.name) === sameKey(y.name)) || (transKey(x.name) && transKey(x.name) === transKey(y.name));
    if (linked) console.log('MERGES ON NEXT OPEN', show(x), '=', show(y));
    else if (near) console.log('MAYBE SAME  ', show(x), '~', show(y));
  }
}
