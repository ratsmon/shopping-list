import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { STR } from './i18n.js';
import { CATEGORIES, CAT, guess, stripNorm, transKey } from './categories.js';
import { itemIcon } from './itemicons.js';
import { sameKey, isKept } from './same.js';
import { drawn, listIcon, iconUrl } from './icons.js';
for (const k of ['trash', 'truck', 'undo']) document.documentElement.style.setProperty('--ic-' + k, iconUrl(k));

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => crypto.randomUUID();
const buzz = (ms = 12) => { try { navigator.vibrate?.(ms); } catch {} };

// ---------- state ----------
const S = {
  lang: localStorage.getItem('lang') || 'he',
  user: null,
  households: [], hid: null, members: [],
  lists: [], listId: null,
  items: new Map(), entries: new Map(),
  filter: new Map(), showDone: localStorage.getItem('showDone') !== '0',
  channel: null,
};
const t = () => STR[S.lang];
const myName = () => localStorage.getItem('displayName') || '';

const pendingJoin = new URLSearchParams(location.search).get('join');
if (pendingJoin) {
  localStorage.setItem('pendingJoin', pendingJoin);
  history.replaceState(null, '', location.pathname + location.hash);
}

function applyTheme() {
  const th = localStorage.getItem('theme') || 'auto', root = document.documentElement;
  if (th === 'auto') delete root.dataset.theme; else root.dataset.theme = th;
  const dark = th === 'dark' || (th === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1d2129' : '#f6f0e1');
}
applyTheme();
// per-device look: blank page instead of ruled notebook, and list text size
function applyLook() {
  const root = document.documentElement, paper = localStorage.getItem('paper'), fs = localStorage.getItem('fontSize');
  if (paper === 'plain') root.dataset.paper = 'plain'; else delete root.dataset.paper;
  if (fs && fs !== 'm') root.dataset.fs = fs; else delete root.dataset.fs;
}
applyLook();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
function applyLang() {
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === 'he' ? 'rtl' : 'ltr';
  document.title = t().appName;
}
applyLang();

// ---------- parsing ----------
export function splitPasted(text) {
  return text.split(/\r?\n|,|،|;|\t/)
    .map(s => s.replace(/^\s*(?:[-*•·▪◦►✔✓☐☑🔲⬜]|\[\s?[xX✓]?\s?\])\s*/u, '').replace(/^\s*\d+[.)]\s+/, '').trim())
    .filter(s => s && !/^[-=_*~#.\s]+$/.test(s) && !/^[-=_*~#]{2,}.*[-=_*~#]{2,}$/.test(s)) // skip separators / "--- section ---"
    ;
}
export function parseLine(s) {
  let name = s.trim(), qty = null, m;
  if ((m = name.match(/^(\d+(?:[.,]\d+)?)\s*[xX×]?\s+(.+)$/))) { qty = m[1]; name = m[2]; }
  else if ((m = name.match(/^(.+?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)$/))) { name = m[1]; qty = m[2]; }
  else if ((m = name.match(/^(.+?)\s+(\d+)$/))) { name = m[1]; qty = m[2]; }
  return { name: name.trim(), qty };
}
function stemWord(w) {
  for (const suf of ['ימ', 'ות', 'ה', 'es', 's']) if (w.length > suf.length + 2 && w.endsWith(suf)) return w.slice(0, -suf.length);
  return w;
}
// same key = same product: ignores plural/singular and word order ("עוף כרעיים" = "כרעיים עוף")
export function dupKey(norm) { return norm.split(' ').filter(Boolean).map(stemWord).sort().join(' '); }
function lev1(a, b) { // is edit distance <= 1
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
function findItem(name) {
  const n = stripNorm(name);
  const all = [...S.items.values()];
  let hit = all.find(it => it.norm === n);
  if (hit) return hit;
  const k = dupKey(n);
  hit = all.find(it => dupKey(it.norm) === k);
  if (hit) return hit;
  const sk = sameKey(name); // listed by hand as the same product
  if (sk) hit = all.find(it => sameKey(it.name) === sk);
  if (hit) return hit;
  if (n.length >= 5) hit = all.find(it => it.norm.length >= 5 && lev1(it.norm, n));
  const tk = !hit && transKey(name); // the same product in the other language
  if (tk) hit = all.find(it => transKey(it.name) === tk);
  return hit || null;
}

// ---------- data ----------
async function loadHouseholds() {
  const { data, error } = await sb.from('household_members').select('household_id, display_name, households(*)').eq('user_id', S.user.id);
  if (error) throw error;
  S.households = data.map(r => r.households).filter(Boolean);
}
async function loadHousehold(hid) {
  if (hid !== S.hid) { S.listId = null; S.filter.clear(); }
  if (hist.undo.at(-1)?.hid !== hid) hist.undo = [], hist.redo = [];
  S.hid = hid; localStorage.setItem('hid', hid);
  await fetchData();
  subscribe();
  mergeDuplicates().catch(e => console.warn('merge failed', e));
  gtSync();
  if (gtReturn) { const v = gtReturn; gtReturn = null; if (v === 'linked') { toast(t().gtLinkedToast); gtSheet({ pick: true }); } else toast(v === 'cancel' ? t().gtCancelled : t().error); }
}
// Fold duplicate known items (plural/singular, word order) into one, moving their list entries.
async function mergeDuplicates() {
  if (S.demo) return;
  histMuted = true; // housekeeping, not something the user did
  try { foldDuplicates(); } finally { histMuted = false; }
}
function foldDuplicates() {
  // same product = same dupKey, the same product in the other language (transKey), or listed in same.js: join them all
  const keysOf = it => [dupKey(it.norm), transKey(it.name), sameKey(it.name)].filter(Boolean);
  const groups = new Map(), groupOf = new Map();
  for (const it of S.items.values()) {
    const keys = keysOf(it);
    const found = [...new Set(keys.map(k => groupOf.get(k)).filter(Boolean))];
    const g = found[0] || []; if (!found.length) groups.set(it.id, g);
    for (const o of found.slice(1)) { g.push(...o); groups.forEach((v, k) => { if (v === o) groups.delete(k); }); }
    g.push(it);
    for (const x of g) for (const k of keysOf(x)) groupOf.set(k, g);
  }
  const entriesOf = id => [...S.entries.values()].filter(e => e.item_id === id);
  const score = it => { const es = entriesOf(it.id); return (isKept(it.name) ? 1e6 : 0) + (es.some(e => e.status !== 'done') ? 1000 : 0) + es.length * 10 - it.name.length / 100; };
  let changed = false;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : 1)); // deterministic, so two devices pick the same winner
    const [win, ...losers] = g;
    for (const lo of losers) {
      for (const e of entriesOf(lo.id)) {
        const twin = [...S.entries.values()].find(x => x.list_id === e.list_id && x.item_id === win.id);
        if (twin) {
          if (twin.status === 'done' && e.status !== 'done') setEntry(twin, { status: e.status });
          if (S.entryLabels && (e.labels || []).some(x => !(twin.labels || []).includes(x))) change('entries', twin, { labels: [...new Set([...(twin.labels || []), ...e.labels])] });
          S.entries.delete(e.id); remove('entries', [e]);
        } else change('entries', e, { item_id: win.id });
      }
      const labels = [...new Set([...(win.labels || []), ...(lo.labels || [])])];
      if (labels.length !== (win.labels || []).length) change('items', win, { labels });
      if (win.price == null && lo.price != null) change('items', win, { price: lo.price, price_info: lo.price_info ?? null });
      S.items.delete(lo.id); remove('items', [lo]);
      changed = true;
    }
  }
  if (changed) render();
}
async function fetchData() {
  const hid = S.hid;
  const [l, i, e, m, probe] = await Promise.all([
    sb.from('lists').select('*').eq('household_id', hid).order('created_at'),
    sb.from('items').select('*').eq('household_id', hid),
    sb.from('entries').select('*').eq('household_id', hid),
    sb.from('household_members').select('user_id, display_name').eq('household_id', hid),
    sb.from('entries').select('labels').limit(1),
  ]);
  for (const r of [l, i, e, m]) if (r.error) throw r.error;
  setEntryLabels(!probe.error);
  if (hid !== S.hid) return;
  if (S.demo) { S._demoMissed = true; return; } // the tour is showing its sample list: fetch again when it ends
  S.lists = l.data; S.members = m.data;
  S.items = new Map(i.data.map(x => [x.id, x]));
  S.entries = new Map(e.data.map(x => [x.id, x]));
  overlayOutbox();
  if (!S.lists.some(x => x.id === S.listId)) S.listId = (S.lists.find(x => x.is_default) || S.lists[0])?.id || null;
}
// Labels live on the item's row in each list (entries.labels), so one item can carry different labels
// in different lists. Until the database has that column, fall back to the old per-item labels.
S.entryLabels = localStorage.getItem('entryLabels') === '1';
function setEntryLabels(on) { S.entryLabels = on; localStorage.setItem('entryLabels', on ? '1' : '0'); }
function labelsOf(e) { return (S.entryLabels ? e.labels : S.items.get(e.item_id)?.labels) || []; }
// every label used anywhere in the household, for suggestions
function knownLabels() { return [...new Set(S.entryLabels ? [...S.entries.values()].flatMap(e => e.labels || []) : [...S.items.values()].flatMap(i => i.labels || []))]; }
// ---------- prices ----------
// items.price is the price of one unit; items.price_info says where it came from ({ store, size, url, at })
// and is empty for a price typed in by hand. Until the database has the column, prices stay out of the UI.
const hasPrices = () => [...S.items.values()].some(i => 'price' in i);
const showPrices = () => localStorage.getItem('showPrices') === '1'; // on the main list; per device, off by default
const money = n => '₪' + Number(n).toFixed(2);
// "500 גרם", "1.5 ליטר", "3×400 גרם" → grams (or ml); null when it isn't a weight or volume
function grams(txt) {
  const m = String(txt || '').replace(/,/g, '.').match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(ק["״']{0,2}ג|קילו|kg|ליטר|liter|litre|l(?![a-z])|גרם|גר|ג['׳]|gr|g(?![a-z])|מ["״']{0,2}ל|ml)/i);
  return m && (+m[1] || 1) * m[2] * (/^(ק|k|l)/i.test(m[3]) ? 1000 : 1);
}
// single units inside one priced pack: "3×400 גרם" → 3
const packOf = it => +(String(it?.price_info?.size || '').match(/^(\d+)\s*[x×]/i)?.[1] || 1);
const PACK_WORD = /^(מארז|חביל|אריז|שלישי|רביעי|שישי|pack|case|box)/i;
// How many priced units (packs) to pay for. "2" and "3 קופסאות" count single units, a range counts its top
// ("1–2" → 2), and both counts and weights are rounded up to whole packs when the pack size is known:
// 6 cans sold in threes are 2 packs. "2 מארזים" already counts packs. Anything else is one.
function units(qty, it) {
  const q = String(qty || '').trim().replace(/(\d),(\d)/g, '$1.$2');
  const m = q.match(/(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(.*)/); if (!m) return 1;
  const n = +(m[2] || m[1]);
  if (grams(n + ' ' + m[3].split(/\s/)[0])) { const pack = grams(it?.price_info?.size); return pack ? Math.max(1, Math.ceil(grams(n + ' ' + m[3]) / pack - 1e-9)) : 1; }
  return /^(ס["״']{0,2}מ|cm|%)/i.test(m[3]) ? 1 : packOf(it) > 1 && n && !PACK_WORD.test(m[3]) ? Math.ceil(n / packOf(it) - 1e-9) : n;
}
// what an entry costs under a label; a price checked at one store doesn't count for another store's label
function costOf(e, label) {
  const it = S.items.get(e.item_id);
  if (it?.price == null || (it.price_info?.store && it.price_info.store !== label)) return null;
  return it.price * units(e.qty, it);
}
const shortDate = d => new Date(d).toLocaleDateString(S.lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short' });
function memberName(id) { return S.members.find(m => m.user_id === id)?.display_name || t().someone; }

function subscribe() {
  const old = S.channel; S.channel = null;
  if (old) sb.removeChannel(old);
  const f = `household_id=eq.${S.hid}`;
  S.channel = sb.channel('hh-' + S.hid + '-' + Date.now())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'entries', filter: f }, p => onEntry(p.new, null))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'entries', filter: f }, p => onEntry(p.new, S.entries.get(p.new.id)))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'entries' }, p => { if (S.entries.delete(p.old.id)) render(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: f }, p => { if (p.new?.id) { S.items.set(p.new.id, p.new); render(); } })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'items' }, p => { if (S.items.delete(p.old.id)) render(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lists', filter: f }, p => {
      if (p.new?.id) { const i = S.lists.findIndex(x => x.id === p.new.id); i >= 0 ? (S.lists[i] = p.new) : S.lists.push(p.new); if (p.new.is_default) S.lists.forEach(x => { if (x.id !== p.new.id) x.is_default = false; }); render(); }
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'households', filter: `id=eq.${S.hid}` }, p => {
      const h = S.households.find(x => x.id === p.new.id); if (!h || S.dragging) return;
      const mine = S.outbox.some(o => o.t === 'households' && o.id === h.id); if (mine) return; // our own edit is still on its way
      Object.assign(h, p.new); render();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'lists' }, p => {
      const i = S.lists.findIndex(x => x.id === p.old.id);
      if (i >= 0) { S.lists.splice(i, 1); if (S.listId === p.old.id) S.listId = (S.lists.find(x => x.is_default) || S.lists[0])?.id; render(); }
    })
    .subscribe(status => onStatus(ch, status));
  const ch = S.channel;
}
let downTimer = null;
function setOffline(v) { if (S.offline !== v) { S.offline = v; renderSync(); } }
function onStatus(ch, status) {
  if (ch !== S.channel) return; // an old channel we replaced
  if (status === 'SUBSCRIBED') {
    clearTimeout(downTimer); downTimer = null; setOffline(false);
    if (S._needSync) { S._needSync = false; refresh(); }
    return;
  }
  // CHANNEL_ERROR / TIMED_OUT / CLOSED: realtime retries by itself; only speak up if it stays down
  S._needSync = true;
  if (!downTimer) downTimer = setTimeout(() => {
    downTimer = null;
    if (S.channel?.state !== 'joined') { setOffline(true); subscribe(); }
  }, 6000);
}
async function refresh() { if (S.demo) { S._demoMissed = true; return; } if (!S.hid || !S.authed) return; try { await flush(); await fetchData(); render(); await mergeDuplicates(); } catch (e) { console.warn('refresh failed', e); } }
function wake() {
  if (!S.authed) { if (S.user && navigator.onLine !== false) reauth(); return; }
  flush();
  if (!S.hid) return;
  refresh();
  if (S.channel?.state !== 'joined') subscribe();
  gtSync();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); else saveSnap(); });
window.addEventListener('online', wake);
window.addEventListener('offline', () => setOffline(true));
window.addEventListener('pagehide', saveSnap);

async function ensureMember(id) {
  if (!id || S.members.some(m => m.user_id === id)) return;
  const { data } = await sb.from('household_members').select('user_id, display_name').eq('household_id', S.hid);
  if (data) S.members = data;
}
async function onEntry(row, prev) {
  await ensureMember(row.updated_by);
  const local = S.entries.get(row.id);
  if (local && local._v && new Date(local.updated_at) > new Date(row.updated_at)) return; // stale echo
  S.entries.set(row.id, row);
  if (row.updated_by && row.updated_by !== S.user.id && row.list_id === S.listId) {
    const it = S.items.get(row.item_id);
    if (it && prev && prev.status !== 'done' && row.status === 'done') groupToast('ticked', row.updated_by, it.name);
    else if (it && !prev) groupToast('addedBy', row.updated_by, it.name);
  }
  render();
}

