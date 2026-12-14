# Recognition measurements

How well the recognizer finds commitments in conversations, measured on the excerpts of this folder against the
manually verified labels. The data, the labels and the way the metrics are counted are described in
[README.md](README.md) and [annotation/GUIDE.md](annotation/GUIDE.md).

- **Sample:** 39 excerpts (25 English from the AMI meetings, 14 constructed Hungarian chats).
- **Split:** 21 on the development side, 18 on the held-out evaluation side, split by conversation.
- **Labels:** all 39 checked by hand.
- **Rule:** prompts may only be changed by looking at the development side. The held-out side is run once per
  prompt, at the end.

## 1. The prompts

**v1 (6 November).** The prompt of the first measurement ([REPORT_2026-11-06.md](../docs/REPORT_2026-11-06.md), section 4).

**v2 (30 November).** Changed only from the errors v1 made on the development side:

| Error of v1 on the development side | Change in v2 |
|---|---|
| A task given by role ("Industrial Design, your components concept") was left without an owner. | The excerpt starts with a **Participants line** listing everyone in the meeting, including those who do not speak in the excerpt. A task given by role or name belongs to that participant. The application sends the same line. |
| An idea still being discussed ("we could use that room for the visitors") was taken for a request, so the model asked for clarification. | Ideas and options still under discussion are not requests. |
| Agreeing on a meeting time was taken for a task to clarify. | A group plan alone is a decision, not a commitment: the excerpt gets `none`. |
| "clarify" was chosen even next to a commitment with a clear owner. | `expected_action` is decided in order: `suggest` if any commitment has a clear owner, even if other items are unclear. |
| (A rule of the annotation guide that v1 left implicit.) | A passive or impersonal sentence ("it will be ready by tomorrow", "meglesz") names no owner, not even the speaker. |

The Participants line needed a new field in the data: `scripts/ami_excerpts.py` now writes `participants` into
`data/en_excerpts.jsonl`. Nothing else in the regenerated data changed.

The prompt texts are `SYSTEM_V1` and `SYSTEM_V2` in [scripts/llm_recognize.py](scripts/llm_recognize.py).

## 2. Development side (21 excerpts)

| | Right decision | False suggestion | Missed suggestion | Commitments found | Task / owner / deadline right | Human corrections |
|---|---|---|---|---|---|---|
| Rule-based | 13/21 | 8 | 0 | 10/14 (+15 extra) | 6/10 · 9/10 · 8/10 | 26 |
| Claude Haiku 5.5, v1 | 17/21 | 0 | 2 | 13/14 | 12/13 · 10/13 · 12/13 | 6 |
| Claude Haiku 5.5, v2 | 20/21 | 0 | 0 | 13/14 | 12/13 · 13/13 · 12/13 | 3 |
| Gemini 3.6 Flash, v2 | 21/21 | 0 | 0 | 13/14 | 13/13 · 13/13 · 11/13 | 3 |

**What v2 fixed for Haiku:**
- the two missed suggestions;
- the three tasks given by role in ES2008b-a2, which v1 left without an owner;
- one of the two needless clarifications (IB4003-a2, an idea still being discussed).

**What is still wrong on the development side:**
- **Both models** miss the second task in ES2002a-a1: participant C working on the technical functions.
- **Both models** leave out the deadline in IS1003b-a1 ("in the thirty minutes of individual work").
- **Haiku** still asks for clarification in IB4003-c1, where someone is asked to propose a date and no answer
  follows. The label is `none`.
- **Gemini** writes the deadline of ES2002a-a1 as "inbetween now and then", which does not say when.
- Haiku's one "wrong" task (IS1003b-a1, "Component task for the Industrial Designer") means the right thing.
  It fails only the automatic word-overlap match.

These numbers are optimistic: v2 was written by looking at exactly these errors. The fair comparison is the
held-out side.

## 3. Held-out evaluation side (18 excerpts)

Run once with each prompt, after the prompt was final.

| | Right decision | False suggestion | Missed suggestion | Commitments found | Task / owner / deadline right | Human corrections |
|---|---|---|---|---|---|---|
| Rule-based | 10/18 | 5 | 1 | 7/12 (+8 extra) | 5/7 · 6/7 · 7/7 | 16 |
| Claude Haiku 5.5, v1 | 13/18 | 2 | 0 | 11/12 (+2 extra) | 11/11 · 8/11 · 9/11 | 8 |
| Claude Haiku 5.5, v2 | 14/18 | 1 | 0 | 11/12 (+2 extra) | 10/11 · 10/11 · 9/11 | 7 |
| Gemini 3.6 Flash, v2 | 18/18 | 0 | 0 | 11/12 | 11/11 · 11/11 · 9/11 | 3 |

By language:

| Right decision · human corrections | English (11 meeting excerpts) | Hungarian (7 chats) |
|---|---|---|
| Claude Haiku 5.5, v1 | 7/11 · 5 | 6/7 · 3 |
| Claude Haiku 5.5, v2 | 7/11 · 5 | **7/7 · 2** |
| Gemini 3.6 Flash, v2 | **11/11 · 1** | **7/7 · 2** |

