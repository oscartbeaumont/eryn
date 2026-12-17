# Eryn

Eryn is a personal agent you can reach from a messaging surface. It runs a
hosted [OpenCode](https://opencode.ai) agent in a Cloudflare Durable Object and
connects it to Discord or iMessage through a small provider layer. It can also
hand work to OpenCode running on your own computers, as an opt-in feature.

The agent, its workspace, its inference, and its tools do not know which surface
a message came from. Discord and iMessage are providers. Machines are another
place a turn can run, reached through tools rather than through the message
path.

## Architecture

```mermaid
flowchart LR
    discord[Discord]
    imessage[SendBlue]
    browser[Browser]
    computers[Your computers<br/>OpenCode + machine plugin]

    subgraph worker[Cloudflare Worker]
        http[HTTP routes]
        mcp[MCP endpoint]
    end

    db[(D1<br/>users, logins, servers,<br/>guilds, pairing)]
    server["Server<br/>OpenCode, files, models"]
    hub["Hub<br/>channels, policy, events"]
    gateway[Gateway<br/>Discord socket]
    machines["Machines<br/>paired computers, jobs"]

    discord --> gateway -->|inbound| server
    discord -->|interactions| http
    imessage --> http -->|inbound| server
    browser --> http --> db
    browser --> http --> server
    browser --> http --> machines
    computers -->|WebSocket| machines
    server -->|ingest, policy, approvals| hub
    server -->|MCP events and tools| mcp --> hub
    server -->|jobs through the agent tools| machines
    machines -->|job finished| server
    hub -->|MessagingProvider| discord
    hub -->|MessagingProvider| imessage
```

One D1 database and four Durable Objects, each with one job:

| Store      | Owns                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------- |
| D1         | Users, email login codes, browser sessions, linked identities and pending identity links, the server registry, Discord guild bindings, machine pairing codes |
| `Server`   | One Eryn server: settings, inference, MCP links, config, files, the embedded OpenCode host |
| `Hub`      | Messaging connections, the access policy, conversation bindings, the event log, every surface action |
| `Gateway`  | The singleton Discord gateway socket                                                     |
| `Machines` | One console user's paired computers, their tokens, and the job queue                     |

The split is deliberate. `Server` never calls back into itself through the
Worker, so the MCP endpoint can be a plain HTTP server. `Hub` never builds an
agent, so a tool call cannot re-enter the object waiting on it. `Machines`
never talks to a surface: it accepts work from a server and moves it to a
computer.

Anything every request may need and no one object owns lives in D1, read
straight from the Worker or whichever object needs it. A singleton object would
sit in one place, serve one call at a time, and restart on every deploy, so
every login, signed-in page, and incoming message would queue behind it. The
only singleton left is `Gateway`, because Discord allows one socket per shard.
The schema is applied from code (`src/db`), so a fork needs no migration step.

Every inbound message, whatever its surface, takes one path: the surface
normalises it and calls the Server's `inbound` method. The Server checks for an
identity-link text, consumes approval answers, asks Hub to check access and
record the message (which publishes the MCP event), and prompts the conversation
directly only while it has no watch yet. A conversation Hub opens — a mention, a
new iMessage sender, a thread — gets its own project on that first message.

### Calls between objects

The objects talk over Workers RPC. Each one extends `RpcObject`
(`src/platform/object.ts`) and exposes plain async methods, and a caller gets
a typed client from `src/platform/clients.ts`: `fromWorker(env).server(id)` in
the Worker, `fromObject(env).hub(id)` inside an object. There are no route
tables or request schemas between them; input from outside is decoded at the
edge.

Every call goes through one entry point, `invoke`, so two things can ride
along. The Worker reports the current deploy, and an object that has fallen
behind restarts into the new code once it is idle. An object calling another
never reports one, because it may itself be stale. The Worker also reports the
origin it serves, so an object can build links. A refusal (`BotError`) is
marked on its way across, so the message reaches the person over any number of
hops; any other failure is logged where it happened and reaches the caller as a
generic error.

### Conversations

Hub's binding is the only record of a conversation: its surface, address, and
name. The Server keeps just the agent's side, the OpenCode session and the
message watch, under the same id, and joins the two when it needs both.

## Messaging providers

A surface implements `MessagingProvider` (`src/providers/types.ts`): `send`,
an optional `allows` for surfaces with their own permission model, and optional
operations such as `react`, `startThread`, or `list`. Hub serves every agent
action through one `/act` route that resolves the conversation, asks the
provider, and reports an operation the surface lacks as unavailable. Nothing
above the provider checks which surface a conversation is on. Buttons are
neutral `actions` on a message; Discord renders them, and iMessage relies on the
numbered text every approval carries anyway.

### Discord

One bot application serves the whole deployment. Each Eryn server binds to one
guild. The `Gateway` object holds the sharded socket, looks up the guild's Eryn
server in D1, and forwards normalised messages to that server's `inbound`
method. Slash commands and button presses arrive at the Worker's interaction
endpoint and go straight to the server; permission checks run in the server's
own Discord provider. The
Discord provider is built for the bound guild, so a channel id from any other
guild the bot is in is refused.

A server binds a guild through Discord's own OAuth flow. **Connect Discord**
opens Discord's "add bot" screen, which lists only the servers you can manage.
Discord adds the bot and sends you back, and Eryn exchanges the code for the
guild Discord authorized and the Discord user who authorized it. That Discord
identity is linked to your account when nobody has claimed it yet, so your
messages resolve to you. The Connections page never lists the guilds the shared bot
is in, and only ever shows channels and roles for the bound guild.

A Discord guild connection is shared: the server's Access policy decides who may
talk to it.

`/eryn setup` answers with a link to the web app. `/eryn connect` privately
lists the server's personal MCP servers with sign-in links for whoever ran it,
and `/eryn link` links your Discord account to your Eryn account. Everything
else is configured in the web app.

### iMessage

iMessage uses [SendBlue](https://sendblue.com). There is no socket: each
connection gets its own webhook at
`/webhooks/sendblue/<serverId>/<connectionId>?token=...`; the Server checks
the token and the provider normalises the payload. Eryn sends through SendBlue's
REST API with that connection's keys. A server can have many SendBlue accounts
and numbers, and can be iMessage-only; no Discord token is required.

An iMessage connection can be shared or personal. A personal number only answers
the owner's linked identities; a shared one is governed by the Access policy.

## MCP events, not a custom subscription system

The embedded OpenCode agent talks to messaging through Eryn's own MCP server at
`/mcp/<serverId>`. It exposes:

- **Tools** — `send_message`, `read_history`, `list_channels`,
  `current_channel`, `read_attachment`, `start_thread`, and `ask_user`.
- **Events** — a `message` event type, filtered by `{ "channel": "..." }`,
  delivered with the MCP Events draft extension
  (`io.modelcontextprotocol/events`).

When a conversation is attached, the agent creates a watch with OpenCode's
`watch_mcp_event` tool. From then on, every inbound message is an event from
MCP and OpenCode starts the turn itself. Eryn's Hub only stores the event and
fans it out; it does not decide when the agent runs.

While a conversation has no watch yet (for example before inference is
configured), the Server prompts the session directly and tells the agent to
create the watch. That is the bootstrap path, not the steady state.

## Experimental decision models

This is an experiment, not a core feature. It is behind an account allowlist
that only the hosted deployment sets (a fork runs with it off), has two
independent toggles under **Settings → Experimental**, and is tracked for
keep-or-remove in issue #14. When both toggles are off, the normal message path
is unchanged.

Not every message needs the full agent. Two small Workers AI models can run in
front of it: Clef, a decision model that returns typed answers, and Clairic, an
extraction model that fills in the arguments. Both are System One-style models
that answer in one pass and cost $0.24 per million input tokens.

```mermaid
flowchart LR
    message[Inbound message] --> admit[Hub admit<br/>access, record]
    admit --> gate{Reply gate<br/>Clef noul}
    gate -->|silent| history[(History only)]
    gate -->|reply| fast{Fast path<br/>Clef choice}
    fast -->|one tool| extract[Clairic arguments]
    extract --> validate{Validate}
    validate -->|safe| act[Run tool, confirm]
    validate -->|uncertain| agent[Full agent]
    fast -->|none| agent
    agent --> watch[MCP watch event]
```

**The reply gate.** In a shared conversation, Hub admits a message, records it,
and asks Clef whether Eryn should reply. A mention, a reply to a message, an
attachment, or a direct message skips the gate and always reaches the agent.
The model only sees ambient traffic in a group conversation, which is where a
bot that answers every message is noise. A message the gate withholds stays in
history for `read_history`, but no event is published, so the agent does not
wake. Every failure, timeout, or malformed answer fails open: the message is
delivered, exactly as it would have been before the gate existed.

**The fast path.** If routing is enabled, Clef chooses one tool from a fixed
catalogue, or `none` for the agent. Clairic then extracts that tool's arguments
and Eryn validates them before doing anything: a missing title, an ambiguous
hour such as "at 5", a date with no time, a past start, a recurring request, or
an all-day request all fall back to the agent. A confident route and a valid
argument set run the tool and post a short confirmation; everything else is a
normal agent turn. The prototype tools are:

- `calendar_add` and `calendar_list` — a small calendar at
  `/workspace/.eryn/calendar.json`.
- `remember` — a dated line appended to `/workspace/.eryn/memory.md`.

They are deliberately local so the pattern can be measured without an outside
account. A production deployment would replace the executor with the user's own
calendar or an MCP tool; the routing and extraction prompts do not change.

**Settings.** Both paths are off until an allowlisted admin enables them. A
server's **Settings → Experimental** panel has the timezone and two separate
toggles, **Automatic reply detection** and **Fast tool calling**, each with its
own threshold. The gate is not the model alone: answers to
Eryn's last question, corrections, follow-ups, and requests after Eryn spoke
are delivered by `mustDeliver` without a model call, so the model only sees
the remaining ambient traffic. The timezone turns
"today", "tomorrow", and bare weekdays into explicit dates in every model
request. The reply threshold controls how quiet the gate is; the fast threshold
controls how confident a tool choice must be. Extraction has a lower fixed
floor because Clairic's confidence on a correct date is often low by design;
validation, not that number, is the safety net.

**Why the split.** The full agent is good at conversation, tools the catalogue
does not know, and anything that needs the workspace. It is expensive to wake
for "lol", and it is slow for "add lunch with Sam tomorrow at 12:30". The two
models turn those cases into a few hundred input tokens and one typed answer.

**Measurements.** `pnpm eval:decisions` runs the curated examples;
`pnpm eval:generated` runs a larger generated set and a full-model baseline.
On the 34-message hand-written set the gate replied to 100% of messages that
expected a reply and stayed quiet on 86.4% of the rest (91.2% overall, against
35.3% for replying to everything). The three false positives were questions
aimed at another person. On the 108-message generated set the model alone
reached 81.7% recall: it missed short answers, corrections, and unaddressed
requests. With the conversation rules it reached 100% precision and recall.
That set informed the rules, so treat the 100% as optimistic; the hand-written
set is the independent check.

On the fast path, 17 of 18 hand-written and 55 of 64 generated single-tool
requests were handled without the agent. No generated agent-only request was
handled by mistake after the past-date, missing-date, missing-period, and
explicit-time guards were added; the remaining misses fell back to the agent.
See `evals/README.md` and `evals/RESULTS.md` for the rubric, per-category
results, and the caveats. These are prototype numbers from one model family and
a synthetic sample; every deployment should shadow the gate on its own
messages before turning either path on.

## Access

Access is expressed entirely in OpenCode permission rules. A role is a list of
`{ action, resource, effect }` entries, the same shape as the `permissions`
array in `opencode.jsonc`, and Eryn evaluates them with OpenCode's own
`PermissionPolicy`: the last matching rule wins, wildcards behave as OpenCode
documents them, and no match means deny.

Eryn adds three actions to that vocabulary:

- `eryn.invoke` — may start a turn. The resource is the conversation id.
- `eryn.cross_channel` — may act outside the current conversation. The resource
  is the target conversation.
- `eryn.admin` — may configure the server in the console. The resource is
  `*`.

Four roles are built in: **Owner** (everything), **Member** (conversation and
workspace work; the shell and cross-channel actions ask first; admin is denied),
**Guest** (may talk to the agent and read the conversation, nothing else), and
**Blocked** (ignored). You can add roles of your own, each starting with
whatever rules you give it.

The server policy holds only what every surface shares: roles, members, and
the default role. A server has members: console users with one role each. The
default starts as Blocked, so only members and people a connection's own access
rules cover can speak.

Each connection owns what is specific to its surface. A shared Discord server
maps Discord roles to Eryn roles and sets a fallback role for @everyone and
anyone matching no mapping. A shared iMessage number sets its own fallback role.
The fallback falls back to the server default when it is unset. A personal
connection only hears its owner's linked identities, and a trigger always speaks
as the person who created it. The roles list is ordered, highest priority first,
so the first matching mapped role wins after membership.

A conversation binding can carry extra rules of its own. They are layered after
the speaker's role, so they can tighten or loosen that role in one place, and
they are removed with the conversation or connection.

The layers, last winning, are:

```
server config permissions → the speaker's role → the conversation's rules → session grants
```

Resolving a speaker happens in Hub when a message arrives. The sender's surface
identity is looked up against linked console users. A member speaks with their
membership role, everyone else with the highest-priority matching connection
role mapping, then the connection's fallback or the server default, and the
server owner's linked identities always get the Owner role. The resulting rules
are frozen with the turn, so a later message in the channel cannot change the
permissions of a turn already running.

When OpenCode asks for a tool, the rules are evaluated for that tool's action.
If the tool input names a different `channel`, `eryn.cross_channel` is
evaluated for that target as well and the stricter of the two wins. MCP tools are
named `<server>_<tool>`, so a rule such as `linear_*` covers one server.

An `ask` becomes a question in the conversation, with once/always/block
options. `always` adds an allow rule for that action to the session's grants,
which last until the session ends. The question and its answer go through the
same chat surface on every provider.

Console authorization is separate from message access: a member may open a
server, and a user whose role passes `eryn.admin` may change its settings. The
server owner is always an admin.

## Identity and membership

Console users sign in by email. A six-digit code is sent, with no password. On
the hosted deployment a first login creates the account; a self-hosted
deployment is private and only admits `ADMIN_EMAIL` and existing accounts.

An account can link messaging identities. Linking always starts from the
identity itself, because the surface has already proved who is speaking there:

- **Discord**: run `/eryn link`. Eryn replies with an ephemeral button only you
  can see. Adding the bot to a guild also links the installer's Discord account
  when nobody has claimed it yet.
- **iMessage**: text `link` to any Eryn number. Eryn texts back a link.

The link (`/link/<token>`) works once and expires after fifteen minutes; only
its hash is stored. Opening it while signed in to the console asks you to
confirm whose account the identity joins. If you are not signed in, you sign in
first and come back to it.

Unlinking also happens where the identity lives: `/eryn unlink` in Discord, or
text `unlink` to an Eryn number. The surface has proved who is asking, so it
takes effect at once. The console does not list or unlink identities.

An identity belongs to one account. Linking one that is already someone else's
is refused, so two people cannot speak as each other.

A server has an owner and members. Creating a server adds you as a member with
the Owner role. Inviting someone by email creates their account if they do not
have one, and adds them to the server with the role you pick; on a self-hosted
deployment this is also how they become allowed to sign in. D1 keeps an index
of memberships, so the console lists every server a person owns or belongs to.
Removing a member takes away that server's access without closing their
account.

Members who are not admins get a reduced console: an overview with their role
and their own personal connections, the ability to add and manage their own
connections, their own accounts for personal MCP servers, and their account page.
Server settings, roles, plugins, config, and the shared connections need an
admin.

## Shared and personal connections

Messaging connections and MCP servers each have a scope.

**Shared** connections belong to the server. An admin adds them, and the Access
policy decides who may use them. A shared MCP server has one sign-in used for
everyone.

**Personal** connections belong to the person who added them. A member can add a
personal iMessage number; only that person's linked identities are heard on it,
and its conversations run with their role. An admin can add a personal MCP
server, which each member then connects their own account to.

A personal MCP server is different from a shared one: the link stores the server
address, auth method, header or prefix, and OAuth client registration, but no
secret. Each member connects their own account from the server's MCP page, and
Eryn seals that credential under the member's user id. The agent uses the
credential of the person whose turn is running.

That works because MCP traffic goes through an in-process fetch
(`src/mcp/host-fetch.ts`) rather than straight from the host. A shared link
appears in the OpenCode config with its real URL and no headers; the fetch
recognises the URL, refreshes the token if needed, and adds the credential on the
way out. A personal link appears with the URL
`https://personal.mcp.eryn.internal/<linkId>`, which this process answers
itself: it replies to `initialize`, `ping`, and `tools/list` from the link's
cached tools, and for `tools/call` it reads the OpenCode session id the host
sends in the call's `_meta`, resolves the session's principal, loads that
person's credential, and forwards the call upstream. No secret ever enters a
config document.

### Connecting from the conversation

Nobody has to visit the console to use a personal MCP server. When a call finds
no credential for the speaker, the proxy holds the call open and Eryn asks the
speaker where they are:

- **Discord**: Eryn posts a message with a **Connect** button. Pressing it gets
  an ephemeral reply with a sign-in link that only the presser sees, made for
  whoever pressed, so pressing someone else's button only ever connects your
  own account. `/eryn connect` lists every personal server with the same
  private links.
- **iMessage**: Eryn texts the link to the speaker's own number. In a group it
  also posts a short note saying it has.

The link (`/connect/<server>/<token>`) is valid for fifteen minutes and needs no
Eryn login. An OAuth server goes straight to its sign-in, and one that takes a
key shows a small form. When the credential is stored, the waiting call goes
ahead and the turn carries on by itself, so nobody has to ask again. If nobody
connects within ten minutes, or the run is stopped, the agent is told so and can
say so.

A person with no console account still gets an account of their own: the
credential is stored under their messaging identity
(`identity:<kind>:<id>`). If they later link that identity to a console
account, the next call finds the credential through the identity and moves it
onto the account.

Webhooks and MCP triggers cannot wait for a sign-in, because nobody is in the
conversation to press anything. They run as the console user who created them,
so that person connects their personal servers in the console beforehand. A
trigger's page lists which ones are connected, and a call that finds no
credential says where to connect it.

## Plugins

Plugins come from the OpenCode config's `plugins` array, in OpenCode's own
format: a package name (optionally with a range), an `https://` URL, or an
object entry `{ "package": ..., "options": { ... } }`.

The embedded host cannot run a package manager, so Eryn installs plugins itself:

- An npm entry is fetched from esm.sh as a bundled ES2022 module with
  `@opencode/plugin` left external. An `https://` entry is fetched directly.
- The installer walks every static and dynamic import, flattens the module graph
  into `m/<hash>.js` files, rewrites each import to its flat sibling, and
  stores the bundle in R2. Imports must be HTTPS (or `node:` built-ins) and
  `@opencode/plugin` is replaced by a small shim. The whole graph is capped at
  300 modules and 15 MB.
- A lock records the version the entry resolved to, the bundle hash, and any
  install error. Saving the config or adding a plugin installs any entry that has
  no lock yet, a host build does the same, and **Update plugins** re-resolves every
  entry. The console lists each entry's resolved version and whether it loaded.

Each installed bundle runs in its own isolate through the Worker Loader binding
(`LOADER`). It has no access to Eryn or the host except a bridge, which allows
the plugin-context domains (session, event, tool, permission, mcp, model,
command, agent, skill, storage, generate, experimental, integration, provider,
plugin), copies arguments and results as JSON, and refuses anything else.

The bridge covers what a plugin actually needs: hooks, where the event is copied
into the isolate and the returned event's changes are merged back, and
`tool.transform`, which runs once against a snapshot of the tool list and then
replays the additions, updates, and removals against the host's real editor.
That means a transform does not see tools another plugin adds later.

Two limits are worth knowing. Only the root `@opencode/plugin` import is
shimmed, so imports from its subpaths are not supported. And the sandbox runs
the promise plugin API, not the Effect-based one, so a plugin written against
the Effect API does not load.

A broken plugin never stops a host from building. Its failure is a status in the
console and a log line, and the rest of the server carries on.

## Machines

Machines let the agent use your own computers. It is opt-in and off by default:
you pair a computer, and even then only the servers you tick may send it work.

A machine is a laptop or workstation running OpenCode with the Eryn machine
plugin. The plugin keeps one WebSocket open to your account and accepts work
over it. Nothing runs while OpenCode is closed, and the plugin does not add tools
to your own agent or change your sessions.

Setup follows the **Account → Machines** page:

1. **Allow servers.** Tick which of your servers may send work to these
   machines. With none ticked, no server can use them.
2. **Add a machine.** Eryn shows a one-time pairing code and the exact config
   entry. Add it to the global OpenCode config on that computer:
   `~/.config/opencode/opencode.jsonc` on macOS and Linux, or
   `%APPDATA%\opencode\opencode.jsonc` on Windows. The page also offers the
   same instruction as a prompt you can paste into OpenCode.

   ```json
   {
     "plugins": [
       {
         "package": "https://<your Eryn origin>/machines/plugin.js",
         "options": { "pair": "WDJB-MJHT" }
       }
     ]
   }
   ```

   `name` is optional and defaults to the hostname.
3. Restart OpenCode there. The code is exchanged once for a credential stored on
   the machine, and the machine appears in the console, online, with the
   directories its OpenCode instances are running in.

If there is no pairing code, or a code has already been used, the plugin uses a
device flow instead: it prints a banner with a verification URL and a short
code, tries to open the browser, and waits for you to approve it on the
Machines page. The device code expires after ten minutes.

When a machine is offline, work is queued and delivered when it reconnects. A
finished job is reported back to the conversation that started it, so the agent
can tell the people there.

The plugin's credential lives in `~/.config/eryn/machine.json` (respecting
`XDG_CONFIG_HOME`, or `%APPDATA%\eryn` on Windows), alongside a stable machine
id and a small job-result cache so a redelivered job is not run twice. The file
is written owner-only. **Revoke access** closes the machine's sockets, cancels
its queued work, and refuses its next connection; the plugin then deletes its
local credential.

The agent gets five tools:

- `machine_list` — your machines, whether each is online, their directories, and
  any queued jobs.
- `machine_run` — run a prompt on a machine, optionally with a session,
  directory, agent, model, or files, and wait for the reply by default. Files can
  be a workspace path or an HTTPS URL, such as a chat attachment; they are sent
  as data URIs.
- `machine_describe` — ask a machine which OpenCode plugin methods it offers,
  its directory, and its recent sessions.
- `machine_api` — call any method on the machine's OpenCode plugin context,
  the escape hatch beyond prompts. Registration hooks, transforms, and the
  credential API are never exposed.
- `machine_job` — check a job's status or result, or cancel it.

All of them require the speaker to be linked to a console account, and that
account to have allowed the server on the Machines page. Otherwise the tool
result says where to link or allow it.

## Prompt triggers

A prompt trigger is an MCP server URL managed by one Eryn server. Another agent,
a script on your laptop, or a friend can connect to it and prompt a chosen
conversation.

Open **Connections**, name the URL, pick an attached conversation, and create it.
The URL is a bearer secret: anyone who has it can prompt that conversation.
Deleting the trigger revokes the URL.

The endpoint exposes two Effect AI-defined tools:

- `prompt` sends text into the conversation. By default it waits briefly for
  the turn and returns the agent's final text when it finishes. If the turn is
  still running, it returns `running`; call `read_reply` to fetch the answer.
  Pass `wait: false` to return immediately.
- `read_reply` returns the latest assistant reply for the trigger's
  conversation.

A trigger turn speaks as the console user who created the URL. Messaging tools
such as `send_message` are denied for that turn, so the reply comes back through
the MCP tool result rather than being posted into Discord or iMessage. The
trigger can still use the workspace and the server's other tools.

The endpoint is a Streamable HTTP MCP server at `/mcp/trigger/<token>`. Views
in the console never show the URL to anyone but its creator and an admin.

## Files and threads

`share_file` copies a workspace file to R2 and returns a signed, expiring link.
The agent passes that link to `send_message`. `save_attachment` pulls an
incoming chat attachment into the workspace, and `read_attachment` returns an
image or file to the model without storing it. Configure an R2 lifecycle rule on
the `eryn-artifacts` bucket so shared files expire.

On Discord, the agent can call `start_thread` to move a long request into a
thread. The thread is bound as another conversation, and its first message
starts its own session. iMessage reports threads as unsupported.

## Discord tools

Beyond messaging, the agent can list channels and threads, react, edit, delete,
pin, start/archive/join/leave threads, join/leave channels, read history and
attachments, and ask a question. Cross-channel reads, sends, joins, reactions,
edits, deletes, pins, and thread creation are checked against the speaker's own
Discord permissions as well as the server policy.

## Workspaces

Each server has one virtual filesystem:

```
/workspace                         server files, shared by every conversation
/workspace/.eryn/opencode.jsonc    server OpenCode config
/workspace/.opencode/skills/       shared skills
/workspace/.opencode/commands/     shared commands
/workspace/.opencode/agents/       shared agents
/workspace/channels/<channel>/     one OpenCode project per conversation
/workspace/channels/<channel>/AGENTS.md
/workspace/channels/<channel>/.opencode/
```

A channel session starts in its own project directory, so OpenCode groups the
session list by conversation. Server-wide files are readable from every channel;
the `bash` tool is sandboxed to the channel project so one channel cannot read
another's shell.

`read`, `write`, `edit`, `list`, and `bash` act on this store. Files survive
restarts, deploys, and eviction.

## The console

Sign in with an email code; no password. A login creates a browser session in
D1, signed by `SESSION_SECRET` (or a key derived from
`ENCRYPTION_KEY`). Login codes are sent through Cloudflare Email Service.

`/console` lists every server you own or belong to, with **New server** to
create another. Opening one shows six tabs:

- **Overview** — whether the agent is working, a setup checklist, its
  conversations, and every automation with pause, resume, and delete.
- **Connections** — Discord servers, iMessage numbers, and Prompt URLs that
  reach this agent, each marked Shared or Personal, and who may talk through
  each one. A connection owns its access settings: the Discord role mapping for
  its guild, and the rules for each conversation inside it. Attaching a Discord
  channel creates a conversation and an OpenCode project.
- **People** — what applies to a person everywhere: members and their roles,
  roles as editable rule tables, and the default role for everyone else.
- **Model** — inference providers and the model that answers.
- **Tools** — shared and personal remote MCP servers, and the config's plugins
  with their resolved version and status, plus add, remove, and update.
- **Settings** — the server name, its identifiers and agent status, the OpenCode
  config document with a reload button, and a workspace file reset.

Older page URLs keep working: `/channels` (sub-pages included), `/messaging`,
and `/triggers` open Connections; `/members`, `/roles`, and `/access` open
People; `/mcp` and `/plugins` open Tools; `/automations` opens Overview;
`/inference` opens Model; and `/configuration` opens Settings.

`/console/account` is one page for the things that belong to you rather than a
server: your email, linked Discord and iMessage identities, and machines. Its
machines section, `/console/account#machines`, is where you allow servers, pair
computers, rename or revoke them, and see recent jobs.

A non-admin member sees Overview, Connections, People, and Tools. Their overview
shows their own account and personal connections, Connections shows the rules
for each connection and conversation read-only, People shows their role and the
member list read-only, and they may add and manage their own connections and
personal MCP accounts. The Model and Settings tabs stay reachable by URL with
read-only views; changing members and roles, server settings, plugins, or the
config is an admin action, and the forms refuse it.

## Inference

Inference is configured per server, from the browser. The server stores the
credential sealed with `ENCRYPTION_KEY` and replays it into the embedded
OpenCode host.

**Connect with OpenCode Console** runs Console's device flow, then lets the host
load the providers, models, and remote MCP servers attached to that Console
account. Connecting another provider by key is still available under
**Connect another provider**. The model field is populated from the host's
catalogue once a provider is connected.

BYOK is the default. A deployment that wants to provide a free key can add one to
the server through the same form; nothing in the agent differs.

## MCP servers

External tools are ordinary remote MCP servers. **Connect** offers a catalogue of
well-known servers (Linear, Notion, Figma, Sentry, Cloudflare, and others) and a
custom server form with the same choices OpenCode Console exposes: automatic
discovery, no auth, an API key in a chosen header, or OAuth sign-in with optional
scopes. A server can be enabled, disabled, tested, reconnected, or deleted, and
its detail page shows the tools it last listed.

Eryn probes the server first; a Bearer challenge starts OAuth discovery, dynamic
client registration, PKCE, a browser callback, and token refresh. The API key
form supports a custom header name and either a bearer or a raw header value.

Choose **Shared** or **Personal** when adding one. A shared server is signed in
once by an admin and used for everyone. A personal server has no shared secret:
each member opens it and chooses **Connect my account**, and their own
credential is used whenever they are the speaker.

Connecting OpenCode Console also loads the remote MCP servers configured there.
They appear in the same list labelled **From OpenCode Console**, with their live
status, and the agent's permission policy applies to their tools like any other
MCP server. Console changes are picked up on the next **Refresh** or host
rebuild.

## OpenCode config

**Config** edits the server OpenCode config directly. The document is JSONC,
checked against OpenCode's schema with Effect Schema on save, and then written to
`/workspace/.eryn/opencode.jsonc`. A successful save rebuilds the embedded host,
so the next turn sees the new settings; a turn already running is interrupted.
**Reload agent** does the same rebuild without changing the file.

Fields Eryn owns — inference credentials, MCP links, access rules, and the
workspace files — stay in their own sections and are not read from this
document. The `permissions` array here is the server-wide baseline every
speaker is layered on top of, and the `plugins` array is what the Plugins section
installs.

## Self-hosting

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/oscartbeaumont/eryn)