// Several changes from the same person in a short burst (e.g. a pasted list) become one pop-up.
const bursts = new Map();
function groupToast(kind, who, name) {
  const k = kind + who; let b = bursts.get(k);
  if (!b) bursts.set(k, b = { names: [] });
  b.names.push(name); clearTimeout(b.timer);
  b.timer = setTimeout(() => {
    bursts.delete(k);
    const n = b.names.length, w = memberName(who);
    toast(n === 1 ? t()[kind](w, b.names[0]) : t()[kind + 'Many'](w, n));
  }, 900);
}

async function run(q) { const { data, error } = await q; if (error) { console.error(error); toast(t().error); throw error; } return data; }

// ---------- offline outbox ----------
// Every write is applied locally first, then queued here and sent in order. The queue survives
// restarts (localStorage), so edits made offline are replayed when the connection is back.
// Replays that are no longer fresh are merged with whatever others changed meanwhile:
//  - a field someone else changed since we last saw it keeps their value (entries: the later edit wins),
//  - labels are merged as sets,
//  - two people adding the same thing end up with one item / one entry,
//  - an offline delete doesn't remove a row someone else touched after it.
const COLS = {
  items: ['id', 'household_id', 'name', 'norm', 'category', 'labels', 'price', 'price_info', 'buy_count', 'last_bought_at', 'last_bought_by'], // the last five only when an erased item is put back
  entries: ['id', 'list_id', 'item_id', 'household_id', 'status', 'qty', 'note', 'labels'],
  lists: ['id', 'household_id', 'name', 'emoji', 'is_default'],
  households: ['id', 'name', 'cat_order'],
};
const OUTBOX = () => 'outbox-' + (S.user?.id || '');
S.outbox = [];
const saveOutbox = () => { try { localStorage.setItem(OUTBOX(), JSON.stringify(S.outbox.map(({ busy, ...o }) => o))); } catch {} };
const loadOutbox = () => { try { S.outbox = JSON.parse(localStorage.getItem(OUTBOX()) || '[]'); } catch { S.outbox = []; } };
const cols = (t, r) => Object.fromEntries(COLS[t].filter(k => k in r && !(t === 'entries' && k === 'labels' && !S.entryLabels)).map(k => [k, r[k] ?? (k === 'labels' ? [] : null)]));
const norm0 = v => (v === undefined || v === '' ? null : v);
const same = (a, b) => JSON.stringify(norm0(a)) === JSON.stringify(norm0(b));
const fresh = op => !op.off && !op.tries && Date.now() - op.at < 8000;

function enqueue(op) {
  if (S.demo) return; // the tour's sample list never reaches the server
  op.at = Date.now(); op.tries = 0; op.qid = uid();
  op.off = navigator.onLine === false || !!S.offline || !S.authed; // made while offline: merge carefully on replay
  const idle = S.outbox.filter(o => !o.busy);
  if (op.k === 'upd') {
    const ins = idle.find(o => o.k === 'ins' && o.t === op.t && o.rows.some(r => r.id === op.id));
    if (ins) { Object.assign(ins.rows.find(r => r.id === op.id), cols(op.t, op.patch)); return kick(); }
    const prev = idle.findLast(o => o.k === 'upd' && o.t === op.t && o.id === op.id);
    if (prev) { prev.base = { ...op.base, ...prev.base }; Object.assign(prev.patch, op.patch); prev.at = op.at; prev.off ||= op.off; return kick(); }
  }
  if (op.k === 'del') {
    // deleting something that never reached the server: just forget the queued insert/updates
    const ids = new Set(op.ids), unsent = new Set();
    S.outbox = S.outbox.filter(o => o.busy || !(o.t === op.t && o.k === 'upd' && ids.has(o.id)));
    for (const o of S.outbox) if (!o.busy && o.k === 'ins' && o.t === op.t) o.rows = o.rows.filter(r => (ids.has(r.id) ? (unsent.add(r.id), false) : true));
    S.outbox = S.outbox.filter(o => o.busy || o.k !== 'ins' || o.rows.length);
    op.ids = op.ids.filter(id => !unsent.has(id));
  }
  if (op.k !== 'del' || op.ids.length) S.outbox.push(op);
  kick();
}
function kick() { saveOutbox(); flush(); }

// Public helpers used by the UI. They change local state right away.
function change(table, row, patch) {
  const base = Object.fromEntries(Object.keys(patch).map(k => [k, row[k] ?? null]));
  record({ k: 'upd', t: table, id: row.id, patch: { ...patch }, base });
  const now = table === 'entries' ? { updated_at: new Date().toISOString(), updated_by: S.user.id, _v: 1 } : {};
  const live = rowOf(table, row.id); // realtime may have swapped in a newer object while a sheet held on to this one
  for (const x of new Set([row, live])) if (x) Object.assign(x, patch, now);
  enqueue({ k: 'upd', t: table, id: row.id, patch: { ...patch }, base });
}
function insert(table, rows) {
  if (!rows.length) return;
  record({ k: 'ins', t: table, ids: rows.map(r => r.id) });
  enqueue({ k: 'ins', t: table, rows: rows.map(r => cols(table, r)) });
}
function remove(table, rows) {
  if (!rows.length) return;
  record({ k: 'del', t: table, rows: rows.map(r => ({ ...r })) });
  enqueue({ k: 'del', t: table, ids: rows.map(r => r.id) });
}

function setEntry(e, patch) { change('entries', e, patch); render(); }

// ---------- undo / redo (Ctrl+Z, and the undo button on toasts) ----------
// change/insert/remove note what they did here. Everything written by one user action (one synchronous
// run) is one step. Undoing writes the opposite through the same helpers, which makes the redo step.
// Only our own edits are recorded, and a value someone else changed since is left alone.
const hist = { undo: [], redo: [] };
const movedIds = new Map(); // our id → the server's, when an add turned out to be a duplicate
let histInto = 'undo', histOpen = null, histMuted = false;
const lastStep = () => hist.undo.at(-1);
const rowOf = (table, id) => (table === 'items' ? S.items.get(id) : table === 'entries' ? S.entries.get(id) : (table === 'lists' ? S.lists : S.households).find(x => x.id === id));
function record(op) {
  if (S.demo || histMuted) return;
  if (op.k === 'upd' && Object.keys(op.patch).every(k => same(op.patch[k], op.base[k]))) return;
  if (!histOpen) {
    const step = histOpen = { hid: S.hid, listId: S.listId, ops: [] };
    hist[histInto].push(step);
    if (hist[histInto].length > 100) hist[histInto].shift();
    if (histInto === 'undo') hist.redo = [];
    queueMicrotask(() => { if (histOpen === step) histOpen = null; });
  }
  histOpen.ops.push(op);
}
// writes the opposite of one recorded change; does nothing where it no longer applies
function invert(op) {
  if (op.k === 'upd') {
    const row = rowOf(op.t, movedIds.get(op.id) || op.id); if (!row) return;
    const patch = {};
    for (const k of Object.keys(op.patch)) if (same(row[k], op.patch[k])) patch[k] = op.base[k] ?? (k === 'labels' ? [] : k === 'is_default' ? false : null);
    if (Object.keys(patch).length) change(op.t, row, patch);
    return;
  }
  if (op.k === 'ins') {
    const has = f => [...S.entries.values()].some(f);
    const rows = op.ids.map(id => rowOf(op.t, id)).filter(x => x && (op.t === 'entries' ? !x.updated_by || x.updated_by === S.user.id
      : op.t === 'items' ? !has(e => e.item_id === x.id)
      : S.lists.length > 1 && !has(e => e.list_id === x.id)));
    if (op.t === 'lists') S.lists = S.lists.filter(l => !rows.includes(l));
    else rows.forEach(x => S[op.t].delete(x.id));
    return remove(op.t, rows);
  }
  const rows = op.rows.map(x => (op.t === 'entries' ? { ...x, item_id: movedIds.get(x.item_id) || x.item_id, updated_by: S.user.id, updated_at: new Date().toISOString(), _v: 1 } : { ...x })).filter(x => !rowOf(op.t, x.id) && (op.t === 'entries'
    ? S.items.has(x.item_id) && S.lists.some(l => l.id === x.list_id) && ![...S.entries.values()].some(e => e.list_id === x.list_id && e.item_id === x.item_id)
    : op.t !== 'items' || ![...S.items.values()].some(i => i.norm === x.norm)));
  if (op.t === 'lists') { S.lists.push(...rows); S.lists.sort((a, b) => (Date.parse(a.created_at) || Infinity) - (Date.parse(b.created_at) || Infinity) || 0); }
  else rows.forEach(x => S[op.t].set(x.id, x));
  insert(op.t, rows);
}
// returns false when there was nothing left to undo in it
function playStep(from, step) {
  const i = hist[from].indexOf(step);
  if (i < 0 || S.demo || step.hid !== S.hid) return false;
  hist[from].splice(i, 1);
  histInto = from === 'undo' ? 'redo' : 'undo'; histOpen = null;
  const redo = hist.redo;
  try { [...step.ops].reverse().forEach(invert); } finally { histInto = 'undo'; }
  if (from === 'redo') hist.redo = redo; // redoing one step keeps the rest
  const done = histOpen; histOpen = null;
  const was = S.listId;
  if (done) { done.listId = step.listId; if (S.lists.some(l => l.id === step.listId)) S.listId = step.listId; } // show the list it happened on
  if (!S.lists.some(l => l.id === S.listId)) S.listId = (S.lists.find(l => l.is_default) || S.lists[0])?.id || null;
  if (S.listId !== was) S.filter.clear();
  document.querySelector('.alldone')?.remove();
  render(); refreshSheet();
  if (done) [...new Set(done.ops.filter(o => o.t === 'entries').flatMap(o => o.id || o.ids || []))].forEach(flash);
  return !!done;
}
const undoButton = step => ({ label: t().undo, fn: () => playStep('undo', step) });
// Sheets that can be redrawn after an undo. The others (paste preview, menu, export…) keep the shortcut off.
const canRefresh = w => !!(w.firstChild.dataset.item || w._onReveal || $('.lists, .corder', w));
function refreshSheet() {
  const w = topWrap(); if (!w) return;
  const { item, entry } = w.firstChild.dataset;
  if (item) {
    if (S.items.has(item) && (!entry || S.entries.has(entry))) itemSheetSwap(item, entry);
    else { w._onClose = null; closeSheet(); }
  } else if (w._onReveal) w._onReveal();
  else if ($('.lists', w)) listsSheet({ instant: true });
  else if ($('.corder', w)) orderSheet({ instant: true });
}
// names of the products a step touched, as far as they're on hand right now
function stepNames(step) {
  return step.ops.filter(o => o.t === 'items' || o.t === 'entries').flatMap(o => (o.rows || (o.ids || [o.id]).map(id => rowOf(o.t, id)))
    .map(r => r && (o.t === 'items' ? r : S.items.get(r.item_id))?.name)).filter(Boolean);
}
function undoKey(from) {
  const w = topWrap();
  if (!S.hid || S.demo || S.dragging || (w && !canRefresh(w))) return false;
  if (w?.firstChild.dataset.item) w._onClose?.(); // edits still sitting in the open item sheet are the latest step
  while (hist[from].length) {
    const step = hist[from].at(-1), before = stepNames(step);
    if (!playStep(from, step)) { hist[from] = hist[from].filter(x => x !== step); continue; }
    const names = new Set([...before, ...stepNames(step)]);
    toast(t()[from === 'undo' ? 'undone' : 'redone'](names.size === 1 ? [...names][0] : ''));
    return true;
  }
  return false;
}

let flushing = null, retryT = null, retryMs = 2000;
function flush() {
  if (flushing) return flushing;
  flushing = (async () => {
    let merged = false;
    while (S.outbox.length && S.authed && navigator.onLine !== false) {
      const op = S.outbox[0]; op.busy = true;
      try {
        if (await send(op)) merged = true;
        if (op.t === 'entries') gtDirty = true;
        S.outbox.shift(); saveOutbox(); retryMs = 2000;
        if (S.offline && S.channel?.state === 'joined') setOffline(false);
      } catch (err) {
        op.busy = false;
        if (transient(err)) {
          op.tries++; saveOutbox();
          if (err.status === 401 || /JWT/i.test(err.message)) sb.auth.refreshSession().catch(() => {});
          clearTimeout(retryT); retryT = setTimeout(flush, retryMs); retryMs = Math.min(retryMs * 2, 60000);
          if (!err.status) setOffline(true);
          break;
        }
        console.warn('sync: dropped', op, err);
        if (fresh(op)) toast(t().error);
        S.outbox.shift(); saveOutbox(); merged = true;
      }
    }
    renderSync();
    if (gtDirty && !S.outbox.length) { gtDirty = false; gtPush(); }
    if (merged && !S.outbox.length) refresh();
  })().finally(() => { flushing = null; });
  return flushing;
}
const transient = err => !err.status || err.status === 401 || err.status === 408 || err.status === 429 || err.status >= 500;
function ok(res) {
  if (res.error) throw Object.assign(new Error(res.error.message), { code: res.error.code, status: res.status });
  return res.data;
}

// returns true when it had to merge with someone else's changes (caller then refreshes)
async function send(op) {
  const fromStale = !fresh(op);
  if (op.k === 'ins') {
    if (op.t === 'lists' || op.rows.length === 1) return insertRows(op, op.rows);
    try { ok(await sb.from(op.t).insert(op.rows)); return false; }
    catch (err) { if (err.code !== '23505') throw err; return insertRows(op, op.rows); } // a duplicate somewhere: go row by row
  }
  if (op.k === 'del') {
    let ids = op.ids;
    if (fromStale && op.t === 'entries') { // keep rows someone else changed after our delete
      const rows = ok(await sb.from('entries').select('id, updated_at, updated_by').in('id', ids));
      ids = rows.filter(r => r.updated_by === S.user.id || Date.parse(r.updated_at) <= op.at).map(r => r.id);
      if (ids.length < op.ids.length) { if (ids.length) ok(await sb.from('entries').delete().in('id', ids)); return true; }
    }
    if (ids.length) ok(await sb.from(op.t).delete().in('id', ids));
    return false;
  }
  // update
  if (!fromStale) { ok(await sb.from(op.t).update(op.patch).eq('id', op.id)); return false; }
  const cur = ok(await sb.from(op.t).select('*').eq('id', op.id).maybeSingle());
  if (!cur) return true; // deleted meanwhile
  const theirsLater = cur.updated_at && cur.updated_by !== S.user.id && Date.parse(cur.updated_at) > op.at;
  const patch = {}; let conflict = false;
  for (const [k, mine] of Object.entries(op.patch)) {
    const base = op.base[k], theirs = cur[k];
    if (same(theirs, mine)) continue;
    if (same(theirs, base)) { patch[k] = mine; continue; } // only we changed it
    conflict = true;
    if (k === 'labels') { const add = (mine || []).filter(x => !(base || []).includes(x)), del = (base || []).filter(x => !(mine || []).includes(x)); patch[k] = [...new Set([...(theirs || []), ...add])].filter(x => !del.includes(x)); }
    else if (op.t === 'entries' && !theirsLater) patch[k] = mine; // our edit is the later one
    // otherwise keep theirs
  }
  if (Object.keys(patch).length) {
    try { ok(await sb.from(op.t).update(patch).eq('id', op.id)); }
    catch (err) { if (err.code === '23505') return true; throw err; } // e.g. renamed into an existing item
  }
  return conflict;
}