**Haiku with v2 improved less than on the development side:**
- **Fixed:**
  - no invented owner in hu-04;
  - `none` for agreeing on a meeting date (IB4010-a1);
  - one more owner right in IS1008b-a1.
- **All of its remaining errors are on the English meeting excerpts:**
  - **Needless clarification in three control excerpts:**
    - an open question nobody answers (IB4010-c1);
    - a tentative, cut-off offer "I can maybe…" (TS3005c-c1);
    - a vague "we'll look at the new requirements" (TS3009b-c1).
  - **Immediate action (IS1008b-c1):** "I will invite…", said during the meeting, still gives a suggestion.
    This is the one false suggestion.
  - **Wrong owner:** the user interface concept in IS1008b-a1 goes to B instead of C.
- **Split task (IB4011-a1):** it splits one task into two items. One of them counts as extra, and the other
  fails the word-overlap match, though its meaning is right.
- **On the Hungarian chats, Haiku v2 and Gemini v2 gave the same result** (7/7, two corrections each). Hungarian
  chat is the genre and language of the application, but these are only 7 constructed excerpts.

**Gemini with v2 made none of the decision errors v1 made on this side:**
- **No needless clarification:** it decides `none` for agreeing on a meeting date (IB4010-a1) and for the two
  control excerpts where Haiku v1 asked for clarification (TS3005c-c1, TS3009b-c1).
- **No invented owner (hu-04):** it keeps "A jegyzőkönyv holnapra meglesz" ("The minutes will be ready by
  tomorrow") without an owner and asks for clarification.
- **No immediate action:** "I will invite…", said during the meeting (IS1008b-c1), gives no suggestion.
- **Owners right for all 11:** including the tasks given by role in IS1008b-a1, two of which v1 got wrong.

**What is still wrong:**
- **hu-02, a changed deadline:** B accepts the budget table "by Friday", then moves it to Monday, and A
  agrees. The labels have a commitment (Friday) and a modification (Monday). Gemini gives a single commitment
  "by Monday". The final state is right, but the change itself is not recorded. Both Haiku runs did the same.
- **TS3005c-a1:** the deadline "next meeting, in thirty minutes" is left out. Both Haiku runs did the same.

**The held-out side is now used up for v2.** A prompt changed after seeing these results (v3) needs new
held-out excerpts to be measured fairly.

## 4. Cost and speed

| | Price per million tokens (input / output) | Seconds per excerpt | All 39 excerpts |
|---|---|---|---|
| Claude Haiku 5.5 | 0.10 / 0.50 dollars | 2.8 on the development side, 3.4 on the held-out side | about 0.015 dollars |
| Gemini 3.6 Flash | 0.75 / 3.75 dollars | 9.8 on the development side, 7.0 on the held-out side (without the 126-second outlier) | about 0.15 dollars on the paid tier |

- **Gemini ran on Google's free tier.** That tier allows 5 requests a minute, so the held-out run had to be
  paced. On the paid tier the dollar column applies.
- **One Gemini request took 126 seconds** (hu-12), probably because of retries. The others took 3 to
  24 seconds.
- **Latency matters in the application:** the suggestion appears in the chat after a message is sent, so
  Haiku's 3 seconds are noticeably better there than Gemini's 7 to 10.

## 5. What the application uses

The Edge Function `recognize-commitments` (`Slowsenger/supabase/functions/recognize-commitments/index.ts`) uses
Claude Haiku 5.5 with the **v2 prompt, copied word for word** from `SYSTEM_V2`. It already sent the Participants
line before v2.

**Why Haiku and not Gemini, although Gemini did better on the held-out side:**
- **Speed:** the suggestion appears in the chat after a message is sent. Haiku answers in about 3 seconds,
  Gemini in 7 to 10, and once in 126.
- **Same result on Hungarian chats:** all of Haiku's held-out errors are on English meeting transcripts. On the
  Hungarian chats, the genre and language of the application, the two gave the same result.
- **Price:** Haiku costs about a tenth as much. This is the least important reason, because both are cheap.

The function uses only the items of the answer, never `expected_action`. So the new rule that a meeting time
alone gives `none` does not stop meeting suggestions: the model still returns the `group_plan` item, and the
function makes a meeting card from it when a day or time was said.

## 6. Limits

- **Small sample:** 18 held-out excerpts. A difference of one or two excerpts is within the noise.
- **One run per system:** the models do not answer exactly the same way twice. On 6 November two Haiku runs
  differed in one excerpt.
- **Automatic matching:** task and deadline are matched by word overlap. Every pair is in
  `results/*_items.csv` for checking by hand. One "wrong" task above is right in meaning.
- **Constructed Hungarian set:** the 14 Hungarian excerpts are written test examples, not real conversations.
- **Optimistic development numbers:** v2 was written by looking at the development errors.
