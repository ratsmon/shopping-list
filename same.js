// Names of one product that spelling rules can't link (abbreviations, brand spellings, typos).
// Each line: [name to keep, other names...]. The app folds the others into the first on its next open
// (foldDuplicates in app.js: list entries, labels and price move over) and matches them when adding.
// Only list names that are certainly the same product: a merge can't be undone.
import { stripNorm } from './categories.js';
export const SAME = [
];

const KEYS = new Map(SAME.flatMap((names, i) => names.map((n, j) => [stripNorm(n), { key: 's' + i, keep: j === 0 }])));
export function sameKey(name) { return KEYS.get(stripNorm(name))?.key || null; }
export function isKept(name) { return !!KEYS.get(stripNorm(name))?.keep; }
