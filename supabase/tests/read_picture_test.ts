// Run: deno run -A supabase/tests/read_picture_test.ts   (fakes the database and Gemini)
Deno.env.set('PICTURE_TEST', '1'); Deno.env.set('SUPABASE_URL', 'https://x.supabase.co'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'k');
const M = await import('../functions/read-picture/index.ts');
const assert = (c: unknown, m: string) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };
// deno-lint-ignore no-explicit-any
type Any = any;
const q = (hid?: string): Any => ({ select: () => q(hid), eq: (k: string, v: string) => q(k === 'household_id' ? v : hid), maybeSingle: () => Promise.resolve({ data: hid === 'h1' ? {} : null, error: null }) });
M._setDb({ auth: { getUser: (t: string) => Promise.resolve(t === 'good' ? { data: { user: { id: 'u' } } } : { data: {}, error: {} }) }, from: () => q() });
let replies: Response[] = []; const sent: Any[] = [];
globalThis.fetch = ((url: string, init: Any) => { sent.push({ url, body: JSON.parse(init.body) }); return Promise.resolve(replies.shift()!); }) as Any;
const answer = (o: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: JSON.stringify(o) }] } }] }));
const call = async (body: Any, token = 'good') => { const r = await M.serve(new Request('https://f/', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })); return { s: r.status, b: await r.json() }; };
const pic = { household_id: 'h1', image: 'aGk=', mime: 'image/jpeg', lang: 'he' };

assert((await call(pic, 'bad')).s === 401, 'needs sign-in');
assert((await call({ ...pic, household_id: 'h2' })).s === 403, 'needs a household');
assert((await call({ ...pic, mime: 'text/html' })).s === 400, 'only pictures');
assert((await call(pic)).b.error === 'not-configured', 'says when there is no key');
assert(!sent.length, 'none of those reached Gemini');
Deno.env.set('GEMINI_API_KEY', 'k');
replies = [answer({ items: [{ name: ' חלב ', qty: 'x2' }, { name: '', qty: '1' }, { name: 'עגבניות', qty: '1.5 ק״ג' }, { name: 'bread', qty: '' }] })];
let r = await call(pic);
assert(JSON.stringify(r.b.items) === JSON.stringify([{ name: 'חלב', qty: '2' }, { name: 'עגבניות', qty: '1.5 ק״ג' }, { name: 'bread', qty: null }]), 'returns tidy items');
replies = [new Response('{}', { status: 429 }), answer({ items: [] })]; sent.length = 0;
r = await call(pic);
assert(r.s === 200 && sent.length === 2 && sent[0].url !== sent[1].url, 'falls back to the second model');
replies = [new Response('{}', { status: 429 }), new Response('{}', { status: 429 })];
assert((await call(pic)).b.error === 'busy', 'says when the free quota is used up');
replies = [new Response('API_KEY_INVALID', { status: 400 })];
assert((await call(pic)).b.error === 'not-configured', 'a bad key reads as not set up');
