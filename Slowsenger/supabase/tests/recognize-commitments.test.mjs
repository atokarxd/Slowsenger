// The Edge Function recognize-commitments, run in Node (which reads its TypeScript) with stand-ins for Deno,
// Anthropic and Supabase (edge/): which suggestions it makes from the recognizer's items, in a direct
// conversation and in a group, and what it asks the database to record.
//   npm test        (in supabase/tests; or: node --import ./edge/register.mjs recognize-commitments.test.mjs)
const FILE = process.argv[2] ?? new URL('../functions/recognize-commitments/index.ts', import.meta.url).href;

let handler;
const env = { SUPABASE_URL: 'http://supabase.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ANTHROPIC_API_KEY: 'sk-test' };
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (name) => env[name] } };
const fn = await import(FILE);

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => (ok ? passed++ : failures.push(`${name}${detail ? ` (${detail})` : ''}`));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ANNA = '00000000-0000-4000-8000-00000000000a';
const BELA = '00000000-0000-4000-8000-00000000000b';
const CILI = '00000000-0000-4000-8000-00000000000c';
const DANI = '00000000-0000-4000-8000-00000000000d';
const GROUP = '00000000-0000-4000-8000-0000000000aa';
const now = Date.now();
const at = (secondsAgo) => new Date(now - secondsAgo * 1000).toISOString();
const msg = (id, sender, content, secondsAgo) => ({ id, sender_user_id: sender, content, created_at: at(secondsAgo), commitment_id: null, attachment: null });
const turn = (id, author, content, secondsAgo = 5) => ({ id, author, message: msg(`m-${id}`, author, content, secondsAgo) });
const item = (overrides) => ({ kind: 'request', task: 'Send the slides', owner: [], deadline: null, agreement: 'none', evidence: ['t2'], ...overrides });

// ─── groupSuggestionsOf ───
const letters = new Map([[ANNA, 'A'], [BELA, 'B'], [CILI, 'C']]);
const turns = [turn('t1', BELA, 'Ki csinálja a diákat?', 30), turn('t2', ANNA, 'Béla és Cili, megcsinálnátok péntekig a diákat?')];
const g = (items) => fn.groupSuggestionsOf(items, turns, letters, 'Europe/Budapest');
const two = g([item({ owner: ['C', 'B'], deadline: 'péntekig' })]);
check('group: one suggestion for the owners named, ids in order', two.length === 1 && eq(two[0].ownerIds, [BELA, CILI].sort()), JSON.stringify(two));
check('group: asked by whoever wrote it', two[0]?.requestedBy === ANNA);
check('group: the day said becomes the date', !!two[0]?.due && two[0].hasTime === false && two[0].title === 'Send the slides');
check('group: everyone = the others, not who said it', eq(g([item({ owner: ['all'] })])[0]?.ownerIds, [BELA, CILI].sort()));
check('group: nobody named: nothing (a question in a group)', g([item({ owner: [] })]).length === 0);
check('group: a letter of nobody here: nothing', g([item({ owner: ['B', 'Z'] })]).length === 0);
check('group: refused or conditional: nothing', g([item({ owner: ['B'], agreement: 'refused' }), item({ owner: ['C'], agreement: 'conditional' })]).length === 0);
check('group: only what the newest turn says', g([item({ owner: ['B'], evidence: ['t1'] })]).length === 0);
check('group: the same owners from one message once', g([item({ owner: ['B'] }), item({ owner: ['B'], task: 'Other' })]).length === 1);
const meeting = g([item({ kind: 'group_plan', task: 'Gym', owner: [], deadline: 'holnap 11-kor' })]);
check('group: a meeting with a day and time is for everyone else', meeting.length === 1 && meeting[0].meeting && eq(meeting[0].ownerIds, [BELA, CILI].sort()) && meeting[0].hasTime);
const undated = [turn('t1', BELA, 'Mozogni kéne', 30), turn('t2', ANNA, 'Menjünk edzeni valamikor?')];
check('group: a plan without a day is not a meeting',
  fn.groupSuggestionsOf([item({ kind: 'group_plan', task: 'Gym', owner: [] })], undated, letters, 'Europe/Budapest').length === 0);
