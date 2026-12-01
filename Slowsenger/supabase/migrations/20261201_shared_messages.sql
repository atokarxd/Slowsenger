-- ═══ One message stream per conversation ═════════════════════════════════════
-- Until now every person had their own copy of each message: one row per member, each with its own id.
-- From here a message is stored once, in its conversation ('dm:<id>:<id>' or 'group:<id>': dm_key here,
-- conversationKey in the client), with one id that is the same for everyone. Who may read it follows from
-- the conversation (the two people of a direct one, the members of a group), and only the database
-- functions write messages. What stays personal is the conversation list, unified_threads: the title,
-- label and read mark, when it was last written in, and cleared_at (how far its owner has cleared it).
-- The copies already there become one message each. If there were any, the old table is kept as it was,
-- in unified_messages_before_20261201, which nobody can read through the API; drop it once all is well.
-- Run it once after 20261130_group_commitments.sql, in the Supabase SQL editor; running it again changes
-- nothing. It is also at the end of schema.sql, so the two must be kept the same.

-- ─── The conversation list stays personal ────────────────────────────────────

-- The owner cleared the conversation from their list ("delete") at this point: the messages up to it are
-- no longer shown to them, while the others keep them. A message after it brings the conversation back.
alter table public.unified_threads add column if not exists cleared_at timestamptz;

-- ─── Messages: once, in their conversation ───────────────────────────────────