async function insertRows(op, rows) {
  let merged = false;
  for (const row of rows) {
    try { ok(await sb.from(op.t).insert(row)); continue; }
    catch (err) {
      if (err.code === '23503') { merged = true; continue; } // its list/item is gone
      if (err.code !== '23505') throw err;
    }
    merged = true;
    if (op.t === 'items') { // someone added the same product: use theirs
      const ex = ok(await sb.from('items').select('*').eq('household_id', row.household_id).eq('norm', row.norm).maybeSingle());
      if (ex && ex.id !== row.id) {
        remapItem(row.id, ex);
        const labels = [...new Set([...(ex.labels || []), ...(row.labels || [])])];
        if (labels.length !== (ex.labels || []).length) ok(await sb.from('items').update({ labels }).eq('id', ex.id));
      }
    } else if (op.t === 'entries') { // the same product was added to the same list
      const ex = ok(await sb.from('entries').select('*').eq('list_id', row.list_id).eq('item_id', row.item_id).maybeSingle());
      if (!ex || ex.id === row.id) continue; // it was our own insert after all
      remapEntry(row.id, ex);
      const patch = {};
      const tickedAfter = ex.updated_by !== S.user.id && Date.parse(ex.updated_at) > op.at;
      if (ex.status !== 'needed' && row.status === 'needed' && !tickedAfter) patch.status = 'needed';
      if (row.qty && !same(row.qty, ex.qty) && !tickedAfter) patch.qty = row.qty;
      if (row.note && !ex.note) patch.note = row.note;
      if ((row.labels || []).some(x => !(ex.labels || []).includes(x))) patch.labels = [...new Set([...(ex.labels || []), ...row.labels])];
      if (Object.keys(patch).length) ok(await sb.from('entries').update(patch).eq('id', ex.id));
    }
  }
  return merged;
}

// our local id turned out to be a duplicate of a row on the server: point everything at theirs
function remapItem(from, to) {
  if (!S.items.has(to.id)) S.items.set(to.id, to);
  S.items.delete(from); movedIds.set(from, to.id);
  for (const e of S.entries.values()) if (e.item_id === from) e.item_id = to.id;
  for (const o of S.outbox) {
    if (o.k === 'ins' && o.t === 'entries') o.rows.forEach(r => { if (r.item_id === from) r.item_id = to.id; });
    if (o.t === 'items') { if (o.id === from) o.id = to.id; if (o.ids) o.ids = o.ids.map(x => (x === from ? to.id : x)); }
    if (o.k === 'upd' && o.t === 'entries' && o.patch.item_id === from) o.patch.item_id = to.id;
  }
  saveOutbox(); render();
}
function remapEntry(from, to) {
  const mine = S.entries.get(from); S.entries.delete(from); movedIds.set(from, to.id);
  S.entries.set(to.id, { ...to, ...(mine && mine.status === 'needed' ? { status: 'needed', qty: mine.qty || to.qty } : {}) });
  for (const o of S.outbox) if (o.t === 'entries') {
    if (o.id === from) o.id = to.id;
    if (o.ids) o.ids = o.ids.map(x => (x === from ? to.id : x));
    if (o.k === 'ins') o.rows = o.rows.filter(r => r.id !== from);
  }
  S.outbox = S.outbox.filter(o => o.k !== 'ins' || o.rows.length || o.busy);
  saveOutbox(); render();
}

// re-apply queued edits on top of freshly fetched server data, so nothing "jumps back"
function overlayOutbox() {
  for (const o of S.outbox) {
    if (o.t === 'households') { const h = S.households.find(x => x.id === o.id); if (h && o.k === 'upd') Object.assign(h, o.patch); continue; }
    if (o.t === 'lists') {
      if (o.k === 'ins') o.rows.forEach(r => { if (!S.lists.some(l => l.id === r.id)) S.lists.push({ ...r }); });
      if (o.k === 'upd') { const l = S.lists.find(x => x.id === o.id); if (l) Object.assign(l, o.patch); }
      if (o.k === 'del') S.lists = S.lists.filter(l => !o.ids.includes(l.id));
      continue;
    }
    const m = o.t === 'items' ? S.items : S.entries;
    if (o.k === 'ins') o.rows.forEach(r => {
      if (m.has(r.id)) return;
      if (o.t === 'items') { const ex = [...S.items.values()].find(i => i.norm === r.norm); if (ex) return remapItem(r.id, ex); }
      if (o.t === 'entries') { const ex = [...S.entries.values()].find(e => e.list_id === r.list_id && e.item_id === r.item_id); if (ex) return remapEntry(r.id, ex); }
      m.set(r.id, { ...r, updated_by: S.user.id, updated_at: new Date(o.at).toISOString(), _v: 1 });
    });
    if (o.k === 'upd') { const r = m.get(o.id); if (r) Object.assign(r, o.patch); }
    if (o.k === 'del') o.ids.forEach(id => m.delete(id));
  }
}

async function addTexts(texts, { quiet = false } = {}) {
  const newItems = [], newEntries = [], revived = [];
  let skipped = 0; const seen = new Set();
  for (const raw of texts) { // typed text, or { name, qty } already told apart
    const { name, qty } = typeof raw === 'string' ? parseLine(raw) : raw;
    if (!name) continue;
    let it = findItem(name) || newItems.find(x => x.norm === stripNorm(name));
    if (!it) {
      it = { id: uid(), household_id: S.hid, name, norm: stripNorm(name), category: guess(name).category, labels: [] };
      newItems.push(it); S.items.set(it.id, it);
    }
    if (seen.has(it.id)) { skipped++; continue; }
    seen.add(it.id);
    const ex = [...S.entries.values()].find(e => e.list_id === S.listId && e.item_id === it.id);
    if (ex) {
      if (ex.status === 'needed') { skipped++; flash(ex.id); if (qty && qty !== ex.qty) revived.push([ex, { qty }]); continue; }
      revived.push([ex, { status: 'needed', ...(qty ? { qty } : {}) }]);
    } else {
      const e = { id: uid(), list_id: S.listId, item_id: it.id, household_id: S.hid, status: 'needed', qty, note: null, updated_by: S.user.id, updated_at: new Date().toISOString(), _v: 1 };
      newEntries.push(e); S.entries.set(e.id, e);
    }
  }
  const n = newEntries.length + revived.filter(([, p]) => p.status).length;
  render();
  revived.forEach(([e, p]) => setEntry(e, p));
  insert('items', newItems);
  insert('entries', newEntries);
  if (!quiet) {
    if (texts.length > 1) toast(skipped ? t().addedSkipped(n, skipped) : t().added(n));
    else if (skipped && !n) toast(t().alreadyOn);
  }
  if (n) { buzz(); newEntries.forEach(e => flash(e.id)); }
}

// ---------- rendering ----------
const app = $('#app');
function render() {
  if (S.dragging) { S._missed = true; return; } // redraw once the drag ends
  if (!S.user) return renderLogin();
  if (!S.hid) return renderOnboarding();
  const list = S.lists.find(l => l.id === S.listId);
  const entries = [...S.entries.values()].filter(e => e.list_id === S.listId && S.items.has(e.item_id));
  // filter pills for every label on this list, checked items included, so a label can be browsed for things to buy again
  const allLabels = [...new Set(entries.flatMap(labelsOf))].sort();
  for (const l of [...S.filter.keys()]) if (!allLabels.includes(l)) S.filter.delete(l);
  // each label filter is 'only' (show just items with it) or 'hide' (leave its items out)
  const onlyF = [...S.filter].filter(([, m]) => m === 'only').map(([l]) => l), hideF = [...S.filter].filter(([, m]) => m === 'hide').map(([l]) => l);
  const passes = e => { const ls = labelsOf(e); return (!onlyF.length || ls.some(l => onlyF.includes(l))) && !ls.some(l => hideF.includes(l)); };
  const vis = entries.filter(passes);
  const showDone = S.showDone || onlyF.length > 0; // filtering to a label always shows its checked items too
  const needed = vis.filter(e => e.status === 'needed'), pending = vis.filter(e => e.status === 'pending'), done = vis.filter(e => e.status === 'done');
  const byName = (a, b) => S.items.get(a.item_id).name.localeCompare(S.items.get(b.item_id).name, S.lang);
  const catOf = e => { const c = S.items.get(e.item_id).category; return CAT[c] ? c : 'other'; };
  const groups = catOrder().map(c => ({ c, es: needed.filter(e => catOf(e) === c.id).sort(byName) })).filter(g => g.es.length);
  const waiting = l => entries.filter(e => e.status === 'needed' && labelsOf(e).includes(l)).length;

  const prevScroll = $('#scroller')?.scrollTop || 0;
  const focused = document.activeElement?.id === 'addInput';
  const draft = $('#addInput')?.value || '';
  app.innerHTML = `
    <header class="top">
      <button class="list-pill" data-act="lists"><span class="em">${listIcon(list?.emoji, esc)}</span><span>${esc(list?.name || '')}</span><span class="chev">▾</span></button>
      <div class="top-actions">
        <span id="sync">${syncBadge()}</span>
        <span class="count-badge" title="">${needed.length}</span>
        ${entries.length ? `<button class="icon-btn" data-act="clearAll" aria-label="${t().clearAll}" title="${t().clearAll}"><svg class="drawn" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3.5c8.8-.4 16.2 6.3 16.5 15.6.3 9.6-6.9 17.3-16.7 17.4C10.6 36.6 3.4 29.7 3.6 20.4 3.8 11 10.9 3.9 20 3.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M12.6 13.4l15.1-.3M17.4 12.9l.6-2.7 4.3-.1.8 2.6M14.2 14.3l1.6 14.4c.1.9.8 1.5 1.7 1.5l5.7-.1c.9 0 1.6-.7 1.7-1.6l1.2-14.3M18.4 17.6l.4 9M22.3 17.4l-.3 9.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ''}
        <button class="icon-btn" data-act="menu" aria-label="${t().menu}">${drawn('menu')}</button>
      </div>
    </header>
    <div class="addbar">
      <form id="addForm" autocomplete="off">
        <textarea id="addInput" rows="1" placeholder="${esc(t().addPh)}" enterkeyhint="done"></textarea>
        <button type="button" class="cam-btn" data-act="picture" aria-label="${esc(t().picAdd)}" title="${esc(t().picAdd)}">${drawn('camera')}</button>
        <button class="add-btn" aria-label="${t().add}">＋</button>
      </form>
      <div id="suggest" class="suggest"></div>
    </div>
    <main id="scroller">
      ${allLabels.length ? `<nav class="filters">
        <button class="pill ${S.filter.size ? '' : 'on'}" data-act="filter" data-v="">${t().all}</button>
        ${allLabels.map(l => { const m = S.filter.get(l); return `<button class="pill ${m === 'only' ? 'on' : m === 'hide' ? 'off' : ''}" data-act="filter" data-v="${esc(l)}" title="${esc(m === 'only' ? t().filterOnly : m === 'hide' ? t().filterHide : t().filterTap)}">${m === 'only' ? '<span class="fmark">✓</span>' : m === 'hide' ? '<span class="fmark">✕</span>' : drawn('tag')} <span class="pl">${esc(l)}</span>${waiting(l) ? ` <b class="pcount">${waiting(l)}</b>` : ''}</button>`; }).join('')}
      </nav>` : ''}
      ${!entries.length ? `<div class="empty"><div class="big">${drawn('basket')}</div><h2>${t().emptyTitle}</h2><p>${t().emptySub}</p></div>` : ''}
      ${groups.map(g => `<section class="cat" data-cat="${g.c.id}" style="--hue:${hue(g.c.id)}">
        <h3>${drawn(g.c.id)} ${esc(g.c[S.lang])} <small>${g.es.length}</small>${groups.length > 1 ? `<span class="sp"></span><span class="grip" aria-label="${esc(t().storeOrder)}">${drawn('grip')}</span>` : ''}</h3>
        <div class="rows">${g.es.map(tile).join('')}</div></section>`).join('')}
      ${pending.length ? `<section class="cat pending"><h3>${drawn('truck')} ${t().pending} <small>${pending.length}</small></h3><div class="rows">${pending.sort(byName).map(tile).join('')}</div></section>` : ''}
      ${done.length ? `<section class="cat donesec"><h3>${drawn('check')} ${t().done} <small>${done.length}</small>
          <span class="sp"></span>${onlyF.length ? '' : `<button class="mini" data-act="toggleDone">${S.showDone ? t().hideDone : t().showDone}</button>`}
          <button class="mini warn" data-act="clearDone">${drawn('broom')} ${t().clearDone}</button></h3>
        ${showDone ? `<div class="rows">${done.sort(byName).map(tile).join('')}</div>` : ''}</section>` : ''}
      <div class="spacer"></div>
    </main>`;
  $('#scroller').scrollTop = prevScroll;
  const inp = $('#addInput'); inp.value = draft; if (focused) inp.focus();
  renderSuggest();
  queueSnap();
  syncWakeLock();
}
// hand-drawn in a circle, like the clear-all trash can
const OFFLINE_SVG = `<svg class="drawn" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3.5c8.8-.4 16.2 6.3 16.5 15.6.3 9.6-6.9 17.3-16.7 17.4C10.6 36.6 3.4 29.7 3.6 20.4 3.8 11 10.9 3.9 20 3.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M10.8 17.6c5.3-4.5 13.1-4.6 18.4-.1M13.9 21.2c3.5-2.9 8.7-3 12.2 0M17.1 24.7c1.7-1.4 4.1-1.4 5.8 0M20 28.4h.1M12.4 11.2l15.4 17.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function syncBadge() {
  const n = S.demo ? (S.demoOffline ? 2 : 0) : S.outbox.length, stuck = n && (S.demo || S.outbox[0].tries);
  if (S.demo ? !S.demoOffline : !S.offline && !stuck) return '';
  return `<button class="offline" data-act="syncInfo" title="${esc(n ? t().unsynced(n) : t().offline)}">${OFFLINE_SVG}${n ? `<b>${n}</b>` : ''}</button>`;
}
function renderSync() { const el = $('#sync'); if (el) el.innerHTML = syncBadge(); }

// ---------- local snapshot: open instantly (and offline) with the last synced lists ----------
const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
const SNAP = id => 'snap-' + id;
let snapTimer;
function queueSnap() { clearTimeout(snapTimer); snapTimer = setTimeout(saveSnap, 300); }
function saveSnap() {
  if (!S.user || !S.hid || S.demo) return;
  try {
    localStorage.setItem('lastUser', S.user.id);
    localStorage.setItem(SNAP(S.user.id), JSON.stringify({ hid: S.hid, listId: S.listId, households: S.households, members: S.members, lists: S.lists, items: [...S.items.values()], entries: [...S.entries.values()], at: Date.now() }));
  } catch {}
}
function loadSnap() {
  const id = localStorage.getItem('lastUser');
  if (!id || !localStorage.getItem(AUTH_KEY)) return false;
  try {
    const sn = JSON.parse(localStorage.getItem(SNAP(id)) || 'null'); if (!sn?.hid) return false;
    S.user = { id, cached: true };
    Object.assign(S, { hid: sn.hid, listId: sn.listId, households: sn.households || [], members: sn.members || [], lists: sn.lists || [], items: new Map(sn.items.map(x => [x.id, x])), entries: new Map(sn.entries.map(x => [x.id, x])), snapAt: sn.at });
    loadOutbox(); overlayOutbox();
    return true;
  } catch { return false; }
}
function forgetLocal() {
  const id = S.user?.id; if (!id) return;
  localStorage.removeItem(SNAP(id)); localStorage.removeItem('outbox-' + id); localStorage.removeItem('lastUser');
}
function hue(id) { return { produce: 120, bakery: 35, dairy: 205, meat: 0, deli: 25, pantry: 45, spices: 15, breakfast: 30, snacks: 320, drinks: 190, frozen: 195, cleaning: 260, hygiene: 280, baby: 340, pets: 85, home: 60, other: 220 }[id] ?? 220; }
function tile(e) {
  const it = S.items.get(e.item_id);
  const who = e.status === 'done' && e.updated_by && e.updated_by !== S.user.id ? `<span class="who">${esc(memberName(e.updated_by).slice(0, 1))}</span>` : '';
  return `<div class="tile ${e.status}" data-erase="${esc(t().erase)}" data-pend="${esc(e.status === 'pending' ? t().unpend : t().pend)}" data-act="edit" data-id="${e.id}">
    <button class="tickbtn" data-act="tick" data-id="${e.id}" aria-label="✓"><span class="box"></span></button>
    <span class="nm">${esc(it.name)}${e.qty ? ` <b class="qty">×${esc(e.qty)}</b>` : ''}
      ${showPrices() && it.price != null ? `<small class="price">${money(it.price * units(e.qty, it))}</small>` : ''}
      ${e.note ? `<small class="note">${esc(e.note)}</small>` : ''}
      ${labelsOf(e).length ? `<small class="lbls">${labelsOf(e).map(l => `<i>${esc(l)}</i>`).join('')}</small>` : ''}</span>
    ${who}
    <button class="dots" data-act="edit" data-id="${e.id}" aria-label="edit">⋯</button>
  </div>`;
}
function flash(id) { requestAnimationFrame(() => { const el = document.querySelector(`.tile[data-id="${id}"]`); if (el) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }); }

