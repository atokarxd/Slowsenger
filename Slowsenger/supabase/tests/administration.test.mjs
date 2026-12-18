// The administration (migrations/20261218_administration.sql, docs/ADMINISTRATION.md) on an embedded Postgres
// (PGlite) with a Supabase-like auth stub: Auth's sessions and refresh tokens, banned_until, and a stand-in
// for pgcrypto's crypt(). Two modes: upgrade (the schema before it, then the migration twice) and fresh
// (all of schema.sql).
//   npm install && npm test        (in supabase/tests)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const DIR = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
const schema = readFileSync(`${DIR}/schema.sql`, 'utf8').replace(/create extension if not exists pgcrypto;/, '');
const migration = readFileSync(`${DIR}/migrations/20261218_administration.sql`, 'utf8');
const HEADING = '-- ═══ Administration';
if (!schema.trimEnd().endsWith(migration.trim())) throw new Error('schema.sql does not end with the migration, verbatim');
const before = schema.slice(0, schema.indexOf(HEADING));

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb,
  encrypted_password text, banned_until timestamptz);
create table auth.sessions (id uuid primary key, user_id uuid not null);
create table auth.refresh_tokens (id bigserial primary key, user_id varchar(255), session_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
-- pgcrypto's crypt(), as far as the tests need it: the same hash for the same password, and an error for a
-- salt that is no bcrypt hash (an account without a password)
create schema extensions;
create function extensions.crypt(p_password text, p_salt text) returns text language plpgsql immutable as $$
begin
  if p_salt not like '$2%' then raise exception 'invalid salt'; end if;
  return '$2a$stub$' || p_password;
end $$;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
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
  adam: '00000000-0000-4000-8000-0000000000ad',
  e1: '00000000-0000-4000-8000-0000000000e1',
  e2: '00000000-0000-4000-8000-0000000000e2',
  e3: '00000000-0000-4000-8000-0000000000e3',
  e4: '00000000-0000-4000-8000-0000000000e4',
  e5: '00000000-0000-4000-8000-0000000000e5',
};
const dmKey = (a, b) => `dm:${[a, b].sort().join(':')}`;

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failures.push(`${name}${detail ? ` (${detail})` : ''}`);
}

