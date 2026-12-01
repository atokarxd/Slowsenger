// Group commitments (migrations/20261130_group_commitments.sql) on an embedded Postgres (PGlite) with a
// Supabase-like auth stub: no Docker, no Supabase project. Two modes: upgrade (schema.sql before the group
// section, then the migration twice) and fresh (schema.sql up to the next migration, which stores each
// message once: shared-messages.test.mjs checks the same flows after it).
//   npm install && npm test        (in supabase/tests)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const DIR = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
const schema = readFileSync(`${DIR}/schema.sql`, 'utf8').replace(/create extension if not exists pgcrypto;/, '');
const migration = readFileSync(`${DIR}/migrations/20261130_group_commitments.sql`, 'utf8');
const GROUP_HEADING = '-- ═══ Group commitments';
const NEXT_HEADING = '-- ═══ One message stream per conversation';
const before = schema.slice(0, schema.indexOf(GROUP_HEADING));
const upToNext = schema.slice(0, schema.indexOf(NEXT_HEADING));
if (!upToNext.includes(migration.trim())) throw new Error('schema.sql does not have the migration, verbatim');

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

async function run(mode, db) {
  const t = (name) => `${mode}: ${name}`;
  const user = (u, fn) => as(db, 'authenticated', u, fn);
  const rows = async (u, sql, params = []) => (await user(u, () => db.query(sql, params))).rows;

  // Anna starts a group with Béla and Cili; Dani is not in it
  const group = (await rows(U.anna, `select public.create_group_with_message($1, 'Hi all') as g`, [[U.bela, U.cili]]))[0].g.id;

  // ─── Invite with several owners ───
  const due = '2026-12-04T15:00:00.000Z';
  const bundle = (await rows(U.anna, `select public.send_group_commitment_invite($1, '  Slides  ', $2, $3, true, null) as b`,
    [group, [U.cili, U.bela, U.bela], due]))[0].b;
  check(t('invite returns a bundle id'), typeof bundle === 'string');
  const parts = await rows(U.anna, `select * from public.commitments where bundle_id = $1 order by owner_id`, [bundle]);
  check(t('one part per owner, duplicates once'), parts.length === 2, `got ${parts.length}`);
  check(t('owners Béla and Cili'), parts.map((p) => p.owner_id).join() === [U.bela, U.cili].join());
  check(t('each asked for by Anna, created by Anna'), parts.every((p) => p.requested_by === U.anna && p.created_by === U.anna));
  check(t('participants: asker and owner'), parts.every((p) => p.participant_ids.join() === [U.anna, p.owner_id].join()));
  check(t('group, title, due, time kept'), parts.every((p) => p.group_id === group && p.title === 'Slides'
    && new Date(p.due).toISOString() === due && p.has_time === true && p.status === 'proposed' && p.origin === 'manual'));
  const cards = await rows(U.anna, `select m.* from public.unified_messages m join public.unified_threads t on t.id = m.thread_id
    where t.owner_user_id = $1 and m.commitment_id is not null`, [U.anna]);
  check(t('the card is in the group, on the first part'), cards.length === 1 && cards[0].commitment_id === parts[0].id
    && cards[0].content === 'Commitment invite: Slides' && cards[0].sender_user_id === U.anna);
  check(t('all parts point at Anna\'s copy of the card'), parts.every((p) => p.source_message_id === cards[0].id && p.source_author_id === U.anna));
  const belaCard = await rows(U.bela, `select m.direction from public.unified_messages m join public.unified_threads t on t.id = m.thread_id
    where t.owner_user_id = $1 and t.external_thread_id = $2 and m.commitment_id = $3`, [U.bela, `group:${group}`, parts[0].id]);
  check(t('Béla gets the card in his copy of the group'), belaCard.length === 1 && belaCard[0].direction === 'inbound');
  const events = await rows(U.bela, `select count(*)::int as n from public.commitment_events where commitment_id = any($1)`, [parts.map((p) => p.id)]);
  check(t('a create event for each part, readable by a member'), events[0].n === 2);

  // ─── Who can read ───
  check(t('Béla (a member) sees both parts'), (await rows(U.bela, `select id from public.commitments where bundle_id = $1`, [bundle])).length === 2);
  check(t('Dani (not a member) sees none'), (await rows(U.dani, `select id from public.commitments where bundle_id = $1`, [bundle])).length === 0);
  check(t('Dani sees no events'), (await rows(U.dani, `select id from public.commitment_events where commitment_id = any($1)`, [parts.map((p) => p.id)])).length === 0);

  // ─── Each owner decides on their own part ───
  const [belaPart, ciliPart] = parts;
  check(t('Béla accepts his part'), (await error(user(U.bela, () => db.query(`select public.apply_commitment_action($1, 'accept')`, [belaPart.id])))) === null);
  const belaAccept = await error(user(U.bela, () => db.query(`select public.apply_commitment_action($1, 'accept')`, [ciliPart.id])));
  check(t('Béla cannot act on Cili\'s part'), belaAccept === 'Commitment not found.', belaAccept);
  const annaAccept = await error(user(U.anna, () => db.query(`select public.apply_commitment_action($1, 'accept')`, [ciliPart.id])));
  check(t('Anna (who asked) cannot accept for Cili'), annaAccept === 'Only the person it is meant for can accept it.', annaAccept);
  check(t('Cili rejects hers'), (await error(user(U.cili, () => db.query(`select public.apply_commitment_action($1, 'reject')`, [ciliPart.id])))) === null);
  const states = await rows(U.dani === U.dani ? U.anna : U.anna, `select owner_id, status from public.commitments where bundle_id = $1 order by owner_id`, [bundle]);
  check(t('the parts keep their own states'), states.map((s) => s.status).join() === 'accepted,rejected', states.map((s) => s.status).join());

  // ─── Invite checks ───
  const invite = (u, owners, title = 'X', g = group) =>
    error(user(u, () => db.query(`select public.send_group_commitment_invite($1, $2, $3, null, false, null)`, [g, title, owners])));
  check(t('owners must be members'), (await invite(U.anna, [U.bela, U.dani])) === 'Everyone named has to be in the group.');
  check(t('at least one owner'), (await invite(U.anna, [])) === 'Name at least one person to do it.');
  check(t('a title'), (await invite(U.anna, [U.bela], '   ')) === 'A commitment needs a title.');
  check(t('only from a member'), (await invite(U.dani, [U.bela])) === 'Unknown group.');
  check(t('not anonymously'), (await error(as(db, 'anon', null, () => db.query(`select public.send_group_commitment_invite($1, 'X', $2, null, false, null)`, [group, [U.bela]]))))?.includes('permission denied'));
  const selfBundle = (await rows(U.anna, `select public.send_group_commitment_invite($1, 'Room', $2, null, true, 'Book the room') as b`, [group, [U.anna, U.bela]]))[0].b;
  const self = (await rows(U.anna, `select * from public.commitments where bundle_id = $1 and owner_id = $2`, [selfBundle, U.anna]))[0];
  check(t('naming oneself: taken on unasked'), self.requested_by === null && self.participant_ids.join() === [U.anna, U.anna].join());
  check(t('no time without a day'), self.has_time === false);
  const selfCard = await rows(U.cili, `select content from public.unified_messages where commitment_id is not null and content = 'Book the room'`);
  check(t('the card text given is used'), selfCard.length === 1);

  // ─── Leaving the group ───
  await rows(U.cili, `select public.leave_group($1)`, [group]);
  const ciliSees = await rows(U.cili, `select owner_id from public.commitments where bundle_id = $1`, [bundle]);
  check(t('after leaving, Cili sees only her own part'), ciliSees.length === 1 && ciliSees[0].owner_id === U.cili, JSON.stringify(ciliSees));

  // ─── The recognizer in a group ───
  const msg = (await rows(U.anna, `select m.id from public.unified_messages m join public.unified_threads t on t.id = m.thread_id
    where t.owner_user_id = $1 and t.external_thread_id = $2 and m.content = 'Hi all'`, [U.anna, `group:${group}`]))[0].id;
  const detect = (owners, requestedBy = U.anna, message = msg, actor = U.anna, role = 'service_role') => as(db, role, null, () =>
    db.query(`select public.record_detected_group_commitment($1, $2, 'Send the report', $3, $4, 'Suggested commitment: Send the report', $5, false) as b`,
      [actor, message, owners, requestedBy, '2026-12-05T00:00:00.000Z']));
  const detected = (await detect([U.bela])).rows[0].b;
  const dParts = await rows(U.anna, `select * from public.commitments where bundle_id = $1`, [detected]);
  check(t('a detected part, created by nobody'), dParts.length === 1 && dParts[0].origin === 'detected' && dParts[0].created_by === null
    && dParts[0].requested_by === U.anna && dParts[0].group_id === group && dParts[0].source_key?.startsWith(`group:${group}|${U.anna}|`)
    && dParts[0].source_key.endsWith(`|${U.bela}`));
  const sysCards = await rows(U.bela, `select m.sender_user_id, m.direction, m.content from public.unified_messages m
    join public.unified_threads t on t.id = m.thread_id where t.owner_user_id = $1 and m.commitment_id = $2`, [U.bela, dParts[0].id]);
  check(t('a card from the app in the group'), sysCards.length === 1 && sysCards[0].sender_user_id === null
    && sysCards[0].direction === 'inbound' && sysCards[0].content === 'Suggested commitment: Send the report');
  check(t('the same again: nothing new'), (await detect([U.bela])).rows[0].b === null);
  const sysCount = async () => (await rows(U.anna, `select count(*)::int as n from public.unified_messages where sender_user_id is null and commitment_id is not null`))[0].n;
  const cardsBefore = await sysCount();
  check(t('the same again: no new card'), (await detect([U.bela])).rows[0].b === null && (await sysCount()) === cardsBefore);
  const selfDetected = (await detect([U.anna], U.anna)).rows[0].b;
  const selfPart = (await rows(U.anna, `select * from public.commitments where bundle_id = $1`, [selfDetected]))[0];
  check(t('the writer\'s own: not asked, participants the owner twice'), selfPart.requested_by === null && selfPart.participant_ids.join() === [U.anna, U.anna].join());
  check(t('owners must be in the group'), (await error(detect([U.dani]))) === 'The owners have to be in the group.');
  check(t('the asker must be in the group'), (await error(detect([U.bela], U.dani))) === 'The one asking has to be in the group.');
  check(t('only the actor\'s own copy'), (await error(detect([U.bela], U.anna, msg, U.bela))) === 'The message is not in a group of this user.');
  await rows(U.anna, `select public.send_direct_message($1, 'Just us', null, null)`, [U.bela]);
  const dm = (await rows(U.anna, `select m.id from public.unified_messages m join public.unified_threads t on t.id = m.thread_id
    where t.owner_user_id = $1 and t.external_thread_id = $2 and m.content = 'Just us'`, [U.anna, `user:${U.bela}`]))[0].id;
  check(t('not from a direct conversation'), (await error(detect([U.bela], U.anna, dm))) === 'The message is not in a group of this user.');
  check(t('not callable by a signed-in user'), (await error(as(db, 'authenticated', U.anna, () => db.query(
    `select public.record_detected_group_commitment($1, $2, 'X', $3, null, null)`, [U.anna, msg, [U.bela]]))))?.includes('permission denied'));

  // ─── Direct conversations stay between the two ───
  const dmId = (await rows(U.anna, `select public.send_commitment_invite($1, 'Coffee', $1, null, false, null) as id`, [U.bela]))[0].id;
  check(t('a direct invite: Cili and Dani do not see it'),
    (await rows(U.cili, `select id from public.commitments where id = $1`, [dmId])).length === 0
    && (await rows(U.dani, `select id from public.commitments where id = $1`, [dmId])).length === 0
    && (await rows(U.bela, `select id from public.commitments where id = $1`, [dmId])).length === 1);
  check(t('direct invites still refuse a group'), (await error(user(U.anna, () => db.query(
    `select public.send_commitment_invite($1, 'X', null, null, false, null)`, [group])))) === 'Commitment invites are one-to-one for now.');
}

const upgrade = await setup(before);
await upgrade.exec(migration);
await upgrade.exec(migration); // running it again changes nothing
await run('upgrade', upgrade);
await run('fresh', await setup(upToNext));

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
