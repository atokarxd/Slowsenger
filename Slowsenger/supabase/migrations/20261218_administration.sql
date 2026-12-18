-- ═══ Administration ══════════════════════════════════════════════════════════
-- The administration of docs/ADMINISTRATION.md: who is an administrator, reports with a reason, alerts
-- (from the reports and from signals in the traffic), the administrators' log (only ever added to), bans,
-- warnings, and the counts of the statistics. Nobody reads or writes these tables through the API: every
-- step goes through the functions below, which check who may take it and that a reason is given, and log
-- it. The AI summary of an alert is written by the Edge Function moderate-alert (Claude). Signing out
-- everywhere and banning end the person's sessions in Supabase Auth's own tables, and a ban stops the
-- sign-in there too (auth.users.banned_until).
-- Run it once after 20261201_shared_messages.sql, in the Supabase SQL editor; running it again changes
-- nothing. It is also at the end of schema.sql, so the two must be kept the same.
-- An administrator is made only here, in the SQL editor (section 1), for example:
--   insert into public.admins (user_id) select id from auth.users where email = 'someone@example.com';

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Someone reported a person of a conversation they are both in, saying why (section 3)
create table if not exists public.admin_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  reported_user_id uuid not null references auth.users(id) on delete cascade,
  conversation text not null,
  -- The last messages of the conversation before the report: the context an administrator may open
  message_ids uuid[] not null default '{}',
  reason text not null check (char_length(reason) between 10 and 300),
  created_at timestamptz not null default now()
);

-- What the administrators are told about a person. One open alert (new or opened) per person gathers
-- everything about them until an administrator closes it (dismissed or actioned); after that, something
-- new starts a new one.
create table if not exists public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'opened', 'dismissed', 'actioned')),
  category text not null default 'other' check (category in ('harassment', 'fraud', 'spam', 'threat', 'other')),
  severity text not null default 'low' check (severity in ('low', 'medium', 'high')),
  -- The AI's neutral summary, without names or quotes ('' until moderate-alert has written one)
  summary text not null default '',
  report_ids uuid[] not null default '{}',
  signals text[] not null default '{}',
  -- The messages it carries: the reports' context and the signals' messages
  message_ids uuid[] not null default '{}',
  -- When something new (a report, a signal) came into it, and what the summary was written for: a summary
  -- older than the news is written again
  news_at timestamptz not null default now(),
  summarized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists admin_alerts_one_open on public.admin_alerts (user_id)
  where status in ('new', 'opened');

-- Every administrative step (section 7). Without foreign keys, so nothing ever changes an entry, not even
-- a deleted account: the trigger below refuses every change and deletion.
create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid,
  action text not null check (action in ('open-details', 'dismiss', 'warn', 'sign-out-everywhere', 'ban', 'lift-ban')),
  target_user_id uuid,
  alert_id uuid,
  reason text not null,
  -- A ban's end; with a ban, null means for good
  until timestamptz,
  at timestamptz not null default now()
);

create table if not exists public.admin_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- null: for good
  until timestamptz,
  reason text not null,
  banned_by uuid references auth.users(id) on delete set null,
  at timestamptz not null default now()
);

-- A warning, shown to the person on the next page they open
create table if not exists public.admin_notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  at timestamptz not null default now(),
  seen boolean not null default false
);

-- Who was active on a day (Hungarian time): only to count them, and kept for 30 days (section 8)
create table if not exists public.daily_activity (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (day, user_id)
);

-- Page visits by day and page, without the person
create table if not exists public.page_visits (
  day date not null,
  page text not null,
  visits integer not null default 0,
  primary key (day, page)
);

-- The sign-in page's questions about a ban (ban_notice): a few per account, so it is no way around the
-- sign-in's own limits to guess a password
create table if not exists public.ban_notice_tries (
  id bigint generated always as identity primary key,
  email text not null,
  at timestamptz not null default now()
);

create table if not exists public.admin_settings (
  id boolean primary key default true check (id),
  -- When the AI key expires, as an administrator entered it (section 9)
  ai_key_expires date
);
insert into public.admin_settings (id) values (true) on conflict (id) do nothing;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['admins', 'admin_reports', 'admin_alerts', 'admin_log', 'admin_bans',
    'admin_notices', 'daily_activity', 'page_visits', 'ban_notice_tries', 'admin_settings']
  loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
  end loop;
