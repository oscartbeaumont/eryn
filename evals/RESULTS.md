# Results

Measured on 12 December 2026 with `pnpm eval:decisions`.

- Decision model: `@cf/cloudflare/clef`
- Extraction model: `@cf/cloudflare/clairic`
- Reply set: 34 unaddressed messages, threshold 0.75
- Fast set: 32 messages (18 tool requests, 14 agent requests), route threshold
  0.6, extraction floor 0.3

## Reply gate

| policy | accuracy | precision | recall | specificity |
| --- | ---: | ---: | ---: | ---: |
| Clef, 0.75 | **94.1%** | 85.7% | **100.0%** | 90.9% |
| always reply (today) | 35.3% | 100.0% | 100.0% | 0.0% |
| keyword heuristic | 82.4% | - | - | - |

Confusion at 0.75: TP 12, FP 2, FN 0, TN 20.

| threshold | accuracy | precision | recall | specificity |
| --- | ---: | ---: | ---: | ---: |
| 0.30 | 88.2% | 75.0% | 100.0% | 81.8% |
| 0.50 | 88.2% | 75.0% | 100.0% | 81.8% |
| 0.60 | 88.2% | 75.0% | 100.0% | 81.8% |
| 0.70 | 91.2% | 80.0% | 100.0% | 86.4% |
| 0.75 | **94.1%** | 85.7% | **100.0%** | 90.9% |
| 0.80 | 94.1% | 85.7% | 100.0% | 90.9% |
| 0.90 | 91.2% | 100.0% | 75.0% | 100.0% |

The two false positives at 0.75:

- `dev-push` at p=0.855: "did you push the fix?" — a question from one person to
  another.
- `dev-stop-spam` at p=0.807: "can you two stop spamming the channel" — a
  request to the humans, not to Eryn.

At 0.9 the gate starts to miss real follow-ups: recall falls to 75%. On this
set, 0.75–0.8 is the useful window. The default is 0.75.

## Fast path

| outcome | count |
| --- | ---: |
| handled correctly without the agent | 17 |
| handled with wrong arguments | 0 |
| unsafe false positive | 0 |
| wrong tool | 0 |
| missed (fell back to the agent) | 1 |
| safe fallback on an agent request | 14 |

The one miss was "book a table at 8pm on 20 December, anniversary dinner": the
router chose `calendar_add` at 0.59 confidence, below the 0.6 default. It is a
reasonable abstention, because "book a table" can mean a restaurant booking
rather than a calendar entry.

Route sweep:

| threshold | handled | wrong args | unsafe | wrong tool | missed | safe fallback |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.50 | 18 | 0 | 0 | 0 | 0 | 14 |
| 0.60 | 17 | 0 | 0 | 0 | 1 | 14 |
| 0.65 | 16 | 0 | 0 | 0 | 2 | 14 |
| 0.70 | 16 | 0 | 0 | 0 | 2 | 14 |
| 0.80 | 15 | 0 | 0 | 0 | 3 | 14 |

## What the evaluation changed

Three findings went back into the implementation rather than only into a
report:

1. **Bare weekdays were wrong.** Clairic resolved "Friday" to Wednesday and
   "next Monday" to Tuesday when the state only named today and tomorrow. The
   state now lists the next seven dates explicitly. Every weekday example then
   resolved correctly.
2. **Optional fields dragged confidence down.** A null `location` or an
   inferred 60-minute duration was making an otherwise correct extraction look
   uncertain. Confidence is now the minimum over the *required* arguments only;
   validation still checks optional values for sanity.
3. **Typed dates carry low confidence even when right.** A correct `datetime`
   often reports 0.3–0.6. Routing stays strict at 0.6, while extraction only
   has to clear 0.3 and then pass validation.

## Cost of this run

- 50,791 decision input tokens and 78,857 extraction input tokens.
- $0.03112 at $0.24 per million input tokens, for 86 model calls.
- Average wall time 1.9 s per call, including `cf` CLI startup.

A reply-gate call is roughly 800 input tokens (about $0.0002). A route plus
extraction is roughly 4,000 (about $0.001), because Clairic bills the state once
per field pass. Both are far below waking the full agent, and the fast path also
skips the agent's tool loop.