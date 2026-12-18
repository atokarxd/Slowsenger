# Slowsenger – Data model

The application uses a Supabase (PostgreSQL) database. Every table is protected by Row Level Security (RLS).

The full schema: `supabase/schema.sql` (for a new database). An existing database is brought up to date by the files in `supabase/migrations`.

---

## Entities

### 1. `auth.users` (Supabase built-in)

The table managed by Supabase Authentication.

| Column | Type | Description |
|--------|-------|--------|
| `id` | `uuid` PK | Unique user identifier |
| `email` | `text` | Login e-mail address (stored only here) |
| `created_at` | `timestamptz` | Date of registration |

---

### 2. `profiles`

The users' personal data. One-to-one with the `auth.users` table; the `handle_new_user` trigger creates it at registration.

| Column | Type | Readable by other users? | Description |
|--------|-------|:---:|--------|
| `id` | `uuid` PK, FK → `auth.users.id` | yes | Supabase auth UID |
| `display_name` | `text` | yes | Full display name |
| `username` | `text` UNIQUE | yes | Unique username (lowercase, normalized) |
| `avatar_url` | `text` | yes | Profile picture URL (Supabase Storage) |
| `created_at` | `timestamptz` | yes | Date of creation |
| `phone` | `text` | no | Phone number |
| `first_name` | `text` | no | First name |
| `last_name` | `text` | no | Last name |
| `birthday` | `date` | no | Date of birth |
| `ai_consent` | `boolean` (default `false`) | no | AI suggestions turned on in the profile: the AI may read the user's conversations (see `conversation_ai_allowed`) |

**Access**: logged-in users can read only the public columns (column-level `grant select`); the `get_my_profile()` function returns the caller's own full row. Users can write only their own row.

---

### 3. `unified_threads`