check('group: starts in the earliest message it rests on', g([item({ owner: ['B'], evidence: ['t1', 't2'] })])[0]?.sourceMessageId === 'm-t1');

// ─── suggestionsOf (direct conversations, unchanged) ───
const dmLetters = new Map([[ANNA, 'A'], [BELA, 'B']]);
const dm = (items) => fn.suggestionsOf(items, turns.map((t) => (t.author === CILI ? { ...t, author: BELA } : t)), dmLetters, 'Europe/Budapest');
const dmOne = dm([item({ owner: ['B'] })]);
check('dm: one per owner, asked by the writer', dmOne.length === 1 && dmOne[0].ownerId === BELA && dmOne[0].requestedBy === ANNA && dmOne[0].itemKey === BELA);
check('dm: all = both', eq(dm([item({ owner: ['all'] })]).map((s) => s.ownerId), [ANNA, BELA]));
check('dm: nobody named stays open', dm([item({ owner: [] })])[0]?.ownerId === null && dm([item({ owner: [] })])[0]?.itemKey === 'none');
check('dm: the writer\'s own is not asked for', dm([item({ owner: ['A'], kind: 'commitment' })])[0]?.requestedBy === null);
const dmMeeting = dm([item({ kind: 'group_plan', task: 'Gym', owner: [], deadline: 'holnap 11-kor' })]);
check('dm: a meeting is for the other one', dmMeeting.length === 1 && dmMeeting[0].ownerId === BELA && dmMeeting[0].meeting);
check('dm: at most three', dm([1, 2, 3, 4].map((n) => item({ owner: ['B'], task: `T${n}`, evidence: ['t2'] })).map((it, i) => ({ ...it, owner: [i % 2 ? 'A' : 'B'] }))).length <= 3);

// ─── The handler ───
function query(result) {
  const q = { calls: [] };
  for (const name of ['select', 'eq', 'gt', 'order', 'limit', 'in']) q[name] = (...args) => { q.calls.push([name, ...args]); return q; };
  q.maybeSingle = async () => result;
  q.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return q;
}