alter table public.unified_messages add column if not exists conversation text;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'unified_messages' and column_name = 'thread_id'
  ) then
    return; -- done before
  end if;

  -- The conversation of every copy, from the thread it is in
  update public.unified_messages m
  set conversation = case
    when t.external_thread_id like 'group:%' then t.external_thread_id
    else public.dm_key(t.owner_user_id, substr(t.external_thread_id, 6)::uuid)
  end
  from public.unified_threads t
  where t.id = m.thread_id
    and t.external_thread_id ~ '^(user|group):[0-9a-f-]{36}$'
    and t.external_thread_id <> 'user:' || t.owner_user_id;

  -- Copies of one message: the same conversation, sender, moment, text and card. The sender's copy is
  -- kept (any one of a card from the app).
  create temp table message_copies as
  select m.id, m.conversation, m.created_at, t.owner_user_id as holder,
    first_value(m.id) over (
      partition by m.conversation, m.sender_user_id, m.created_at, m.content, m.commitment_id
      order by (m.direction = 'outbound') desc, m.id
    ) as kept_id
  from public.unified_messages m
  join public.unified_threads t on t.id = m.thread_id
  where m.conversation is not null;

  if exists (select 1 from public.unified_messages) then
    create table public.unified_messages_before_20261201 as
    select m.*, c.kept_id from public.unified_messages m left join message_copies c on c.id = m.id;
    alter table public.unified_messages_before_20261201 enable row level security;
    revoke all on public.unified_messages_before_20261201 from anon, authenticated;
  end if;

  -- Someone of the conversation without a copy of a message had deleted their copy of the conversation
  -- (a group has the same members from its start). They get cleared_at at the latest such message, and a
  -- thread for it if they have none, so what they deleted stays out of their sight.
  create temp table conversation_people as
  select distinct c.conversation, p.person
  from (select distinct conversation from message_copies) c
  cross join lateral (
    select unnest(array[split_part(c.conversation, ':', 2), split_part(c.conversation, ':', 3)])::uuid as person
    where c.conversation like 'dm:%'
    union all
    select g.user_id from public.chat_group_members g
    where c.conversation like 'group:%' and g.group_id = substr(c.conversation, 7)::uuid
  ) p
  where exists (select 1 from public.profiles where id = p.person);

  insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at, cleared_at)
  select person, external,
    case when conversation like 'group:%'
      then (select name from public.chat_groups where id = substr(conversation, 7)::uuid)
      else (select display_name from public.profiles where id = substr(external, 6)::uuid)
    end,
    (select max(created_at) from message_copies a where a.conversation = cleared.conversation),
    cleared_at
  from (
    select p.conversation, p.person,
      case when p.conversation like 'group:%' then p.conversation
        when split_part(p.conversation, ':', 2)::uuid = p.person then 'user:' || split_part(p.conversation, ':', 3)
        else 'user:' || split_part(p.conversation, ':', 2)
      end as external,
      (select max(k.created_at) from message_copies k
        where k.conversation = p.conversation and k.id = k.kept_id
          and not exists (select 1 from message_copies h where h.kept_id = k.kept_id and h.holder = p.person)
      ) as cleared_at
    from conversation_people p
  ) cleared
  where cleared_at is not null
  on conflict (owner_user_id, external_thread_id)
  do update set cleared_at = greatest(public.unified_threads.cleared_at, excluded.cleared_at);

  -- Commitments made from a copy now point at the message
  update public.commitments c
  set source_message_id = k.kept_id
  from message_copies k
  where c.source_message_id = k.id and k.id <> k.kept_id;

  delete from public.unified_messages m using message_copies k where m.id = k.id and k.id <> k.kept_id;
  -- Not in any conversation of two people or of a group (there should be none): only in the old table
  delete from public.unified_messages where conversation is null;

  -- A commitment whose message went with a deleted copy gets it back from the copies of the others: a
  -- suggestion by its source_key (conversation|author|time|item), an invite by its card
  update public.commitments c
  set source_message_id = m.id
  from public.unified_messages m
  where c.source_message_id is null and c.source_key is not null
    and m.conversation = split_part(c.source_key, '|', 1)
    and m.sender_user_id is not distinct from nullif(split_part(c.source_key, '|', 2), '')::uuid
    and to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') = split_part(c.source_key, '|', 3);
  update public.commitments c
  set source_message_id = m.id
  from public.unified_messages m
  where c.source_message_id is null and c.origin = 'manual' and c.source_text is not null
    and m.sender_user_id = c.created_by
    and (m.commitment_id = c.id
      or (c.bundle_id is not null and m.commitment_id in (select p.id from public.commitments p where p.bundle_id = c.bundle_id)));

  -- A reply points at the message it answers by its id too
  update public.unified_messages m
  set reply_to = m.reply_to || jsonb_build_object('id', a.id)
  from public.unified_messages a
  where m.reply_to is not null
    and a.conversation = m.conversation
    and a.sender_user_id = (m.reply_to ->> 'sender_user_id')::uuid
    and a.created_at = (m.reply_to ->> 'created_at')::timestamptz;

  drop policy if exists "messages_owner_rw" on public.unified_messages;
  alter table public.unified_messages alter column conversation set not null;
  alter table public.unified_messages drop column thread_id;
  alter table public.unified_messages drop column direction;

  drop table message_copies;
  drop table conversation_people;
end;
$$;

alter table public.unified_messages drop constraint if exists unified_messages_conversation_check;
alter table public.unified_messages add constraint unified_messages_conversation_check
  check (conversation ~ '^(dm:[0-9a-f-]{36}:[0-9a-f-]{36}|group:[0-9a-f-]{36})$');
create index if not exists idx_messages_conversation_created on public.unified_messages (conversation, created_at);

-- ─── Who can read them ───────────────────────────────────────────────────────

