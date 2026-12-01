// One message stream per conversation (migrations/20261201_shared_messages.sql) on an embedded Postgres
// (PGlite) with a Supabase-like auth stub. Two modes: upgrade (the schema before it, with messages written
// the old way, one copy per person; then the migration twice) and fresh (all of schema.sql).
//   npm install && npm test        (in supabase/tests)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const DIR = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
const schema = readFileSync(`${DIR}/schema.sql`, 'utf8').replace(/create extension if not exists pgcrypto;/, '');
const migration = readFileSync(`${DIR}/migrations/20261201_shared_messages.sql`, 'utf8');
const HEADING = '-- ═══ One message stream per conversation';
if (!schema.includes(migration.trim())) throw new Error('schema.sql does not end with the migration, verbatim');
const before = schema.slice(0, schema.indexOf(HEADING));
const full = schema;

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const U = {
  anna: '00000000-0000-4000-8000-00000000000a',
  bela: '00000000-0000-4000-8000-00000000000b',
  cili: '00000000-0000-4000-8000-00000000000c',
  dani: '00000000-0000-4000-8000-00000000000d',
};
const dmKey = (a, b) => `dm:${[a, b].sort().join(':')}`;

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failures.push(`${name}${detail ? ` (${detail})` : ''}`);
}

async function setup(sql) {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(sql);
  for (const [name, id] of Object.entries(U)) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
      [id, `${name}@test.local`, { display_name: name[0].toUpperCase() + name.slice(1), username: name }]);
  }
  return db;
}