The **Deploy** button on [the website](https://eryn.otbeaumont.me/#deploy) opens
a short guide: it generates `ENCRYPTION_KEY`, asks for the email you will sign
in with, walks through creating the Discord bot, and hands you the values
Cloudflare asks for. It then polls the new deployment's `/health` endpoint and,
once the Worker answers, links straight to its `/login` page. The button above
does the same deploy without the guide: it forks the repository, creates the
Worker, its five Durable Objects, the artifact bucket, and the Worker Loader,
and publishes the result.

A self-hosted deployment is private. Only `ADMIN_EMAIL` (the address set during
deploy) and addresses that already have an account can sign in. Inviting someone
by email from a server's Access page creates their account and lets them
sign in; removing them from a server only takes away that server's access. The
hosted deployment is open and creates the account on first login.

A deployment learns its public URL from the requests it serves, so there is no
origin to configure. Set `ERYN_DOMAIN=eryn.example.com` before deploying to
attach a custom domain; otherwise it publishes on `workers.dev`.

Login emails are sent through Cloudflare Email Service by the `EMAIL` binding,
so the deployment needs a domain in the same Cloudflare account. Onboard a
sending domain under **Compute & AI** > **Email Service** > **Email Sending**,
add its DNS records, and set `EMAIL_FROM` to an address on it. On the Workers
Free plan, add each person's address as a verified destination. Without a
sending domain, no login email is sent.

The hosted deployment sets `ERYN_CLOUD=true`; a self-hosted deployment leaves it
unset. That is what sends `/` straight to `/login` instead of serving the
product site.

### Login email branding

The message carries the Eryn mark, but the avatar beside the sender is chosen by
the mail app from the sending domain, not from the message:

- **Fastmail** shows the BIMI logo and does not require a certificate. Publish
  a TXT record at `default._bimi.<domain>`, such as
  `v=BIMI1; l=https://eryn.example.com/brand/bimi.svg;`, pointing at
  `assets/brand/bimi.svg`. BIMI needs DMARC at `p=quarantine` or
  `p=reject` on both the sending domain and its organisational domain; the
  records Cloudflare Email Service adds already satisfy this.
- **Apple Mail** uses **Branded Mail** in Apple Business Connect. Add the
  sending domain (a subdomain such as `eryn.example.com` is supported) and
  upload `assets/eryn-mark.png` as the logo, then approve the DNS TXT record
  Apple gives you. Apple verifies the organisation and reviews the brand, so
  approval takes a few days.
- **Gmail and Yahoo** use [BIMI](https://bimigroup.org/), which in practice
  needs a Verified Mark Certificate: a paid certificate that also requires a
  registered trademark.
- With none of these, mail apps fall back to the favicon of the registrable
  domain, so mail from a subdomain shows the parent site's icon.

Mailboxes cache a fetched logo, and `/brand/*` is served immutable, so change
the `l=` URL (for example `bimi.svg?v=2`) whenever the artwork changes.

The HTML lives in `src/auth/email-template.ts` and loads
`/brand/icon-128.png` from the origin serving the login request.

### Discord

Create an application in the [Discord developer portal](https://discord.com/developers/applications),
copy its bot token and OAuth2 client secret, and enable **Message Content
Intent**. Under OAuth2, add `https://<your domain>/discord/callback` as a
redirect. Then open a server's **Connections** page and use **Add connection** >
**Discord**. Connect as many guilds as you need.

### iMessage

Create a SendBlue account, copy the API key id and secret, then add it as an
iMessage connection under **Connections**. Open the new connection and copy its
webhook URL into SendBlue's `receive` webhook. Each connection has its own URL
and secret.

### Machines

No extra configuration. The machine plugin is served from the deployment at
`/machines/plugin.js` with its origin filled in, and the `MACHINES` object is
part of the same Worker. The plugin bundle is built from
`packages/opencode-eryn` before the Worker, so a deploy includes it.

### Without the button

```sh
pnpm install
pnpm run deploy
```

Set `ERYN_DOMAIN=eryn.example.com` to attach a custom domain, and
`ADMIN_EMAIL=you@example.com` so you can sign in and invite others.

## Configuration

| Variable             | Type    | Purpose                                                        |
| -------------------- | ------- | -------------------------------------------------------------- |
| `ENCRYPTION_KEY`     | secret  | Required. Seals stored inference keys, messaging and MCP credentials, and personal credentials |
| `ADMIN_EMAIL`        | secret  | Self-hosted only. The address allowed to sign in and invite others; a fork sets it during deploy. Unused on the hosted deployment |
| `DISCORD_BOT_TOKEN`  | secret  | Required for Discord. An iMessage-only deployment can set a placeholder. |
| `DISCORD_CLIENT_SECRET` | secret | Required to connect a Discord server and to link a Discord account |
| `SESSION_SECRET`     | secret  | Optional. Signs browser sessions and MCP bearers; derived from `ENCRYPTION_KEY` |
| `EMAIL`              | binding | Sends login codes through Cloudflare Email Service           |
| `EMAIL_FROM`         | var     | From address for login emails; must be on an onboarded sending domain |
| `ERYN_CLOUD`         | secret  | Hosted only. Set to `true` to serve the landing page at `/`; a fork leaves it unset so `/` redirects to `/login` |
| `ERYN_DOMAIN`        | build   | Custom domain attached by `cf deploy`                           |
| `CONTROL`/`SERVER`/`HUB`/`GATEWAY`/`MACHINES` | binding | The five Durable Object namespaces |
| `ARTIFACTS`          | binding | The R2 bucket for shared files and installed plugin bundles    |
| `LOADER`             | binding | The Worker Loader that runs each plugin in its own isolate     |
| `AI`                 | binding | Workers AI, for the experimental Clef decisions and Clairic extraction |
| `ERYN_CLEF_MODEL`    | var     | Optional. Overrides the decision model, default `@cf/cloudflare/clef` |
| `ERYN_CLAIRIC_MODEL` | var     | Optional. Overrides the extraction model, default `@cf/cloudflare/clairic` |

## Analytics

Analytics are off unless `POSTHOG_KEY` is set. The Worker sends them
server-side; the landing page loads PostHog through this Worker's proxy.

Every event is `<product>_<object>_<past tense verb>` in snake case, declared
in `src/analytics/events.ts`. `eryn_*` is the product and `landing_*` is the
marketing page. Add an event to that map before calling `capture`, so a typo or
an inconsistent property fails at compile time.

Account events use the account as PostHog's distinct id, so a login or account
action is a person that can be followed per account. Server events use the
server as the distinct id, stay anonymous, and carry `$groups.server`, so
usage can be read per server without merging people. A console action records
both: the account is the person and the server is the group.

Message text, prompts, replies, attachments, email addresses, phone numbers,
usernames, channel names, URLs, tokens, configuration text, tool arguments, and
raw Discord identifiers are never sent.

## Development

```sh
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
pnpm run check
```

Start the dev server with `ADMIN_EMAIL=you@example.com pnpm dev` (or sign in
with an account that already exists in the local database): a fresh database
has no accounts, and self-hosted login only admits `ADMIN_EMAIL` and existing
accounts.

`pnpm dev` builds the machine plugin in `packages/opencode-eryn` first, then
runs the Worker with `cf dev`. `pnpm build` does the same before `cf build`,
and `pnpm deploy` before `cf deploy`, so the served `/machines/plugin.js` is
never stale.

`pnpm run check` runs lint, typecheck, and the build. `pnpm typecheck` also
regenerates the Worker's binding types, which is what makes the `LOADER` and
`MACHINES` bindings available to TypeScript. `pnpm test` runs the Node test
suites, including the machine plugin's own tests.
