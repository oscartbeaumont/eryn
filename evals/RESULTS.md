# Results

Measured on 12 December 2026 with `pnpm eval:decisions` and
`pnpm eval:generated`.

- Decision model: `@cf/cloudflare/clef`
- Extraction model: `@cf/cloudflare/clairic`
- Reply threshold: 0.75
- Fast route threshold: 0.6, extraction floor: 0.3

The important result is not the hand-written accuracy. It is that the model
alone is not safe for the reply gate, and that a small deterministic layer
fixes the failures the generated set exposed.

## Hand-written set

This is the original curated set: 34 unaddressed reply messages and 32
fast-path messages. It was written before the generated data and is the
independent check on the rules added afterwards.

### Reply gate

| policy | accuracy | precision | recall | specificity |
| --- | ---: | ---: | ---: | ---: |
| Clef, model only, 0.75 | 91.2% | 80.0% | **100.0%** | 86.4% |
| Clef + conversation rules | 91.2% | 80.0% | **100.0%** | 86.4% |
| always reply (today) | 35.3% | 100.0% | 100.0% | 0.0% |
| keyword heuristic | 82.4% | - | - | - |

Confusion at 0.75: TP 12, FP 3, FN 0, TN 19.

The three false positives are all questions aimed at another person:

- `dev-push`: "did you push the fix?"
- `dev-pr-update`: "any update on the PR?"
- `dev-stop-spam`: "can you two stop spamming the channel"

No expected reply was dropped. The conversation rules did not change any
decision on this set, so the hand-written result is the same with or without
them.

### Fast path

| outcome | hand-written |
| --- | ---: |
| handled correctly without the agent | 17 / 18 tool requests |
| handled with wrong arguments | 0 |
| unsafe false positive or wrong tool | 0 / 14 agent requests |
| missed, fell back to the agent | 1 |

The miss was "book a table at 8pm on 20 December, anniversary dinner": the
router chose `calendar_add` at 0.59, below the 0.6 threshold. The abstention is
reasonable because a restaurant booking is not clearly a calendar entry.

## Generated set

`pnpm eval:generate` writes 132 reply messages and 119 fast-path messages from
scenario templates with a fixed seed. The reply set has 108 clear unaddressed
messages, 12 addressed-by-name messages (production skips the gate), and 12
ambiguous messages. The fast set has 116 clear messages and 3 ambiguous ones.

The generated text is synthetic: it is a stress set for coverage and argument
exactness, not a substitute for real chat logs. It also informed the
conversation rules below, so its 100% result is optimistic. The hand-written
set is the independent check.

### Reply gate

| policy | accuracy | precision | recall | specificity |
| --- | ---: | ---: | ---: | ---: |
| Clef, model only, 0.75 | 89.8% | 100.0% | 81.7% | 100.0% |
| Clef + conversation rules | **100.0%** | **100.0%** | **100.0%** | **100.0%** |

The model alone was excellent at silence but missed 11 of 60 expected replies.
The misses were concentrated in short answers and corrections:

- answers to Eryn's own questions: "Sam", "the 15th", "staging";
- corrections: "the deadline is Friday, not Thursday";
- follow-ups: "make it 1pm then", "what about the staging one?";
- unaddressed requests: "what's on my calendar tomorrow?", "summarise the thread".

The conversation rules bypass the model for 54 of 108 messages: 20 answers to
Eryn's last question, 11 corrections, 9 follow-ups, and 14 requests. Every rule
requires Eryn to have spoken last. That keeps human-to-human questions in front
of the model, which is where it is strongest.

At a lower model threshold the composed policy is also strong:

| threshold | accuracy | precision | recall | specificity |
| --- | ---: | ---: | ---: | ---: |
| 0.50 | 98.1% | 96.8% | 100.0% | 95.8% |
| 0.60 | 99.1% | 98.4% | 100.0% | 97.9% |
| 0.75 | 100.0% | 100.0% | 100.0% | 100.0% |

### Fast path

| outcome | generated |
| --- | ---: |
| handled correctly without the agent | 55 / 64 tool requests |
| handled with wrong arguments | 0 |
| unsafe false positive or wrong tool | 0 / 52 agent requests |
| missed, fell back to the agent | 9 |

By category:

| category | n | handled | missed | unsafe |
| --- | ---: | ---: | ---: | ---: |
| calendar_add | 34 | 28 | 6 | 0 |
| calendar_list | 15 | 15 | 0 | 0 |
| remember | 15 | 12 | 3 | 0 |
| negative | 52 | 0 | 0 | 0 |

The initial run had three unsafe false positives:

- "add lunch yesterday at noon" (a past date, extracted as today);
- "what's my schedule?" (no period, but treated as today);
- "add lunch with Sam at 12:30pm" (no date, but treated as today).

That run also created one event at 06:05 when the message said "6:45am". The
guards now reject a past date word, require a date for `calendar_add`, require a
period for `calendar_list`, and prefer an explicit clock time in the message
over the extracted time. After those changes, the unsafe count is zero and the
wrong-argument count is zero.

The nine misses are safe fallbacks. They are mostly odd generated combinations
("a flight to Sydney ... at the office for 30 minutes"), low route confidence
("book a dentist appointment next Monday ..." at 0.59), or low extraction
confidence on "keep in mind ..." notes. They are the reason the caller still
publishes the message to the agent.

## What the evaluation changed

1. **The gate prompt was too conservative.** It treated unaddressed short
   replies as ambient. The state now names the last speaker and the instructions
   say Eryn does not need to be named.
2. **The model still missed replies.** A deterministic `mustDeliver` layer now
   bypasses the model for answers to Eryn's last question, corrections,
   follow-ups, and requests when Eryn spoke last. This is the difference between
   81.7% and 100% recall on the generated set.
3. **The fast path needed guards, not a better prompt.** A past date word, a
   missing date, a missing period, and an explicit clock time are all exact
   checks. They removed every unsafe action in the generated run.
4. **Optional fields should not decide confidence.** Extraction confidence is
   the minimum over required arguments only; a null location or an inferred
   60-minute duration is not a reason to fall back.

## Cost

For the full hand-written run: 50,791 decision input tokens and 78,857
extraction input tokens, $0.03112 at $0.24 per million, 86 model calls.

For the generated reply-only run: 82,124 decision input tokens, $0.01971, 132
model calls.

A reply-gate call is roughly 800 input tokens (about $0.0002). A route plus
extraction is roughly 4,000 (about $0.001), because Clairic bills the state once
per field pass.

## What to do next

The numbers are good enough to keep prototyping, not good enough to turn on in
a real server without a shadow period. Run the gate in shadow mode on a real
channel for a week: log the decision, always deliver, and compare. The
hand-written false positives are all questions aimed at another person after
Eryn spoke; a real server will show whether those are common or rare.

For the fast path, start with read-only actions (`calendar_list`) and low-risk
notes, or add a confirmation step before writes. The prototype's calendar file
is local; a real calendar tool carries more risk.