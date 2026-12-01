// The Edge Function summarize-chat, run in Node (which reads its TypeScript) with stand-ins for Deno,
// Anthropic and Supabase (edge/): which messages it reads for the summary, and when it says no.
//   npm test        (in supabase/tests; or: node --import ./edge/register.mjs summarize-chat.test.mjs)
const FILE = process.argv[2] ?? new URL('../functions/summarize-chat/index.ts', import.meta.url).href;

let handler;
const env = { SUPABASE_URL: 'http://supabase.test', SUPABASE_ANON_KEY: 'anon', ANTHROPIC_API_KEY: 'sk-test' };
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (name) => env[name] } };
await import(FILE);

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => (ok ? passed++ : failures.push(`${name}${detail ? ` (${detail})` : ''}`));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ANNA = '00000000-0000-4000-8000-00000000000a';
const BELA = '00000000-0000-4000-8000-00000000000b';
const GROUP = '00000000-0000-4000-8000-0000000000aa';
const DM = `dm:${[ANNA, BELA].sort().join(':')}`;
const rows = [
  { sender_user_id: BELA, content: 'Holnap 10-re hozod a diákat?', created_at: '2026-12-01T10:00:00.000Z', commitment_id: null, attachment: null },
  { sender_user_id: ANNA, content: 'Igen', created_at: '2026-12-01T10:01:00.000Z', commitment_id: null, attachment: null },
];

function query(result) {
  const q = { calls: [] };
  for (const name of ['select', 'eq', 'gt', 'order', 'limit', 'in']) q[name] = (...args) => { q.calls.push([name, ...args]); return q; };
  q.maybeSingle = async () => result;
  q.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return q;
}

async function call(body, { allowed = true, thread = { cleared_at: null } } = {}) {
  const queries = [];
  let asked = 0;
  globalThis.__anthropic = async () => {
    asked++;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ summary: ['Béla asks for the slides'], commitments: [], decisions: [] }) }] };
  };
  globalThis.__createClient = () => ({
    auth: { getUser: async () => ({ data: { user: { id: ANNA } } }) },
    rpc: async (name, params) => (name === 'conversation_ai_allowed' && params.p_key ? { data: allowed } : { data: null }),
    from: (table) => {
      const result = table === 'unified_threads' ? { data: thread }
        : table === 'unified_messages' ? { data: [...rows].reverse() }
        : { data: [{ id: BELA, display_name: 'Béla Nagy' }] };
      const q = query(result);
      queries.push([table, q]);
      return q;
    },
  });
  const response = await handler(new Request('http://edge.test/', {
    method: 'POST', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  const reads = queries.filter(([t]) => t === 'unified_messages').flatMap(([, q]) => q.calls);
  return { status: response.status, body: await response.json(), reads, asked };
}

const r1 = await call({ thread: `user:${BELA}` });
check('dm: sums up', r1.status === 200 && eq(r1.body.summary, ['Béla asks for the slides']) && r1.body.count === 2, JSON.stringify(r1.body));
check('dm: reads the pair\'s messages', r1.reads.some((c) => eq(c, ['eq', 'conversation', DM])));
check('dm: never read: from the start', !r1.reads.some((c) => c[0] === 'gt'));

const r2 = await call({ thread: `group:${GROUP}`, since: '2026-12-01T09:00:00.000Z' });
check('group: reads the group\'s messages since the last read', r2.reads.some((c) => eq(c, ['eq', 'conversation', `group:${GROUP}`]))
  && r2.reads.some((c) => eq(c, ['gt', 'created_at', '2026-12-01T09:00:00.000Z'])));

const later = '2026-12-01T09:30:00.000Z';
const r3 = await call({ thread: `user:${BELA}`, since: '2026-12-01T09:00:00.000Z' }, { thread: { cleared_at: later } });
check('cleared after the last read: from the clearing', r3.reads.some((c) => eq(c, ['gt', 'created_at', later])) && r3.reads.filter((c) => c[0] === 'gt').length === 1);
const r4 = await call({ thread: `user:${BELA}`, since: '2026-12-01T09:45:00.000Z' }, { thread: { cleared_at: later } });
check('read after the clearing: from the last read', r4.reads.some((c) => eq(c, ['gt', 'created_at', '2026-12-01T09:45:00.000Z'])));

const r5 = await call({ thread: `user:${BELA}` }, { thread: null });
check('not in the caller\'s list → 404, the AI not asked', r5.status === 404 && r5.asked === 0);
const r6 = await call({ thread: `user:${BELA}` }, { allowed: false });
check('without everyone\'s consent → 403, the AI not asked', r6.status === 403 && r6.body.error === 'consent' && r6.asked === 0);
const r7 = await call({ thread: 'dm:whatever' });
check('not a conversation → 400', r7.status === 400);

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