end;
$$;

create or replace function public.admin_log_unchanged()
returns trigger
language plpgsql
as $$
begin
  raise exception 'The log can only be added to.';
end;
$$;

drop trigger if exists admin_log_unchanged on public.admin_log;
create trigger admin_log_unchanged before update or delete on public.admin_log
  for each row execute function public.admin_log_unchanged();

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.is_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and exists (select 1 from public.admins where user_id = p_user_id);
$$;

-- The signed-in administrator, or an error for anyone else
create or replace function public.admin_require()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'Only administrators can do this.';
  end if;
  return auth.uid();
end;
$$;

-- A reason as it is kept: 10 to 300 characters (the same as the app's REASON_MIN and REASON_MAX)
create or replace function public.admin_reason(p_reason text)
returns text
language plpgsql
immutable
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) < 10 then
    raise exception 'Please say why, in at least 10 characters.';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'Please keep it under 300 characters.';
  end if;
  return v_reason;
end;
$$;

-- The day of a moment, as the statistics count days: in Hungarian time
create or replace function public.admin_day(p_at timestamptz)
returns date
language sql
stable
as $$
  select (p_at at time zone 'Europe/Budapest')::date;
$$;

-- The person's open alert, or a new one
create or replace function public.admin_open_alert(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.admin_alerts where user_id = p_user_id and status in ('new', 'opened');
  if v_id is null then
    insert into public.admin_alerts (user_id) values (p_user_id)
    on conflict (user_id) where status in ('new', 'opened') do nothing
    returning id into v_id;
  end if;
  if v_id is null then
    select id into v_id from public.admin_alerts where user_id = p_user_id and status in ('new', 'opened');
  end if;
  return v_id;
end;
$$;

-- The ban in force on the person now, if any
create or replace function public.admin_active_ban(p_user_id uuid)
returns public.admin_bans
language sql
stable
security definer
set search_path = public
as $$
  select * from public.admin_bans where user_id = p_user_id and (until is null or until > now());
$$;

-- Ends every session of the person: they have to sign in again on every device (their access token,
-- valid for at most an hour, can no longer be renewed)
create or replace function public.admin_end_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from auth.refresh_tokens where user_id = p_user_id::text;
  delete from auth.sessions where user_id = p_user_id;
end;
$$;

-- A person as the administration pages show them
create or replace function public.admin_person(p_user_id uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'id', p_user_id,
    'name', coalesce((select display_name from public.profiles where id = p_user_id), 'Unknown user'),
    'username', coalesce((select username from public.profiles where id = p_user_id), 'unknown'),
    'avatarUrl', (select avatar_url from public.profiles where id = p_user_id)
  );
$$;

-- ─── Signals (section 4) ─────────────────────────────────────────────────────
-- Computed from the traffic, without reading it: who started which direct conversation when, and texts
-- compared with each other. Over the last 30 days; filed into alerts when the administrators look at them.

create or replace function public.admin_file_signals()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_signal record;
  v_known uuid[];
  v_fresh uuid[];
  v_open public.admin_alerts;
  v_alert uuid;
begin
  for v_signal in
    with recent as (
      select id, conversation, sender_user_id, content, created_at, commitment_id, attachment
      from public.unified_messages
      where created_at > now() - interval '30 days'
    ),
    -- Many new people: the first message of each direct conversation is its start, by its sender; five or
    -- more starts of one person within 60 minutes
    starts as (
      select distinct on (conversation) id, conversation, sender_user_id, created_at
      from public.unified_messages
      where conversation like 'dm:%'
      order by conversation, created_at, id
    ),
    own_starts as (
      select * from starts where sender_user_id is not null and created_at > now() - interval '30 days'
    ),
    start_windows as (
      select e.sender_user_id, array_agg(w.id) as ids, count(distinct w.conversation) as conversations
      from own_starts e
      join own_starts w on w.sender_user_id = e.sender_user_id
        and w.created_at between e.created_at - interval '60 minutes' and e.created_at
      group by e.sender_user_id, e.id
    ),
    -- The same message to many: the same text (20 characters or more, compared without case and extra
    -- spaces) in five or more conversations within 24 hours
    texts as (
      select id, conversation, sender_user_id, created_at,
        lower(regexp_replace(trim(content), '\s+', ' ', 'g')) as normal
      from recent
      where sender_user_id is not null and commitment_id is null and attachment is null
    ),
    long_texts as (
      select * from texts where char_length(normal) >= 20
    ),
    text_windows as (
      select e.sender_user_id, array_agg(w.id) as ids, count(distinct w.conversation) as conversations
      from long_texts e
      join long_texts w on w.sender_user_id = e.sender_user_id and w.normal = e.normal
        and w.created_at between e.created_at - interval '24 hours' and e.created_at
      group by e.sender_user_id, e.normal, e.id
    )
    select 'many-new-people' as kind, sender_user_id as user_id, array_agg(distinct id) as message_ids
    from start_windows, unnest(ids) as id
    where conversations >= 5
    group by sender_user_id
    union all
    select 'same-message', sender_user_id, array_agg(distinct id)
    from text_windows, unnest(ids) as id
    where conversations >= 5
    group by sender_user_id
  loop
    -- Only what no alert of the person carries yet, so a dismissed alert does not come back for the same
    -- messages; or the open alert carries them without knowing this kind of signal yet
    select coalesce(array_agg(m), '{}') into v_known
    from public.admin_alerts a, unnest(a.message_ids) m
    where a.user_id = v_signal.user_id;
    select coalesce(array_agg(m), '{}') into v_fresh
    from unnest(v_signal.message_ids) m
    where not (m = any (v_known));
    select * into v_open from public.admin_alerts
    where user_id = v_signal.user_id and status in ('new', 'opened');
    if cardinality(v_fresh) = 0 and not (
      v_open.id is not null and not (v_signal.kind = any (v_open.signals))
      and v_signal.message_ids && v_open.message_ids
    ) then
      continue;
    end if;

    v_alert := public.admin_open_alert(v_signal.user_id);
    update public.admin_alerts
    set signals = case when v_signal.kind = any (signals) then signals else signals || v_signal.kind end,
      message_ids = message_ids || v_fresh,
      news_at = now(),
      updated_at = now()
    where id = v_alert;
  end loop;
end;
$$;

-- ─── What an alert shows ─────────────────────────────────────────────────────

create or replace function public.admin_alert_summary(a public.admin_alerts)
returns json
language sql
stable
as $$
  select json_build_object(
    'id', a.id, 'status', a.status, 'category', a.category, 'severity', a.severity, 'summary', a.summary,
    'reports', cardinality(a.report_ids), 'signals', a.signals,
    'created_at', a.created_at, 'updated_at', a.updated_at,
    'needs_summary', a.summarized_at is null or a.summarized_at < a.news_at
  );
$$;

-- Opened with a reason: who it is about, with whom, what was reported and why
create or replace function public.admin_alert_details(p_alert_id uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_alert public.admin_alerts;
  v_ban public.admin_bans;
begin
  select * into v_alert from public.admin_alerts where id = p_alert_id;
  if v_alert.id is null then
    raise exception 'No such alert.';
  end if;
  v_ban := public.admin_active_ban(v_alert.user_id);
  return (public.admin_alert_summary(v_alert)::jsonb || jsonb_build_object(
    'person', public.admin_person(v_alert.user_id),
    'ban', case when v_ban.user_id is null then null
      else jsonb_build_object('until', v_ban.until, 'reason', v_ban.reason) end,
    'conversations', coalesce((
      select jsonb_agg(c order by c ->> 'key')
      from (
        select jsonb_build_object(
          'key', m.conversation,
          'title', case
            when m.conversation like 'group:%' then
              coalesce((select g.name from public.chat_groups g where g.id = substr(m.conversation, 7)::uuid), 'Group')
            else (
              select string_agg(coalesce(p.display_name, 'Unknown user'), ' and ' order by p.id)
              from unnest(string_to_array(substr(m.conversation, 4), ':')::uuid[]) as person
              left join public.profiles p on p.id = person
            ) end,
          'people', case
            when m.conversation like 'group:%' then (
              select coalesce(jsonb_agg(public.admin_person(gm.user_id)), '[]')
              from public.chat_group_members gm where gm.group_id = substr(m.conversation, 7)::uuid
            )
            else (
              select jsonb_agg(public.admin_person(person))
              from unnest(string_to_array(substr(m.conversation, 4), ':')::uuid[]) as person
            ) end,
          'messages', jsonb_agg(jsonb_build_object(
            'id', m.id,
            'senderName', case when m.sender_user_id is null then 'Slowsenger'
              else coalesce((select display_name from public.profiles where id = m.sender_user_id), 'Unknown user') end,
            'byPerson', m.sender_user_id is not distinct from v_alert.user_id,
            'text', m.content,
            'at', m.created_at
          ) order by m.created_at, m.id)
        ) as c
        from public.unified_messages m
        where m.id = any (v_alert.message_ids)
        group by m.conversation
      ) conversations
    ), '[]'),
    'reasons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reporterName', coalesce((select display_name from public.profiles where id = r.reporter_id), 'Unknown user'),
        'reason', r.reason,
        'at', r.created_at
      ) order by r.created_at)
      from public.admin_reports r
      where r.id = any (v_alert.report_ids)
    ), '[]')
  ))::json;