async function call(body, { groups, allowed = true, messages, items, serverRpc, clearedAt = null } = {}) {
  const rpcCalls = [];
  const queries = [];
  let excerpt = '';
  globalThis.__anthropic = async (request) => {
    excerpt = request.messages[0].content;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ items, expected_action: 'suggest', uncertainty: '' }) }] };
  };
  globalThis.__createClient = (url, key) => {
    if (key === 'service') return { rpc: async (name, params) => { rpcCalls.push([name, params]); return serverRpc?.(name, params) ?? { data: 'new-id', error: null }; } };
    return {
      auth: { getUser: async () => ({ data: { user: { id: ANNA } } }) },
      rpc: async (name, params) => {
        if (name === 'my_groups') return { data: groups ?? [] };
        if (name === 'conversation_ai_allowed') { rpcCalls.push([name, params]); return { data: allowed }; }
        return { data: null };
      },
      from: (table) => {
        const result = table === 'unified_threads' ? { data: { cleared_at: clearedAt } }
          : table === 'unified_messages' ? { data: [...messages].reverse() }
          : { data: [{ id: ANNA, display_name: 'Anna Kovács' }, { id: BELA, display_name: 'Béla Nagy' }, { id: CILI, display_name: 'Cili' }] };
        const q = query(result);
        queries.push([table, q]);
        return q;
      },
    };
  };
  const response = await handler(new Request('http://edge.test/', {
    method: 'POST', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json(), rpcCalls, queries, excerpt };
}

const groupMessages = [msg('g1', BELA, 'Ki csinálja a diákat?', 30), msg('g2', ANNA, 'Béla és Cili, megcsinálnátok péntekig a diákat?', 5)];
const myGroups = [{ group_id: GROUP, group_name: 'Team', member_ids: [ANNA, BELA, CILI] }];
const r1 = await call({ group: GROUP, timeZone: 'Europe/Budapest' }, {
  // Letters in speaking order: Béla wrote first (A), then Anna (B), then Cili who has not written (C)
  groups: myGroups, messages: groupMessages, items: [item({ owner: ['A', 'C'], deadline: 'péntekig' })],
});
const recorded = r1.rpcCalls.find(([name]) => name === 'record_detected_group_commitment')?.[1];
check('handler group: suggested once', r1.status === 200 && r1.body.suggested === 1, JSON.stringify(r1.body));
check('handler group: consent asked for the group', r1.rpcCalls.some(([name, p]) => name === 'conversation_ai_allowed' && p.p_key === `group:${GROUP}`));
check('handler group: only with the group in the caller\'s list', r1.queries.some(([t, q]) => t === 'unified_threads' && q.calls.some((c) => c[0] === 'eq' && c[2] === `group:${GROUP}`)));
const reads = (r, table) => r.queries.filter(([t]) => t === table).flatMap(([, q]) => q.calls);
check('handler group: reads the group\'s messages, once for everyone', reads(r1, 'unified_messages').some((c) => eq(c, ['eq', 'conversation', `group:${GROUP}`]))
  && !reads(r1, 'unified_messages').some((c) => c[0] === 'gt'));
check('handler group: records one bundle for both owners', recorded && eq(recorded.p_owner_ids, [BELA, CILI].sort()) && recorded.p_requested_by === ANNA
  && recorded.p_actor_id === ANNA && recorded.p_source_message_id === 'g2' && recorded.p_card_text === 'Suggested commitment: Send the slides', JSON.stringify(recorded));
check('handler group: every member is a participant of the excerpt', r1.excerpt.includes('Participants: A (Béla), B (Anna), C (Cili)'), r1.excerpt.split('\n')[2]);
check('handler group: not record_detected_commitment', !r1.rpcCalls.some(([name]) => name === 'record_detected_commitment'));

const r2 = await call({ group: GROUP }, { groups: [], messages: groupMessages, items: [] });
check('handler group: not the caller\'s group → 400', r2.status === 400);
const r3 = await call({ group: GROUP }, { groups: myGroups, allowed: false, messages: groupMessages, items: [] });
check('handler group: without everyone\'s consent nothing', r3.body.skipped === 'consent' && !r3.rpcCalls.some(([n]) => n.startsWith('record')));
const r4 = await call({ group: GROUP }, { groups: myGroups, messages: groupMessages, items: [item({ owner: ['B', 'C'] })], serverRpc: () => ({ data: null, error: null }) });
check('handler group: already suggested → not counted', r4.body.suggested === 0);
const r5 = await call({ group: GROUP }, { groups: myGroups, messages: groupMessages, items: [item({ owner: [] })] });
check('handler group: nobody named → nothing recorded', r5.body.suggested === 0 && !r5.rpcCalls.some(([n]) => n.startsWith('record')));

const dmMessages = [msg('d1', ANNA, 'Megcsinálnád péntekig a diákat?', 5)];
const r6 = await call({ partner: BELA }, { messages: dmMessages, items: [item({ owner: ['B'], evidence: ['t1'] })] });
const dmRecorded = r6.rpcCalls.find(([name]) => name === 'record_detected_commitment')?.[1];
check('handler dm: still one-to-one', r6.body.suggested === 1 && dmRecorded?.p_owner_id === BELA && dmRecorded?.p_requested_by === ANNA && dmRecorded?.p_item_key === BELA, JSON.stringify(r6.body));
check('handler dm: consent for the pair', r6.rpcCalls.some(([n, p]) => n === 'conversation_ai_allowed' && p.p_key === `dm:${[ANNA, BELA].sort().join(':')}`));
check('handler dm: reads the pair\'s messages', reads(r6, 'unified_messages').some((c) => eq(c, ['eq', 'conversation', `dm:${[ANNA, BELA].sort().join(':')}`])));
const cleared = at(60);
const r9 = await call({ partner: BELA }, { messages: dmMessages, items: [], clearedAt: cleared });
check('handler: nothing from before the caller cleared the conversation', reads(r9, 'unified_messages').some((c) => eq(c, ['gt', 'created_at', cleared])));
const r7 = await call({ partner: ANNA }, { messages: dmMessages, items: [] });
check('handler dm: not with oneself', r7.status === 400);
const r8 = await call({}, { messages: dmMessages, items: [] });
check('handler: no conversation → 400', r8.status === 400);

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