/** Runs fn as a signed-in user (or as role 'service_role' / 'anon' with user null). */
async function as(db, role, user, fn) {
  await db.exec(`set role ${role}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

async function error(promise) {
  try {
    await promise;
    return null;
  } catch (e) {
    return e.message;
  }
}

const helpers = (db) => ({
  rows: async (u, sql, params = []) => (await as(db, 'authenticated', u, () => db.query(sql, params))).rows,
  service: async (sql, params = []) => (await as(db, 'service_role', null, () => db.query(sql, params))).rows,
  /** As the database owner, past every policy: what is really there. */
  all: async (sql, params = []) => (await db.query(sql, params)).rows,
  attempt: (u, sql, params = []) => error(as(db, 'authenticated', u, () => db.query(sql, params))),
});

// ─── Upgrade: messages written the old way, one copy per person ──────────────

async function upgrade() {
  const db = await setup(before);
  const { rows, service, all } = helpers(db);
  const copies = (content) => all(`select m.id, t.owner_user_id as holder, m.direction, to_jsonb(m.created_at) #>> '{}' as at
    from public.unified_messages m join public.unified_threads t on t.id = m.thread_id where m.content = $1 order by t.owner_user_id`, [content]);

  await rows(U.anna, `select public.send_direct_message($1, 'Hi Béla', null, null)`, [U.bela]);
  const hi = await copies('Hi Béla');
  await rows(U.bela, `select public.send_direct_message($1, 'Hi Anna', $2, null)`,
    [U.anna, { sender_user_id: U.anna, created_at: hi[0].at, preview: 'Hi Béla' }]);
  const coffee = (await rows(U.anna, `select public.send_commitment_invite($1, 'Coffee', $1, null, false, null) as id`, [U.bela]))[0].id;
  const belasCopy = hi.find((c) => c.holder === U.bela).id;
  const slides = (await service(`select public.record_detected_commitment($1, $2, 'b', 'Slides', $1, $3, null) as id`,
    [U.bela, belasCopy, U.anna]))[0].id;
  // Béla makes one from his copy himself: only pointing it at the message keeps its source
  const fromCopy = (await rows(U.bela, `select public.create_commitment($1, 'Read it', $2, null, false, $3) as id`, [U.anna, U.bela, belasCopy]))[0].id;

  const group = (await rows(U.anna, `select public.create_group_with_message($1, 'Hi all') as g`, [[U.bela, U.cili]]))[0].g.id;
  await rows(U.bela, `select public.send_direct_message($1, 'Hello group', null, null)`, [group]);
  const cilisCopy = (await copies('Hello group')).find((c) => c.holder === U.cili).id;
  const bundle = (await service(`select public.record_detected_group_commitment($1, $2, 'Report', $3, $1, null) as id`,
    [U.cili, cilisCopy, [U.bela]]))[0].id;
  const cardAt = (await all(`select max(created_at) as at from public.unified_messages`))[0].at;
  // Cili deletes the group from her list (the old way: her copy goes), then Anna writes again
  await rows(U.cili, `delete from public.unified_threads where owner_user_id = $1 and external_thread_id = $2`, [U.cili, `group:${group}`]);
  await rows(U.anna, `select public.send_direct_message($1, 'After Cili cleared', null, null)`, [group]);
  // Anna deletes Dani's message from her list, and nothing comes after it
  await rows(U.dani, `select public.send_direct_message($1, 'Hello Anna', null, null)`, [U.anna]);
  await rows(U.anna, `delete from public.unified_threads where owner_user_id = $1 and external_thread_id = $2`, [U.anna, `user:${U.dani}`]);
  // Béla invites Cili, then deletes their conversation from his list: the invite loses its message
  const lunch = (await rows(U.bela, `select public.send_commitment_invite($1, 'Lunch', $1, null, false, null) as id`, [U.cili]))[0].id;
  await rows(U.bela, `delete from public.unified_threads where owner_user_id = $1 and external_thread_id = $2`, [U.bela, `user:${U.cili}`]);
  const lost = async (id) => (await all(`select source_message_id from public.commitments where id = $1`, [id]))[0].source_message_id;
  check('upgrade: the old way, deleting a copy loses the message of a commitment', (await lost(lunch)) === null
    && (await all(`select count(*)::int as n from public.commitments where bundle_id = $1 and source_message_id is null`, [bundle]))[0].n === 1);

  const oldCount = (await all(`select count(*)::int as n from public.unified_messages`))[0].n;
  const t = (name) => `upgrade: ${name}`;
  check(t('the old way: a copy per person (19)'), oldCount === 19, String(oldCount));

  await db.exec(migration);
  await db.exec(migration); // running it again changes nothing

  const one = async (content) => all(`select * from public.unified_messages where content = $1`, [content]);
  check(t('every message once (10 of 19 rows)'), (await all(`select count(*)::int as n from public.unified_messages`))[0].n === 10);
  for (const content of ['Hi Béla', 'Hi Anna', 'Hi all', 'Hello group', 'After Cili cleared', 'Hello Anna']) {
    check(t(`"${content}" once`), (await one(content)).length === 1);
  }
  const [hiMessage] = await one('Hi Béla');
  check(t('the sender\'s copy is kept'), hiMessage.id === hi.find((c) => c.holder === U.anna).id);
  check(t('a direct message is in the two people\'s conversation'), hiMessage.conversation === dmKey(U.anna, U.bela));
  check(t('a group message is in the group'), (await one('Hello group'))[0].conversation === `group:${group}`);
  const columns = (await all(`select column_name from information_schema.columns where table_name = 'unified_messages'`)).map((r) => r.column_name);
  check(t('no thread_id or direction any more'), !columns.includes('thread_id') && !columns.includes('direction') && columns.includes('conversation'));

  const backup = await all(`select * from public.unified_messages_before_20261201`);
  check(t('the old table is kept, with the message each copy became'), backup.length === 19 && backup.every((r) => r.kept_id)
    && backup.filter((r) => r.content === 'Hi Béla').every((r) => r.kept_id === hiMessage.id));
  check(t('nobody reads the old table through the API'),
    (await helpers(db).attempt(U.anna, `select * from public.unified_messages_before_20261201`))?.includes('permission denied'));

  const source = async (id) => (await all(`select source_message_id from public.commitments where id = $1`, [id]))[0].source_message_id;
  check(t('a suggestion from Béla\'s copy now points at the message'), (await source(slides)) === hiMessage.id);
  check(t('one made from Béla\'s copy by hand too'), (await source(fromCopy)) === hiMessage.id);
  check(t('a group suggestion whose copy Cili deleted gets its message back'),
    (await all(`select distinct source_message_id as s from public.commitments where bundle_id = $1`, [bundle])).map((r) => r.s).join() === (await one('Hello group'))[0].id);
  check(t('the invite still points at its card'), (await source(coffee)) === (await all(`select id from public.unified_messages where commitment_id = $1`, [coffee]))[0].id);
  check(t('an invite whose card Béla deleted gets the card back'), (await source(lunch)) === (await all(`select id from public.unified_messages where commitment_id = $1`, [lunch]))[0].id);
  check(t('no commitment points at a message that is gone'), (await all(`select count(*)::int as n from public.commitments c
    where c.source_message_id is not null and not exists (select 1 from public.unified_messages m where m.id = c.source_message_id)`))[0].n === 0);
  check(t('a reply points at the answered message by id'), (await one('Hi Anna'))[0].reply_to.id === hiMessage.id);

  const thread = async (owner, external) => (await all(`select * from public.unified_threads where owner_user_id = $1 and external_thread_id = $2`, [owner, external]))[0];
  const cilis = await thread(U.cili, `group:${group}`);
  check(t('Cili still does not see what she deleted'), cilis?.cleared_at?.getTime() === new Date(cardAt).getTime(), `${cilis?.cleared_at} vs ${cardAt}`);
  check(t('…but what came after it'), cilis.last_message_at > cilis.cleared_at
    && (await one('After Cili cleared'))[0].created_at > cilis.cleared_at);
  const annasDani = await thread(U.anna, `user:${U.dani}`);
  check(t('Anna\'s deleted conversation with Dani stays deleted'), !!annasDani && annasDani.cleared_at.getTime() === (await one('Hello Anna'))[0].created_at.getTime()
    && annasDani.last_message_at <= annasDani.cleared_at && annasDani.title === 'Dani');
  check(t('nobody else\'s list is cleared'), (await all(`select count(*)::int as n from public.unified_threads where cleared_at is not null`))[0].n === 3);
  check(t('the readers: Béla and Anna read their conversation, Cili does not'),
    (await rows(U.bela, `select id from public.unified_messages where content = 'Hi Béla'`)).length === 1
    && (await rows(U.cili, `select id from public.unified_messages where content = 'Hi Béla'`)).length === 0);
  return db;
}

// ─── How it works from now on (both modes) ───────────────────────────────────

async function behaviour(mode, db) {
  const t = (name) => `${mode}: ${name}`;
  const { rows, service, all, attempt } = helpers(db);
  const one = async (content) => all(`select * from public.unified_messages where content = $1`, [content]);
  const thread = async (owner, external) => (await all(`select * from public.unified_threads where owner_user_id = $1 and external_thread_id = $2`, [owner, external]))[0];

  await rows(U.anna, `select public.send_direct_message($1, 'B1 hello', null, null)`, [U.bela]);
  const b1 = await one('B1 hello');
  check(t('a direct message: one row, in the two people\'s conversation'), b1.length === 1 && b1[0].conversation === dmKey(U.anna, U.bela) && b1[0].sender_user_id === U.anna);
  check(t('…and up in both lists'), (await thread(U.anna, `user:${U.bela}`)).last_message_at.getTime() === b1[0].created_at.getTime()
    && (await thread(U.bela, `user:${U.anna}`)).last_message_at.getTime() === b1[0].created_at.getTime());

  const group = (await rows(U.anna, `select public.create_group_with_message($1, 'B2 start') as g`, [[U.bela, U.cili]]))[0].g.id;
  await rows(U.cili, `select public.send_direct_message($1, 'B2 group', null, null)`, [group]);
  const b2 = await one('B2 group');
  check(t('a group message: one row, in the group'), b2.length === 1 && b2[0].conversation === `group:${group}`);
  check(t('…and up in every member\'s list'), (await Promise.all([U.anna, U.bela, U.cili].map((u) => thread(u, `group:${group}`))))
    .every((th) => th.last_message_at.getTime() === b2[0].created_at.getTime()));

  check(t('read by the two of a direct conversation only'), (await rows(U.bela, `select id from public.unified_messages where content = 'B1 hello'`)).length === 1
    && (await rows(U.cili, `select id from public.unified_messages where content = 'B1 hello'`)).length === 0);
  check(t('read by the group\'s members only'), (await rows(U.bela, `select id from public.unified_messages where content = 'B2 group'`)).length === 1
    && (await rows(U.dani, `select id from public.unified_messages where content = 'B2 group'`)).length === 0);
  check(t('not without signing in'), (await error(as(db, 'anon', null, () => db.query(`select id from public.unified_messages`))))?.includes('permission denied'));
  check(t('no direct writing'), (await attempt(U.anna, `insert into public.unified_messages (conversation, sender_user_id, content) values ($1, $2, 'Fake')`,
    [dmKey(U.anna, U.bela), U.anna]))?.includes('permission denied'));
  check(t('no direct editing'), (await attempt(U.anna, `update public.unified_messages set content = 'Edited' where id = $1`, [b1[0].id]))?.includes('permission denied'));
  check(t('no direct deleting'), (await attempt(U.anna, `delete from public.unified_messages where id = $1`, [b1[0].id]))?.includes('permission denied'));
  check(t('a conversation key the right shape only'), (await error(db.query(`insert into public.unified_messages (conversation, content) values ('dm:nonsense', 'X')`)))
    ?.includes('unified_messages_conversation_check'));

  // Replies
  const ref = (m, extra = {}) => ({ sender_user_id: m.sender_user_id, created_at: m.created_at.toISOString(), preview: m.content, ...extra });
  await rows(U.bela, `select public.send_direct_message($1, 'B5 reply', $2, null)`, [U.anna, ref(b1[0], { id: b1[0].id })]);
  check(t('a reply keeps the answered message\'s id'), (await one('B5 reply'))[0].reply_to.id === b1[0].id);
  check(t('a reply to a message of another conversation is refused'),
    (await attempt(U.bela, `select public.send_direct_message($1, 'X', $2, null)`, [U.anna, ref(b2[0], { id: b2[0].id })])) === 'The message replied to is not valid.');
  check(t('a reply with a broken id is refused'),
    (await attempt(U.bela, `select public.send_direct_message($1, 'X', $2, null)`, [U.anna, ref(b1[0], { id: 'x' })])) === 'The message replied to is not valid.');
  await rows(U.bela, `select public.send_direct_message($1, 'B5 old reply', $2, null)`, [U.anna, ref(b1[0])]);
  check(t('a reply without an id still goes (an older app)'), (await one('B5 old reply'))[0].reply_to.id === undefined);

  // Invites and suggestions
  const made = (await rows(U.bela, `select public.create_commitment($1, 'B6 read it', $2, null, false, $3) as id`, [U.anna, U.bela, b1[0].id]))[0].id;
  check(t('a commitment from a message the other one wrote'), (await all(`select source_message_id, source_author_id, requested_by from public.commitments where id = $1`, [made]))
    .every((c) => c.source_message_id === b1[0].id && c.source_author_id === U.anna && c.requested_by === U.anna));
  check(t('…not from a message of another conversation'), (await attempt(U.bela, `select public.create_commitment($1, 'X', null, null, false, $2)`, [U.anna, b2[0].id]))
    === 'The message is not in this conversation.');
  const invite = (await rows(U.anna, `select public.send_commitment_invite($1, 'B6 coffee', $1, null, false, null) as id`, [U.bela]))[0].id;
  const card = await all(`select id, conversation from public.unified_messages where commitment_id = $1`, [invite]);
  check(t('an invite: one card, its source'), card.length === 1 && card[0].conversation === dmKey(U.anna, U.bela)
    && (await all(`select source_message_id from public.commitments where id = $1`, [invite]))[0].source_message_id === card[0].id);
  const bundle = (await rows(U.anna, `select public.send_group_commitment_invite($1, 'B7 slides', $2, null, false, null) as id`, [group, [U.bela, U.cili]]))[0].id;
  const parts = await all(`select id, source_message_id from public.commitments where bundle_id = $1`, [bundle]);
  const groupCard = await all(`select id from public.unified_messages where conversation = $1 and commitment_id = any($2)`, [`group:${group}`, parts.map((p) => p.id)]);
  check(t('a group invite: one card for all parts'), groupCard.length === 1 && parts.length === 2 && parts.every((p) => p.source_message_id === groupCard[0].id));

  const detect = (actor, message, key = 'k') => service(`select public.record_detected_commitment($1, $2, $3, 'B8 slides', $1, null, null) as id`, [actor, message, key]);
  const detected = (await detect(U.bela, b1[0].id))[0].id;
  check(t('the recognizer works from the message for either of the two'), !!detected
    && (await all(`select sender_user_id, conversation from public.unified_messages where commitment_id = $1`, [detected]))
      .every((m, _, list) => list.length === 1 && m.sender_user_id === null && m.conversation === dmKey(U.anna, U.bela)));
  check(t('…once'), (await detect(U.anna, b1[0].id))[0].id === null);
  check(t('…not for someone outside the conversation'), (await error(detect(U.cili, b1[0].id))) === 'The message is not in a direct conversation of this user.');
  check(t('…not from a group message'), (await error(detect(U.anna, b2[0].id))) === 'The message is not in a direct conversation of this user.');
  const detectGroup = (actor, message) => service(`select public.record_detected_group_commitment($1, $2, 'B9 report', $3, $1, null) as id`, [actor, message, [U.anna]]);
  check(t('in a group, not for someone outside it'), (await error(detectGroup(U.dani, b2[0].id))) === 'The message is not in a group of this user.');
  check(t('…not from a direct message'), (await error(detectGroup(U.bela, b1[0].id))) === 'The message is not in a group of this user.');
  const groupBundle = (await detectGroup(U.bela, b2[0].id))[0].id;
  check(t('a group suggestion: one card from the app'), (await all(`select m.sender_user_id from public.unified_messages m
    join public.commitments c on c.id = m.commitment_id where c.bundle_id = $1`, [groupBundle])).length === 1);

  // Clearing a conversation from one's list
  const annas = await thread(U.anna, `user:${U.bela}`);
  const label = (await rows(U.anna, `insert into public.user_labels (user_id, name) values ($1, 'Work') returning id`, [U.anna]))[0].id;
  await rows(U.anna, `insert into public.thread_labels (user_id, thread_id, label_id) values ($1, $2, $3)`, [U.anna, annas.id, label]);
  await rows(U.anna, `insert into public.thread_read_at (user_id, thread_id) values ($1, $2)`, [U.anna, annas.id]);
  await rows(U.anna, `select public.clear_conversation($1)`, [annas.id]);
  const cleared = await thread(U.anna, `user:${U.bela}`);
  const latest = (await all(`select max(created_at) as at from public.unified_messages where conversation = $1`, [dmKey(U.anna, U.bela)]))[0].at;
  check(t('clearing hides everything so far, for the one who cleared'), cleared.cleared_at.getTime() === latest.getTime() && cleared.last_message_at <= cleared.cleared_at);
  check(t('…with their label and read mark'), (await all(`select 1 from public.thread_labels where thread_id = $1 union all select 1 from public.thread_read_at where thread_id = $1`, [annas.id])).length === 0);
  check(t('…while the other keeps it all'), (await thread(U.bela, `user:${U.anna}`)).cleared_at === null
    && (await rows(U.bela, `select id from public.unified_messages where content = 'B1 hello'`)).length === 1);
  check(t('only one\'s own list'), (await attempt(U.bela, `select public.clear_conversation($1)`, [annas.id])) === 'new row violates row-level security policy');
  await rows(U.bela, `select public.send_direct_message($1, 'B10 back', null, null)`, [U.anna]);
  check(t('a new message brings it back'), (await thread(U.anna, `user:${U.bela}`)).last_message_at > cleared.cleared_at);

  // Send later
  // (written as due already: the policy only takes times to come)
  await all(`insert into public.scheduled_messages (sender_user_id, recipient_user_id, content, send_at) values ($1, $2, 'B11 later', now() - interval '1 minute')`, [U.anna, group]);
  await db.query(`select public.deliver_due_messages()`);
  check(t('a scheduled message goes out once'), (await one('B11 later')).length === 1 && (await one('B11 later'))[0].conversation === `group:${group}`);

  // Leaving a group
  const other = (await rows(U.anna, `select public.create_group_with_message($1, 'B12 start') as g`, [[U.cili, U.dani]]))[0].g.id;
  await rows(U.cili, `select public.leave_group($1)`, [other]);
  check(t('who leaves loses their thread and cannot read on'), !(await thread(U.cili, `group:${other}`))
    && (await rows(U.cili, `select id from public.unified_messages where content = 'B12 start'`)).length === 0);
  check(t('…while the others keep the messages'), (await rows(U.dani, `select id from public.unified_messages where content = 'B12 start'`)).length === 1);
  await rows(U.anna, `select public.leave_group($1)`, [other]);
  await rows(U.dani, `select public.leave_group($1)`, [other]);
  check(t('the last one out takes the messages with the group'), (await one('B12 start')).length === 0
    && (await all(`select id from public.chat_groups where id = $1`, [other])).length === 0);
}

const upgraded = await upgrade();
await behaviour('upgrade', upgraded);
const fresh = await setup(full);
check('fresh: no old table on a new database', (await fresh.query(`select to_regclass('public.unified_messages_before_20261201') as t`)).rows[0].t === null);
await behaviour('fresh', fresh);

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