end;
$$;

-- ─── Everyone ────────────────────────────────────────────────────────────────

-- Whether the signed-in user is an administrator (the taskbar's button and the page's guard; every
-- administrative function checks it again)
create or replace function public.i_am_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin(auth.uid());
$$;

-- Reports a person of a conversation the caller is in too, saying why. The last 10 messages of the
-- conversation go with it. Returns the alert it went into (moderate-alert sums it up next).
create or replace function public.report_person(p_reported_user_id uuid, p_conversation text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_reason text;
  v_messages uuid[];
  v_report uuid;
  v_alert uuid;
begin
  if v_me is null then
    raise exception 'User session not found';
  end if;
  v_reason := public.admin_reason(p_reason);
  if p_reported_user_id = v_me then
    raise exception 'You cannot report yourself.';
  end if;
  if not public.in_conversation(v_me, p_conversation) or not public.in_conversation(p_reported_user_id, p_conversation) then
    raise exception 'You can only report someone in a conversation you are both in.';
  end if;

  select coalesce(array_agg(id order by created_at, id), '{}') into v_messages
  from (
    select id, created_at from public.unified_messages
    where conversation = p_conversation
    order by created_at desc, id desc
    limit 10
  ) last_ten;

  insert into public.admin_reports (reporter_id, reported_user_id, conversation, message_ids, reason)
  values (v_me, p_reported_user_id, p_conversation, v_messages, v_reason)
  returning id into v_report;

  v_alert := public.admin_open_alert(p_reported_user_id);
  update public.admin_alerts
  set report_ids = report_ids || v_report,
    message_ids = message_ids || array(select m from unnest(v_messages) m where not (m = any (message_ids))),
    news_at = now(),
    updated_at = now()
  where id = v_alert;
  return v_alert;
end;
$$;

-- Counts a page visit, without the person; and the signed-in person as active today
create or replace function public.record_visit(p_page text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := public.admin_day(now());
begin
  if p_page is null or p_page not in ('chat', 'calendar', 'admin', 'login', 'registration', 'welcome', 'other') then
    return;
  end if;
  insert into public.page_visits (day, page, visits) values (v_day, p_page, 1)
  on conflict (day, page) do update set visits = public.page_visits.visits + 1;
  if auth.uid() is not null then
    insert into public.daily_activity (day, user_id) values (v_day, auth.uid()) on conflict do nothing;
  end if;
  -- Kept only as long as the statistics need them
  delete from public.daily_activity where day < v_day - 30;
end;
$$;

-- The warnings the caller has not seen yet, oldest first; from now on they count as seen
create or replace function public.take_my_notices()
returns text[]
language sql
security definer
set search_path = public
as $$
  with taken as (
    update public.admin_notices set seen = true
    where user_id = auth.uid() and not seen
    returning text, at, id
  )
  select coalesce(array_agg(text order by at, id), '{}') from taken;
$$;

-- What the sign-in page tells a banned person: until when and why. Only with the account's own password,
-- so nobody else can read the reason; null for a wrong password, an account that is not banned, or after
-- 5 questions about the account within 15 minutes.
create or replace function public.ban_notice(p_email text, p_password text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user uuid;
  v_ban public.admin_bans;
begin
  delete from public.ban_notice_tries where at < now() - interval '1 hour';
  if (select count(*) from public.ban_notice_tries where email = v_email and at > now() - interval '15 minutes') >= 5 then
    return null;
  end if;
  insert into public.ban_notice_tries (email) values (v_email);

  select id into v_user from auth.users
  where lower(email) = v_email
    -- Only a password set by the person (not an account of Google sign-in, say)
    and case when encrypted_password like '$2%'
      then encrypted_password = extensions.crypt(coalesce(p_password, ''), encrypted_password)
      else false end;
  if v_user is null then
    return null;
  end if;
  v_ban := public.admin_active_ban(v_user);
  if v_ban.user_id is null then
    return null;
  end if;
  return json_build_object('until', v_ban.until, 'reason', v_ban.reason);
end;
$$;

-- ─── Administrators only ─────────────────────────────────────────────────────

-- The alerts, newest news first, as the administrator first sees them: nothing that tells who. The
-- signals of the traffic are filed first.
create or replace function public.admin_alert_list()
returns json
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_require();
  perform public.admin_file_signals();
  return coalesce((
    select json_agg(public.admin_alert_summary(a) order by a.updated_at desc, a.id)
    from public.admin_alerts a
  ), '[]');
end;
$$;

-- The details of an alert, for a reason that goes into the log
create or replace function public.admin_open_details(p_alert_id uuid, p_reason text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public.admin_require();
  v_reason text := public.admin_reason(p_reason);
  v_alert public.admin_alerts;
begin
  select * into v_alert from public.admin_alerts where id = p_alert_id for update;
  if v_alert.id is null then
    raise exception 'No such alert.';
  end if;
  insert into public.admin_log (admin_id, action, target_user_id, alert_id, reason)
  values (v_admin, 'open-details', v_alert.user_id, v_alert.id, v_reason);
  update public.admin_alerts set status = 'opened' where id = v_alert.id and status = 'new';
  return public.admin_alert_details(v_alert.id);
end;
$$;

-- Dismisses the alert, or warns, signs out everywhere or bans its person (section 6). Only dismissing
-- goes without the details opened first: nobody is acted against unseen.
create or replace function public.admin_act(p_alert_id uuid, p_action text, p_reason text, p_ban_days integer default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public.admin_require();
  v_reason text := public.admin_reason(p_reason);
  v_alert public.admin_alerts;
  v_until timestamptz;
begin
  if p_action is null or p_action not in ('dismiss', 'warn', 'sign-out-everywhere', 'ban') then
    raise exception 'Unknown action.';
  end if;
  select * into v_alert from public.admin_alerts where id = p_alert_id for update;
  if v_alert.id is null then
    raise exception 'No such alert.';
  end if;
  if p_action <> 'dismiss' then
    if v_alert.user_id = v_admin then
      raise exception 'You cannot do this to yourself.';
    end if;
    if not exists (select 1 from public.admin_log where alert_id = v_alert.id and action = 'open-details') then
      raise exception 'Open the details first.';
    end if;
  end if;

  if p_action = 'warn' then
    insert into public.admin_notices (user_id, text)
    values (v_alert.user_id, 'A warning from the administrators: ' || v_reason);
  elsif p_action = 'sign-out-everywhere' then
    perform public.admin_end_sessions(v_alert.user_id);
  elsif p_action = 'ban' then
    if p_ban_days is not null and p_ban_days not in (1, 7, 30) then
      raise exception 'A ban is for 1, 7 or 30 days, or for good.';
    end if;
    v_until := case when p_ban_days is null then null else now() + make_interval(days => p_ban_days) end;
    insert into public.admin_bans (user_id, until, reason, banned_by)
    values (v_alert.user_id, v_until, v_reason, v_admin)
    on conflict (user_id) do update
      set until = excluded.until, reason = excluded.reason, banned_by = excluded.banned_by, at = now();
    -- Supabase Auth refuses the sign-in until then (for good: a hundred years)
    update auth.users set banned_until = coalesce(v_until, now() + interval '100 years') where id = v_alert.user_id;
    perform public.admin_end_sessions(v_alert.user_id);
  end if;

  update public.admin_alerts
  set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end, updated_at = now()
  where id = v_alert.id;
  insert into public.admin_log (admin_id, action, target_user_id, alert_id, reason, until)
  values (v_admin, p_action, v_alert.user_id, v_alert.id, v_reason, v_until);
  return public.admin_alert_details(v_alert.id);
end;
$$;

-- Lets a banned person sign in again
create or replace function public.admin_lift_ban(p_alert_id uuid, p_reason text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public.admin_require();
  v_reason text := public.admin_reason(p_reason);
  v_alert public.admin_alerts;
begin
  select * into v_alert from public.admin_alerts where id = p_alert_id;
  if v_alert.id is null then
    raise exception 'No such alert.';
  end if;
  if (public.admin_active_ban(v_alert.user_id)).user_id is null then
    raise exception 'This person is not banned.';
  end if;
  delete from public.admin_bans where user_id = v_alert.user_id;
  update auth.users set banned_until = null where id = v_alert.user_id;
  insert into public.admin_log (admin_id, action, target_user_id, alert_id, reason)
  values (v_admin, 'lift-ban', v_alert.user_id, v_alert.id, v_reason);
  return public.admin_alert_details(v_alert.id);
end;
$$;

-- Every administrative step, newest first
create or replace function public.admin_log_entries()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.admin_require();
  return coalesce((
    select json_agg(json_build_object(
      'id', l.id::text,
      'adminName', coalesce((select display_name from public.profiles where id = l.admin_id), 'Unknown user'),
      'action', l.action,
      'targetName', coalesce((select display_name from public.profiles where id = l.target_user_id), 'Unknown user'),
      'alertId', l.alert_id,
      'reason', l.reason,
      'until', l.until,
      'at', l.at
    ) order by l.id desc)
    from public.admin_log l
  ), '[]');
end;
$$;

-- Counts for today and the 6 days before it; none of them tells who (section 8)
create or replace function public.admin_stats()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := public.admin_day(now());
begin
  perform public.admin_require();
  return (
    with days as (
      select (v_today - n)::date as day from generate_series(6, 0, -1) as n
    ),
    counts as (
      select d.day,
        (select count(*) from public.daily_activity a where a.day = d.day) as active,
        (select coalesce(sum(visits), 0) from public.page_visits v where v.day = d.day) as views,
        (select count(*) from public.unified_messages m
          where m.sender_user_id is not null and public.admin_day(m.created_at) = d.day) as messages,
        (select count(*) from public.commitments c where public.admin_day(c.created_at) = d.day) as commitments
      from days d
    ),
    detected as (
      select c.status, exists (
        select 1 from public.commitment_events e where e.commitment_id = c.id and e.to_status = 'accepted'
      ) as accepted
      from public.commitments c
      where c.origin = 'detected'
    ),
    people as (
      select p.ai_consent from public.profiles p where not public.is_admin(p.id)
    )
    select json_build_object(
      'activeUsers', json_build_object('today', (select active from counts where day = v_today),
        'days', (select json_agg(json_build_object('day', day, 'count', active) order by day) from counts)),
      'pageViews', json_build_object('today', (select views from counts where day = v_today),
        'days', (select json_agg(json_build_object('day', day, 'count', views) order by day) from counts)),
      'pagesToday', coalesce((select json_agg(json_build_object('page', page, 'count', visits) order by visits desc, page)
        from public.page_visits where day = v_today), '[]'),
      'messages', json_build_object('today', (select messages from counts where day = v_today),
        'days', (select json_agg(json_build_object('day', day, 'count', messages) order by day) from counts)),
      'commitments', json_build_object('today', (select commitments from counts where day = v_today),
        'days', (select json_agg(json_build_object('day', day, 'count', commitments) order by day) from counts)),
      'aiConsent', json_build_object('on', (select count(*) from people where ai_consent),
        'users', (select count(*) from people)),
      'recognizer', json_build_object(
        'suggested', (select count(*) from detected),
        'accepted', (select count(*) from detected where accepted),
        'rejected', (select count(*) from detected where status = 'rejected'),
        'waiting', (select count(*) from detected where status = 'proposed'))
    )
  );
end;
$$;

-- The AI key's expiry and how much data the service holds (section 9)
create or replace function public.admin_system()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_expires date;
begin
  perform public.admin_require();
  select ai_key_expires into v_expires from public.admin_settings;
  return json_build_object(
    'aiKeyExpires', v_expires,
    'aiKeyDaysLeft', v_expires - public.admin_day(now()),
    'users', (select count(*) from public.profiles),
    'conversations', (select count(distinct conversation) from public.unified_messages),
    'messages', (select count(*) from public.unified_messages),
    'storageBytes', pg_database_size(current_database())
  );
end;
$$;

create or replace function public.admin_set_ai_key_expiry(p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_require();
  update public.admin_settings set ai_key_expires = p_date;
end;
$$;

-- ─── For moderate-alert (the AI summary) ─────────────────────────────────────

-- Whether the caller may have the alert summed up: an administrator, or someone who reported in it
create or replace function public.may_summarize_alert(p_alert_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin(auth.uid()) or exists (
    select 1 from public.admin_alerts a join public.admin_reports r on r.id = any (a.report_ids)
    where a.id = p_alert_id and r.reporter_id = auth.uid()
  );
$$;

-- Only what the alert carries, for the AI: the reasons of the reports, the signals, and the person's own
-- messages in it (no names)
create or replace function public.admin_alert_material(p_alert_id uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'reasons', coalesce((select json_agg(r.reason order by r.created_at) from public.admin_reports r
      where r.id = any (a.report_ids)), '[]'),
    'signals', a.signals,
    'texts', coalesce((select json_agg(m.content order by m.created_at) from public.unified_messages m
      where m.id = any (a.message_ids) and m.sender_user_id = a.user_id), '[]'),
    'news_at', a.news_at,
    'up_to_date', a.summarized_at is not null and a.summarized_at >= a.news_at
  )
  from public.admin_alerts a
  where a.id = p_alert_id;
$$;

-- Keeps the summary written for the alert as it was at p_news_at (newer news gets a summary of its own)
create or replace function public.admin_write_summary(
  p_alert_id uuid, p_category text, p_severity text, p_summary text, p_news_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admin_alerts
  set category = p_category, severity = p_severity, summary = left(trim(p_summary), 600), summarized_at = p_news_at
  where id = p_alert_id and (summarized_at is null or summarized_at < p_news_at);
end;
$$;

-- ─── Who may call what ───────────────────────────────────────────────────────

do $$
declare
  v_function text;
begin
  -- Inside only
  foreach v_function in array array['admin_log_unchanged()', 'is_admin(uuid)', 'admin_require()',
    'admin_reason(text)', 'admin_day(timestamptz)', 'admin_open_alert(uuid)', 'admin_active_ban(uuid)',
    'admin_end_sessions(uuid)', 'admin_person(uuid)', 'admin_file_signals()',
    'admin_alert_summary(public.admin_alerts)', 'admin_alert_details(uuid)',
    'admin_alert_material(uuid)', 'admin_write_summary(uuid, text, text, text, timestamptz)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_function);
  end loop;
  -- The signed-in users (the administrators' functions check the caller themselves)
  foreach v_function in array array['i_am_admin()', 'report_person(uuid, text, text)', 'take_my_notices()',
    'admin_alert_list()', 'admin_open_details(uuid, text)', 'admin_act(uuid, text, text, integer)',
    'admin_lift_ban(uuid, text)', 'admin_log_entries()', 'admin_stats()', 'admin_system()',
    'admin_set_ai_key_expiry(date)', 'may_summarize_alert(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', v_function);
    execute format('grant execute on function public.%s to authenticated', v_function);
  end loop;
  -- Anyone: a visit is counted signed out too, and the sign-in page asks why an account is banned
  grant execute on function public.record_visit(text) to anon, authenticated;
  grant execute on function public.ban_notice(text, text) to anon, authenticated;
  -- moderate-alert, with the service role
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.admin_alert_material(uuid) to service_role;
    grant execute on function public.admin_write_summary(uuid, text, text, text, timestamptz) to service_role;
  end if;
end;
$$;