function renderSuggest() {
  const box = $('#suggest'); if (!box) return;
  const inp = $('#addInput');
  const q = stripNorm(inp.value.split('\n').pop() || '');
  if (!q) { box.innerHTML = !inp.value.trim() && (document.activeElement === inp || S.demoAgain) && !S.hideAgain ? buyAgain() : ''; return; }
  const onList = new Set([...S.entries.values()].filter(e => e.list_id === S.listId && e.status === 'needed').map(e => e.item_id));
  const hits = [...S.items.values()].filter(i => !onList.has(i.id) && i.norm.includes(q))
    .sort((a, b) => (a.norm.startsWith(q) ? 0 : 1) - (b.norm.startsWith(q) ? 0 : 1) || a.norm.length - b.norm.length).slice(0, 8);
  box.innerHTML = hits.map(i => `<button class="sug" data-act="sug" data-id="${i.id}">${itemIcon(i)} ${esc(i.name)}</button>`).join('');
}

// Items bought most often that aren't on this list now, shown when the add line is tapped and empty.
function buyAgain() {
  const onList = new Set([...S.entries.values()].filter(e => e.list_id === S.listId && e.status !== 'done').map(e => e.item_id));
  const doneNow = new Set([...S.entries.values()].filter(e => e.status === 'done').map(e => e.item_id));
  const score = i => (i.buy_count || 0) + (i.buy_count == null && doneNow.has(i.id) ? 1 : 0);
  const hits = [...S.items.values()].filter(i => !onList.has(i.id) && score(i) > 0)
    .sort((a, b) => score(b) - score(a) || String(b.last_bought_at || '').localeCompare(String(a.last_bought_at || ''))).slice(0, 10);
  return hits.length ? `<span class="again-lbl">${drawn('undo')} ${esc(t().buyAgain)}</span>` + hits.map(i => `<button class="sug again" data-act="sug" data-id="${i.id}">${itemIcon(i)} ${esc(i.name)}</button>`).join('') : '';
}

// ---------- login / onboarding ----------
function renderLogin() {
  app.innerHTML = `<div class="hero">
    <div class="logo">${drawn('cart')}</div><h1>${t().appName}</h1><p class="sub">${t().tagline}</p>
    <div class="card"><button class="google" data-act="google"><svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>${t().google}</button>
      <p class="muted center small">${t().googleHint}</p></div>
    <button class="ghost" data-act="lang">${t().language}</button></div>`;
}
function renderOnboarding() {
  const code = localStorage.getItem('pendingJoin') || '';
  app.innerHTML = `<div class="hero">
    ${S.prevHid ? `<button class="back-top" data-act="backHH" aria-label="${t().back}">${S.lang === 'he' ? '→' : '←'}</button>` : ''}
    <div class="logo">${drawn('home')}</div><h1>${S.prevHid ? t().newHousehold : t().welcome}</h1>
    <div class="card">
      <label for="dname">${t().yourName}</label><input id="dname" value="${esc(myName())}">
    </div>
    ${code ? '' : `<div class="card"><label>${t().householdName}</label><input id="hname" placeholder="${t().householdPh}">
      <button class="primary" data-act="createHH">${t().createHousehold}</button></div>`}
    <div class="card"><label>${t().joinHousehold}</label>
      <div class="row"><input id="jcode" value="${esc(code)}" placeholder="${t().inviteCode}" dir="ltr"><button class="primary" data-act="joinHH">${t().join}</button></div></div>
    ${S.prevHid ? `<button class="ghost" data-act="backHH">${S.lang === 'he' ? '→' : '←'} ${t().back}</button>` : `<button class="ghost" data-act="lang">${t().language}</button> <button class="ghost" data-act="signout">${t().signOut}</button>`}</div>`;
}

// ---------- back button / swipe-back ----------
// Every sheet, the tour and the "another household" screen is a layer with its own history entry,
// so the phone's back button (or swipe-back) closes the top layer instead of leaving the app.
const layers = []; // [{ kind, close }] bottom → top
function pushLayer(kind, close) { layers.push({ kind, close }); history.pushState({ depth: layers.length }, ''); }
// the top layer becomes something else, keeping its history entry (e.g. menu → known items)
function swapLayer(kind, close) { const top = layers.at(-1); if (top) Object.assign(top, { kind, close }); else pushLayer(kind, close); }
// closed from the UI: close it and drop its history entry
function closeTop() { const top = layers.pop(); if (!top) return; top.close(); history.back(); }
window.addEventListener('popstate', ev => {
  const d = ev.state?.depth || 0;
  while (layers.length > d) layers.pop().close();
});
if (history.state?.depth) history.go(-history.state.depth); // reloaded with a sheet open: start from the bottom

// ---------- sheets ----------
const topWrap = () => [...document.querySelectorAll('.sheet-wrap:not(.closing):not(.under)')].pop() || null;
// child: open on top of the current sheet, which comes back when this one closes (known items → item).
// Otherwise a sheet replaces the open one in place.
function sheet(html, { onClose, child, instant, onReveal, bare } = {}) {
  const cur = topWrap();
  if (cur && child) cur.classList.add('under');
  else if (cur) dismiss(cur, { instant });
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap'; wrap.innerHTML = `<div class="sheet" role="dialog"><div class="grab"></div>${html}</div>`;
  wrap.addEventListener('click', ev => { if (ev.target === wrap && !pressed) closeSheet(); }); // not the click that ends the long press that opened it
  wrap._onClose = onClose; wrap._onReveal = onReveal;
  document.body.appendChild(wrap);
  if (instant) wrap.classList.add('open', 'instant');
  else requestAnimationFrame(() => wrap.classList.add('open'));
  if ((!cur || child) && !bare) pushLayer('sheet', () => { const w = topWrap(); if (w) dismiss(w, { reveal: true }); });
  return wrap.firstChild;
}
function dismiss(w, { instant, reveal } = {}) {
  const f = w._onClose; w._onClose = null; f?.();
  if (instant) w.remove();
  else { w.classList.remove('open'); w.classList.add('closing'); setTimeout(() => w.remove(), 220); }
  if (reveal) { const under = [...document.querySelectorAll('.sheet-wrap.under')].pop(); if (under) { under.classList.remove('under'); under._onReveal?.(); } }
}
function closeSheet() { if (layers.at(-1)?.kind === 'sheet') closeTop(); else { const w = topWrap(); if (w) dismiss(w, { reveal: true }); } }
// close the open sheet without touching history, because the next screen takes over its back-button entry
function leaveSheet() { document.querySelectorAll('.sheet-wrap').forEach(w => dismiss(w)); }