The conversation list. Everyone in a conversation (a group's too) has their own thread of it, with its title, label, read mark and when it was last written in; the messages themselves are stored once, in the conversation (`unified_messages`, `20261201_shared_messages.sql`).

| Column | Type | Description |
|--------|-------|--------|
| `id` | `uuid` PK | Unique thread identifier |
| `owner_user_id` | `uuid` FK → `auth.users.id` | The owner of the thread |
| `external_thread_id` | `text` | `user:{the other person's uuid}`, or `group:{the group's uuid}` |
| `title` | `text` | The other person's name, or the group's |
| `last_message_at` | `timestamptz` | Timestamp of the last message |
| `created_at` | `timestamptz` | Thread creation |
| `cleared_at` | `timestamptz` nullable | The owner deleted the conversation from their list at this moment (`clear_conversation`): the messages up to it are no longer shown to them, the others keep them. The thread stays out of the list until a later message |

**Unique index**: `(owner_user_id, external_thread_id)`

---

### 4. `unified_messages`

The messages, stored once in their conversation, with one id that is the same for everyone in it. The people of the conversation can read them (the two of a direct one, the members of a group); nobody writes them directly, only the database functions (`send_direct_message` and the others below). Whether a message is one's own follows from `sender_user_id`. Until `20261201_shared_messages.sql` every person had their own copy (`thread_id`, `direction`); the migration made one message of the copies and kept the old table as `unified_messages_before_20261201`, which the API cannot read.

| Column | Type | Description |
|--------|-------|--------|
| `id` | `uuid` PK | Unique message identifier |
| `conversation` | `text` | `dm:{uuid}:{uuid}` (the two people, sorted) or `group:{the group's uuid}` |
| `sender_user_id` | `uuid` nullable | The sender's UID; null: a card from the app itself (a suggestion of the recognizer) |
| `content` | `text` | Message text (for a card or an attachment: its plain-text summary, for previews) |
| `created_at` | `timestamptz` | Time sent |
| `commitment_id` | `uuid` nullable, FK → `commitments.id` | Set: the message is a commitment card showing that commitment |
| `attachment` | `jsonb` nullable | A GIF `{kind: 'gif', giphyId, title, url, width, height}` or a file `{kind: 'file', fileId, name, size, type}` (`fileId`: its path in the `chat-files` bucket) |
| `reply_to` | `jsonb` nullable | The message it answers: `{id, sender_user_id, created_at, preview}`; it must be in the same conversation (replies made before the migration may have no `id`) |

**Index**: `(conversation, created_at)`

---

### 5. `user_labels`

The user's own labels (e.g. "colleague"), for grouping and filtering their conversations.

| Column | Type | Description |
|--------|-------|--------|
| `id` | `uuid` PK | Label identifier |
| `user_id` | `uuid` FK → `auth.users.id` | The owner of the label |
| `name` | `text` | Label name |
| `created_at` | `timestamptz` | Date of creation |

---

### 6. `thread_labels`

Which label belongs to which conversation. **A conversation can have at most one label at a time.**

| Column | Type | Description |
|--------|-------|--------|
| `user_id` | `uuid` FK → `auth.users.id` | Owner |
| `thread_id` | `uuid` FK → `unified_threads.id` | Conversation |
| `label_id` | `uuid` FK → `user_labels.id` | Label |
| `created_at` | `timestamptz` | Date assigned |

**Primary key**: `(user_id, thread_id)`. Deleting the label or the conversation also deletes the assignment. RLS: both the conversation and the label must belong to the caller.

---

### 7. `thread_read_at`

When the user last opened the conversation (unread marker).

| Column | Type | Description |
|--------|-------|--------|
| `user_id` | `uuid` FK → `auth.users.id` | Owner |
| `thread_id` | `uuid` FK → `unified_threads.id` | Conversation |
| `read_at` | `timestamptz` | Last opened |

**Primary key**: `(user_id, thread_id)`

---

### 8. `commitments`

Commitments made in a direct conversation, readable only by its two people, or in a group, readable by its members too (RLS). In a group a commitment can have several owners: one row (part) per owner, sharing `bundle_id` (`20261130_group_commitments.sql`, `docs/BUSINESS_RULES.md` section 6). They change only through `create_commitment`, `send_commitment_invite`, `send_group_commitment_invite` and `apply_commitment_action`, which enforce the state machine of `docs/BUSINESS_RULES.md`; only the people of a row can change it.

| Column | Type | Description |
|--------|-------|--------|
| `id` | `uuid` PK | Commitment identifier |
| `participant_ids` | `uuid[]` (2) | The two people of the conversation; of a group part, whoever asked and its owner (the owner twice if they took it on unasked) |
| `title` | `text` | What is to be done |
| `owner_id` | `uuid` nullable | Who does it (null: not said yet) |
| `due`, `has_time` | `timestamptz`, `boolean` | The deadline; without a time, the end of that day |
| `status` | `text` | `proposed`, `accepted`, `completed`, `rejected`, `withdrawn` (`overdue` is derived) |
| `origin` | `text` | `manual` or `detected` (by the recognizer) |
| `source_message_id`, `source_text`, `source_author_id` | | The message it comes from (for an invite: its card) |
| `created_by`, `requested_by` | `uuid` | Who added it, who asked for it (null: taken on unasked) |
| `pending_change` | `jsonb` nullable | A change waiting for acceptance |
| `source_key` | `text` nullable, UNIQUE | A recognizer's suggestion: `<conversation>\|<author>\|<the message's time>\|<item>`, so the same thing is not suggested twice (in a group the item is the part's owner) |
| `group_id` | `uuid` nullable, FK → `chat_groups.id` | Made in this group: its members read it too (null: a direct conversation; set null if the group goes) |
| `bundle_id` | `uuid` nullable | Shared by the parts of a commitment with several owners, one part each |

### 9. `commitment_events`

The history of every commitment (`commitment_id`, `at`, `actor_id`, `action`, `from_status`, `to_status`, `reason`, `before`, `after`); only ever appended to.

---

### 10. `chat_groups` and `chat_group_members`

Group conversations: the group (`id`, `name`: the members' first names, `created_by`, `created_at`) and who is in it (`group_id`, `user_id`, `joined_at`; primary key `(group_id, user_id)`). Members can read them; they change only through `create_group_with_message` and `leave_group`.

### 11. `conversation_nicknames`

A nickname someone has in a conversation, seen by everyone in it.

| Column | Type | Description |
|--------|-------|--------|
| `conversation` | `text` | `dm:{smaller uuid}:{larger uuid}` or `group:{group uuid}` |
| `user_id` | `uuid` | Who has the nickname |
| `nickname` | `text` (1–40) | The nickname |
| `set_by`, `updated_at` | | Who gave it, when |

**Primary key**: `(conversation, user_id)`. Readable by the people of the conversation; set only through `set_nickname`.

### 12. `scheduled_messages`

Messages waiting to be sent later (`id`, `sender_user_id`, `recipient_user_id`: a person or a group, `content`, `send_at`, `created_at`). Only their sender sees, adds (with `send_at` in the future) and cancels them; `deliver_due_messages` sends them every minute (pg_cron).

### 13. Administration (`supabase/migrations/20261218_administration.sql`, `docs/ADMINISTRATION.md`)

Nobody reads or writes these tables through the API (row level security on, every privilege revoked): only the database functions below, which check who may take each step and that a reason is given.

| Table | What it holds |
|--------|--------|
| `admins` | Who is an administrator (`user_id`). Made only in the SQL editor |
| `admin_reports` | A report: `reporter_id`, `reported_user_id`, `conversation`, the last 10 messages of the conversation before it (`message_ids`), `reason` (10–300 characters) |
| `admin_alerts` | What the administrators are told about a person: `status` (new, opened, dismissed, actioned), `category`, `severity`, the AI's `summary` (no names, no quotes), `report_ids`, `signals`, `message_ids`; `news_at` (something new came in) and `summarized_at` (what the summary covers). One open alert per person (a partial unique index) |
| `admin_log` | Every administrative step: `admin_id`, `action`, `target_user_id`, `alert_id`, `reason`, a ban's `until`, `at`. No foreign keys, and a trigger refuses every change and deletion |
| `admin_bans` | A ban: `user_id`, `until` (null: for good), `reason`, `banned_by` |
| `admin_notices` | A warning, shown once to the person on their next page (`seen`) |
| `daily_activity` | Who was active on a day (Hungarian time): only to count them; kept for 30 days |
| `page_visits` | Visits by day and page, without the person |
| `ban_notice_tries` | The sign-in page's questions about a ban, by e-mail: 5 in 15 minutes per account |
| `admin_settings` | One row: when the AI key expires (`ai_key_expires`), as an administrator entered it |

### Storage buckets

- `avatars` (public): profile pictures, `{user uuid}/avatar.{ext}`.
- `chat-files` (private, 10 MB a file): attached files, `{conversation folder}/{uuid}-{name}`, where the folder is the conversation key with `_` for `:`. Only the people of the conversation can read or add files.

---

## Relationships

```
auth.users (1) ──── (1) profiles
auth.users (1) ──── (N) unified_threads
auth.users (1) ──── (N) user_labels
unified_threads (N) ──── (N) unified_messages (by the conversation key, not a foreign key)
unified_threads (1) ──── (0..1) thread_labels (N) ──── (1) user_labels
unified_threads (1) ──── (0..1) thread_read_at
commitments (1) ──── (N) commitment_events
commitments (1) ──── (N) unified_messages (cards, commitment_id)
chat_groups (1) ──── (N) chat_group_members (N) ──── (1) auth.users
auth.users (1) ──── (N) scheduled_messages
```

---

## SECURITY DEFINER functions

### `send_direct_message(p_recipient_id uuid, p_content text, p_reply_to jsonb, p_attachment jsonb)`

Sends a message to a person or into a group the caller is in: atomically creates the threads that are missing, moves the conversation up in everyone's list and writes the message once (through the internal `deliver_message`, which returns its id). A reply's message must be in the same conversation. The reply reference and the attachment are cleaned to their allowed fields; a GIF must come from GIPHY, a file from the conversation's own folder.

### Commitments

`create_commitment` (from a message), `send_commitment_invite` (the proposal and its two cards together), `apply_commitment_action` (one step of the state machine).

### Groups and nicknames

`create_group_with_message` (a group of at least three, made with its first message; the same people reuse their group), `my_groups`, `leave_group` (the caller's thread goes and they can no longer read the group; the last one out deletes the group with its messages), `clear_conversation(p_thread_id)` ("delete" in the caller's list: sets `cleared_at`, drops the thread's label and read mark; the others keep everything), `set_nickname`. Helpers: `is_group_member`, `dm_key`, `in_conversation`.

### Send later

`deliver_due_messages` (everyone's, for pg_cron), `deliver_my_due_messages` (the caller's, asked for by an open app).

### AI (`supabase/migrations/20261125_ai_features.sql`)

`conversation_ai_allowed(p_key)`: whether everyone in a conversation of the caller (`dm:<id>:<id>` or `group:<id>`) has turned on AI suggestions; false for a conversation they are not in. `record_detected_commitment(...)`: a suggestion of the recognizer, as a proposal created by nobody (`origin = 'detected'`, `created_by` null), with the day and time said (`p_due`, `p_has_time`; `20261125_suggestion_dates.sql`), and a card from the app (`deliver_system_card`) in the conversation; the message must be in a direct conversation of the caller; returns null if it was suggested before (`source_key`). Only the server may call these two writers (`service_role`): a client cannot pass anything off as the recognizer's.

### Group commitments (`supabase/migrations/20261130_group_commitments.sql`)

`send_group_commitment_invite(p_group_id, p_title, p_owner_ids, p_due, p_has_time, p_content)`: an invite into a group the caller is in, a part for each member named (the caller may name themselves), one card for all in the group; returns the `bundle_id`. `record_detected_group_commitment(...)`: the recognizer's suggestion in a group, a part per owner, one card from the app in the group (`deliver_group_system_card`); returns null if every part had been suggested before; `service_role` only.

### Administration (`supabase/migrations/20261218_administration.sql`)

For everyone: `i_am_admin()`; `report_person(p_reported_user_id, p_conversation, p_reason)` (someone of a conversation the caller is in too, with the last 10 messages; returns the alert it went into); `take_my_notices()`; `record_visit(p_page)` (signed out too); `ban_notice(p_email, p_password)` (until when and why, only with the account's own password, checked with pgcrypto's `crypt`).

For administrators (each checks it, through `admin_require`): `admin_alert_list()` (files the signals of the last 30 days first: 5 or more people written to first within 60 minutes, the same text of 20 characters or more into 5 or more conversations within 24 hours), `admin_open_details(p_alert_id, p_reason)`, `admin_act(p_alert_id, p_action, p_reason, p_ban_days)` (dismiss, warn, sign-out-everywhere, ban; all but dismissing only after the details were opened, and never on oneself), `admin_lift_ban`, `admin_log_entries`, `admin_stats`, `admin_system`, `admin_set_ai_key_expiry`. Signing out everywhere and banning delete the person's rows of `auth.sessions` and `auth.refresh_tokens`; a ban also sets `auth.users.banned_until`, which Supabase Auth checks at every sign-in and token refresh.

For the AI summary: `may_summarize_alert(p_alert_id)` (an administrator, or someone who reported in the alert); `admin_alert_material` and `admin_write_summary` (`service_role` only).

## Edge Functions (`supabase/functions`)

| Function | Called by | What it does |
|--------|-------|--------|
| `giphy-search` | the GIF picker | Searches GIPHY with the server's key (secret `GIPHY_API_KEY`) |
| `recognize-commitments` | the sender's app, after each sent message, direct or in a group (with the user's time zone) | If everyone has turned on AI suggestions: the research prefilter, then Claude Haiku 5.5 with the research prompt over the last 12 messages; each commitment, request or meeting with a day or time in the new message becomes a suggestion (`record_detected_commitment`; in a group one with a part per owner, `record_detected_group_commitment`), dated by what was said (spoken-date). Secret `ANTHROPIC_API_KEY` |
| `summarize-chat` | the chat's summary panel | If everyone has turned on AI suggestions: Claude Haiku 5.5 sums up the messages since the chat was last read (3–6 points, commitments, decisions). Secret `ANTHROPIC_API_KEY` |
| `moderate-alert` | the reporter's app after a report, and the alerts page for alerts with news | Claude Haiku 5.5 gives an alert's category, severity and a neutral summary without names or quotes, from the reasons of the reports, the signals and the person's own messages in it (`admin_alert_material`, `admin_write_summary`). Without the key, or when the AI gives no summary, the offline app's rules (`moderate()`, copied verbatim). Secret `ANTHROPIC_API_KEY` |

### `get_my_profile()`

Returns the caller's own full profile row (with the private columns).

### `is_username_available(p_username text)`

Checks at registration whether the username is free. Returns only `true`/`false`.

### `handle_new_user()` (trigger)

On an insert into the `auth.users` table, creates the `profiles` row from the registration metadata.
