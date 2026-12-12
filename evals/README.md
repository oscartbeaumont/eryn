# Decision-model evaluations

These are frozen examples for the two Workers AI paths in Eryn: the reply gate
and the fast tool router. They exist so a prompt or threshold change can be
measured instead of guessed.

The production prompts, schemas, and validators run unchanged. Only the model
runner differs: the evaluation calls `cf ai run` instead of the Worker's `AI`
binding. That means a passing result is a result on the code a message actually
reaches.

## Run it

```sh
cf auth login                 # once, if the CLI is not signed in
pnpm eval:decisions           # the curated set
pnpm eval:generated           # the generated set, with a full-model baseline
pnpm eval:generate            # regenerate the JSON from its seed
pnpm eval:decisions -- --reply-only
pnpm eval:decisions -- --fast-only --limit 5
pnpm eval:generated -- --reply-only --no-baseline
```

The account must be able to run `@cf/cloudflare/clef` and
`@cf/cloudflare/clairic`. Set `ERYN_CLEF_MODEL` or `ERYN_CLAIRIC_MODEL` in the
shell to try another model from the same family.

The run prints Markdown: a confusion matrix, a threshold sweep, a per-fixture
outcome table, and the token cost. Latency includes `cf` CLI startup, so it is
an upper bound on a Worker call, not a production number.

## The reply set

`reply-gate.ts` contains 34 messages that were *not* addressed to Eryn. Each one
has a label and a one-line reason.

- **reply** — a reasonable person would expect Eryn specifically to answer:
  the message asks it something, answers or corrects it, continues a task it
  started, or clearly requests an action from it.
- **silent** — people are talking to each other; the message thanks, agrees,
  jokes, or updates someone else.

Two fixtures are addressed by name. Production skips the gate for those, but
they stay in the set to catch a model that has learned to say no to every
question.

Ambiguous examples are intentional. "Can you remind me to call the plumber?"
in a family group is labelled silent because the request is to a family member;
a different group would label it differently. The rubric is the thing to argue
about, not the model's probability.

## The fast set

`fast-path.ts` contains 32 messages: 18 that one of the fixed tools can
complete and 14 that need the agent. The positive examples check the route, the
extracted start or range, the duration, attendees, and title keywords. The
negative examples cover the cases that must fall back:

- a missing title or time;
- an ambiguous hour ("at 5");
- a recurring or all-day event;
- more than one action;
- a reminder, which is a task rather than a calendar event;
- a tool that is not in the catalogue.

A wrong route is counted as unsafe. So is a confident extraction that would run
with the wrong arguments. A low-confidence or invalid extraction is a miss, not
a mistake: the agent gets the message.

## The generated set

`generate.ts` writes `generated/reply-gate.json` and
`generated/fast-path.json` from scenario templates with a fixed seed. It
covers 132 reply messages and 119 fast-path messages. The reply categories are
human questions, human coordination, acknowledgements, ambient chatter, Eryn
follow-ups, corrections, answers to Eryn's questions, requests to Eryn, implicit
requests, addressed messages, and ambiguous questions about Eryn. The fast set
carries exact expected dates, durations, and attendees.

The generated text is a stress set, not a sample of real chat. It is useful for
finding gaps the hand-written set hides, and the fast set's arguments are exact
by construction. It is not a substitute for labelling a real channel.

The generated set is also where the conversation rules in `mustDeliver` were
designed, so its result is optimistic. The hand-written set is the independent
check. A second seed (or a real channel) is the next holdout.

## What the gate actually does

The model-only numbers are not the production policy. The production gate
first runs `mustDeliver`: if Eryn spoke last and the new message is an answer to
Eryn's question, a correction, a follow-up, or a request, the message is
delivered without asking the model. Only the remaining messages go to Clef. This
is why the generated set reports both a model-only row and a composed row.

## What this does not measure

- Whether the agent's eventual answer is good. Only whether the message reached
  it.
- The false-positive rate in a real server. The set is small and hand-written;
  label a week of a real channel before trusting a threshold.
- Production latency. The CLI number is dominated by process startup.
- Tools other than the three prototype ones. A real calendar or MCP tool needs
  its own positive and negative examples.

The current results and the exact command are in `RESULTS.md`.