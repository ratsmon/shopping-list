// Run: deno run -A supabase/tests/gtasks_test.ts
// In-memory fakes for the database and Google Tasks; exercises syncLink end to end.
Deno.env.set('GTASKS_TEST', '1'); Deno.env.set('SUPABASE_URL', 'https://x.supabase.co'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'k');
Deno.env.set('GOOGLE_CLIENT_ID', 'cid'); Deno.env.set('GOOGLE_CLIENT_SECRET', 'sec');
const M = await import('../functions/gtasks/index.ts');
const assert = (c: unknown, m: string) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };

type Row = Record<string, any>;
const T: Record<string, Row[]> = { lists: [], items: [], entries: [], gtasks_links: [], gtasks_map: [], household_members: [] };
const PK: Record<string, string[]> = { gtasks_map: ['user_id', 'task_id'], gtasks_links: ['user_id'] };
const UNIQ: Record<string, string[]> = { items: ['household_id', 'norm'], entries: ['list_id', 'item_id'] };
let clock = Date.parse('2026-12-20T10:00:00Z'); const now = () => new Date(clock += 1000).toISOString();
class Q {
  f: ((r: Row) => boolean)[] = []; op = 'select'; payload: any; one = 0; ret = false; ord?: string;
  constructor(public t: string) {}
  select() { this.ret = true; return this; }
  eq(k: string, v: any) { this.f.push(r => r[k] === v); return this; }
  in(k: string, vs: any[]) { this.f.push(r => vs.includes(r[k])); return this; }
  not(k: string, _o: string, _v: null) { this.f.push(r => r[k] != null); return this; }
  or(s: string) { const cut = s.match(/lt\."?([^"]+)"?$/)![1]; const k = s.split('.')[0]; this.f.push(r => r[k] == null || r[k] < cut); return this; }
  order(k: string) { this.ord = k; return this; }
  maybeSingle() { this.one = 1; return this; } single() { this.one = 2; return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  upsert(p: any) { this.op = 'upsert'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  run(): { data: any; error: any } {
    const tab = T[this.t], match = (r: Row) => this.f.every(f => f(r));
    let out: Row[] = [];
    if (this.op === 'select') out = tab.filter(match);
    if (this.op === 'insert') {
      const rows = [].concat(this.payload).map((r: Row) => ({ id: crypto.randomUUID(), ...r, ...(this.t === 'entries' ? { updated_at: now(), labels: [] } : {}) }));
      for (const r of rows) { const u = UNIQ[this.t]; if (u && tab.some(x => u.every(k => x[k] === r[k]))) return { data: null, error: { code: '23505' } }; }
      tab.push(...rows); out = rows;
    }
    if (this.op === 'update') { out = tab.filter(match); out.forEach(r => Object.assign(r, this.payload, this.t === 'entries' ? { updated_at: now() } : {})); }
    if (this.op === 'delete') { T[this.t] = tab.filter(r => !match(r)); }
    if (this.op === 'upsert') for (const r of [].concat(this.payload) as Row[]) { const pk = PK[this.t]; const ex = tab.find(x => pk.every(k => x[k] === r[k])); ex ? Object.assign(ex, r) : tab.push({ ...r }); }
    out = out.map(r => ({ ...r }));
    if (this.one) { if (this.one === 2 && out.length !== 1) return { data: null, error: { code: 'PGRST116' } }; return { data: out[0] ?? null, error: null }; }
    return { data: out, error: null };
  }
  then(res: any, rej: any) { try { res(this.run()); } catch (e) { rej(e); } }
}
M._setDb({ from: (t: string) => new Q(t) });

// fake Google Tasks
const G: Row[] = []; let gid = 0; let calls = 0; let onPatch: ((t: Row) => void) | null = null;
globalThis.fetch = (async (url: string, init: any = {}) => {
  calls++;
  const u = new URL(url), m = init.method || 'GET';
  const J = (b: any, s = 200) => new Response(s === 204 ? null : JSON.stringify(b), { status: s });
  if (u.host === 'oauth2.googleapis.com') return J({ access_token: 'at', expires_in: 3600 });
  const p = u.pathname.replace('/tasks/v1', '');
  if (m === 'GET' && p.endsWith('/tasks')) return J({ items: G.map(x => ({ ...x })) });
  if (m === 'POST' && p.endsWith('/tasks')) { const b = JSON.parse(init.body); const t = { id: 't' + ++gid, title: b.title, status: 'needsAction', updated: now() }; G.push(t); return J(t); }
  const id = decodeURIComponent(p.split('/').pop()!); const t = G.find(x => x.id === id);
  if (m === 'GET') return t ? J({ ...t }) : J({ error: { message: 'nf' } }, 404);
  if (m === 'PATCH') { const b = JSON.parse(init.body); Object.assign(t!, b, { updated: now() }); if (onPatch) onPatch(t); return J(t); }
  if (m === 'DELETE') { G.splice(G.indexOf(t!), 1); return J(null, 204); }
  throw new Error('unexpected ' + m + ' ' + url);
}) as any;
const say = (title: string, status = 'needsAction') => { const t = { id: 't' + ++gid, title, status, updated: now() }; G.push(t); return t; };

// data: household H, default list L, Roy linked
const H = 'h1', L = 'L1', ROY = 'roy';
T.lists.push({ id: L, household_id: H, is_default: true, created_at: '1' }, { id: 'L2', household_id: H, is_default: false, created_at: '2' });
T.items.push({ id: 'i-milk', household_id: H, name: 'חלב', norm: 'חלב' }, { id: 'i-tom', household_id: H, name: 'עגבניות', norm: 'עגבניות' });
T.entries.push({ id: 'e-milk', list_id: L, item_id: 'i-milk', household_id: H, status: 'done', qty: null, updated_at: now() });
T.entries.push({ id: 'e-bread', list_id: L, item_id: 'i-bread', household_id: H, status: 'needed', qty: null, updated_at: now() });
T.items.push({ id: 'i-bread', household_id: H, name: 'לחם', norm: 'לחמ' });
const link = { user_id: ROY, household_id: H, list_id: null, tasklist_id: 'TL', refresh_token: 'rt' };
T.gtasks_links.push(link);
const ent = (item: string) => T.entries.find(e => e.item_id === item && e.list_id === L);
const sync = () => M.syncLink({ ...T.gtasks_links[0] });

say('done long ago', 'completed');
say('חלב');               // existing item, ticked → back to needed
say('עגבניה');            // singular of עגבניות → same item
say('2 cucumbers');       // new item with qty
say('eggs, butter');      // two items at once
say('חלב');               // said twice
await sync();
assert(ent('i-milk').status === 'needed' && ent('i-milk').updated_by === ROY, 'voice revives a ticked item, credited to Roy');
assert(ent('i-tom')?.status === 'needed', 'singular/plural dedupe');
const cuc = T.items.find(i => i.norm === 'cucumbers'); assert(cuc && ent(cuc.id).qty === '2', 'new item with quantity');
assert(['eggs', 'butter'].every(n => ent(T.items.find(i => i.norm === n)?.id)), 'comma list splits into items');
assert(T.items.find(i => i.norm === 'eggs').category === 'dairy', 'category guessed');
assert(G.filter(t => t.title === 'חלב').length === 1, 'duplicate voice add collapses to one task');
assert(G.some(t => t.title === 'לחם'), 'app item pushed to Google');
assert(G.some(t => t.title === 'eggs') && !G.some(t => t.title === 'eggs, butter'), 'split task replaced by one task each');
assert(G.some(t => t.title === 'done long ago') && !T.items.some(i => i.norm === 'done long ago'), 'old completed tasks ignored');
const nEntries = T.entries.length, nTasks = G.length;
await sync();
assert(T.entries.length === nEntries && G.length === nTasks, 'second sync is a no-op');

// tick by voice → ticked in app
const milkTask = G.find(t => t.title === 'חלב'); milkTask.status = 'completed'; milkTask.updated = now();
await sync();
assert(ent('i-milk').status === 'done', 'completed in Google → ticked in app');
// tick in app → completed in Google
const bread = ent('i-bread'); bread.status = 'done'; bread.updated_at = now();
await sync();
assert(G.find(t => t.title === 'לחם').status === 'completed', 'ticked in app → completed in Google');
// untick in app
bread.status = 'needed'; bread.updated_at = now();
await sync();
assert(G.find(t => t.title === 'לחם').status === 'needsAction', 'unticked in app → reopened in Google');
// removed in app → deleted in Google
T.entries = T.entries.filter(e => e !== bread);
await sync();
assert(!G.some(t => t.title === 'לחם'), 'removed in app → task deleted');
// deleted in Google → removed from list
const tomTask = G.find(t => t.title === 'עגבניה'); G.splice(G.indexOf(tomTask), 1);
await sync();
assert(!ent('i-tom'), 'deleted in Google → removed from app list');
// both changed: newer wins
const egg = ent(T.items.find(i => i.norm === 'eggs').id), eggTask = G.find(t => t.title === 'eggs');
eggTask.status = 'completed'; eggTask.updated = now(); egg.status = 'pending'; egg.updated_at = now();
await sync();
assert(egg.status === 'done', 'pending in app (still not bought) + completed in Google → ticked');
// pending counts as not done: no flip-flop
const before = calls; await sync();
assert(calls - before <= 2, 'stable after conflict (only token + list fetch)');
// suggestions
assert(M.suggestList([{ id: 'a', title: 'My Tasks' }, { id: 'b', title: 'Shopping list' }]) === 'b', 'suggests "Shopping list"');
assert(M.suggestList([{ id: 'a', title: 'My Tasks' }, { id: 'c', title: 'רשימת קניות' }]) === 'c', 'suggests Hebrew list');
assert(M.suggestList([{ id: 'a', title: 'Work' }, { id: 'd', title: 'Groceries' }]) === 'd', 'suggests Groceries');
assert(M.suggestList([{ id: 'a', title: 'My Tasks' }]) === null, 'no guess when nothing fits');
console.log('all passed');
// claim filter used by the sync action
const q = new Q('gtasks_links'); q.or(`sync_at.is.null,sync_at.lt."2026-12-20T09:00:00.000Z"`);
assert(q.f[0]({ sync_at: '2026-12-20T08:00:00.000Z' }) && !q.f[0]({ sync_at: '2026-12-20T09:30:00.000Z' }), 'claim filter parses quoted time');
const here = new URL('.', import.meta.url);
assert(Deno.readTextFileSync(new URL('../../categories.js', here)) === Deno.readTextFileSync(new URL('../functions/gtasks/categories.js', here)), "function's categories.js matches the app's");

// ---------- note mode: one "Grocery list" task in the main list, items as lines of its notes ----------
{
  T.gtasks_map = []; G.length = 0;
  const L3 = 'L3'; T.lists.push({ id: L3, household_id: H, is_default: false, created_at: '3' });
  T.entries.push({ id: 'n-bread', list_id: L3, item_id: 'i-bread', household_id: H, status: 'needed', qty: '2', updated_at: now(), created_at: '1' });
  T.entries.push({ id: 'n-milk', list_id: L3, item_id: 'i-milk', household_id: H, status: 'done', qty: null, updated_at: now(), created_at: '0' });
  const note = { id: 'NOTE', title: 'Grocery list', notes: '', status: 'needsAction', updated: now() }; G.push(note);
  T.gtasks_links[0] = { ...T.gtasks_links[0], list_id: L3, tasklist_id: 'MAIN', note_task_id: 'NOTE' };
  const nent = (item: string) => T.entries.find(e => e.item_id === item && e.list_id === L3);
  const lines = () => note.notes.split('\n').filter(Boolean);
  await sync();
  assert(note.notes === 'לחם ×2', 'empty note gets our open items (ticked ones left out)');
  note.notes += '\nmilk\nחלב\n3 apples'; // Assistant appends
  await sync();
  assert(nent('i-milk').status === 'needed', 'note line revives a ticked item');
  const apples = T.items.find(i => i.norm === 'apples'); assert(apples && nent(apples.id)?.qty === '3', 'new note line → new item with qty');
  assert(lines().length === lines().filter((v, i, a) => a.indexOf(v) === i).length, 'no duplicate lines');
  assert(lines()[0] === 'לחם ×2' && lines().includes('חלב') && lines().includes('apples ×3'), 'note rewritten clean: ' + JSON.stringify(lines()));
  // ticked in the app → line disappears
  nent('i-bread').status = 'done'; nent('i-bread').updated_at = now();
  await sync();
  assert(!lines().some(l => l.startsWith('לחם')), 'ticked in app → line removed from note');
  // line deleted in the note → removed from our list
  note.notes = lines().filter(l => !l.startsWith('apples')).join('\n');
  await sync();
  assert(!nent(apples.id), 'line deleted in note → removed from app list');
  // added in app → appended
  T.entries.push({ id: 'n-tom', list_id: L3, item_id: 'i-tom', household_id: H, status: 'needed', qty: null, updated_at: now(), created_at: '9' });
  await sync();
  assert(lines().at(-1) === 'עגבניות', 'added in app → appended to note');
  // Assistant writes while we sync: we don't overwrite, and pick it up next time
  T.entries.find(e => e.id === 'n-tom').status = 'done';
  const realGet = globalThis.fetch; let raced = false;
  globalThis.fetch = (async (url: string, init: any = {}) => { const r = await realGet(url, init); if (!raced && (init.method || 'GET') === 'GET' && url.endsWith('/NOTE') && calls > 0) { /* second GET of this round */ } return r; }) as any;
  let gets = 0; globalThis.fetch = (async (url: string, init: any = {}) => { if ((init.method || 'GET') === 'GET' && url.endsWith('/tasks/NOTE') && ++gets === 2) note.notes += '\nbananas'; return realGet(url, init); }) as any;
  const r = await sync();
  assert(r.retry && note.notes.endsWith('bananas'), 'concurrent Assistant add is not overwritten');
  globalThis.fetch = realGet;
  await sync();
  const ban = T.items.find(i => i.norm === 'bananas');
  assert(ban && nent(ban.id) && lines().includes('bananas') && !lines().includes('עגבניות'), 'next sync picks it up and applies the app tick');
  // English line for a Hebrew item: same product
  T.items.push({ id: 'i-cuc', household_id: H, name: 'גזר', norm: 'גזר' });
  T.entries.push({ id: 'n-cuc', list_id: L3, item_id: 'i-cuc', household_id: H, status: 'done', qty: null, updated_at: now(), created_at: '20' });
  note.notes += '\nCarrots';
  await sync();
  assert(!T.items.some(i => i.norm === 'carrots') && nent('i-cuc').status === 'needed', 'English "Carrots" revives the Hebrew גזר');
  assert(lines().includes('גזר') && !lines().includes('Carrots'), 'note line rewritten to the list name');
  // removed in the app → line goes, and is not re-added
  T.entries = T.entries.filter(e => e.id !== 'n-cuc');
  await sync();
  assert(!lines().includes('גזר'), 'removed in app → line removed from note');
  assert(!nent('i-cuc'), 'and not re-added');
  // removed in app while Assistant edits at the same time: line stays this round, still not re-added next round
  T.entries = T.entries.filter(e => e.item_id !== ban.id);
  gets = 0; globalThis.fetch = (async (url: string, init: any = {}) => { if ((init.method || 'GET') === 'GET' && url.endsWith('/tasks/NOTE') && ++gets === 2) note.notes += '\nkiwi'; return realGet(url, init); }) as any;
  await sync(); globalThis.fetch = realGet;
  await sync();
  assert(!nent(ban.id) && !lines().includes('bananas') && lines().includes('kiwi'), 'app removal survives a skipped write');
}
console.log('note mode passed');
