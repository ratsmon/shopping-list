// Google Tasks link: say "Hey Google, add milk to my shopping list" and it lands in our list.
// Two-way mirror between one Google Tasks list (per linked person) and one of the household's lists.
// No background job: the app calls { action: 'sync' } while anyone in the household has it open.
//
// Secrets (Supabase → Edge Functions → Secrets): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
// Deployed with verify_jwt off because Google redirects the browser to /callback; every other
// action checks the user's token itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
// copy of the app's categories.js (keep identical: supabase/tests checks it; redeploy after changing)
import { guess, stripNorm, transKey } from './categories.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const secretKey = (() => {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = k.default || Object.values(k)[0]; if (v) return v as string; } catch { /* fall back */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();
// deno-lint-ignore no-explicit-any
let db: any = createClient(URL_, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
export const _setDb = (x: unknown) => { db = x; }; // tests
const CLIENT_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const CLIENT_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';
const REDIRECT = `${URL_}/functions/v1/gtasks/callback`;
const APP_URL = 'https://ratsmon.github.io/shopping-list/';
const SCOPE = 'https://www.googleapis.com/auth/tasks';
const API = 'https://tasks.googleapis.com/tasks/v1';
const THROTTLE_MS = 20_000; // two phones open at once: only one of them syncs a given link
const PUSH_MS = 3000; // a change made in the app syncs right away, but not on top of a sync that's still running

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
const okReturn = (u: string | null) => !!u && (u.startsWith(APP_URL) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u));

