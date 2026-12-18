# Business rules: administration

> Status: **first version**, agreed on 2026-12-16. Built in the offline app (SlowsengerOffline) first; the online app does not have it yet (section 10). The commitments have their own rules in `BUSINESS_RULES.md`.

The specification (`SPECIFICATION.md`, User Roles) promises an administration interface for keeping the service safe. These rules say what an administrator may see and do. The guiding principle is the app's own promise: **by default the administrator sees nothing personal.** Every step towards a person's data needs a reason, and leaves a trace.

## 1. The administrator role

- An administrator is a user marked as one in the database. Nobody can make themselves an administrator from the app.
- The administrator's tab in the taskbar and the administration page appear only for administrators. Every administrative action is checked again where it runs, not only hidden in the interface.
- An administrator is also an ordinary user: they chat and use the calendar like anyone else.

## 2. What the administrator sees

| What | By default | After "Open details" (with a reason) |
|---|---|---|
| Statistics | Counts only, no person | — |
| An alert | Category, severity, source, time, and a neutral summary **without names or quotes** | Who it is about, the people in the conversation, the reported messages and their context (section 3), the reasons of the reports |
| Conversations, profiles, commitments | Nothing | Only the part that belongs to the opened alert |

Opening the details needs a written reason, and is logged (section 7). The administrator cannot browse conversations, profiles or commitments otherwise.

## 3. Reports

- Anyone can report another person of a conversation they are in, a direct one or a group, from the person's card in the chat ("Report…" under the nicknames; in a group the reporter first chooses whom).
- **The reporter writes briefly why** (10–300 characters). A report without a reason cannot be sent.
- A report carries the conversation and its **last 10 messages** before the report, from every side: this is the context the administrator may open. Nothing else from the conversation goes with it.
- Nobody can report themselves. The reported person is not told who reported them.
- All reports about the same person go into the same open alert.

## 4. Signals

Some behaviour is a warning sign on its own, without anyone reporting it. Signals are computed automatically from the traffic: nobody, and no AI, reads the messages for them.

| Signal | When | What the alert carries |
|---|---|---|
| Many new people | Someone writes first to **5 or more** people within **60 minutes**. | Those first messages |
| The same message to many | The same text, at least **20 characters** long, goes into **5 or more** conversations within **24 hours** (texts are compared, not read; short ones such as "Hi!" or "Thanks" are left out). | Those messages |

The thresholds are settings, and can be tuned once real traffic shows what is normal.

## 5. The AI summary

- The AI gets only what an alert carries: the reported messages with their context and the reasons of the reports, or the messages of a signal. It sees nothing else of the conversation.
- It gives a category (harassment, fraud, spam, threat, other), a severity (low, medium, high), and one or two sentences that say what happened, neutrally, **without names or quotes**: this is what the administrator sees first.
- **The AI never acts.** It only tells the administrator; every decision is a person's.
- Unlike the AI suggestions in conversations, which need everyone's consent (`BUSINESS_RULES.md`), this runs only on what a participant chose to report, or on a signal. It is part of keeping the service safe, and the privacy notice says so.

Online this is Claude, through an Edge Function. Offline a rule-based stand-in plays its part.

## 6. What the administrator can do

Every action needs a written reason, and is logged (section 7).

| Action | What happens |
|---|---|
| Open details | The details of the alert appear (section 2). The alert becomes *opened*. |
| Dismiss | Nothing happens to the person. The alert is closed as *dismissed*. |
| Warn | The person sees the warning, with its reason, on the next page they open (after signing in, the first one). |
| Sign out everywhere | Every session of the person ends: they have to sign in again on every device (for example when their phone is stolen). |
| Ban | For 1, 7 or 30 days, or for good. A banned person cannot sign in: the sign-in page tells them until when, why, and that they can appeal. |
| Lift the ban | The person can sign in again. |

An alert can be dismissed from its summary. The other actions are offered only once its details are open: nobody is acted against unseen.

After a warning, a sign-out or a ban the alert is closed as *actioned*. A temporary ban comes before a permanent one, unless the case is serious (a threat, for example).

**Appeal:** a banned person can appeal by e-mail. If there is more than one administrator, a different one decides on it.

## 7. The log

- Every administrative step goes into the log: who did it, what, to whom, in which alert, why, and when.
- The log can only be added to. Nobody can change or delete an entry, administrators included.
- Administrators can read the log: it is how the administrators are held to account.

## 8. Statistics

Counts only; none of them can be traced back to a person.

- People active today (signed in or opened the app).
- Page visits today, by page.
- Messages sent today.
- Commitments created today.
- AI suggestions turned on: how many of all the users.
- The recognizer: how many suggestions it made, and how many of them were accepted or rejected.
- Each with the last 7 days, to see the trend.

To count the people active on a day, the day's record holds who was active, and nothing else; it is used only for the count and deleted after 30 days. Page visits are counted without the person.

## 9. System status

- When the AI key expires (entered by the administrator; a warning 7 days before).
- How much data the service holds: users, conversations, messages.
- Online also: the errors of the Edge Functions.

## 10. Offline and online

**Offline (built first):** everything lives in the browser's storage, like the rest of the offline app. A demo administrator (`admin@slowsenger.local` / `admin1234`), a demo spam account with its messages, and a report about it are seeded, so there is something to show. Signing out everywhere is recorded, but the stand-in has only the one session of the browser.

**Online** (`Slowsenger/supabase/migrations/20261218_administration.sql`, `Slowsenger/supabase/functions/moderate-alert`):
- Tables for the administrators, reports, alerts, the log, bans, warnings, daily activity and page visits. Nobody reads or writes them through the API: every step is a database function that checks who may take it (only administrators, except reporting and one's own warnings) and that a reason is given, and logs it. The log refuses every change and deletion in the database itself.
- An administrator is made only in Supabase's SQL editor; the app can only ask whether the signed-in user is one.
- The signals are computed when an administrator lists the alerts, over the last 30 days, instead of by a scheduled job: the same rules, and nothing runs while nobody looks.
- The AI summary is an Edge Function (`moderate-alert`, Claude): it gets only what the alert carries, through a function only the server may call. After a report the reporter's app asks for it, and the alerts page asks again for alerts with news the summary does not cover. Without the AI key, or when the AI gives no summary, the offline app's rules stand in.
- Signing out everywhere and banning end the person's sessions in Supabase Auth's own tables, and a ban stops the sign-in there (`banned_until`). An access token the person already has stays valid until it expires (at most an hour).
- The sign-in page learns why an account is banned from the database, and only with the account's own password, at most 5 times in 15 minutes per account: nobody else can read the reason, nor use it to guess a password.