async function setup(sql, twice = false) {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(sql);
  if (twice) {
    await db.exec(migration);
    await db.exec(migration);
  }
  for (const [name, id] of Object.entries(U)) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data, encrypted_password) values ($1, $2, $3, $4)`,
      [id, `${name}@test.local`, { display_name: name[0].toUpperCase() + name.slice(1), username: name }, name === 'e5' ? '' : `$2a$stub$${name}-secret`]);
  }
  await db.query(`insert into public.admins (user_id) values ($1)`, [U.adam]);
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

async function behaviour(mode, db) {
  const t = (name) => `${mode}: ${name}`;
  const rows = async (u, sql, params = []) => (await as(db, 'authenticated', u, () => db.query(sql, params))).rows;
  const value = async (u, sql, params = []) => Object.values((await rows(u, sql, params))[0] ?? {})[0];
  const service = async (sql, params = []) => (await as(db, 'service_role', null, () => db.query(sql, params))).rows;
  const anon = async (sql, params = []) => (await as(db, 'anon', null, () => db.query(sql, params))).rows;
  const all = async (sql, params = []) => (await db.query(sql, params)).rows;
  const send = (from, to, text) => rows(from, `select public.send_direct_message($1, $2, null, null)`, [to, text]);
  const list = () => value(U.adam, `select public.admin_alert_list()`);
  const alertOf = async (user) => (await all(`select * from public.admin_alerts where user_id = $1 order by created_at desc`, [user]))[0];

  // Who is an administrator
  check(t('the administrator is one'), (await value(U.adam, `select public.i_am_admin()`)) === true);
  check(t('anyone else is not'), (await value(U.anna, `select public.i_am_admin()`)) === false);
  check(t('nobody reads the tables through the API'),
    /permission denied/.test(await error(rows(U.adam, `select * from public.admin_alerts`)) ?? '')
    && /permission denied/.test(await error(rows(U.anna, `select * from public.admins`)) ?? ''));
  check(t('nobody makes themselves an administrator'),
    /permission denied/.test(await error(rows(U.anna, `insert into public.admins (user_id) values ($1)`, [U.anna])) ?? ''));

  // Reports
  for (let i = 1; i <= 12; i++) await send(U.anna, U.bela, `A${i} buy now`);
  const annaBela = dmKey(U.anna, U.bela);
  const report = (u, who, conversation, reason) =>
    value(u, `select public.report_person($1, $2, $3)`, [who, conversation, reason]);
  check(t('a report needs a reason of 10 characters'), /at least 10/.test(await error(report(U.bela, U.anna, annaBela, 'spam')) ?? ''));
  check(t('…and at most 300'), /under 300/.test(await error(report(U.bela, U.anna, annaBela, 'x'.repeat(301))) ?? ''));
  check(t('nobody reports themselves'), /yourself/.test(await error(report(U.bela, U.bela, annaBela, 'I did something wrong')) ?? ''));
  check(t('only someone of a conversation one is in'),
    /both in/.test(await error(report(U.cili, U.anna, annaBela, 'She is selling things')) ?? ''));
  check(t('signed out, nobody reports'), /permission denied/.test(await error(anon(
    `select public.report_person($1, $2, 'Selling things all the time')`, [U.anna, annaBela])) ?? ''));
  const alert = await report(U.bela, U.anna, annaBela, 'Keeps sending me scam links.');
  const filed = await alertOf(U.anna);
  const reportRow = (await all(`select * from public.admin_reports where reported_user_id = $1`, [U.anna]))[0];
  const lastTen = (await all(`select id from public.unified_messages where conversation = $1 order by created_at desc limit 10`, [annaBela])).map((r) => r.id);
  check(t('a report goes into the person’s alert'), filed?.id === alert && filed.status === 'new' && filed.report_ids.length === 1);
  check(t('…with the last 10 messages of the conversation'), reportRow.message_ids.length === 10
    && lastTen.every((id) => reportRow.message_ids.includes(id)) && filed.message_ids.length === 10);
  await send(U.anna, U.cili, 'Hello Cili, buy now');
  const second = await report(U.cili, U.anna, dmKey(U.anna, U.cili), 'Selling things to me, unasked.');
  check(t('a second report about her goes into the same open alert'), second === alert
    && (await alertOf(U.anna)).report_ids.length === 2 && (await alertOf(U.anna)).message_ids.length === 11);

  // The list, as the administrator first sees it
  check(t('only administrators see the alerts'), /Only administrators/.test(await error(value(U.anna, `select public.admin_alert_list()`)) ?? ''));
  const summaries = await list();
  const first = summaries.find((a) => a.id === alert);
  check(t('the list tells no names'), first && first.reports === 2 && first.needs_summary === true
    && !JSON.stringify(summaries).includes('Anna') && !JSON.stringify(summaries).includes(U.anna));

  // moderate-alert's part
  check(t('the reporters and administrators may have it summed up'),
    (await value(U.bela, `select public.may_summarize_alert($1)`, [alert])) === true
    && (await value(U.adam, `select public.may_summarize_alert($1)`, [alert])) === true
    && (await value(U.dani, `select public.may_summarize_alert($1)`, [alert])) === false);
  const material = (await service(`select public.admin_alert_material($1) as m`, [alert]))[0].m;
  check(t('the AI gets the reasons and only the person’s own messages'), material.reasons.length === 2
    && material.texts.length === 11 && material.texts.every((text) => /buy now/.test(text)));
  check(t('users cannot read the material or write a summary'),
    /permission denied/.test(await error(rows(U.bela, `select public.admin_alert_material($1)`, [alert])) ?? '')
    && /permission denied/.test(await error(rows(U.bela, `select public.admin_write_summary($1, 'spam', 'low', 'x', now())`, [alert])) ?? ''));
  await service(`select public.admin_write_summary($1, 'fraud', 'medium', '2 reports say the person tried to cheat.', $2)`, [alert, material.news_at]);
  check(t('a summary is kept, and is up to date'), (await list()).find((a) => a.id === alert)?.needs_summary === false
    && (await alertOf(U.anna)).category === 'fraud' && material.up_to_date === false
    && (await service(`select public.admin_alert_material($1) as m`, [alert]))[0].m.up_to_date === true);
  await service(`select public.admin_write_summary($1, 'spam', 'low', 'An old one.', $2::timestamptz - interval '1 hour')`, [alert, material.news_at]);
  check(t('an older summary does not overwrite a newer one'), (await alertOf(U.anna)).summary.startsWith('2 reports'));

  // Opening the details, and acting
  const act = (id, action, reason, days = null) =>
    value(U.adam, `select public.admin_act($1, $2, $3, $4)`, [id, action, reason, days]);
  check(t('nobody is acted against unseen'), /Open the details first/.test(await error(act(alert, 'warn', 'Stop selling to people.')) ?? ''));
  check(t('opening needs a reason too'), /at least 10/.test(await error(value(U.adam, `select public.admin_open_details($1, 'look')`, [alert])) ?? ''));
  const details = await value(U.adam, `select public.admin_open_details($1, 'Two reports of scam links.')`, [alert]);
  check(t('the details tell who, with whom, what and why'), details.person.name === 'Anna' && details.status === 'opened'
    && details.conversations.length === 2 && details.conversations.some((c) => c.title === 'Anna and Bela')
    && details.conversations.every((c) => c.people.length === 2)
    && details.conversations.find((c) => c.key === annaBela).messages.length === 10
    && details.conversations.flatMap((c) => c.messages).every((m) => m.byPerson && m.senderName === 'Anna')
    && details.reasons.map((r) => r.reporterName).join() === 'Bela,Cili' && details.ban === null);
  check(t('opening is logged'), (await all(`select action, reason from public.admin_log`)).some((l) => l.action === 'open-details' && l.reason === 'Two reports of scam links.'));

  // Warning
  await act(alert, 'warn', 'Please stop selling to people.');
  check(t('a warning closes the alert as actioned'), (await alertOf(U.anna)).status === 'actioned');
  check(t('the person sees the warning once'),
    JSON.stringify(await value(U.anna, `select public.take_my_notices()`)) === JSON.stringify(['A warning from the administrators: Please stop selling to people.'])
    && (await value(U.anna, `select public.take_my_notices()`)).length === 0);

  // A new report starts a new alert; signing out everywhere
  const next = await report(U.bela, U.anna, annaBela, 'She went on after the warning.');
  check(t('after an alert is closed, a new report starts a new one'), next !== alert && (await alertOf(U.anna)).id === next);
  await value(U.adam, `select public.admin_open_details($1, 'A new report after the warning.')`, [next]);
  await all(`insert into auth.sessions (id, user_id) values (gen_random_uuid(), $1), (gen_random_uuid(), $1), (gen_random_uuid(), $2)`, [U.anna, U.bela]);
  await all(`insert into auth.refresh_tokens (user_id, session_id) select user_id::text, id from auth.sessions`);
  await act(next, 'sign-out-everywhere', 'Her phone may have been stolen.');
  check(t('signing out everywhere ends all of the person’s sessions, and only hers'),
    (await all(`select count(*)::int as n from auth.sessions where user_id = $1`, [U.anna]))[0].n === 0
    && (await all(`select count(*)::int as n from auth.refresh_tokens where user_id = $1`, [U.anna]))[0].n === 0
    && (await all(`select count(*)::int as n from auth.sessions where user_id = $1`, [U.bela]))[0].n === 1);

  // Banning
  const third = await report(U.bela, U.anna, annaBela, 'Scam links again, every day.');
  await value(U.adam, `select public.admin_open_details($1, 'Third report about the same.')`, [third]);
  check(t('a ban is for 1, 7 or 30 days, or for good'), /1, 7 or 30/.test(await error(act(third, 'ban', 'Scam links, again and again.', 3)) ?? ''));
  await all(`insert into auth.sessions (id, user_id) values (gen_random_uuid(), $1)`, [U.anna]);
  const banned = await act(third, 'ban', 'Scam links, again and again.', 7);
  const annaAuth = (await all(`select banned_until from auth.users where id = $1`, [U.anna]))[0];
  const days = (Date.parse(annaAuth.banned_until) - Date.now()) / 86_400_000;
  check(t('a ban stops the sign-in until its end, and ends the sessions'), days > 6.9 && days < 7.1
    && (await all(`select count(*)::int as n from auth.sessions where user_id = $1`, [U.anna]))[0].n === 0
    && banned.ban?.reason === 'Scam links, again and again.');
  const notice = await anon(`select public.ban_notice('ANNA@test.local', 'anna-secret') as n`);
  check(t('the sign-in page tells the banned person until when and why'), notice[0].n?.reason === 'Scam links, again and again.'
    && Math.abs(Date.parse(notice[0].n.until) - Date.parse(annaAuth.banned_until)) < 1000);
  check(t('…but not to anyone without her password'),
    (await anon(`select public.ban_notice('anna@test.local', 'guess') as n`))[0].n === null
    && (await anon(`select public.ban_notice('bela@test.local', 'bela-secret') as n`))[0].n === null
    && (await anon(`select public.ban_notice('e5@test.local', '') as n`))[0].n === null);
  for (let i = 0; i < 3; i++) await anon(`select public.ban_notice('anna@test.local', 'guess ' || $1) as n`, [i]);
  check(t('…nor to someone guessing it: 5 questions in 15 minutes'),
    (await anon(`select public.ban_notice('Anna@test.local', 'anna-secret') as n`))[0].n === null);
  check(t('nobody reads the questions'), /permission denied/.test(await error(anon(`select * from public.ban_notice_tries`)) ?? ''));
  await all(`update public.ban_notice_tries set at = at - interval '16 minutes'`);
  check(t('the log keeps a ban’s end'), (await value(U.adam, `select public.admin_log_entries()`))[0].action === 'ban'
    && Math.abs(Date.parse((await value(U.adam, `select public.admin_log_entries()`))[0].until) - Date.parse(annaAuth.banned_until)) < 1000);
  await value(U.adam, `select public.admin_lift_ban($1, 'She appealed, and it was a mistake.')`, [third]);
  check(t('lifting the ban lets her sign in again'),
    (await all(`select banned_until from auth.users where id = $1`, [U.anna]))[0].banned_until === null
    && (await anon(`select public.ban_notice('anna@test.local', 'anna-secret') as n`))[0].n === null);
  check(t('only a banned person’s ban is lifted'),
    /not banned/.test(await error(value(U.adam, `select public.admin_lift_ban($1, 'Lift it once more, please.')`, [third])) ?? ''));
  await act(third, 'ban', 'Threatened someone, for good.', null);
  const forGood = (await all(`select banned_until from auth.users where id = $1`, [U.anna]))[0].banned_until;
  check(t('a ban for good'), (Date.parse(forGood) - Date.now()) / 86_400_000 > 365 * 99
    && (await anon(`select public.ban_notice('anna@test.local', 'anna-secret') as n`))[0].n?.until === null);

  // Not on oneself
  await send(U.bela, U.adam, 'Hello admin');
  const aboutAdam = await report(U.bela, U.adam, dmKey(U.adam, U.bela), 'The admin was rude to me.');
  await value(U.adam, `select public.admin_open_details($1, 'A report about myself.')`, [aboutAdam]);
  check(t('an administrator does not act on themselves'), /yourself/.test(await error(act(aboutAdam, 'ban', 'Banning myself, oddly.', 1)) ?? ''));
  await act(aboutAdam, 'dismiss', 'Another administrator should decide.');
  check(t('…but may dismiss it'), (await all(`select status from public.admin_alerts where id = $1`, [aboutAdam]))[0].status === 'dismissed');

  // The log
  const log = await value(U.adam, `select public.admin_log_entries()`);
  check(t('the log has every step, newest first, with names'), log[0].action === 'dismiss' && log[0].adminName === 'Adam'
    && log[0].targetName === 'Adam' && log.filter((l) => l.action === 'open-details').length === 4 && log.at(-1).action === 'open-details');
  check(t('the log can only be added to, by anyone'),
    /only be added to/.test(await error(all(`update public.admin_log set reason = 'changed'`)) ?? '')
    && /only be added to/.test(await error(all(`delete from public.admin_log`)) ?? ''));
  check(t('only administrators read the log'), /Only administrators/.test(await error(value(U.bela, `select public.admin_log_entries()`)) ?? ''));

  // Signals
  for (const e of [U.e1, U.e2, U.e3, U.e4, U.e5]) await send(U.dani, e, `Hi, I am Dani number ${e.slice(-2)}`);
  for (const e of [U.e1, U.e2, U.e3, U.e4]) await send(U.cili, e, 'Hi there');
  await list();
  const dani = await alertOf(U.dani);
  check(t('writing first to 5 people within an hour is a signal'), dani?.signals.join() === 'many-new-people'
    && dani.message_ids.length === 5 && dani.report_ids.length === 0);
  check(t('…4 people are not'), !(await alertOf(U.cili)));
  const spam = 'Great offer, click the link today!';
  for (const e of [U.e1, U.e2, U.e3, U.e4, U.e5]) await send(U.bela, e, spam);
  await send(U.cili, U.e5, 'short one');
  await list();
  const bela = await alertOf(U.bela);
  const spamIds = (await all(`select id from public.unified_messages where content = $1`, [spam])).map((r) => r.id);
  // (Bela also wrote first to 6 people within the hour: Adam and the five)
  check(t('the same text into 5 conversations within a day is a signal'),
    bela?.signals.join() === 'many-new-people,same-message' && spamIds.length === 5
    && spamIds.every((id) => bela.message_ids.includes(id)) && bela.message_ids.length === 6, JSON.stringify(bela));
  const news = bela.news_at;
  await list();
  check(t('looking again files nothing twice'), (await alertOf(U.bela)).news_at.getTime() === news.getTime()
    && (await all(`select count(*)::int as n from public.admin_alerts where user_id = $1`, [U.bela]))[0].n === 1);
  await act(dani.id, 'dismiss', 'New in town, greeting the neighbours.');
  await list();
  check(t('a dismissed signal does not come back for the same messages'),
    (await all(`select count(*)::int as n from public.admin_alerts where user_id = $1`, [U.dani]))[0].n === 1);

  // Visits and statistics
  await anon(`select public.record_visit('welcome')`);
  await rows(U.anna, `select public.record_visit('chat')`);
  await rows(U.anna, `select public.record_visit('chat')`);
  await rows(U.bela, `select public.record_visit('calendar')`);
  await rows(U.bela, `select public.record_visit('<script>')`);
  check(t('visits are counted by page, without the person'),
    JSON.stringify((await all(`select page, visits from public.page_visits order by page`)).map((r) => [r.page, r.visits]))
      === JSON.stringify([['calendar', 1], ['chat', 2], ['welcome', 1]]));
  check(t('the active people are counted once a day'),
    (await all(`select count(*)::int as n from public.daily_activity`))[0].n === 2);
  await all(`insert into public.daily_activity (day, user_id) values (public.admin_day(now()) - 40, $1)`, [U.cili]);
  await rows(U.anna, `select public.record_visit('chat')`);
  check(t('…and forgotten after 30 days'), (await all(`select count(*)::int as n from public.daily_activity`))[0].n === 2);
  await all(`update public.profiles set ai_consent = true where id in ($1, $2)`, [U.anna, U.adam]);
  const stats = await value(U.adam, `select public.admin_stats()`);
  const messagesToday = (await all(`select count(*)::int as n from public.unified_messages where sender_user_id is not null`))[0].n;
  check(t('the statistics count today and the 6 days before'), stats.activeUsers.today === 2 && stats.activeUsers.days.length === 7
    && stats.pageViews.today === 5 && stats.pagesToday[0].page === 'chat' && stats.pagesToday[0].count === 3
    && stats.messages.today === messagesToday && stats.commitments.today === 0
    && stats.aiConsent.on === 1 && stats.aiConsent.users === 9 && stats.recognizer.suggested === 0,
    JSON.stringify(stats).slice(0, 300));
  check(t('only administrators see the statistics and the system'),
    /Only administrators/.test(await error(value(U.anna, `select public.admin_stats()`)) ?? '')
    && /Only administrators/.test(await error(value(U.anna, `select public.admin_system()`)) ?? '')
    && /Only administrators/.test(await error(value(U.anna, `select public.admin_set_ai_key_expiry('2027-01-01')`)) ?? ''));
  let system = await value(U.adam, `select public.admin_system()`);
  check(t('the system tells the data held'), system.aiKeyExpires === null && system.aiKeyDaysLeft === null
    && system.users === 10 && system.messages === (await all(`select count(*)::int as n from public.unified_messages`))[0].n
    && system.storageBytes > 0);
  const inFive = (await all(`select (public.admin_day(now()) + 5)::text as d`))[0].d;
  await rows(U.adam, `select public.admin_set_ai_key_expiry($1)`, [inFive]);
  system = await value(U.adam, `select public.admin_system()`);
  check(t('…and how long the AI key lasts'), system.aiKeyDaysLeft === 5);

  // Dismissed from its summary, never opened
  await send(U.cili, U.dani, 'Hello Dani');
  const unseen = await report(U.cili, U.dani, dmKey(U.cili, U.dani), 'He keeps asking for money.');
  await act(unseen, 'dismiss', 'Looks like a misunderstanding.');
  check(t('a dismissed alert, never opened, is not acted on either'),
    /Open the details first/.test(await error(act(unseen, 'ban', 'Changed my mind about it.', 1)) ?? ''));
}

const upgraded = await setup(before, true);
await behaviour('upgrade', upgraded);
const fresh = await setup(schema);
await behaviour('fresh', fresh);

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log('  FAIL ' + failure);
process.exit(failures.length ? 1 : 0);