-- The people of the conversation: the two of a direct one (even after the other one's account is gone),
-- the members of a group (not those who left). Nobody writes messages directly, only the functions below.
revoke all on public.unified_messages from anon, authenticated;
grant select on public.unified_messages to authenticated;

drop policy if exists "messages_select_participants" on public.unified_messages;
create policy "messages_select_participants"
on public.unified_messages for select
using (
  case
    when conversation like 'group:%' then public.is_group_member(substr(conversation, 7)::uuid, auth.uid())
    else auth.uid()::text in (split_part(conversation, ':', 2), split_part(conversation, ':', 3))
  end
);

-- ─── Sending ─────────────────────────────────────────────────────────────────

-- What a reply may keep of the message it answers: its id, who wrote it and when, and a preview.
create or replace function public.clean_reply_ref(p_reply jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_ref jsonb;
begin
  if p_reply is null or jsonb_typeof(p_reply) <> 'object' then
    return null;
  end if;
  v_ref := jsonb_build_object(
    'sender_user_id', (p_reply ->> 'sender_user_id')::uuid,
    'created_at', (p_reply ->> 'created_at')::timestamptz,
    'preview', left(coalesce(p_reply ->> 'preview', ''), 140)
  );
  if nullif(p_reply ->> 'id', '') is not null then
    v_ref := v_ref || jsonb_build_object('id', (p_reply ->> 'id')::uuid);
  end if;
  return v_ref;
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'The message replied to is not valid.';
end;
$$;

-- Writes a message from p_sender_id into the conversation with a person or into a group, once, and moves
-- the conversation up in everyone's list (making it for those who have none yet). A reply's message must
-- be in the same conversation. Returns the message's id. Not callable from the client:
-- send_direct_message, send_commitment_invite and the send-later functions use it, after checking who is
-- asking.
create or replace function public.deliver_message(
  p_sender_id uuid,
  p_recipient_id uuid,
  p_content text,
  p_commitment_id uuid default null,
  p_attachment jsonb default null,
  p_reply_to jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_group public.chat_groups;
  v_key text;
  v_id uuid;
begin
  if p_sender_id is null or p_recipient_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_sender_id = p_recipient_id then
    raise exception 'Cannot send a message to yourself';
  end if;

  select * into v_group from public.chat_groups where id = p_recipient_id;
  if found then
    if not public.is_group_member(v_group.id, p_sender_id) then
      raise exception 'new row violates row-level security policy';
    end if;
    v_key := 'group:' || v_group.id;
    insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at)
    select user_id, v_key, v_group.name, v_now from public.chat_group_members where group_id = v_group.id
    on conflict (owner_user_id, external_thread_id) do update set last_message_at = v_now;
  else
    if not exists (select 1 from public.profiles where id = p_recipient_id) then
      raise exception 'Recipient not found';
    end if;
    v_key := public.dm_key(p_sender_id, p_recipient_id);
    insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at)
    values
      (p_sender_id, 'user:' || p_recipient_id, (select display_name from public.profiles where id = p_recipient_id), v_now),
      (p_recipient_id, 'user:' || p_sender_id, (select display_name from public.profiles where id = p_sender_id), v_now)
    on conflict (owner_user_id, external_thread_id) do update set last_message_at = v_now;
  end if;

  if p_reply_to ? 'id' and not exists (
    select 1 from public.unified_messages where id = (p_reply_to ->> 'id')::uuid and conversation = v_key
  ) then
    raise exception 'The message replied to is not valid.';
  end if;

  insert into public.unified_messages (conversation, sender_user_id, content, created_at, commitment_id, attachment, reply_to)
  values (v_key, p_sender_id, p_content, v_now, p_commitment_id, p_attachment, p_reply_to)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.deliver_message(uuid, uuid, text, uuid, jsonb, jsonb) from public, anon, authenticated;

-- A card from the app itself (no sender) into a direct conversation: shown to both in the middle.
-- Internal: record_detected_commitment uses it.
create or replace function public.deliver_system_card(p_a uuid, p_b uuid, p_content text, p_commitment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at)
  values
    (p_a, 'user:' || p_b, (select display_name from public.profiles where id = p_b), v_now),
    (p_b, 'user:' || p_a, (select display_name from public.profiles where id = p_a), v_now)
  on conflict (owner_user_id, external_thread_id) do update set last_message_at = v_now;
  insert into public.unified_messages (conversation, sender_user_id, content, created_at, commitment_id)
  values (public.dm_key(p_a, p_b), null, p_content, v_now, p_commitment_id);
end;
$$;

revoke all on function public.deliver_system_card(uuid, uuid, text, uuid) from public, anon, authenticated;

-- A card from the app itself (no sender) into a group. Internal: record_detected_group_commitment uses it.
create or replace function public.deliver_group_system_card(p_group_id uuid, p_content text, p_commitment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at)
  select m.user_id, 'group:' || p_group_id, g.name, v_now
  from public.chat_group_members m
  join public.chat_groups g on g.id = m.group_id
  where m.group_id = p_group_id
  on conflict (owner_user_id, external_thread_id) do update set last_message_at = v_now;
  insert into public.unified_messages (conversation, sender_user_id, content, created_at, commitment_id)
  values ('group:' || p_group_id, null, p_content, v_now, p_commitment_id);
end;
$$;

revoke all on function public.deliver_group_system_card(uuid, text, uuid) from public, anon, authenticated;

-- ─── Clearing a conversation from one's list ─────────────────────────────────

-- "Delete" in the caller's list: the conversation's messages so far are no longer shown to them, and its
-- label and read mark go. The others keep everything. A new message brings it back.
create or replace function public.clear_conversation(p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_thread public.unified_threads;
  v_key text;
begin
  select * into v_thread from public.unified_threads where id = p_thread_id and owner_user_id = auth.uid();
  if not found then
    raise exception 'new row violates row-level security policy';
  end if;
  v_key := case
    when v_thread.external_thread_id like 'group:%' then v_thread.external_thread_id
    else public.dm_key(v_thread.owner_user_id, substr(v_thread.external_thread_id, 6)::uuid)
  end;
  update public.unified_threads
  set cleared_at = coalesce(
    greatest((select max(created_at) from public.unified_messages where conversation = v_key), last_message_at),
    clock_timestamp()
  )
  where id = p_thread_id;
  delete from public.thread_labels where thread_id = p_thread_id;
  delete from public.thread_read_at where thread_id = p_thread_id;
end;
$$;

revoke all on function public.clear_conversation(uuid) from public, anon;
grant execute on function public.clear_conversation(uuid) to authenticated;

-- ─── Leaving a group ─────────────────────────────────────────────────────────

-- Leaves a group: the caller is no longer in it (so they cannot read it any more), and their thread of
-- it goes (with its label and read mark), with their messages waiting to be sent to it and their
-- nickname there. The others keep the group and its messages; the last one to leave deletes the group,
-- with its messages and nicknames.
create or replace function public.leave_group(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_key text := 'group:' || p_group_id;
begin
  if v_me is null or not public.is_group_member(p_group_id, v_me) then
    raise exception 'new row violates row-level security policy';
  end if;
  delete from public.chat_group_members where group_id = p_group_id and user_id = v_me;
  delete from public.unified_threads where owner_user_id = v_me and external_thread_id = v_key;
  delete from public.scheduled_messages where sender_user_id = v_me and recipient_user_id = p_group_id;
  delete from public.conversation_nicknames where conversation = v_key and user_id = v_me;
  if not exists (select 1 from public.chat_group_members where group_id = p_group_id) then
    delete from public.unified_messages where conversation = v_key;
    delete from public.conversation_nicknames where conversation = v_key;
    delete from public.chat_groups where id = p_group_id;
  end if;
end;
$$;

revoke all on function public.leave_group(uuid) from public, anon;
grant execute on function public.leave_group(uuid) to authenticated;

-- ─── Commitments from a message ──────────────────────────────────────────────

-- As in 20261116_commitments.sql, the message read from its conversation: p_source_message_id must be a
-- message of the caller's direct conversation with p_partner_id.
create or replace function public.create_commitment(
  p_partner_id uuid,
  p_title text,
  p_owner_id uuid,
  p_due timestamptz,
  p_has_time boolean,
  p_source_message_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_text text;
  v_author uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;
  -- Only with someone the caller has a conversation with
  if p_partner_id is null or p_partner_id = v_me
    or not exists (select 1 from public.profiles where id = p_partner_id)
    or not exists (
      select 1 from public.unified_threads
      where owner_user_id = v_me and external_thread_id = 'user:' || p_partner_id
    ) then
    raise exception 'Unknown conversation partner.';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'A commitment needs a title.';
  end if;
  if p_owner_id is not null and p_owner_id not in (v_me, p_partner_id) then
    raise exception 'The owner has to be in the conversation.';
  end if;

  if p_source_message_id is not null then
    select m.content, m.sender_user_id into v_text, v_author
    from public.unified_messages m
    where m.id = p_source_message_id and m.conversation = public.dm_key(v_me, p_partner_id);
    if not found then
      raise exception 'The message is not in this conversation.';
    end if;
  end if;

  insert into public.commitments (
    participant_ids, title, owner_id, due, has_time, status, origin,
    source_message_id, source_text, source_author_id, created_by, requested_by
  )
  values (
    array[v_me, p_partner_id], trim(p_title), p_owner_id, p_due, coalesce(p_has_time, false), 'proposed', 'manual',
    p_source_message_id, v_text, v_author, v_me,
    -- Asked for by whoever wrote the message, unless the owner wrote it themselves
    case when v_author is not null and v_author is distinct from p_owner_id then v_author end
  )
  returning id into v_id;

  insert into public.commitment_events (commitment_id, actor_id, action, from_status, to_status)
  values (v_id, v_me, 'create', 'proposed', 'proposed');

  return v_id;
end;
$$;

-- ─── The recognizer's suggestions ────────────────────────────────────────────

-- As in 20261125_suggestion_dates.sql, the message read from its conversation: p_source_message_id is a
-- message of a direct conversation p_actor_id is in. Only the server may call it.
create or replace function public.record_detected_commitment(
  p_actor_id uuid,
  p_source_message_id uuid,
  p_item_key text,
  p_title text,
  p_owner_id uuid,
  p_requested_by uuid,
  p_card_text text,
  p_due timestamptz default null,
  p_has_time boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message record;
  v_partner uuid;
  v_key text;
  v_id uuid;
begin
  select m.id, m.content, m.sender_user_id, m.created_at, m.conversation
  into v_message
  from public.unified_messages m
  where m.id = p_source_message_id;
  if not found or v_message.conversation not like 'dm:%'
    or not public.in_conversation(p_actor_id, v_message.conversation) then
    raise exception 'The message is not in a direct conversation of this user.';
  end if;
  v_partner := case
    when split_part(v_message.conversation, ':', 2)::uuid = p_actor_id then split_part(v_message.conversation, ':', 3)
    else split_part(v_message.conversation, ':', 2)
  end::uuid;
  if nullif(trim(p_title), '') is null then
    raise exception 'A commitment needs a title.';
  end if;
  if p_owner_id is not null and p_owner_id not in (p_actor_id, v_partner) then
    raise exception 'The owner has to be in the conversation.';
  end if;
  if p_requested_by is not null and p_requested_by not in (p_actor_id, v_partner) then
    raise exception 'The one asking has to be in the conversation.';
  end if;

  v_key := v_message.conversation
    || '|' || coalesce(v_message.sender_user_id::text, '')
    || '|' || to_char(v_message.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
    || '|' || coalesce(p_item_key, '');

  insert into public.commitments (
    participant_ids, title, owner_id, due, has_time, status, origin,
    source_message_id, source_text, source_author_id, created_by, requested_by, source_key
  )
  values (
    array[p_actor_id, v_partner], trim(p_title), p_owner_id, p_due, p_due is not null and coalesce(p_has_time, false),
    'proposed', 'detected', v_message.id, v_message.content, v_message.sender_user_id, null, p_requested_by, v_key
  )
  on conflict (source_key) where source_key is not null do nothing
  returning id into v_id;

  if v_id is null then
    return null;
  end if;

  insert into public.commitment_events (commitment_id, actor_id, action, from_status, to_status)
  values (v_id, null, 'create', 'proposed', 'proposed');

  perform public.deliver_system_card(
    p_actor_id, v_partner, coalesce(nullif(trim(p_card_text), ''), 'Suggested commitment: ' || trim(p_title)), v_id
  );
  return v_id;
end;
$$;

revoke all on function public.record_detected_commitment(uuid, uuid, text, text, uuid, uuid, text, timestamptz, boolean)
  from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.record_detected_commitment(uuid, uuid, text, text, uuid, uuid, text, timestamptz, boolean)
      to service_role;
  end if;
end;
$$;

-- As in 20261130_group_commitments.sql, the message read from its conversation: p_source_message_id is a
-- message of a group p_actor_id is in. Only the server may call it.
create or replace function public.record_detected_group_commitment(
  p_actor_id uuid,
  p_source_message_id uuid,
  p_title text,
  p_owner_ids uuid[],
  p_requested_by uuid,
  p_card_text text,
  p_due timestamptz default null,
  p_has_time boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message record;
  v_group uuid;
  v_bundle uuid := gen_random_uuid();
  v_prefix text;
  v_owner uuid;
  v_id uuid;
  v_first uuid;
begin
  select m.id, m.content, m.sender_user_id, m.created_at, m.conversation
  into v_message
  from public.unified_messages m
  where m.id = p_source_message_id;
  if not found or v_message.conversation not like 'group:%' then
    raise exception 'The message is not in a group of this user.';
  end if;
  v_group := substr(v_message.conversation, 7)::uuid;
  if not public.is_group_member(v_group, p_actor_id) then
    raise exception 'The message is not in a group of this user.';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'A commitment needs a title.';
  end if;
  if coalesce(cardinality(p_owner_ids), 0) = 0
    or exists (select 1 from unnest(p_owner_ids) o where o is null or not public.is_group_member(v_group, o)) then
    raise exception 'The owners have to be in the group.';
  end if;
  if p_requested_by is not null and not public.is_group_member(v_group, p_requested_by) then
    raise exception 'The one asking has to be in the group.';
  end if;

  v_prefix := v_message.conversation
    || '|' || coalesce(v_message.sender_user_id::text, '')
    || '|' || to_char(v_message.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
    || '|';

  for v_owner in select distinct o from unnest(p_owner_ids) o order by o loop
    v_id := null;
    insert into public.commitments (
      participant_ids, title, owner_id, due, has_time, status, origin,
      source_message_id, source_text, source_author_id, created_by, requested_by, source_key, group_id, bundle_id
    )
    values (
      array[coalesce(p_requested_by, v_owner), v_owner], trim(p_title), v_owner, p_due,
      p_due is not null and coalesce(p_has_time, false), 'proposed', 'detected',
      v_message.id, v_message.content, v_message.sender_user_id, null,
      case when p_requested_by = v_owner then null else p_requested_by end, v_prefix || v_owner, v_group, v_bundle
    )
    on conflict (source_key) where source_key is not null do nothing
    returning id into v_id;
    if v_id is not null then
      insert into public.commitment_events (commitment_id, actor_id, action, from_status, to_status)
      values (v_id, null, 'create', 'proposed', 'proposed');
      v_first := coalesce(v_first, v_id);
    end if;
  end loop;

  if v_first is null then
    return null;
  end if;
  perform public.deliver_group_system_card(
    v_group, coalesce(nullif(trim(p_card_text), ''), 'Suggested commitment: ' || trim(p_title)), v_first
  );
  return v_bundle;
end;
$$;

revoke all on function public.record_detected_group_commitment(uuid, uuid, text, uuid[], uuid, text, timestamptz, boolean)
  from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.record_detected_group_commitment(uuid, uuid, text, uuid[], uuid, text, timestamptz, boolean)
      to service_role;
  end if;
end;
$$;
