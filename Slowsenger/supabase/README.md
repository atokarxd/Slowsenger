# Supabase setup for Slowsenger

## 1. Add environment keys
Update `src/environments/environment.ts` with your values:
- `supabaseUrl`
- `supabaseAnonKey`
- `giphyFunction`: the Edge Function the GIF picker searches through (`giphy-search`, see step 7). No GIPHY
  key goes into this file: it is in the public repository.

## 2. Create database schema
- **New database:** run the SQL from `supabase/schema.sql` in the Supabase SQL editor.
- **Existing database:** run the files in `supabase/migrations` that have not been applied yet, in filename order, each one as a whole.

## 3. Configure Auth
Enable email/password sign-in in Supabase Auth settings.

## 4. Storage
Create a public `avatars` bucket for profile pictures. Each user uploads to `<user id>/avatar.<ext>`.

The private `chat-files` bucket of attached files (10 MB a file, one folder per conversation, readable
only by its people) is made by `migrations/20261124_chat_features.sql`.

## 5. Send later (pg_cron)
`migrations/20261124_chat_features.sql` schedules `deliver_due_messages()` every minute with pg_cron, if
the extension can be switched on. Otherwise it prints a notice: switch on **pg_cron** (Database →
Extensions) and run

```sql
select cron.schedule('slowsenger-send-later', '* * * * *', 'select public.deliver_due_messages()');
```

Until then, scheduled messages go out while their sender has the app open.

## 6. Realtime
The same migration adds `unified_messages` and `commitments` to the `supabase_realtime` publication, so
new messages and changed commitment cards show at once.

## 7. GIF search (Edge Function)
`functions/giphy-search/index.ts` keeps the GIPHY key on the server and searches for signed-in users only.
1. Dashboard → Edge Functions → Deploy a new function → name it `giphy-search`, paste the file, deploy
   (leave "Verify JWT" on). With the CLI: `supabase functions deploy giphy-search`.
2. Edge Functions → Secrets → add `GIPHY_API_KEY` with the key (developers.giphy.com → Dashboard →
   Create an API Key → API, Web). With the CLI: `supabase secrets set GIPHY_API_KEY=...`.

Until then the picker says GIF search is not set up on the server yet.

## 8. AI suggestions and the chat summary (Edge Functions)
`migrations/20261125_ai_features.sql` adds the consent (`profiles.ai_consent`, off by default) and the
recognizer's suggestions. Then two functions, both with Claude Haiku 5.5 and the same key:

- `functions/recognize-commitments/index.ts`: after each direct message sent, suggests the commitments in it
  (the research prompt and prefilter), as cards in the chat;
- `functions/summarize-chat/index.ts`: the summary panel's points, commitments and decisions.

1. Run the migration in the SQL editor.
2. Dashboard → Edge Functions → Deploy a new function, once for each: name it `recognize-commitments` (then
   `summarize-chat`), paste the file, deploy (leave "Verify JWT" on). With the CLI:
   `supabase functions deploy recognize-commitments` and `supabase functions deploy summarize-chat`.
3. Edge Functions → Secrets → add `ANTHROPIC_API_KEY`. Make a new key for the app in the Claude Console
   (not the research one) and give it a monthly spending limit. With the CLI:
   `supabase secrets set ANTHROPIC_API_KEY=...`.

Both run only where everyone in the conversation has turned on **AI suggestions** in their profile. Until
the functions are deployed, the summary panel says the feature is not set up on the server yet, and no
suggestions come.

### Suggestion dates (2026-11-25)
`migrations/20261125_suggestion_dates.sql` lets a suggestion carry the day and time said ("holnap 11-kor"),
and meetings proposed in a direct conversation become suggestions too.
1. Run the migration in the SQL editor (after `20261125_ai_features.sql`).
2. Edge Functions → `recognize-commitments` → Code → replace `index.ts` with
   `functions/recognize-commitments/index.ts` → Deploy. With the CLI: `supabase functions deploy recognize-commitments`.

Run the migration first: the function as it was works with the new database (without dates), but the new
function needs the new database.

### Group commitments (2026-11-30)
`migrations/20261130_group_commitments.sql` lets a commitment in a group have several owners (one part
each, every member reads them), adds the invite into a group, and lets the recognizer suggest in groups.
1. Run the migration in the SQL editor (after `20261125_suggestion_dates.sql`).
2. Edge Functions → `recognize-commitments` → Code → replace `index.ts` with
   `functions/recognize-commitments/index.ts` → Deploy. With the CLI: `supabase functions deploy recognize-commitments`.

Again the migration first: the new function calls `record_detected_group_commitment`, which only the new
database has. Direct conversations work the same with either order.

### One message stream per conversation (2026-12-01)
`migrations/20261201_shared_messages.sql` stores each message once, in its conversation, with one id for
everyone in it (until now every person had their own copy). The copies already there become one message
each; the old table is kept as `unified_messages_before_20261201` (the API cannot read it). "Delete" in the
list now only clears the conversation for whoever deletes it (`clear_conversation`).

This one changes what the app and the functions read, so the old app and the new database do not work
together (nor the other way round). Do the three steps right after one another; in between, chats may not
load for a minute:
1. Run the migration in the SQL editor (after `20261130_group_commitments.sql`).
2. Deploy both `recognize-commitments` and `summarize-chat` again (Code → replace `index.ts` → Deploy).
   With the CLI: `supabase functions deploy recognize-commitments` and `supabase functions deploy summarize-chat`.
3. Push the app that reads the new model.

Once everything works, the old table can go: `drop table public.unified_messages_before_20261201;`.

### Administration (2026-12-18)
`migrations/20261218_administration.sql` adds the administration of `docs/ADMINISTRATION.md`: reports,
alerts, the log, bans, warnings and the statistics, all through database functions. The Edge Function
`functions/moderate-alert/index.ts` writes the alerts' AI summary (Claude Haiku 5.5, the same
`ANTHROPIC_API_KEY`).
1. Run the migration in the SQL editor (after `20261201_shared_messages.sql`).
2. Deploy `moderate-alert` like the others (Deploy a new function → `moderate-alert` → paste → deploy, "Verify
   JWT" on). With the CLI: `supabase functions deploy moderate-alert`.
3. Make yourself an administrator, in the SQL editor (nobody can from the app):
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
   ```
4. Push the app.

The app works with the database before or after the migration: until it runs, nobody is an administrator,
visits are not counted, and reporting says the administration is not set up on the server yet. Without `moderate-alert` the alerts keep
the summary "being written".

Signing out everywhere and banning end the person's sessions in Supabase Auth, and a ban stops the sign-in
(`auth.users.banned_until`). An access token the person already has stays valid until it expires (at most
an hour, Auth's JWT expiry); then they are out.

## Tests (no Docker, no Supabase project)
`tests/` checks the database functions of the group commitments, of the shared message stream and of the
administration on an embedded Postgres (PGlite, with a Supabase-like auth stub; as an upgrade of the older
schema, with messages written the old way, and as a fresh `schema.sql`), and runs the Edge Functions
`recognize-commitments`, `summarize-chat` and `moderate-alert` in Node with stand-ins for Deno, Anthropic and
Supabase:

```bash
cd supabase/tests
npm install
npm test
```
