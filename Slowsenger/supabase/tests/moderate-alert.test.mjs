// The Edge Function moderate-alert, run in Node (which reads its TypeScript) with stand-ins for Deno,
// Anthropic and Supabase (edge/): who may have an alert summed up, what the AI is given, what is kept, and
// the offline app's rules standing in when the AI gives no summary.
//   npm test        (in supabase/tests; or: node --import ./edge/register.mjs moderate-alert.test.mjs)
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = process.argv[2] ?? new URL('../functions/moderate-alert/index.ts', import.meta.url).href;
const OFFLINE = fileURLToPath(new URL('../../../SlowsengerOffline/src/app/core/admin/offline-moderator.ts', import.meta.url));

let handler;
const env = { SUPABASE_URL: 'http://supabase.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ANTHROPIC_API_KEY: 'sk-test' };
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (name) => env[name] } };
const { moderate } = await import(FILE);

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => (ok ? passed++ : failures.push(`${name}${detail ? ` (${detail})` : ''}`));

const ALERT = '00000000-0000-4000-8000-0000000000a1';
const NEWS = '2026-12-18T10:00:00.123456+00:00';
const MATERIAL = {
  reasons: ['Asked me for my card details on a link.'],
  signals: ['same-message'],
  texts: ['Nyertél! Add meg a kártyaadataidat: https://nyeremeny.example', 'Nyertél! Add meg a kártyaadataidat: https://nyeremeny.example'],
  news_at: NEWS,
  up_to_date: false,
};
const answer = (body, stop = 'end_turn') => async () => ({ stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(body) }] });

async function call(body, { user = 'u1', allowed = true, material = MATERIAL, ai = answer({ category: 'fraud', severity: 'high', summary: 'Two reports say the person asked for card details.' }), key = 'sk-test' } = {}) {
  const asked = [];
  const written = [];
  const clients = [];
  env.ANTHROPIC_API_KEY = key;
  globalThis.__anthropic = async (request) => {
    asked.push(request);
    return ai(request);
  };
  globalThis.__createClient = (url, clientKey) => {
    clients.push(clientKey);
    return {
      auth: { getUser: async () => ({ data: { user: user ? { id: user } : null } }) },
      rpc: async (name, params) => {
        if (name === 'may_summarize_alert') return clientKey === 'anon' ? { data: allowed } : { data: null };
        if (name === 'admin_alert_material') return clientKey === 'service' ? { data: material } : { error: { message: 'permission denied' } };
        if (name === 'admin_write_summary' && clientKey === 'service') {
          written.push(params);
          return { data: null };
        }
        return { error: { message: 'unexpected' } };
      },
    };
  };
  const response = await handler(new Request('http://edge.test/', {
    method: 'POST', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json(), asked, written, clients };
}

// The AI's summary
const r1 = await call({ alert: ALERT });
check('sums it up with the AI', r1.status === 200 && r1.body.by === 'ai' && r1.body.category === 'fraud', JSON.stringify(r1.body));
check('…and keeps it for the news it covers', r1.written.length === 1 && r1.written[0].p_news_at === NEWS
  && r1.written[0].p_alert_id === ALERT && r1.written[0].p_summary === 'Two reports say the person asked for card details.');
const prompt = r1.asked[0]?.messages[0].content ?? '';
check('the AI gets the reasons, the signals and the person\'s messages', prompt.includes('1. Asked me for my card details on a link.')
  && prompt.includes('5 or more conversations within 24 hours') && prompt.includes('2. Nyertél!'));
check('…with a schema and the model', r1.asked[0]?.model === 'claude-haiku-5-5'
  && r1.asked[0]?.output_config?.format?.schema?.properties?.category?.enum?.length === 5);
check('the material is read with the service role, the permission asked as the caller', r1.clients.join() === 'anon,service');

// Who may
const r2 = await call({ alert: ALERT }, { user: null });
check('signed out → 401', r2.status === 401 && r2.asked.length === 0);
const r3 = await call({ alert: ALERT }, { allowed: false });
check('neither an administrator nor a reporter of it → 403, nothing read', r3.status === 403 && r3.asked.length === 0 && r3.clients.join() === 'anon');
const r4 = await call({ alert: 'not-an-id' });
check('not an alert → 400', r4.status === 400);
const r5 = await call({ alert: ALERT }, { material: null });
check('no such alert → 404', r5.status === 404);
const r6 = await call({ alert: ALERT }, { material: { ...MATERIAL, up_to_date: true } });
check('already summed up → the AI not asked again', r6.status === 200 && r6.body.upToDate === true && r6.asked.length === 0 && r6.written.length === 0);

// When the AI gives no summary
const rules = moderate({ reasons: MATERIAL.reasons, texts: MATERIAL.texts, signals: MATERIAL.signals });
const r7 = await call({ alert: ALERT }, { key: '' });
check('without a key, the rules sum it up, for good', r7.status === 200 && r7.body.by === 'rules' && r7.asked.length === 0
  && r7.written[0].p_summary === rules.summary && r7.written[0].p_news_at === NEWS);
const r8 = await call({ alert: ALERT }, { ai: async () => { throw new Error('overloaded'); } });
const before = r8.written[0]?.p_news_at;
check('when the AI fails, the rules stand in until the next look', r8.status === 200 && r8.body.by === 'rules'
  && Date.parse(before) < Date.parse(NEWS) && Date.parse(NEWS) - Date.parse(before) < 5);
const r9 = await call({ alert: ALERT }, { ai: answer({}, 'refusal') });
check('a refusal → the rules', r9.body.by === 'rules' && r9.written[0].p_summary === rules.summary);
const r10 = await call({ alert: ALERT }, { ai: answer({ category: 'scary', severity: 'high', summary: 'x' }) });
check('an answer that does not fit → the rules', r10.body.by === 'rules');
const r11 = await call({ alert: ALERT }, { ai: answer({ category: 'spam', severity: 'low', summary: 'x'.repeat(601) }) });
check('a summary too long → the rules', r11.body.by === 'rules');
const r12 = await call({ alert: ALERT }, { ai: async () => ({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"category": "sp' }] }) });
check('an unfinished answer → the rules', r12.body.by === 'rules');

// The copy of the offline rules
const MARK = '// ─── moderate(): copied verbatim from SlowsengerOffline/src/app/core/admin/offline-moderator.ts ───';
const source = readFileSync(fileURLToPath(FILE), 'utf8');
const copy = source.slice(source.indexOf(`${MARK} begin`) + `${MARK} begin`.length, source.indexOf(`${MARK} end`)).trim();
if (existsSync(OFFLINE)) {
  const offline = readFileSync(OFFLINE, 'utf8');
  check('moderate() is the offline app\'s, verbatim', copy === offline.slice(offline.indexOf('export interface ModerationInput')).trim());
} else {
  console.log('  (the offline app is not next to this one: the copy of moderate() is not compared)');
}

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