// ---------- names: same rules as the app (app.js) ----------
export function parseLine(s: string) {
  let name = s.trim(), qty: string | null = null, m;
  if ((m = name.match(/^(\d+(?:[.,]\d+)?)\s*[xX×]?\s+(.+)$/))) { qty = m[1]; name = m[2]; }
  else if ((m = name.match(/^(.+?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)$/))) { name = m[1]; qty = m[2]; }
  else if ((m = name.match(/^(.+?)\s+(\d+)$/))) { name = m[1]; qty = m[2]; }
  return { name: name.trim(), qty };
}
export function splitTitle(text: string) {
  return text.split(/\r?\n|,|،|;|\t/).map(s => s.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean);
}
function stemWord(w: string) {
  for (const suf of ['ימ', 'ות', 'ה', 'es', 's']) if (w.length > suf.length + 2 && w.endsWith(suf)) return w.slice(0, -suf.length);
  return w;
}
const dupKey = (norm: string) => norm.split(' ').filter(Boolean).map(stemWord).sort().join(' ');
function lev1(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
type Item = { id: string; name: string; norm: string };
export function findItem(items: Item[], name: string) {
  const n = stripNorm(name);
  return items.find(it => it.norm === n) || items.find(it => dupKey(it.norm) === dupKey(n))
    || (n.length >= 5 ? items.find(it => it.norm.length >= 5 && lev1(it.norm, n)) : undefined)
    || ((tk => tk ? items.find(it => transKey(it.name) === tk) : undefined)(transKey(name))) || null; // other language
}
const taskTitle = (name: string, qty: string | null) => (qty ? `${name} ×${qty}` : name);

// Which existing Google list is most likely the shopping list (Hebrew + English names)?
const LIST_RX = [
  /^(my )?(grocer(y|ies)|shopping)( list)?$|^רשימת קניות$|^קניות$|^מצרכים$/i,
  /grocer|shopping|supermarket|קניות|קניה|סופר|מכולת|מצרכים|רשימת/i,
  /\bshop\b|\bfood\b|market|buy|אוכל|שוק/i,
];
export function suggestList(lists: { id: string; title: string }[]) {
  for (const rx of LIST_RX) { const hit = lists.find(l => rx.test(l.title.trim())); if (hit) return hit.id; }
  return null;
}

// ---------- Google ----------
async function google(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (r.status === 204) return null;
  const body = await r.json().catch(() => null);
  if (!r.ok) { const e = new HttpError(r.status, body?.error?.message || `google ${r.status}`); throw e; }
  return body;
}
async function tokenFor(link: any): Promise<string> {
  if (link.access_token && link.access_expires && Date.parse(link.access_expires) > Date.now() + 60_000) return link.access_token;
  if (!link.refresh_token) throw new HttpError(409, 'reconnect');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: link.refresh_token }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (b.error === 'invalid_grant') { await db.from('gtasks_links').update({ refresh_token: null, access_token: null, last_error: 'reconnect' }).eq('user_id', link.user_id); throw new HttpError(409, 'reconnect'); }
    throw new HttpError(502, b.error_description || b.error || 'token refresh failed');
  }
  link.access_token = b.access_token;
  link.access_expires = new Date(Date.now() + (b.expires_in || 3600) * 1000).toISOString();
  await db.from('gtasks_links').update({ access_token: link.access_token, access_expires: link.access_expires }).eq('user_id', link.user_id);
  return link.access_token;
}
async function allTasks(token: string, tl: string) {
  const out: any[] = [];
  let page = '';
  do {
    const b = await google(token, `/lists/${encodeURIComponent(tl)}/tasks?showCompleted=true&showHidden=true&maxResults=100${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    out.push(...(b?.items || []));
    page = b?.nextPageToken || '';
  } while (page);
  return out;
}

// ---------- sync one link ----------
// deno-lint-ignore no-explicit-any
const must = (r: { data: any; error: any }): any => { if (r.error) throw r.error; return r.data; };

async function targetList(link: any) {
  if (link.list_id) {
    const l = must(await db.from('lists').select('id').eq('id', link.list_id).eq('household_id', link.household_id).maybeSingle());
    if (l) return link.list_id as string;
  }
  const ls = must(await db.from('lists').select('id, is_default').eq('household_id', link.household_id).order('created_at')) as any[];
  return (ls.find(l => l.is_default) || ls[0])?.id as string | undefined;
}

export async function syncLink(link: any) {
  const token = await tokenFor(link);
  const listId = await targetList(link);
  if (!listId || !link.tasklist_id) return { added: 0 };
  if (link.note_task_id) return syncNote(link, token, listId);
  const hid = link.household_id, who = link.user_id;
  const tl = encodeURIComponent(link.tasklist_id);
  let tasks: any[];
  try { tasks = await allTasks(token, link.tasklist_id); }
  catch (e) { if (e instanceof HttpError && e.status === 404) { await db.from('gtasks_links').update({ tasklist_id: null, last_error: 'list-gone' }).eq('user_id', who); throw new HttpError(409, 'list-gone'); } throw e; }
  const items = must(await db.from('items').select('id, name, norm').eq('household_id', hid)) as Item[];
  const entries = new Map((must(await db.from('entries').select('id, item_id, status, qty, updated_at').eq('list_id', listId)) as any[]).map(e => [e.id, e]));
  const maps = new Map((must(await db.from('gtasks_map').select('*').eq('user_id', who)) as any[]).map(m => [m.task_id, m]));
  const mappedEntries = new Set([...maps.values()].map(m => m.entry_id));
  const seen = new Set<string>();
  const upMap: any[] = [], delMap: string[] = [];
  let added = 0;

  const setEntry = async (e: any, patch: any) => { Object.assign(e, patch); must(await db.from('entries').update({ ...patch, updated_by: who }).eq('id', e.id)); };
  const patchTask = async (id: string, done: boolean) => google(token, `/lists/${tl}/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(done ? { status: 'completed' } : { status: 'needsAction', completed: null }) });
  const delTask = (id: string) => google(token, `/lists/${tl}/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(e => { if (!(e instanceof HttpError && e.status === 404)) throw e; });

  // a new item said to Google: add it the way the app would (dedupe, category, revive a ticked one)
  async function addName(raw: string) {
    const { name, qty } = parseLine(raw);
    if (!name) return null;
    let it = findItem(items, name);
    if (!it) {
      const row = { household_id: hid, name, norm: stripNorm(name), category: guess(name).category, labels: [] };
      const ins = await db.from('items').insert(row).select('id, name, norm').single();
      if (ins.error?.code === '23505') it = must(await db.from('items').select('id, name, norm').eq('household_id', hid).eq('norm', row.norm).single()) as Item;
      else it = must(ins) as Item;
      items.push(it!);
    }
    let e = [...entries.values()].find(x => x.item_id === it!.id);
    if (e) {
      if (e.status === 'done') { await setEntry(e, { status: 'needed', ...(qty ? { qty } : {}) }); added++; }
      else if (qty && qty !== e.qty) await setEntry(e, { qty });
    } else {
      const ins = await db.from('entries').insert({ list_id: listId, item_id: it!.id, household_id: hid, status: 'needed', qty, updated_by: who }).select('id, item_id, status, qty, updated_at').single();
      if (ins.error?.code === '23505') e = must(await db.from('entries').select('id, item_id, status, qty, updated_at').eq('list_id', listId).eq('item_id', it!.id).single());
      else e = must(ins);
      entries.set(e.id, e); added++;
    }
    return e;
  }

  for (const t of tasks) {
    seen.add(t.id);
    const m = maps.get(t.id);
    const tDone = t.status === 'completed';
    if (!m) {
      if (tDone || !(t.title || '').trim()) continue; // old done tasks and blank ones stay in Google only
      const parts = splitTitle(t.title);
      if (parts.length > 1) { // "milk, eggs, bread": one row each; the new rows get their own tasks below
        for (const p of parts) await addName(p);
        await delTask(t.id);
        continue;
      }
      const e = await addName(parts[0]);
      if (!e || mappedEntries.has(e.id)) { await delTask(t.id); continue; } // said twice: keep one task
      mappedEntries.add(e.id);
      upMap.push({ user_id: who, task_id: t.id, entry_id: e.id, task_updated: t.updated, done: false });
      continue;
    }
    const e = entries.get(m.entry_id);
    if (!e) { await delTask(t.id); delMap.push(t.id); continue; } // removed from our list
    const eDone = e.status === 'done';
    let taskUpdated = t.updated, done = eDone;
    if (tDone !== eDone) {
      const taskChanged = t.updated !== m.task_updated, entryChanged = eDone !== m.done;
      const googleWins = taskChanged && (!entryChanged || Date.parse(t.updated) > Date.parse(e.updated_at));
      if (googleWins) { await setEntry(e, { status: tDone ? 'done' : 'needed' }); done = tDone; }
      else { const r = await patchTask(t.id, eDone); taskUpdated = r?.updated || taskUpdated; }
    }
    if (taskUpdated !== m.task_updated || done !== m.done) upMap.push({ ...m, task_updated: taskUpdated, done });
  }
  // deleted in Google: take it off our list too
  for (const [taskId, m] of maps) if (!seen.has(taskId)) {
    delMap.push(taskId);
    const e = entries.get(m.entry_id);
    if (e && e.status !== 'done') { must(await db.from('entries').delete().eq('id', e.id)); entries.delete(e.id); }
  }
  // added in our app: mirror to Google (only what's still needed, not the bought history)
  const names = new Map(items.map(i => [i.id, i.name]));
  for (const e of entries.values()) {
    if (e.status === 'done' || mappedEntries.has(e.id) || !names.has(e.item_id)) continue;
    const r = await google(token, `/lists/${tl}/tasks`, { method: 'POST', body: JSON.stringify({ title: taskTitle(names.get(e.item_id)!, e.qty) }) });
    mappedEntries.add(e.id);
    upMap.push({ user_id: who, task_id: r.id, entry_id: e.id, task_updated: r.updated, done: false });
  }
  if (delMap.length) must(await db.from('gtasks_map').delete().eq('user_id', who).in('task_id', delMap));
  if (upMap.length) must(await db.from('gtasks_map').upsert(upMap));
  await db.from('gtasks_links').update({ last_ok: new Date().toISOString(), last_error: null }).eq('user_id', who);
  return { added };
}

// ---------- note mode ----------
// Google Assistant only writes to the main Tasks list, so there the shopping list is one task
// ("Grocery list") whose notes hold one item per line. We mirror our list's open items into that text.
// The map remembers which of our rows were in the note last time we wrote it, so a line the person
// deleted reads as "remove", and a line we haven't seen reads as "add".
export async function syncNote(link: any, token: string, listId: string) {
  const hid = link.household_id, who = link.user_id;
  const path = `/lists/${encodeURIComponent(link.tasklist_id)}/tasks/${encodeURIComponent(link.note_task_id)}`;
  let task: any;
  try { task = await google(token, path); }
  catch (e) { if (e instanceof HttpError && e.status === 404) task = null; else throw e; }
  if (!task || task.deleted) { await db.from('gtasks_links').update({ note_task_id: null, tasklist_id: null, last_error: 'list-gone' }).eq('user_id', who); throw new HttpError(409, 'list-gone'); }
  const items = must(await db.from('items').select('id, name, norm').eq('household_id', hid)) as Item[];
  const entries = new Map((must(await db.from('entries').select('id, item_id, status, qty, updated_at, created_at').eq('list_id', listId)) as any[]).map(e => [e.id, e]));
  // what we wrote last time: rows (entry ids), their products (item ids) and the line text keys
  const maps = must(await db.from('gtasks_map').select('task_id, entry_id, task_updated').eq('user_id', who)) as any[];
  const mapped = new Set(maps.map(m => m.entry_id));
  const mappedItems = new Set(maps.filter(m => m.task_id.startsWith('i:')).map(m => m.task_id.slice(2)));
  const mappedLines = new Set(maps.map(m => m.task_updated).filter(Boolean));
  const lineKey = (s: string) => dupKey(stripNorm(parseLine(s).name));
  let added = 0;
  const setEntry = async (e: any, patch: any) => { Object.assign(e, patch); must(await db.from('entries').update({ ...patch, updated_by: who }).eq('id', e.id)); };
  const lineFor = (e: any) => taskTitle(items.find(i => i.id === e.item_id)?.name || '', e.qty);

  const before = String(task.notes || '');
  const inNote: string[] = []; // entry ids, in the note's order
  for (const raw of splitTitle(before)) {
    const { name, qty } = parseLine(raw);
    if (!name) continue;
    let it = findItem(items, name);
    let e = it ? [...entries.values()].find(x => x.item_id === it!.id) : undefined;
    const ours = (e && mapped.has(e.id)) || (it && mappedItems.has(it.id)) || mappedLines.has(lineKey(raw));
    if (ours && !(e && mapped.has(e.id))) continue; // we wrote it, and it's since been removed in the app: drop the line
    if (!ours) { // a line we didn't write: someone said it to Google
      if (!it) {
        const row = { household_id: hid, name, norm: stripNorm(name), category: guess(name).category, labels: [] };
        const ins = await db.from('items').insert(row).select('id, name, norm').single();
        it = ins.error?.code === '23505' ? must(await db.from('items').select('id, name, norm').eq('household_id', hid).eq('norm', row.norm).single()) : must(ins);
        items.push(it!);
      }
      if (e) {
        if (e.status === 'done') { await setEntry(e, { status: 'needed', ...(qty ? { qty } : {}) }); added++; }
        else if (qty && qty !== e.qty) await setEntry(e, { qty });
      } else {
        const ins = await db.from('entries').insert({ list_id: listId, item_id: it!.id, household_id: hid, status: 'needed', qty, updated_by: who }).select('id, item_id, status, qty, updated_at, created_at').single();
        e = ins.error?.code === '23505' ? must(await db.from('entries').select('id, item_id, status, qty, updated_at, created_at').eq('list_id', listId).eq('item_id', it!.id).single()) : must(ins);
        entries.set(e.id, e); added++;
      }
    }
    if (e && !inNote.includes(e.id)) inNote.push(e.id);
  }
  // lines deleted from the note: take them off our list (unless already ticked)
  for (const id of mapped) if (!inNote.includes(id)) {
    const e = entries.get(id);
    if (e && e.status !== 'done') { must(await db.from('entries').delete().eq('id', id)); entries.delete(id); }
  }
  // the note should now read: what's still open, keeping the note's order, then new rows from the app
  const open = (id: string) => { const e = entries.get(id); return e && e.status !== 'done'; };
  const keep = inNote.filter(open);
  const fresh = [...entries.values()].filter(e => e.status !== 'done' && !keep.includes(e.id) && items.some(i => i.id === e.item_id))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).map(e => e.id);
  const want = [...keep, ...fresh];
  const text = want.map(id => lineFor(entries.get(id))).join('\n');
  if (text.trim() !== before.trim()) {
    const now = await google(token, path); // Assistant may have just added a line: don't overwrite it, catch it next time
    if (String(now?.notes || '') !== before) return { added, retry: true };
    await google(token, path, { method: 'PATCH', body: JSON.stringify({ notes: text }) });
  }
  must(await db.from('gtasks_map').delete().eq('user_id', who));
  if (want.length) must(await db.from('gtasks_map').insert(want.map(id => { const e = entries.get(id); return { user_id: who, task_id: 'i:' + e.item_id, entry_id: id, task_updated: lineKey(lineFor(e)), done: false }; })));
  await db.from('gtasks_links').update({ last_ok: new Date().toISOString(), last_error: null }).eq('user_id', who);
  return { added };
}
const NOTE_RX = /grocer|shopping|קניות|קניה|סופר|מצרכים|רשימת/i;

// ---------- actions ----------
async function userFrom(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, 'not signed in');
  return data.user;
}
async function memberOf(uid: string, hid: string) {
  const m = must(await db.from('household_members').select('user_id').eq('household_id', hid).eq('user_id', uid).maybeSingle());
  if (!m) throw new HttpError(403, 'not a member');
}
async function myLink(uid: string) {
  const l = must(await db.from('gtasks_links').select('*').eq('user_id', uid).maybeSingle());
  if (!l) throw new HttpError(404, 'not linked');
  return l;
}
const publicLink = (l: any, uid: string) => ({ mine: l.user_id === uid, user_id: l.user_id, household_id: l.household_id, list_id: l.list_id, tasklist_title: l.tasklist_title, note: !!l.note_task_id, linked: !!l.refresh_token, ready: !!(l.refresh_token && l.tasklist_id), last_ok: l.last_ok, last_error: l.last_error });

async function handle(req: Request) {
  const path = new URL(req.url).pathname;
  if (path.endsWith('/callback')) return callback(req);
  if (!CLIENT_ID || !CLIENT_SECRET) throw new HttpError(503, 'not-configured');
  const user = await userFrom(req);
  const body = await req.json().catch(() => ({}));
  switch (body.action) {
    case 'status': { // links in this household (anyone's), so every member sees whether voice is on
      await memberOf(user.id, body.household_id);
      const ls = must(await db.from('gtasks_links').select('*').eq('household_id', body.household_id)) as any[];
      const mine = must(await db.from('gtasks_links').select('*').eq('user_id', user.id).maybeSingle());
      return json({ links: ls.map(l => publicLink(l, user.id)), mine: mine ? publicLink(mine, user.id) : null });
    }
    case 'start': {
      await memberOf(user.id, body.household_id);
      const state = crypto.randomUUID();
      const prev = must(await db.from('gtasks_links').select('user_id, household_id').eq('user_id', user.id).maybeSingle());
      if (prev && prev.household_id !== body.household_id) await db.from('gtasks_map').delete().eq('user_id', user.id);
      must(await db.from('gtasks_links').upsert({ user_id: user.id, household_id: body.household_id, state, return_to: okReturn(body.return_to) ? body.return_to : APP_URL, ...(prev && prev.household_id !== body.household_id ? { tasklist_id: null, tasklist_title: null, list_id: null } : {}) }));
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state, ...(user.email ? { login_hint: user.email } : {}) });
      return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
    }
    case 'lists': { // the person's Google task lists, with our best guess at the shopping one
      const l = await myLink(user.id);
      const b = await google(await tokenFor(l), '/users/@me/lists?maxResults=100');
      const lists = (b?.items || []).map((x: any) => ({ id: x.id, title: x.title }));
      // tasks in the main list that look like a shopping note (where Google Assistant writes)
      const main = await google(await tokenFor(l), '/lists/@default/tasks?showCompleted=false&maxResults=100');
      const def = await google(await tokenFor(l), '/users/@me/lists/@default');
      const notes = (main?.items || []).filter((t: any) => NOTE_RX.test(t.title || '')).map((t: any) => ({ id: t.id, title: t.title, lines: splitTitle(t.notes || '').length }));
      return json({ lists, suggested: suggestList(lists), current: l.note_task_id ? null : l.tasklist_id, notes, currentNote: l.note_task_id, mainTitle: def?.title || '' });
    }
    case 'choose': {
      const l = await myLink(user.id);
      const token = await tokenFor(l);
      let id = body.tasklist_id, title = '', noteId: string | null = null;
      if (body.note_task_id || body.create_note) { // a note in the main list
        id = (await google(token, '/users/@me/lists/@default'))?.id;
        if (body.note_task_id) title = (await google(token, `/lists/${encodeURIComponent(id)}/tasks/${encodeURIComponent(body.note_task_id)}`))?.title || '';
        else {
          title = String(body.create_note).trim().slice(0, 100);
          if (!title) throw new HttpError(400, 'name needed');
          const t = await google(token, `/lists/${encodeURIComponent(id)}/tasks`, { method: 'POST', body: JSON.stringify({ title, notes: '' }) });
          body.note_task_id = t.id; title = t.title;
        }
        noteId = body.note_task_id;
      } else if (!id) {
        title = String(body.create_title || '').trim().slice(0, 100);
        if (!title) throw new HttpError(400, 'name needed');
        const r = await google(token, '/users/@me/lists', { method: 'POST', body: JSON.stringify({ title }) });
        id = r.id; title = r.title;
      } else title = (await google(token, `/users/@me/lists/${encodeURIComponent(id)}`))?.title || '';
      if (body.list_id) { const ok = must(await db.from('lists').select('id').eq('id', body.list_id).eq('household_id', l.household_id).maybeSingle()); if (!ok) throw new HttpError(400, 'bad list'); }
      if (id !== l.tasklist_id || noteId !== (l.note_task_id || null) || (body.list_id || null) !== l.list_id) await db.from('gtasks_map').delete().eq('user_id', user.id);
      Object.assign(l, { tasklist_id: id, tasklist_title: title, note_task_id: noteId, list_id: body.list_id || null, sync_at: new Date().toISOString() });
      must(await db.from('gtasks_links').update({ tasklist_id: id, tasklist_title: title, note_task_id: noteId, list_id: l.list_id, sync_at: l.sync_at, last_error: null }).eq('user_id', user.id));
      const res = await syncLink(l);
      return json({ ok: true, ...res, link: publicLink(l, user.id) });
    }
    case 'unlink': {
      const l = must(await db.from('gtasks_links').select('*').eq('user_id', user.id).maybeSingle());
      if (l?.refresh_token) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(l.refresh_token), { method: 'POST' }).catch(() => {});
      must(await db.from('gtasks_links').delete().eq('user_id', user.id));
      return json({ ok: true });
    }
    case 'sync': { // called by the app while it's open; syncs every linked person in the household
      await memberOf(user.id, body.household_id);
      const ls = must(await db.from('gtasks_links').select('user_id').eq('household_id', body.household_id).not('refresh_token', 'is', null).not('tasklist_id', 'is', null)) as any[];
      const results: any[] = [];
      for (const { user_id } of ls) {
        // claim it, so two open phones don't both import the same new task
        const cut = new Date(Date.now() - (body.force || body.push ? PUSH_MS : THROTTLE_MS)).toISOString();
        const claimed = must(await db.from('gtasks_links').update({ sync_at: new Date().toISOString() }).eq('user_id', user_id).or(`sync_at.is.null,sync_at.lt."${cut}"`).select('*')) as any[];
        if (!claimed.length) { results.push({ user_id, skipped: true }); continue; }
        try { results.push({ user_id, ...(await syncLink(claimed[0])) }); }
        catch (e) {
          const msg = e instanceof HttpError ? e.message : String((e as any)?.message || e);
          if (!(e instanceof HttpError && e.status === 409)) await db.from('gtasks_links').update({ last_error: msg.slice(0, 200) }).eq('user_id', user_id);
          results.push({ user_id, error: msg });
        }
      }
      return json({ links: ls.length, results });
    }
  }
  throw new HttpError(400, 'unknown action');
}

async function callback(req: Request) {
  const u = new URL(req.url);
  const state = u.searchParams.get('state') || '', code = u.searchParams.get('code');
  const back = (to: string, v: string) => new Response(null, { status: 302, headers: { Location: to + (to.includes('?') ? '&' : '?') + 'gtasks=' + v } });
  if (!state) return back(APP_URL, 'error');
  const l = must(await db.from('gtasks_links').select('*').eq('state', state).maybeSingle());
  if (!l) return back(APP_URL, 'error');
  const to = okReturn(l.return_to) ? l.return_to : APP_URL;
  if (!code) return back(to, 'cancel');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.refresh_token || !String(b.scope || '').includes(SCOPE)) return back(to, b.refresh_token ? 'scope' : 'error');
  must(await db.from('gtasks_links').update({
    refresh_token: b.refresh_token, access_token: b.access_token,
    access_expires: new Date(Date.now() + (b.expires_in || 3600) * 1000).toISOString(), state: null, last_error: null,
  }).eq('user_id', l.user_id));
  return back(to, 'linked');
}

if (!Deno.env.get('GTASKS_TEST')) Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try { return await handle(req); }
  catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: String((e as any)?.message || e) }, 500);
  }
});