function itemSheet(itemId, entryId, { child, instant, bare } = {}) {
  const it = S.items.get(itemId); const e = entryId ? S.entries.get(entryId) : null;
  const mine = e ? labelsOf(e) : it.labels || [];
  const showLabels = e || !S.entryLabels; // labels belong to the item on a list
  const allLabels = knownLabels().filter(l => !mine.includes(l)).sort();
  const el = sheet(`
    <div class="sheet-head"><span class="em big">${itemIcon(it)}</span><input id="iname" class="title-input" value="${esc(it.name)}"></div>
    ${lastBought(it)}
    ${e ? `<div class="seg">${['needed', 'pending', 'done'].map(s => `<button class="${e.status === s ? 'on' : ''}" data-act="status" data-v="${s}">${drawn(s)} ${{ needed: t().sNeeded, pending: t().sPending, done: t().sDone }[s]}</button>`).join('')}</div>
    <div class="row2"><label class="qtyl">${t().qty}<span class="stepper"><button type="button" class="minus" data-act="qtyStep" data-v="-1" aria-label="−" ${e.qty ? '' : 'disabled'}>−</button><input id="iqty" value="${esc(e.qty || '')}" inputmode="decimal"><button type="button" class="plus" data-act="qtyStep" data-v="1" aria-label="+">+</button></span></label>
      <label class="grow">${t().note}<input id="inote" value="${esc(e.note || '')}" placeholder="${t().notePh}"></label></div>` : ''}
    ${hasPrices() ? `<div class="row2 pricerow"><label>${packOf(it) > 1 ? t().packPrice : t().price}<input id="iprice" value="${it.price ?? ''}" inputmode="decimal" placeholder="₪"></label><span class="pinfo"><b id="ptotal"></b>${priceSource(it)}</span></div>` : ''}
    ${showLabels ? `<label>${t().labels}</label>
    <div class="chips" id="ilabels">${mine.map(l => `<button class="chip on" data-act="unlabel" data-v="${esc(l)}">${drawn('tag')} ${esc(l)} ✕</button>`).join('')}
      ${allLabels.map(l => `<button class="chip" data-act="label" data-v="${esc(l)}">+ ${esc(l)}</button>`).join('')}</div>
    <form id="labelForm" class="row"><input id="newLabel" placeholder="${t().labelPh}"><button class="primary sm">＋</button></form>` : ''}
    <label>${t().category}</label>
    <div class="cats">${CATEGORIES.map(c => `<button class="catbtn ${it.category === c.id ? 'on' : ''}" data-act="cat" data-v="${c.id}">${drawn(c.id)}${esc(c[S.lang])}</button>`).join('')}</div>
    <div class="sheet-foot">
      ${e ? `<button class="danger" data-act="removeEntry">${drawn('trash')} ${t().removeFromList}</button>` : `<button class="danger" data-act="forgetItem">${drawn('trash')} ${t().forget}</button><button class="primary" data-act="addKnown">＋ ${t().addToList}</button>`}
      <button class="primary" data-act="closeSheet">${t().close}</button>
    </div>`, {
    onClose: () => {
      const nm = $('#iname', el)?.value.trim();
      if (nm && nm !== it.name) change('items', it, { name: nm, norm: stripNorm(nm) });
      savePrice(el, it);
      if (e) {
        const q = $('#iqty', el).value.trim() || null, n = $('#inote', el).value.trim() || null;
        if (q !== (e.qty || null) || n !== (e.note || null)) setEntry(e, { qty: q, note: n });
      }
      render();
    }, child, instant, bare,
  });
  el.dataset.item = itemId; el.dataset.entry = entryId || '';
  const total = () => { // "×2 = ₪67.40" or "2 מארזים של 3 = ₪23.20", follows the amount and price while they're edited
    const out = $('#ptotal', el), n = units($('#iqty', el)?.value, it), p = parsePrice($('#iprice', el)?.value);
    if (out) out.textContent = !p ? '' : packOf(it) > 1 ? `${t().packs(n, packOf(it))} = ${money(p * n)}` : n !== 1 ? `×${n} = ${money(p * n)}` : '';
  };
  el.addEventListener('input', total); total();
  $('#labelForm', el)?.addEventListener('submit', ev => { ev.preventDefault(); const v = $('#newLabel', el).value.trim(); if (v) setLabels(it, [...new Set([...curLabels(it, entryId), v])], entryId); });
}
// where a looked-up price came from, e.g. "חישוק · 1 ק״ג · 23 Dec", linked to the product page
function priceSource(it) {
  const p = it.price_info; if (it.price == null || !p) return '';
  const txt = esc([p.store, p.size, p.at && shortDate(p.at)].filter(Boolean).join(' · '));
  return /^https:\/\//.test(p.url || '') ? `<a class="psource" href="${esc(p.url)}" target="_blank" rel="noopener">${txt}</a>` : `<span class="psource">${txt}</span>`;
}
// null when empty, undefined when it isn't a number
function parsePrice(v) {
  const raw = String(v || '').replace('₪', '').replace(',', '.').trim();
  return !raw ? null : /^\d+(\.\d+)?$/.test(raw) ? Math.round(+raw * 100) / 100 : undefined;
}
function savePrice(el, it) {
  const inp = $('#iprice', el); if (!inp) return;
  const price = parsePrice(inp.value);
  if (price === undefined) return; // not a price: keep the old one
  if (price !== (it.price ?? null)) change('items', it, { price, price_info: price != null && it.price_info?.size ? { size: it.price_info.size } : null }); // still the same pack
}
// Long press on a label: what its items on this list cost right now.
function labelSheet(label) {
  const draw = () => {
    const es = [...S.entries.values()].filter(e => e.list_id === S.listId && S.items.has(e.item_id) && labelsOf(e).includes(label))
      .sort((a, b) => S.items.get(a.item_id).name.localeCompare(S.items.get(b.item_id).name, S.lang));
    const open = es.filter(e => e.status !== 'done'), cart = es.filter(e => e.status === 'done');
    const sum = xs => xs.reduce((n, e) => n + (costOf(e, label) ?? 0), 0);
    const missing = open.filter(e => costOf(e, label) == null).length;
    const checked = open.filter(e => costOf(e, label) != null).map(e => S.items.get(e.item_id).price_info?.at).filter(Boolean).sort()[0]; // the oldest check
    const row = e => { const it = S.items.get(e.item_id), c = costOf(e, label);
      return `<button class="krow" data-act="priceItem" data-id="${e.id}"><span class="em">${itemIcon(it)}</span><span class="grow">${esc(it.name)}${e.qty ? ` <b class="qty">×${esc(e.qty)}</b>` : ''}${c != null && packOf(it) > 1 ? ` <small class="muted">${t().packs(units(e.qty, it), packOf(it))}</small>` : ''}</span>${c == null ? `<small class="muted">${t().noPrice}</small>` : `<b>${money(c)}</b>`}</button>`; };
    $('.ltotal', el).innerHTML = `<p class="bigsum">${money(sum(open))}</p>
      <p class="muted center">${t().labelLeft(open.length)}${missing ? ` · ${t().missingPrices(missing)}` : ''}</p>
      <div class="klist">${open.map(row).join('')}</div>
      ${cart.length ? `<p class="muted cartsum">${drawn('check')} ${t().done}${sum(cart) ? ` · ${money(sum(cart))}` : ''}</p><div class="klist incart">${cart.map(row).join('')}</div>` : ''}
      ${checked ? `<p class="muted center small">${t().pricesFrom(shortDate(checked))}</p>` : ''}`;
  };
  const el = sheet(`<h2>${drawn('tag')} ${esc(label)}</h2><div class="ltotal"></div>
    <div class="sheet-foot"><span></span><button class="primary" data-act="closeSheet">${t().close}</button></div>`, { onReveal: draw });
  draw();
}
// "Last bought 3 Dec · Dana": from the item's purchase stamp, or the newest ticked entry if it has none yet.
function lastBought(it) {
  let at = it.last_bought_at, by = it.last_bought_by;
  for (const e of S.entries.values()) if (e.item_id === it.id && e.status === 'done' && (!at || e.updated_at > at)) { at = e.updated_at; by = e.updated_by; }
  if (!at) return '';
  const d = new Date(at), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const ago = Math.round((day(new Date()) - day(d)) / 864e5);
  const when = ago <= 0 ? t().today : ago === 1 ? t().yesterday
    : d.toLocaleDateString(S.lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  return `<p class="lastbought">${drawn('basket')} ${esc(t().lastBought(when, by ? memberName(by) : ''))}</p>`;
}
function curLabels(it, entryId) { const e = entryId && S.entries.get(entryId); return e ? labelsOf(e) : it.labels || []; }
function setLabels(it, labels, entryId) {
  const e = entryId && S.entries.get(entryId);
  if (S.entryLabels && e) change('entries', e, { labels }); else change('items', it, { labels });
  const w = topWrap(); w._onClose = null; // avoid double-save; re-open fresh
  savePending(); itemSheetSwap(it.id, entryId);
}
function savePending() {
  const el = topWrap()?.firstChild; if (!el) return;
  const it = S.items.get(el.dataset.item); if (it) savePrice(el, it);
  if (!el.dataset.entry) return;
  const e = S.entries.get(el.dataset.entry); if (!e) return;
  const q = $('#iqty', el).value.trim() || null, n = $('#inote', el).value.trim() || null;
  if (q !== (e.qty || null) || n !== (e.note || null)) setEntry(e, { qty: q, note: n });
}
function itemSheetSwap(itemId, entryId) { const w = topWrap(); if (w) w._onClose = null; itemSheet(itemId, entryId, { instant: true }); }

function listsSheet(opts) {
  const count = id => [...S.entries.values()].filter(e => e.list_id === id && e.status === 'needed').length;
  sheet(`<h2>${t().lists}</h2>
    <div class="lists">${S.lists.map(l => `<div class="lrow ${l.id === S.listId ? 'on' : ''}">
      <button class="lmain" data-act="pickList" data-id="${l.id}"><span class="em">${listIcon(l.emoji, esc)}</span><span class="grow">${esc(l.name)}</span><span class="cnt">${count(l.id)}</span></button>
      <button class="star ${l.is_default ? 'on' : ''}" data-act="defList" data-id="${l.id}" title="${l.is_default ? t().isDefault : t().makeDefault}">${drawn('star', '', l.is_default ? '#f7d257' : 'none')}</button>
      <button class="mini" data-act="renameList" data-id="${l.id}">${drawn('pencil')}</button>
      ${S.lists.length > 1 ? `<button class="mini warn" data-act="delList" data-id="${l.id}">${drawn('trash')}</button>` : ''}
    </div>`).join('')}</div>
    <form id="newListForm" class="row"><select id="nlEmoji">${['🛒', '🏪', '🥬', '💊', '🎉', '🏕️', '🏠', '📦', '🎁', '🍷'].map(x => `<option>${x}</option>`).join('')}</select>
      <input id="nlName" placeholder="${t().newList}"><button class="primary sm">＋</button></form>
    <p class="muted center">${drawn('star', '', '#f7d257')} = ${t().isDefault}</p>`, opts);
  $('#newListForm').addEventListener('submit', async ev => {
    ev.preventDefault(); const name = $('#nlName').value.trim(); if (!name) return;
    const l = { id: uid(), household_id: S.hid, name, emoji: $('#nlEmoji').value, is_default: false, created_at: new Date().toISOString() };
    S.lists.push(l); insert('lists', [{ id: l.id, household_id: l.household_id, name: l.name, emoji: l.emoji }]);
    S.listId = l.id; closeSheet(); render();
  });
}

function menuSheet(opts) {
  const hh = S.households.find(h => h.id === S.hid);
  sheet(`<h2>${drawn('home')} ${esc(hh?.name)}</h2>
    <div class="members">${S.members.map(m => `<span class="avatar" title="${esc(m.display_name)}">${esc((m.display_name || '?').slice(0, 1))}</span><span class="mname">${esc(m.display_name || '?')}</span>`).join('')}</div>
    <div class="menu">
      <button data-act="invite">${drawn('mail')} ${t().invite}</button>
      <button data-act="export">${drawn('clipboard')} ${t().export}</button>
      <button data-act="known">${drawn('book')} ${t().known}</button>
      <button data-act="voice">${drawn('mic')} ${t().voice}</button>
      <button data-act="storeOrder">${drawn('grip')} ${t().storeOrder}</button>
      <button data-act="tour">${drawn('compass')} ${t().tour}</button>
      <button data-act="lang">${drawn('globe')} ${t().language}</button>
      <button class="settings-toggle${S.settingsOpen ? ' open' : ''}" data-act="settings" aria-expanded="${!!S.settingsOpen}">${drawn('sliders')} ${t().settings}<span class="chev">▾</span></button>
      <div class="settings-group"${S.settingsOpen ? '' : ' hidden'}>
      <div class="theme-row">${drawn('moon')} <span>${t().theme}</span><div class="seg">${['auto', 'light', 'dark'].map(v => `<button class="${(localStorage.getItem('theme') || 'auto') === v ? 'on' : ''}" data-act="theme" data-v="${v}">${t()['theme' + v[0].toUpperCase() + v.slice(1)]}</button>`).join('')}</div></div>
      <div class="theme-row">${drawn('page')} <span>${t().paper}</span><div class="seg two">${['lined', 'plain'].map(v => `<button class="${(localStorage.getItem('paper') || 'lined') === v ? 'on' : ''}" data-act="paper" data-v="${v}">${t()['paper' + v[0].toUpperCase() + v.slice(1)]}</button>`).join('')}</div></div>
      ${hasPrices() ? `<div class="theme-row">${drawn('coin')} <span>${t().listPrices}</span><div class="seg two">${['0', '1'].map(v => `<button class="${showPrices() === (v === '1') ? 'on' : ''}" data-act="showPrices" data-v="${v}">${v === '1' ? t().showDone : t().hideDone}</button>`).join('')}</div></div>` : ''}
      <div class="theme-row">${drawn('textsize')} <span>${t().fontSize}</span><div class="seg four">${[['s', .8], ['m', 1], ['l', 1.2], ['xl', 1.4]].map(([v, z]) => `<button class="${(localStorage.getItem('fontSize') || 'm') === v ? 'on' : ''}" data-act="fontSize" data-v="${v}" aria-label="${t()['fs' + v.toUpperCase()]}"><span class="aa" style="font-size:${z}rem">${S.lang === 'he' ? 'א' : 'A'}</span></button>`).join('')}</div></div>
      </div>
      ${S.households.length > 1 ? S.households.filter(h => h.id !== S.hid).map(h => `<button data-act="switchHH" data-id="${h.id}">${drawn('swap')} ${esc(h.name)}</button>`).join('') : ''}
      <button data-act="newHH">${drawn('plus')} ${t().newHousehold}</button>
      <button data-act="signout" class="muted">${drawn('door')} ${t().signOut}</button>
    </div>`, opts);
}

// ---------- add by voice: a linked Google Tasks list ----------
// The server function (supabase/functions/gtasks) mirrors a Google Tasks list and one of our lists.
// There is no background job: whoever in the household has the app open triggers the sync.
let gtReturn = new URLSearchParams(location.search).get('gtasks'); // back from Google's consent screen
if (gtReturn) { const u = new URL(location.href); u.searchParams.delete('gtasks'); history.replaceState(history.state, '', u); }
const GT_EVERY = 60_000;
const gtState = new Map(); // hid → { none: no one linked, at: last call }
const gtCall = (action, body = {}) => callFn('gtasks', { action, ...body });
async function callFn(fn, body) {
  const { data, error } = await sb.functions.invoke(fn, { body: { household_id: S.hid, ...body } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} const e = new Error(msg); e.code = msg; throw e; }
  return data;
}
let gtTimer = null, gtBusy = false, gtAgain = false, gtDirty = false, gtPushT = null;
// push: our own change just reached the server, so sync now instead of waiting for the next poll
async function gtSync({ force = false, push = false, retry = 0 } = {}) {
  clearTimeout(gtTimer); gtTimer = null;
  if (S.demo || !S.hid || !S.authed || S.offline || navigator.onLine === false || document.visibilityState === 'hidden') return;
  const st = gtState.get(S.hid) || {}; gtState.set(S.hid, st);
  if (st.none && !force) return;
  const wait = (st.at || 0) + 20_000 - Date.now();
  if (wait > 0 && !force && !push) { gtTimer = setTimeout(gtSync, wait); return; }
  if (gtBusy) { if (push) gtAgain = true; return; } // a sync is running: go again right after it
  gtBusy = true; st.at = Date.now();
  let skipped = false;
  try {
    const r = await gtCall('sync', force ? { force: true } : push ? { push: true } : {});
    st.none = !r?.links; skipped = (r?.results || []).some(x => x.skipped);
  }
  catch (e) { if (e.code === 'not-configured' || e.code === 'not a member') st.none = true; console.warn('voice sync', e.message); }
  finally { gtBusy = false; }
  if (gtAgain) { gtAgain = false; return gtSync({ push: true }); }
  // another phone was syncing the same link at that moment: try again shortly so the change still goes out
  if (push && skipped && retry < 2) { clearTimeout(gtPushT); gtPushT = setTimeout(() => gtSync({ push: true, retry: retry + 1 }), 4000); }
}
// a short pause lets a burst of taps (ticking several items) go out as one sync
function gtPush() { const st = gtState.get(S.hid); if (st?.none) return; clearTimeout(gtPushT); gtPushT = setTimeout(() => gtSync({ push: true }), 800); }
setInterval(() => { if (document.visibilityState === 'visible') gtSync(); }, GT_EVERY);

const ago = iso => {
  if (!iso) return t().gtNever;
  const s = Math.round((Date.parse(iso) - Date.now()) / 1000), rtf = new Intl.RelativeTimeFormat(S.lang, { numeric: 'auto' });
  return Math.abs(s) < 60 ? rtf.format(s, 'second') : Math.abs(s) < 3600 ? rtf.format(Math.round(s / 60), 'minute') : Math.abs(s) < 86400 ? rtf.format(Math.round(s / 3600), 'hour') : rtf.format(Math.round(s / 86400), 'day');
};
const gtDemo = title => `<div class="gt-demo" aria-hidden="true"><div class="gt-bubble">${drawn('mic')}<span dir="ltr">“${esc(t().gtSay(title))}”</span></div>
  <div class="gt-arrow">↓</div><div class="gt-tile"><span class="em">🥛</span><span>${S.lang === 'he' ? 'חלב' : 'Milk'}</span><span class="gt-who">${esc(myName() || '')}</span></div></div>`;

async function gtSheet({ pick = false, instant = false } = {}) {
  const head = `<h2>${drawn('mic')} ${t().voiceTitle}</h2>`;
  const el = sheet(`${head}<div class="gt-body"><p class="muted center">…</p></div>`, { instant });
  const body = $('.gt-body', el);
  let st;
  try { st = await gtCall('status'); }
  catch (e) { body.innerHTML = `<p class="muted">${esc(e.code === 'not-configured' ? t().gtNotSetup : t().error)}</p>`; return; }
  const mine = st.mine, others = st.links.filter(l => !l.mine && l.ready);
  const via = others.map(l => `<p class="muted small">${drawn('check')} ${esc(t().gtVia(memberName(l.user_id)))} · «${esc(l.tasklist_title)}»</p>`).join('');
  const listName = id => S.lists.find(l => l.id === id)?.name || (S.lists.find(l => l.is_default) || S.lists[0])?.name || '';
  if (!mine || !mine.linked) {
    body.innerHTML = `${gtDemo(t().gtNewName)}<p>${t().gtIntro}</p><p class="muted small">${t().gtHow}</p>${via}
      ${mine?.last_error === 'reconnect' ? `<p class="warn-text">${t().gtReconnect}</p>` : ''}
      <div class="sheet-foot"><button class="primary" data-act="gtConnect">${t().gtConnect}</button></div>`;
    return;
  }
  if (pick || !mine.ready) return gtPicker(body, mine);
  body.innerHTML = `${gtDemo(mine.tasklist_title)}
    <div class="gt-pair"><div><small class="muted">Google Tasks${mine.note ? ' · ' + esc(t().gtNoteTag) : ''}</small><b><bdi>${esc(mine.tasklist_title)}</bdi></b></div><span class="gt-sw">⇄</span><div><small class="muted">${esc(t().appName)}</small><b><bdi>${esc(listName(mine.list_id))}</bdi></b></div></div>
    <p class="muted small">${t().gtHow}</p>
    <p class="muted small">${t().gtLast}: ${esc(ago(mine.last_ok))}</p>
    ${mine.last_error ? `<p class="warn-text">${esc(mine.last_error === 'reconnect' ? t().gtReconnect : mine.last_error === 'list-gone' ? t().gtListGone : t().error)}</p>` : ''}${via}
    <div class="sheet-foot"><button class="ghost" data-act="gtUnlink">${t().gtUnlink}</button>
    ${mine.last_error === 'reconnect' ? `<button class="primary" data-act="gtConnect">${t().gtConnect}</button>` : `<button class="primary" data-act="gtChange">${t().gtChange}</button>`}</div>`;
}
async function gtPicker(body, mine) {
  let r;
  try { r = await gtCall('lists'); } catch (e) { body.innerHTML = `<p class="warn-text">${esc(e.code === 'reconnect' ? t().gtReconnect : t().error)}</p><div class="sheet-foot"><button class="primary" data-act="gtConnect">${t().gtConnect}</button></div>`; return; }
  // Google Assistant only writes to the main list, so a note there ("Grocery list") is the first choice
  const notes = r.notes || [];
  const cur = r.currentNote ? 'note:' + r.currentNote : r.current ? 'list:' + r.current : notes[0] ? 'note:' + notes[0].id : 'newnote';
  const ours = S.lists.find(l => l.id === mine.list_id) || S.lists.find(l => l.is_default) || S.lists[0];
  const opt = (v, inner) => `<label class="gt-opt"><input type="radio" name="gtl" value="${esc(v)}" ${v === cur ? 'checked' : ''}>${inner}</label>`;
  body.innerHTML = `<label>${t().gtNoteHead(r.mainTitle || 'My Tasks')}</label>
    <div class="gt-lists">${notes.map((n, i) => opt('note:' + n.id, `<span class="grow">${esc(n.title)}</span>${i === 0 ? `<small class="ptag new">${t().gtSuggested}</small>` : ''}`)).join('')}
      ${opt('newnote', `<span class="gt-newlbl">${t().gtNewNote}:</span><input id="gtNewNote" class="grow" value="${esc(t().gtNoteName)}" dir="auto">`)}</div>
    <details class="gt-more"${cur.startsWith('list:') ? ' open' : ''}><summary>${t().gtOrList}</summary>
    <div class="gt-lists">${r.lists.map(l => opt('list:' + l.id, `<span class="grow">${esc(l.title)}</span>`)).join('')}
      ${opt('newlist', `<span class="gt-newlbl">${t().gtNew}:</span><input id="gtNew" class="grow" value="${esc(t().gtNewName)}" dir="auto">`)}</div></details>
    <label>${t().gtInto}</label>
    <select id="gtOurs">${S.lists.map(l => `<option value="${l.id}" ${l.id === ours?.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
    <div class="sheet-foot"><button class="primary" id="gtSave">${t().gtSave}</button></div>`;
  $('#gtNew', body).addEventListener('focus', () => { $('input[name=gtl][value=newlist]', body).checked = true; });
  $('#gtNewNote', body).addEventListener('focus', () => { $('input[name=gtl][value=newnote]', body).checked = true; });
  $('#gtSave', body).addEventListener('click', async ev => {
    const btn = ev.currentTarget, v = $('input[name=gtl]:checked', body)?.value || 'newnote';
    const pick = {};
    if (v.startsWith('note:')) pick.note_task_id = v.slice(5);
    else if (v.startsWith('list:')) pick.tasklist_id = v.slice(5);
    else { const inp = $(v === 'newnote' ? '#gtNewNote' : '#gtNew', body), name = inp.value.trim(); if (!name) return shake(inp); pick[v === 'newnote' ? 'create_note' : 'create_title'] = name; }
    const listId = $('#gtOurs', body).value;
    btn.disabled = true; btn.textContent = '…';
    try {
      const res = await gtCall('choose', { ...pick, list_id: (S.lists.find(l => l.is_default)?.id === listId) ? null : listId });
      const st = gtState.get(S.hid) || {}; st.none = false; st.at = Date.now(); gtState.set(S.hid, st);
      buzz(); toast(t().gtSaved(res.added || 0));
      gtSheet({ instant: true });
    } catch (e) { btn.disabled = false; btn.textContent = t().gtSave; toast(e.code === 'reconnect' ? t().gtReconnect : t().error); }
  });
}
async function gtConnect(b) {
  b.disabled = true;
  try { const { url } = await gtCall('start', { return_to: location.origin + location.pathname }); saveSnap(); location.href = url; }
  catch (e) { b.disabled = false; toast(e.code === 'not-configured' ? t().gtNotSetup : t().error); }
}
async function gtUnlink(b) {
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = t().sure; return; }
  b.disabled = true;
  try { await gtCall('unlink'); gtState.delete(S.hid); toast(t().gtUnlinked); gtSheet({ instant: true }); }
  catch { b.disabled = false; toast(t().error); }
}

// grouped: list name + a heading per category; flat: just the items, in shopping order
function exportText(flat = localStorage.getItem('exportFlat') === '1') {
  const list = S.lists.find(l => l.id === S.listId);
  const es = [...S.entries.values()].filter(e => e.list_id === S.listId && S.items.has(e.item_id));
  const line = e => { const it = S.items.get(e.item_id); return `• ${it.name}${e.qty ? ` ×${e.qty}` : ''}${e.note ? ` (${e.note})` : ''}`; };
  const byName = (a, b) => S.items.get(a.item_id).name.localeCompare(S.items.get(b.item_id).name, S.lang);
  const catOf = e => { const c = S.items.get(e.item_id).category; return CAT[c] ? c : 'other'; };
  const groups = catOrder().map(c => ({ c, es: es.filter(e => e.status === 'needed' && catOf(e) === c.id).sort(byName) })).filter(g => g.es.length);
  const p = es.filter(e => e.status === 'pending').sort(byName);
  if (flat) return [...groups.flatMap(g => g.es), ...p].map(e => line(e) + (e.status === 'pending' ? ' 🚚' : '')).join('\n');
  let out = `${list.emoji} ${list.name}\n`;
  for (const g of groups) out += `\n${g.c.emoji} ${g.c[S.lang]}\n${g.es.map(line).join('\n')}\n`;
  if (p.length) out += `\n🚚 ${t().pending}\n${p.map(line).join('\n')}\n`;
  return out.trim();
}
function exportSheet() {
  const flat = localStorage.getItem('exportFlat') === '1';
  const el = sheet(`<h2>${drawn('clipboard')} ${t().export}</h2>
    <div class="seg two" id="exportMode">${[0, 1].map(f => `<button class="${+flat === f ? 'on' : ''}" data-act="exportMode" data-v="${f}">${f ? t().exportFlat : t().exportGrouped}</button>`).join('')}</div>
    <textarea class="export" readonly>${esc(exportText(flat))}</textarea>
    <div class="sheet-foot"><button class="primary" data-act="copyExport">${t().exportCopy}</button>${navigator.share ? `<button class="primary" data-act="shareExport">${t().exportShare}</button>` : ''}</div>`);
  return el;
}
function knownSheet(q = '') {
  let draw;
  const el = sheet(`<h2>${drawn('book')} ${t().known}</h2><input id="kq" placeholder="${t().search}" value="${esc(q)}"><div id="klist" class="klist"></div>`, { onReveal: () => draw() });
  draw = () => {
    const n = stripNorm($('#kq', el).value);
    const here = [...S.entries.values()].filter(e => e.list_id === S.listId);
    const onList = new Set(here.filter(e => e.status !== 'done').map(e => e.item_id));
    const lbl = i => { const e = here.find(x => x.item_id === i.id); return e ? labelsOf(e) : S.entryLabels ? [] : i.labels || []; };
    const its = [...S.items.values()].filter(i => !n || i.norm.includes(n)).sort((a, b) => (catRank(a.category) - catRank(b.category)) || a.name.localeCompare(b.name, S.lang));
    $('#klist', el).innerHTML = its.length ? its.map(i => `<button class="krow" data-act="knownItem" data-id="${i.id}"><span class="em">${itemIcon(i)}</span><span class="grow">${esc(i.name)} ${lbl(i).map(l => `<i class="tag">${esc(l)}</i>`).join('')}</span>${onList.has(i.id) ? `<small class="muted">${t().inList}</small>` : ''}</button>`).join('') : `<p class="muted center">${t().knownEmpty}</p>`;
  };
  $('#kq', el).addEventListener('input', draw); draw();
}

// ---------- store order: the household walks its store in its own category order ----------
const curHH = () => S.households.find(h => h.id === S.hid);
function catOrder() {
  const ord = curHH()?.cat_order; if (!ord?.length) return CATEGORIES;
  const rank = id => { const i = ord.indexOf(id); return i < 0 ? ord.length + CATEGORIES.findIndex(c => c.id === id) : i; };
  return [...CATEGORIES].sort((a, b) => rank(a.id) - rank(b.id));
}
function catRank(id) { const i = catOrder().findIndex(c => c.id === id); return i < 0 ? 999 : i; }
function setCatOrder(ids) {
  const hh = curHH(); if (!hh) return;
  change('households', hh, { cat_order: ids });
  render();
}
// moved = the category dragged; visible = the order of the categories that were on screen after the drag
function moveInOrder(moved, visible) {
  const full = catOrder().map(c => c.id).filter(id => id !== moved);
  const next = visible[visible.indexOf(moved) + 1];
  if (next) full.splice(full.indexOf(next), 0, moved);
  else { const prev = visible[visible.indexOf(moved) - 1]; full.splice(prev ? full.indexOf(prev) + 1 : 0, 0, moved); }
  return full;
}
// Drag a block by its handle; the block moves through the DOM as it passes its neighbours' midpoints.
function sortable(handle, ev, { block, siblings, scroller, done }) {
  ev.preventDefault();
  const el = handle.closest(block), parent = el.parentElement;
  const ids = () => [...parent.querySelectorAll(siblings)].map(x => x.dataset.cat);
  const start = ids().join();
  S.dragging = true; el.classList.add('dragging'); buzz(15);
  let lastY = ev.clientY, raf = 0;
  const step = () => {
    const sc = scroller && $(scroller); if (sc) { const r = sc.getBoundingClientRect(); const v = lastY < r.top + 50 ? -8 : lastY > r.bottom - 50 ? 8 : 0; if (v) sc.scrollTop += v; }
    const others = [...parent.querySelectorAll(siblings)].filter(x => x !== el);
    const before = others.find(x => { const r = x.getBoundingClientRect(); return lastY < r.top + r.height / 2; });
    if (before) { if (el.nextElementSibling !== before) { parent.insertBefore(el, before); buzz(5); } }
    else { const last = others.at(-1); if (last && last.nextElementSibling !== el) { last.after(el); buzz(5); } }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  const move = e => { lastY = e.clientY; };
  const up = () => {
    cancelAnimationFrame(raf); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    el.classList.remove('dragging'); S.dragging = false;
    if (S._missed) { S._missed = false; render(); }
    const end = ids();
    if (end.join() === start) return; // dropped where it started: nothing to save
    done(end, el.dataset.cat);
  };
  // listen on window: moving the block through the DOM drops any pointer capture
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
app.addEventListener('pointerdown', ev => {
  const g = ev.target.closest('.cat[data-cat] .grip'); if (!g) return;
  sortable(g, ev, { block: '.cat', siblings: '.cat[data-cat]', scroller: '#scroller', done: (vis, moved) => {
    const before = catOrder().map(c => c.id);
    const after = moveInOrder(moved, vis);
    if (after.join() !== before.join()) { setCatOrder(after); toast(t().orderSaved); }
  } });
});
function orderSheet(opts) {
  const el = sheet(`<h2>${drawn('grip')} ${t().storeOrder}</h2><p class="muted small">${t().storeOrderHint}</p>
    <div class="corder">${catOrder().map(c => `<div class="corow" data-cat="${c.id}">${drawn(c.id)}<span class="grow">${esc(c[S.lang])}</span><span class="grip">${drawn('grip')}</span></div>`).join('')}</div>
    <div class="sheet-foot"><button class="ghost" data-act="resetOrder">${t().resetOrder}</button><button class="primary" data-act="closeSheet">${t().close}</button></div>`, opts);
  el.addEventListener('pointerdown', ev => {
    const g = ev.target.closest('.corow .grip'); if (!g) return;
    sortable(g, ev, { block: '.corow', siblings: '.corow', scroller: '.sheet-wrap:not(.closing):not(.under) .sheet', done: ids => { if (ids.join() !== catOrder().map(c => c.id).join()) setCatOrder(ids); } });
  });
}

// ---------- paste preview: check the parsed list before it's added ----------
// photo: the items were read off a picture ({ name, qty }), so names and quantities can be corrected in place
function pasteSheet(parts, { photo } = {}) {
  const seen = new Set();
  const check = raw => {
    const { name, qty } = typeof raw === 'string' ? parseLine(raw) : raw; if (!name) return null;
    const it = findItem(name);
    const key = it ? it.id : dupKey(stripNorm(name));
    const dup = seen.has(key); seen.add(key);
    const on = it && [...S.entries.values()].some(e => e.list_id === S.listId && e.item_id === it.id && e.status === 'needed');
    return { raw, name: it ? it.name : name, qty, cat: it ? it.category : guess(name).category, state: dup ? 'dup' : on ? 'on' : it ? 'known' : 'new', pick: !dup && !on };
  };
  const rows = parts.map(check).filter(Boolean);
  const qtyTag = r => r.qty ? ` <b class="qty">×${esc(r.qty)}</b>` : '';
  const rowHtml = (r, i) => { const tag = photo ? 'div' : 'label'; return `<${tag} class="prow ${r.pick ? '' : 'off'}">
      <input type="checkbox" data-i="${i}" ${r.pick ? 'checked' : ''} aria-label="${esc(r.name)}">${drawn(CAT[r.cat] ? r.cat : 'other')}
      ${photo ? `<input class="pname grow" data-name="${i}" value="${esc(r.name)}" aria-label="${esc(t().name)}" enterkeyhint="done"><span class="pqty">×<input data-qty="${i}" value="${esc(r.qty || '')}" placeholder="1" aria-label="${esc(t().qty)}" enterkeyhint="done"></span>` : `<span class="grow">${esc(r.name)}${qtyTag(r)}</span>`}
      ${r.state === 'known' ? '' : `<small class="ptag ${r.state}">${esc(t()[{ new: 'pasteNew', on: 'pasteOn', dup: 'pasteDup' }[r.state]])}</small>`}</${tag}>`; };
  const el = sheet(`<h2>${drawn(photo ? 'camera' : 'clipboard')} ${esc((photo ? t().picTitle : t().pasteTitle)(rows.length))}</h2>
    ${photo ? `<p class="muted small">${esc(t().picCheck)}</p>` : ''}
    <div class="paste-rows">${rows.map(rowHtml).join('')}</div>
    <div class="sheet-foot"><button class="ghost" data-act="closeSheet">${t().cancel}</button><button class="primary" id="pasteGo"></button></div>`);
  const go = $('#pasteGo', el);
  const sync = () => { const n = rows.filter(r => r.pick).length; go.textContent = '＋ ' + t().pasteAdd(n); go.disabled = !n; };
  el.addEventListener('change', ev => {
    const n = ev.target.dataset.name, q = ev.target.dataset.qty;
    if (q != null) { const r = rows[q]; r.qty = ev.target.value.trim() || null; r.raw = { name: r.raw.name, qty: r.qty }; return; }
    if (n != null) { // a corrected name: match it again against the known items and the other rows
      const name = ev.target.value.trim(); if (!name) { ev.target.value = rows[n].name; return; }
      seen.clear(); rows.forEach((r, j) => { if (j !== +n) check(r.raw); });
      rows[n] = check({ name, qty: rows[n].qty });
      ev.target.closest('.prow').outerHTML = rowHtml(rows[n], n); sync();
      return;
    }
    const i = ev.target.dataset.i; if (i == null) return; rows[i].pick = ev.target.checked; ev.target.closest('.prow').classList.toggle('off', !ev.target.checked); sync(); });
  el.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('.pname, .pqty input')) ev.target.blur(); });
  go.addEventListener('click', () => { const pick = rows.filter(r => r.pick).map(r => r.raw); closeSheet(); if (pick.length) addTexts(pick); });
  sync();
}

// ---------- add from a picture ----------
// The server function (supabase/functions/read-picture) reads the items; nothing is added before the person checks them.
let picInput = null;
function pickPicture() {
  if (navigator.onLine === false) return toast(t().picOffline);
  // kept outside #app, which can be redrawn while the camera is open; no "capture", so the phone offers both camera and gallery
  picInput?.remove();
  picInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
  picInput.addEventListener('change', () => { const f = picInput.files[0]; if (f) readPicture(f); });
  document.body.appendChild(picInput); picInput.click();
}
// smaller and always JPEG: quick to send on a phone connection, still sharp enough for handwriting
async function shrinkPicture(file, max = 1800) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .85);
  } finally { URL.revokeObjectURL(url); }
}
async function readPicture(file) {
  let src;
  try { src = await shrinkPicture(file); } catch { return toast(t().picBad); }
  let open = true;
  const el = sheet(`<h2>${drawn('camera')} ${esc(t().picReading)}</h2>
    <div class="picread"><img alt=""><i></i></div>
    <div class="sheet-foot"><button class="ghost" data-act="closeSheet">${t().cancel}</button><span></span></div>`, { onClose: () => { open = false; } });
  $('img', el).src = src;
  let items = [], err = null;
  try { items = (await callFn('read-picture', { image: src.split(',')[1], mime: 'image/jpeg', lang: S.lang }))?.items || []; }
  catch (e) { err = e; console.warn('picture', e.message); }
  if (!open) return; // cancelled meanwhile
  if (items.length) return pasteSheet(items, { photo: true });
  closeSheet();
  toast(!err ? t().picNone : err.code === 'not-configured' ? t().picNotSetup : err.code === 'busy' ? t().picBusy : t().picFail);
}

// ---------- "all done" ----------
function celebrate() {
  document.querySelector('.alldone')?.remove();
  const el = document.createElement('div'); el.className = 'alldone';
  const colors = ['#c8372d', '#f7d257', '#3d8b3d', '#3a72b8', '#a8357f', '#d0702a'];
  const bits = Array.from({ length: 28 }, (_, i) => `<i style="--x:${Math.round(Math.random() * 100)}vw;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${(Math.random() * .5).toFixed(2)}s;--c:${colors[i % colors.length]}"></i>`).join('');
  el.innerHTML = `${bits}<div class="ad-card"><div class="ad-big">🎉</div><b>${esc(t().allDone)}</b><small>${esc(t().allDoneSub)}</small></div>`;
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el); buzz([30, 60, 30]);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, 2400);
}

// ---------- keep the screen on while there's shopping left ----------
let wakeLock = null, wakeBusy = false;
async function syncWakeLock() {
  if (!('wakeLock' in navigator) || wakeBusy) return;
  const want = document.visibilityState === 'visible' && !!S.hid && [...S.entries.values()].some(e => e.list_id === S.listId && e.status === 'needed');
  wakeBusy = true;
  try {
    if (want && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!want && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch {} finally { wakeBusy = false; }
}
document.addEventListener('visibilitychange', syncWakeLock);

// ---------- toast ----------
let toastTimer;
function toast(msg, action) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { action.fn(); el.classList.remove('show'); };
  el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), action ? 5000 : 2600);
}

// ---------- events ----------
let pressTimer, pressed = false, swipe = null, pillAt = null;
// a long press swallows the click that ends it, and nothing after that
document.addEventListener('pointerdown', () => { pressed = false; }, true);
document.addEventListener('pointerup', () => { if (pressed) setTimeout(() => { pressed = false; }, 50); }, true);
app.addEventListener('pointerdown', ev => { // a tap on a label filters, a long press shows its total
  const pill = ev.target.closest('.filters .pill'); if (!pill) return;
  pressed = false; clearTimeout(pressTimer);
  const label = pill.dataset.v; if (!label) return;
  pillAt = { x: ev.clientX, y: ev.clientY };
  pressTimer = setTimeout(() => { pressed = true; buzz(25); labelSheet(label); }, 480);
});
app.addEventListener('pointermove', ev => {
  if (pillAt && Math.hypot(ev.clientX - pillAt.x, ev.clientY - pillAt.y) > 10) { pillAt = null; clearTimeout(pressTimer); }
});
app.addEventListener('pointerdown', ev => {
  const tl = ev.target.closest('.tile'); if (!tl || ev.target.closest('.dots, .tickbtn')) { if (tl) { pressed = false; clearTimeout(pressTimer); } if (tl) swipe = { tl, x: ev.clientX, y: ev.clientY, dx: 0, on: false, id: ev.pointerId }; return; }
  pressed = false; clearTimeout(pressTimer);
  swipe = { tl, x: ev.clientX, y: ev.clientY, dx: 0, on: false, id: ev.pointerId };
  pressTimer = setTimeout(() => { if (swipe?.on) return; pressed = true; buzz(25); const e = S.entries.get(tl.dataset.id); if (e) itemSheet(e.item_id, e.id); }, 480);
});
app.addEventListener('pointermove', ev => {
  if (!swipe || ev.pointerId !== swipe.id) return;
  const dx = ev.clientX - swipe.x, dy = ev.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dy) > 12) { clearTimeout(pressTimer); swipe = null; return; } // vertical scroll wins
    if (Math.abs(dx) < 12) return;
    swipe.on = true; clearTimeout(pressTimer); swipe.tl.classList.add('swiping');
    try { swipe.tl.setPointerCapture(ev.pointerId); } catch {}
  }
  swipe.dx = dx;
  const w = swipe.tl.offsetWidth, p = Math.min(1, Math.abs(dx) / (w * 0.35));
  swipe.tl.style.setProperty('--dx', dx + 'px');
  swipe.tl.style.setProperty('--p', p);
  swipe.tl.classList.toggle('erase-ready', p >= 1);
  swipe.tl.classList.toggle('from-left', dx > 0);
});
function endSwipe(ev) {
  clearTimeout(pressTimer); pillAt = null;
  if (!swipe) return;
  const sw = swipe; swipe = null;
  if (!sw.on) return;
  pressed = true; // swallow the click that follows
  setTimeout(() => { pressed = false; }, 50);
  const w = sw.tl.offsetWidth;
  if (ev.type === 'pointerup' && Math.abs(sw.dx) >= w * 0.35) {
    buzz(18);
    const e = S.entries.get(sw.tl.dataset.id);
    if (sw.dx > 0) { // swipe right: erase
      sw.tl.classList.add('erasing'); sw.tl.style.setProperty('--dx', w + 'px');
      setTimeout(() => e && removeWithUndo(e), 180);
    } else if (e) { // swipe left: on the way / back to the list
      const prev = e.status, next = prev === 'pending' ? 'needed' : 'pending';
      sw.tl.classList.add('erasing'); sw.tl.style.setProperty('--dx', -w + 'px');
      setTimeout(() => {
        setEntry(e, { status: next });
        toast(next === 'pending' ? t().markedPending : t().backToList, undoButton(lastStep()));
      }, 180);
    }
  } else {
    sw.tl.classList.remove('swiping', 'erase-ready'); sw.tl.style.setProperty('--dx', '0px'); sw.tl.style.setProperty('--p', 0);
  }
}
app.addEventListener('pointerup', endSwipe);
app.addEventListener('pointercancel', endSwipe);
app.addEventListener('scroll', () => clearTimeout(pressTimer), true);
// Deletes are queued right away (so they stick even if the app is closed); undo puts the rows back.
function removeWithUndo(e) {
  S.entries.delete(e.id); render(); remove('entries', [e]);
  toast(t().removed, undoButton(lastStep()));
}
app.addEventListener('contextmenu', ev => { if (ev.target.closest('.tile, .filters .pill')) ev.preventDefault(); });

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, id = b.dataset.id, v = b.dataset.v;
  const sh = b.closest('.sheet');
  switch (act) {
    case 'qtyStep': {
      ev.preventDefault(); // inside a <label>: don't focus the input (keeps the keyboard closed)
      const inp = $('#iqty', sh), cur = inp.value.trim().replace(',', '.');
      if (cur && !/^\d+(\.\d+)?$/.test(cur)) { shake(inp); break; } // free text like "500 גרם": leave it alone
      const n = Math.round(((cur ? +cur : 1) + +v) * 100) / 100; // empty = 1
      inp.value = n <= 1 ? '' : String(n);
      $('.stepper .minus', sh).disabled = !inp.value;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      buzz(8); break;
    }
    case 'storeOrder': orderSheet(); break;
    case 'resetOrder': setCatOrder(null); orderSheet({ instant: true }); break;
    case 'theme': localStorage.setItem('theme', v); applyTheme(); b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); break;
    case 'settings': { S.settingsOpen = !S.settingsOpen; b.classList.toggle('open', S.settingsOpen); b.setAttribute('aria-expanded', S.settingsOpen); b.nextElementSibling.hidden = !S.settingsOpen; buzz(8); break; }
    case 'showPrices': localStorage.setItem(act, v); render(); b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); buzz(8); break;
    case 'paper': case 'fontSize': localStorage.setItem(act, v); applyLook(); b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); buzz(8); break;
    case 'tick': {
      if (pressed) { pressed = false; return; }
      const e = S.entries.get(id); if (!e) return;
      const next = e.status === 'done' ? 'needed' : 'done';
      buzz(next === 'done' ? 15 : 8);
      ev.stopPropagation(); b.closest('.tile')?.classList.add(next === 'done' ? 'ticking' : 'unticking');
      setTimeout(() => {
        setEntry(e, { status: next });
        if (next === 'done' && ![...S.entries.values()].some(x => x.list_id === e.list_id && x.status === 'needed' && S.items.has(x.item_id))) celebrate();
      }, next === 'done' ? 260 : 120);
      break;
    }
    case 'edit': { if (pressed) { pressed = false; return; } ev.stopPropagation(); const e = S.entries.get(id); if (e) itemSheet(e.item_id, e.id); break; }
    case 'priceItem': { const e = S.entries.get(id); if (e) itemSheet(e.item_id, e.id, { child: true }); break; }
    case 'filter': { // tap cycles: only this label → hide this label → off
      if (pressed) { pressed = false; return; } // the end of a long press
      if (!v) S.filter.clear(); else { const m = S.filter.get(v); m === 'only' ? S.filter.set(v, 'hide') : m === 'hide' ? S.filter.delete(v) : S.filter.set(v, 'only'); }
      render(); break; }
    case 'toggleDone': S.showDone = !S.showDone; localStorage.setItem('showDone', S.showDone ? '1' : '0'); render(); break;
    case 'clearDone': clearEntries(e => e.status === 'done'); break;
    case 'clearAll': {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = t().clearAllQ; buzz(10); setTimeout(() => { if (b.isConnected) render(); }, 3000); return; }
      clearEntries(() => true); break;
    }
    case 'picture': pickPicture(); break;
    case 'sug': { if (b.classList.contains('again')) S.hideAgain = true; const it = S.items.get(id); $('#addInput').value = ''; await addTexts([it.name]); $('#addInput').focus(); break; }
    case 'lists': listsSheet(); break;
    case 'menu': menuSheet(); break;
    case 'pickList': S.listId = id; S.filter.clear(); closeSheet(); render(); break;
    case 'defList': { const l = S.lists.find(x => x.id === id); S.lists.forEach(x => { if (x !== l && x.is_default) change('lists', x, { is_default: false }); }); change('lists', l, { is_default: true }); listsSheet({ instant: true }); break; }
    case 'renameList': {
      const row = b.closest('.lrow'); const l = S.lists.find(x => x.id === id);
      row.innerHTML = `<form class="row grow" data-rename="${id}"><input value="${esc(l.name)}"><button class="primary sm">✓</button></form>`;
      const f = row.querySelector('form'); f.querySelector('input').focus();
      f.addEventListener('submit', async e2 => { e2.preventDefault(); const nm = f.querySelector('input').value.trim(); if (nm) { change('lists', l, { name: nm }); listsSheet({ instant: true }); render(); } });
      break;
    }
    case 'delList': {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = t().sure; setTimeout(() => b.classList.remove('armed'), 3000); return; }
      const l = S.lists.find(x => x.id === id), wasCurrent = S.listId === id;
      const gone = [...S.entries.values()].filter(e => e.list_id === id);
      S.lists = S.lists.filter(x => x.id !== id); gone.forEach(e => S.entries.delete(e.id));
      const heir = l.is_default ? S.lists[0] : null;
      if (heir) change('lists', heir, { is_default: true });
      remove('entries', gone); remove('lists', [l]);
      if (wasCurrent) S.listId = (S.lists.find(x => x.is_default) || S.lists[0]).id;
      listsSheet({ instant: true }); render();
      toast(t().listDeleted(l.name), undoButton(lastStep()));
      break;
    }
    case 'status': { const e = S.entries.get(sh.dataset.entry); savePending(); topWrap()._onClose = null; setEntry(e, { status: v }); itemSheetSwap(e.item_id, e.id); break; }
    case 'cat': { const it = S.items.get(sh.dataset.item); savePending(); change('items', it, { category: v }); topWrap()._onClose = null; itemSheetSwap(it.id, sh.dataset.entry); render(); break; }
    case 'label': { const it = S.items.get(sh.dataset.item); setLabels(it, [...new Set([...curLabels(it, sh.dataset.entry), v])], sh.dataset.entry); render(); break; }
    case 'unlabel': { const it = S.items.get(sh.dataset.item); setLabels(it, curLabels(it, sh.dataset.entry).filter(x => x !== v), sh.dataset.entry); render(); break; }
    case 'removeEntry': {
      const e = S.entries.get(sh.dataset.entry); topWrap()._onClose = null; closeSheet();
      removeWithUndo(e);
      break;
    }
    case 'forgetItem': {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = t().sure; return; }
      const id = sh.dataset.item; topWrap()._onClose = null;
      const it = S.items.get(id), gone = [...S.entries.values()].filter(x => x.item_id === id);
      S.items.delete(id); gone.forEach(x => S.entries.delete(x.id)); closeSheet(); render();
      remove('entries', gone); remove('items', [it]);
      break;
    }
    case 'addKnown': { // back to known items, so more can be added
      const it = S.items.get(sh.dataset.item);
      const was = [...S.entries.values()].some(e => e.list_id === S.listId && e.item_id === it.id && e.status === 'needed');
      closeSheet(); await addTexts([it.name], { quiet: true });
      toast(was ? t().alreadyOn : t().addedOne(it.name)); topWrap()?._onReveal?.(); break;
    }
    case 'closeSheet': closeSheet(); break;
    case 'knownItem': {
      const e = [...S.entries.values()].find(x => x.list_id === S.listId && x.item_id === id);
      itemSheet(id, e?.id, { child: true });
      break;
    }
    case 'known': knownSheet(); break;
    case 'voice': gtSheet(); break;
    case 'gtConnect': gtConnect(b); break;
    case 'gtChange': gtSheet({ pick: true, instant: true }); break;
    case 'gtUnlink': gtUnlink(b); break;
    case 'tour': startTour(); break;
    case 'export': exportSheet(); break;
    case 'exportMode': {
      localStorage.setItem('exportFlat', v);
      sh.querySelectorAll('[data-act=exportMode]').forEach(x => x.classList.toggle('on', x === b));
      $('.export', sh).value = exportText(v === '1'); break;
    }
    case 'copyExport': await navigator.clipboard.writeText(exportText()); toast(t().copied); break;
    case 'shareExport': try { await navigator.share({ text: exportText() }); } catch {} break;
    case 'invite': {
      const hh = S.households.find(h => h.id === S.hid);
      const url = `${location.origin}${location.pathname}?join=${hh.invite_code}`;
      const text = t().inviteText(hh.name, url);
      if (navigator.share) { try { await navigator.share({ text }); } catch {} }
      else { await navigator.clipboard.writeText(text); toast(t().copied); }
      break;
    }
    case 'lang': S.lang = S.lang === 'he' ? 'en' : 'he'; localStorage.setItem('lang', S.lang); applyLang(); closeSheet(); render(); break;
    case 'signout': closeSheet(); forgetLocal(); await sb.auth.signOut(); localStorage.removeItem('hid'); location.reload(); break;
    case 'syncInfo': toast(S.outbox.length ? t().unsynced(S.outbox.length) : t().offline); wake(); break;
    case 'switchHH': closeSheet(); await loadHousehold(id); render(); break;
    case 'newHH': { // a separate screen: back (button or gesture) returns to the current household
      const prev = S.hid; leaveSheet(); S.hid = null; S.prevHid = prev;
      swapLayer('screen', () => { if (!S.hid && S.prevHid) { S.hid = S.prevHid; S.prevHid = null; render(); } });
      render(); break;
    }
    case 'backHH': closeTop(); break;
    case 'createHH': {
      const dn = $('#dname').value.trim(), hn = $('#hname').value.trim(); if (!dn || !hn) return shake(b);
      localStorage.setItem('displayName', dn); b.disabled = true;
      try { const hid = await run(sb.rpc('create_household', { p_name: hn, p_display_name: dn, p_list_name: t().defaultList })); await loadHouseholds(); await loadHousehold(hid); leaveScreen(); render(); maybeAutoTour(); } catch { b.disabled = false; }
      break;
    }
    case 'joinHH': {
      const dn = $('#dname').value.trim(), code = $('#jcode').value.trim(); if (!dn || !code) return shake(b);
      localStorage.setItem('displayName', dn); b.disabled = true;
      try { const hid = await run(sb.rpc('join_household', { p_code: code, p_display_name: dn })); localStorage.removeItem('pendingJoin'); await loadHouseholds(); await loadHousehold(hid); leaveScreen(); render(); maybeAutoTour(); } catch { b.disabled = false; }
      break;
    }
    case 'google': {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
      if (error) toast(error.message);
      break;
    }
  }
});
function clearEntries(pred) {
  const gone = [...S.entries.values()].filter(e => e.list_id === S.listId && pred(e));
  if (!gone.length) return;
  gone.forEach(e => S.entries.delete(e.id)); render(); buzz(20);
  remove('entries', gone);
  toast(t().cleared(gone.length), undoButton(lastStep()));
}
function leaveScreen() { S.prevHid = null; if (layers.at(-1)?.kind === 'screen') closeTop(); }
function shake(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }

document.addEventListener('submit', async ev => {
  if (ev.target.id === 'addForm') { ev.preventDefault(); submitAdd(); }
});
function submitAdd() {
  const inp = $('#addInput'); const txt = inp.value; if (!txt.trim()) return;
  inp.value = ''; inp._typed = false; inp.style.height = ''; renderSuggest();
  const parts = splitPasted(txt);
  if (parts.length > 2) { inp.blur(); pasteSheet(parts); } else addTexts(parts);
}
document.addEventListener('keydown', ev => {
  if (ev.target.id === 'addInput' && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); submitAdd(); }
  if (ev.key === 'Escape' && layers.length) closeTop();
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
    // on a Hebrew layout the Z key types ז, so go by its position there
    const key = /^[a-z]$/i.test(ev.key) ? ev.key.toLowerCase() : { KeyZ: 'z', KeyY: 'y' }[ev.code];
    const from = key === 'z' ? (ev.shiftKey ? 'redo' : 'undo') : key === 'y' && !ev.shiftKey ? 'redo' : null;
    const el = ev.target, typing = el.matches?.('input, textarea') && (el._typed || (el.id === 'addInput' && el.value));
    if (from && !typing && undoKey(from)) ev.preventDefault(); // while typing, the browser undoes the text itself
  }
});
document.addEventListener('input', ev => {
  // text the user typed is there to undo, until undoing brings the field back to where it started
  if (ev.isTrusted) ev.target._typed = !(ev.inputType === 'historyUndo' && ev.target.value === ev.target.defaultValue);
  if (ev.target.id === 'addInput') { const el = ev.target; el.style.height = ''; el.style.height = Math.min(el.scrollHeight, 140) + 'px'; renderSuggest(); }
});
document.addEventListener('focusin', ev => { if (ev.target.id === 'addInput') renderSuggest(); });
document.addEventListener('focusout', ev => { if (ev.target.id === 'addInput') setTimeout(() => { if (document.activeElement?.id !== 'addInput') renderSuggest(); }, 150); });
// tapping a suggestion keeps the keyboard open
document.addEventListener('pointerdown', ev => {
  if (ev.target.closest('.sug')) ev.preventDefault();
  if (ev.target.id === 'addInput' && S.hideAgain) { S.hideAgain = false; setTimeout(renderSuggest, 0); } // tapping the add line again brings the chips back
});
document.addEventListener('paste', ev => {
  if (ev.target.id !== 'addInput') return;
  const txt = ev.clipboardData?.getData('text') || '';
  const pic = !txt && [...(ev.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (pic) { ev.preventDefault(); ev.target.blur(); return readPicture(pic); }
  const parts = splitPasted(txt);
  if (parts.length > 1 && !ev.target.value.trim()) { ev.preventDefault(); ev.target.blur(); pasteSheet(parts); }
});


// ---------- guided tour ----------
// The tour runs on a sample list, so it looks the same on an empty app and a full one.
// The real data is set aside meanwhile (nothing is sent or saved) and comes back when the tour ends.
const DEMO = {
  he: { lists: ['סופר', 'פארם', 'מסיבה'], friend: 'דנה', market: 'שוק', amazon: 'אמזון', note: 'בשלות', typed: '2 ביצים',
    items: { milk: 'חלב', tomatoes: 'עגבניות', cucumbers: 'מלפפונים', bread: 'לחם', pasta: 'פסטה', batteries: 'סוללות', eggs: 'ביצים', bananas: 'בננות', hummus: 'חומוס', coffee: 'קפה', shampoo: 'שמפו', toothpaste: 'משחת שיניים', cups: 'כוסות חד״פ' } },
  en: { lists: ['Groceries', 'Pharmacy', 'Party'], friend: 'Dana', market: 'Market', amazon: 'Amazon', note: 'ripe ones', typed: '2 eggs',
    items: { milk: 'Milk', tomatoes: 'Tomatoes', cucumbers: 'Cucumbers', bread: 'Bread', pasta: 'Pasta', batteries: 'Batteries', eggs: 'Eggs', bananas: 'Bananas', hummus: 'Hummus', coffee: 'Coffee', shampoo: 'Shampoo', toothpaste: 'Toothpaste', cups: 'Paper cups' } },
};
function demoData() {
  const D = DEMO[S.lang] || DEMO.en, me = S.user?.id || 'demo-me', friend = 'demo-friend';
  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const cats = { milk: 'dairy', tomatoes: 'produce', cucumbers: 'produce', bread: 'bakery', pasta: 'pantry', batteries: 'home', eggs: 'dairy', bananas: 'produce', hummus: 'deli', coffee: 'breakfast', shampoo: 'hygiene', toothpaste: 'hygiene', cups: 'home' };
  const bought = { tomatoes: 6, milk: 9, bananas: 5, hummus: 4, coffee: 3, eggs: 7, bread: 8 };
  const items = new Map(Object.entries(D.items).map(([k, name]) => ['demo-' + k, {
    id: 'demo-' + k, household_id: S.hid, name, norm: stripNorm(name), category: cats[k], labels: [],
    buy_count: bought[k] || 0, last_bought_at: bought[k] ? ago(k === 'tomatoes' ? 4 : 2) : null, last_bought_by: bought[k] ? friend : null }]));
  const lists = D.lists.map((name, i) => ({ id: 'demo-list' + i, household_id: S.hid, name, emoji: ['🛒', '💊', '🎉'][i], is_default: !i, created_at: ago(30 - i) }));
  const entries = new Map();
  const add = (k, list, status = 'needed', extra = {}) => {
    const e = { id: 'demo-e-' + k, household_id: S.hid, list_id: 'demo-list' + list, item_id: 'demo-' + k, status, qty: null, note: null, labels: [], updated_at: ago(0), updated_by: me, ...extra };
    entries.set(e.id, e); items.get(e.item_id).labels = e.labels;
  };
  add('milk', 0, 'needed', { qty: '2' });
  add('tomatoes', 0, 'needed', { qty: '1', note: D.note, labels: [D.market] });
  add('cucumbers', 0, 'needed', { labels: [D.market] });
  add('bread', 0); add('pasta', 0);
  add('batteries', 0, 'pending', { labels: [D.amazon] });
  add('eggs', 0, 'done', { updated_by: friend });
  add('shampoo', 1); add('toothpaste', 1); add('cups', 2);
  return { lists, listId: 'demo-list0', items, entries, filter: new Map(), showDone: true, hideAgain: false,
    members: [{ user_id: me, display_name: myName() || '🙂' }, { user_id: friend, display_name: D.friend }] };
}
const DEMO_KEYS = ['lists', 'listId', 'items', 'entries', 'filter', 'showDone', 'hideAgain', 'members'];
function enterDemo() {
  if (S.demo) return;
  S.realData = Object.fromEntries(DEMO_KEYS.map(k => [k, S[k]]));
  Object.assign(S, demoData(), { demo: true, _demoMissed: false });
  const inp = $('#addInput'); if (inp) inp.value = '';
  render(); $('#scroller').scrollTop = 0;
}
function exitDemo() {
  if (!S.demo) return;
  Object.assign(S, S.realData, { demo: false, demoAgain: false, demoOffline: false }); S.realData = null;
  render();
  if (S._demoMissed || S.channel) refresh(); // catch up on anything that changed while the tour was showing
}
const demoTile = k => document.querySelector(`.tile[data-id="demo-e-${k}"]`);
const finger = (el, cls = '') => { const f = document.createElement('span'); f.className = 'tfinger ' + cls; f.textContent = '👆'; el.appendChild(f); return f; };
const closeBare = () => document.querySelectorAll('.sheet-wrap').forEach(w => { w._onClose = null; dismiss(w); });
// Plays a swipe on a real row: dir 1 = right (erase), -1 = left (on the way). Nothing is changed.
function playSwipe(k, dir) {
  const tl = demoTile(k); if (!tl) return () => {};
  const f = finger(tl, 'mid'), w = tl.offsetWidth, max = w * 0.42 * dir;
  const ease = x => x < .5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
  let on = true; const t0 = performance.now();
  const frame = now => {
    if (!on) return;
    const c = ((now - t0) % 3000) / 3000;
    const p = c < .12 ? 0 : c < .42 ? ease((c - .12) / .3) : c < .72 ? 1 : c < .87 ? 1 - ease((c - .72) / .15) : 0;
    const dx = max * p;
    tl.classList.toggle('swiping', p > 0); tl.classList.toggle('from-left', dx > 0); tl.classList.toggle('erase-ready', Math.abs(dx) >= w * .35);
    tl.style.setProperty('--dx', dx + 'px'); tl.style.setProperty('--p', Math.min(1, Math.abs(dx) / (w * .35)));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => { on = false; f.remove(); tl.classList.remove('swiping', 'from-left', 'erase-ready'); tl.style.setProperty('--dx', '0px'); tl.style.setProperty('--p', 0); };
}
// Shows one tap on the sample "market" label: from one filter state to the next, then holds it.
function tapFilter(from, to) {
  const lbl = (DEMO[S.lang] || DEMO.en).market;
  const set = m => { if (m) S.filter.set(lbl, m); else S.filter.delete(lbl); render(); };
  set(from);
  const id = setTimeout(() => {
    set(to);
    const pill = document.querySelector(`.filters .pill[data-v="${CSS.escape(lbl)}"]`); if (pill) { pill.classList.add('tapped'); finger(pill, 'pill'); }
  }, 700);
  return () => { clearTimeout(id); S.filter.clear(); render(); };
}
const TOUR = [
  { k: 'tWelcome' },
  { sel: '#addInput', k: 'tAdd', play() { // types an item into the add line, then clears it
    const word = (DEMO[S.lang] || DEMO.en).typed; let n = 0;
    const id = setInterval(() => { const inp = $('#addInput'); if (!inp) return; n = (n + 1) % (word.length + 12); inp.value = word.slice(0, n); }, 140);
    return () => { clearInterval(id); const inp = $('#addInput'); if (inp) inp.value = ''; };
  } },
  { sel: '.addbar', k: 'tAgain', play() { S.demoAgain = true; renderSuggest(); return () => { S.demoAgain = false; renderSuggest(); }; } },
  { sel: '.tile[data-id="demo-e-milk"]', k: 'tTick', play() {
    const tl = demoTile('milk'); if (!tl) return;
    const f = finger(tl, 'box'); const id = setInterval(() => tl.classList.toggle('ticking'), 1400);
    return () => { clearInterval(id); f.remove(); tl.classList.remove('ticking'); };
  } },
  { sel: '.tile[data-id="demo-e-bread"]', k: 'tSwipeR', play: () => playSwipe('bread', 1) },
  { sel: '.tile[data-id="demo-e-pasta"]', k: 'tSwipeL', play: () => playSwipe('pasta', -1) },
  { sel: '.sheet', k: 'tEdit', place: 'top', play() { itemSheet('demo-tomatoes', 'demo-e-tomatoes', { bare: true }); return closeBare; } },
  { sel: '#scroller', k: 'tFiltOnly', play: () => tapFilter(null, 'only') },
  { sel: '#scroller', k: 'tFiltHide', play: () => tapFilter('only', 'hide') },
  { sel: '.cat .grip', k: 'tOrder', play() { const g = $('.cat .grip'); g?.classList.add('wiggle'); return () => g?.classList.remove('wiggle'); } },
  { sel: '.sheet', k: 'tLists', place: 'top', play() { listsSheet({ bare: true }); return closeBare; } },
  { sel: '[data-act=clearAll]', k: 'tClear' },
  { sel: '.sheet .menu', k: 'tMenu', place: 'top', play() { menuSheet({ bare: true }); return closeBare; } },
  { sel: '#sync .offline', k: 'tOffline', play() { S.demoOffline = true; renderSync(); return () => { S.demoOffline = false; renderSync(); }; } },
];
const tourKey = () => 'tourDone-' + (S.user?.id || '');
function startTour() {
  if (document.getElementById('tour') || !S.hid) return;
  const fromSheet = layers.at(-1)?.kind === 'sheet';
  leaveSheet();
  enterDemo();
  const steps = TOUR;
  let i = 0, shown = -1, stop = null, settle = 0;
  const wrap = document.createElement('div'); wrap.id = 'tour';
  wrap.innerHTML = `<div class="spot"></div><div class="tcard" role="dialog"><p class="ttext"></p><p class="tsub"></p>
    <div class="tbtns"><button class="ghost" data-t="skip">${t().tSkip}</button><span class="tdots"></span>
    <button class="ghost" data-t="back">${t().tBack}</button><button class="primary sm" data-t="next"></button></div></div>`;
  document.body.appendChild(wrap);
  const spot = wrap.querySelector('.spot'), card = wrap.querySelector('.tcard'), sub = wrap.querySelector('.tsub');
  const halt = () => { clearTimeout(settle); if (stop) { stop(); stop = null; } };
  const end = () => { halt(); closeBare(); localStorage.setItem(tourKey(), '1'); wrap.remove(); window.removeEventListener('resize', place); exitDemo(); };
  (fromSheet ? swapLayer : pushLayer)('tour', end); // back button / swipe-back skips the tour
  const done = () => { if (layers.at(-1)?.kind === 'tour') closeTop(); else end(); };
  // The card stays put: pinned to the bottom, and to the top only while a sheet fills the bottom.
  function place() {
    const st = steps[i]; const el = st.sel && document.querySelector(st.sel);
    card.classList.toggle('attop', st.place === 'top');
    wrap.classList.toggle('nospot', !el); spot.style.display = el ? 'block' : 'none';
    if (!el) return;
    const sc = $('#scroller'), free = innerHeight - card.offsetHeight - 30;
    if (st.place !== 'top' && sc?.contains(el) && el !== sc) { // keep the row clear of the card
      const r0 = el.getBoundingClientRect();
      if (r0.bottom > free) sc.scrollTop += r0.bottom - free + 8;
    }
    const r = el.getBoundingClientRect(), pad = 6, top = Math.max(r.top - pad, 4), bottom = Math.min(r.bottom + pad, st.place === 'top' ? innerHeight - 4 : Math.max(free + 10, r.top + 20));
    Object.assign(spot.style, { left: r.left - pad + 'px', top: top + 'px', width: r.width + pad * 2 + 'px', height: Math.max(0, bottom - top) + 'px' });
  }
  function show() {
    const st = steps[i];
    if (shown !== i) { halt(); sub.innerHTML = ''; shown = i; stop = st.play?.(sub) || null; }
    const txt = t()[st.k]; wrap.querySelector('.ttext').innerHTML = typeof txt === 'function' ? txt((DEMO[S.lang] || DEMO.en).market) : txt;
    wrap.querySelector('[data-t=next]').textContent = i === steps.length - 1 ? t().tDone : t().tNext;
    wrap.querySelector('[data-t=back]').style.visibility = i ? 'visible' : 'hidden';
    wrap.querySelector('.tdots').textContent = `${i + 1}/${steps.length}`;
    place();
    settle = setTimeout(place, 280); // sheets slide in: measure again once they're up
  }
  wrap.addEventListener('click', ev => {
    const b = ev.target.closest('[data-t]'); if (!b) return;
    if (b.dataset.t === 'skip') return done();
    if (b.dataset.t === 'back') { i = Math.max(0, i - 1); return show(); }
    if (i === steps.length - 1) return done();
    i++; show();
  });
  window.addEventListener('resize', place);
  requestAnimationFrame(show);
}
function maybeAutoTour() {
  if (S.user && S.hid && !localStorage.getItem(tourKey()) && !document.getElementById('tour')) setTimeout(() => { if (!document.getElementById('tour') && !$('.sheet-wrap')) startTour(); }, 700);
}

// ---------- boot ----------
async function afterAuth() {
  const cachedView = !!S.hid;
  try {
    loadOutbox(); flush();
    await loadHouseholds();
    const code = localStorage.getItem('pendingJoin');
    if (code && myName()) {
      try { const hid = await run(sb.rpc('join_household', { p_code: code, p_display_name: myName() })); localStorage.removeItem('pendingJoin'); await loadHouseholds(); await loadHousehold(hid); return render(); } catch {}
    }
    if (code && !myName()) { S.hid = null; return render(); }
    const saved = localStorage.getItem('hid');
    const hid = S.households.find(h => h.id === saved)?.id || S.households[0]?.id;
    if (hid) await loadHousehold(hid); else S.hid = null;
  } catch (e) {
    console.warn(e);
    if (cachedView) { setOffline(true); S._needSync = true; if (!S.channel) subscribe(); return; } // keep showing the saved lists
    toast(t().error);
  }
  render();
  maybeAutoTour();
}
// Signed in again (or the token refreshed after being offline): start syncing.
function onSession(session) {
  const u = session?.user || null;
  S.authed = !!u;
  if (!u) return;
  if (!S.user || S.user.id !== u.id) {
    if (S.user) { S.hid = null; S.items = new Map(); S.entries = new Map(); S.lists = []; S.outbox = []; }
    S.user = u; afterAuth();
  } else if (S.user.cached) { S.user = u; afterAuth(); }
  else flush();
}
let reauthing = null;
function reauth() { // offline start with an expired token: try to refresh it now that we may be online
  reauthing ||= sb.auth.getSession().then(({ data }) => { if (data.session && !S.authed) onSession(data.session); }).catch(() => {}).finally(() => { reauthing = null; });
}
// 1. paint the last synced lists right away, before any network
if (loadSnap()) { S.offline = navigator.onLine === false; render(); }
// 2. then sign in and sync in the background
sb.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (session?.user) return onSession(session);
    S.authed = false;
    const signedOut = event === 'SIGNED_OUT' || !localStorage.getItem(AUTH_KEY);
    if (signedOut) { if (S.user) forgetLocal(); S.user = null; S.hid = null; render(); }
    else if (S.user?.cached) { setOffline(true); } // session saved but can't refresh yet (offline): keep the saved view
    else if (!S.user) render();
  }, 0);
});
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => {
    r.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => {}); });
  }).catch(() => {});
  // a new version took over: reload once so the fresh files are used
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
