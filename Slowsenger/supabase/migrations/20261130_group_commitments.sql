-- ═══ Group commitments ═══════════════════════════════════════════════════════
-- A commitment in a group can have several owners ("Anna és Péter megcsinálja", "Mindenki küldje el
-- péntekig"): one task and one card in the group, but every owner has their own part, which they accept,
-- reject, complete or withdraw themselves, with the state machine of 20261116_commitments.sql unchanged.
-- The parts share bundle_id. Every member of the group can read them (the card shows who is where); the
-- app's calendar shows a part only to its owner and to whoever asked for it. The recognizer suggests in
-- groups too (record_detected_group_commitment), where every member has turned on AI suggestions.
-- Run it once after 20261125_suggestion_dates.sql, in the Supabase SQL editor; running it again changes
-- nothing. It is also at the end of schema.sql, so the two must be kept the same.

-- ─── Columns ─────────────────────────────────────────────────────────────────

-- The group it was made in (null: a direct conversation). Its members can read it. If the group goes
-- (its last member left), the part stays with its owner and the one who asked.
alter table public.commitments add column if not exists group_id uuid references public.chat_groups(id) on delete set null;
-- Shared by the parts of one group commitment, one part per owner (null: a commitment on its own).
-- participant_ids of a part: whoever asked for it and its owner (the owner twice if they took it on unasked).
alter table public.commitments add column if not exists bundle_id uuid;

create index if not exists idx_commitments_group on public.commitments (group_id) where group_id is not null;
create index if not exists idx_commitments_bundle on public.commitments (bundle_id) where bundle_id is not null;

-- ─── Who can read them ───────────────────────────────────────────────────────

-- The people of the commitment, and for a group commitment every member of the group. Changes still go
-- only through the functions, and only the people of the commitment can make them.
drop policy if exists "commitments_select_participants" on public.commitments;
create policy "commitments_select_participants"
on public.commitments for select
using (
  auth.uid() = any(participant_ids)
  or (group_id is not null and public.is_group_member(group_id, auth.uid()))
);

drop policy if exists "commitment_events_select_participants" on public.commitment_events;
create policy "commitment_events_select_participants"
on public.commitment_events for select
using (
  exists (
    select 1 from public.commitments c
    where c.id = commitment_events.commitment_id
      and (auth.uid() = any(c.participant_ids)
        or (c.group_id is not null and public.is_group_member(c.group_id, auth.uid())))
  )
);

-- ─── An invite into a group ──────────────────────────────────────────────────

-- Sends an invite into a group the caller is in: a proposal for each person named (one part each, with a
-- common bundle_id), asked for by the caller, and one card for them all in the group. Owners must be
-- members; the caller may name themselves too (that part is taken on unasked). Returns the bundle id.
create or replace function public.send_group_commitment_invite(
  p_group_id uuid,
  p_title text,
  p_owner_ids uuid[],
  p_due timestamptz,
  p_has_time boolean,
  p_content text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_bundle uuid := gen_random_uuid();
  v_owner uuid;
  v_id uuid;
  v_first uuid;
  v_text text;
  v_card uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;
  if p_group_id is null or not public.is_group_member(p_group_id, v_me) then
    raise exception 'Unknown group.';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'A commitment needs a title.';
  end if;
  if coalesce(cardinality(p_owner_ids), 0) = 0 then
    raise exception 'Name at least one person to do it.';
  end if;
  if exists (select 1 from unnest(p_owner_ids) o where o is null or not public.is_group_member(p_group_id, o)) then
    raise exception 'Everyone named has to be in the group.';
  end if;

  -- In a fixed order, so the card always points at the same part
  for v_owner in select distinct o from unnest(p_owner_ids) o order by o loop
    insert into public.commitments (
      participant_ids, title, owner_id, due, has_time, status, origin, created_by, requested_by, group_id, bundle_id
    )
    values (
      array[v_me, v_owner], trim(p_title), v_owner, p_due, p_due is not null and coalesce(p_has_time, false),
      'proposed', 'manual', v_me, case when v_owner = v_me then null else v_me end, p_group_id, v_bundle
    )
    returning id into v_id;
    insert into public.commitment_events (commitment_id, actor_id, action, from_status, to_status)
    values (v_id, v_me, 'create', 'proposed', 'proposed');
    v_first := coalesce(v_first, v_id);
  end loop;

  v_text := coalesce(nullif(trim(p_content), ''), 'Commitment invite: ' || trim(p_title));
  v_card := public.deliver_message(v_me, p_group_id, v_text, v_first);
  update public.commitments
  set source_message_id = v_card, source_text = v_text, source_author_id = v_me
  where bundle_id = v_bundle;

  return v_bundle;
end;
$$;

revoke all on function public.send_group_commitment_invite(uuid, text, uuid[], timestamptz, boolean, text) from public, anon;
grant execute on function public.send_group_commitment_invite(uuid, text, uuid[], timestamptz, boolean, text) to authenticated;

-- ─── The recognizer in groups ────────────────────────────────────────────────

-- A card from the app itself (no sender) into every member's copy of the group, at the same moment.
-- Internal: record_detected_group_commitment uses it.
create or replace function public.deliver_group_system_card(p_group_id uuid, p_content text, p_commitment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_name text := (select name from public.chat_groups where id = p_group_id);
  v_member uuid;
  v_thread uuid;
begin
  for v_member in
    select user_id from public.chat_group_members where group_id = p_group_id order by user_id
  loop
    insert into public.unified_threads (owner_user_id, external_thread_id, title, last_message_at)
    values (v_member, 'group:' || p_group_id, v_name, v_now)
    on conflict (owner_user_id, external_thread_id) do update set last_message_at = v_now
    returning id into v_thread;
    insert into public.unified_messages (thread_id, sender_user_id, content, direction, created_at, commitment_id)
    values (v_thread, null, p_content, 'inbound', v_now, p_commitment_id);
  end loop;
end;
$$;

revoke all on function public.deliver_group_system_card(uuid, text, uuid) from public, anon, authenticated;

-- A commitment the recognizer suggests from a message of a group of p_actor_id (whose new message started
-- the recognizer; the Edge Function has checked who they are): a proposal for each owner, one part each
-- with a common bundle_id, origin 'detected', created by nobody, and one card for it in the group.
-- p_source_message_id is p_actor_id's copy of the message it is based on. Each part's source_key is
-- '<group:id>|<author>|<the message's time>|<owner>', so a part already suggested is not made again.
-- Returns the bundle id, or null if every part had been suggested before. Only the server may call it.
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
  select m.id, m.content, m.sender_user_id, m.created_at, t.external_thread_id
  into v_message
  from public.unified_messages m
  join public.unified_threads t on t.id = m.thread_id
  where m.id = p_source_message_id and t.owner_user_id = p_actor_id;
  if not found or v_message.external_thread_id not like 'group:%' then
    raise exception 'The message is not in a group of this user.';
  end if;
  v_group := substr(v_message.external_thread_id, 7)::uuid;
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

  v_prefix := 'group:' || v_group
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
