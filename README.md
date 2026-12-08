# Eryn

Eryn is a personal agent you can reach from a messaging surface. It runs a
hosted [OpenCode](https://opencode.ai) agent in a Cloudflare Durable Object and
connects it to Discord or iMessage through a small provider layer.

The redesign in this branch removes Discord from the core. Discord and iMessage
are providers; the agent, its workspace, its inference, and its tools no longer
know which one a message came from.

## Architecture

```mermaid
flowchart LR
    discord[Discord]
    imessage[SendBlue]
    browser[Browser]

    subgraph worker[Cloudflare Worker]
        http[HTTP routes]
        mcp[MCP endpoint]
    end

    control[Control<br/>users, logins, servers]
    server["Server<br/>OpenCode, files, models"]
    hub["Hub<br/>channels, events, sends"]
    gateway[Gateway<br/>Discord socket]

    discord --> gateway -->|inbound| server
    imessage --> http -->|inbound| server
    browser --> http --> control
    browser --> http --> server
    server -->|ingest, approvals| hub
    server -->|MCP events and tools| mcp --> hub
    hub -->|MessagingProvider| discord
    hub -->|MessagingProvider| imessage
```

Four Durable Objects, each with one job:

| Object    | Owns                                                                   |
| --------- | ---------------------------------------------------------------------- |
| `Control` | Users, email login codes, browser sessions, the server registry        |
| `Server`  | One Eryn server: settings, inference, MCP links, config, files, OpenCode |
| `Hub`     | Messaging connections, the access policy, channel bindings, the event log, every surface action |
| `Gateway` | The singleton Discord gateway socket, routed by guild, and the Discord permission cache |

The split is deliberate. `Server` never calls back into itself through the
Worker, so the MCP endpoint can be a plain HTTP server. `Hub` never builds an
agent, so a tool call cannot re-enter the object waiting on it.

Every inbound message, whatever its surface, takes one path: the surface
normalises it and calls the Server's `inbound` method. The Server
consumes approval answers, asks Hub to check access and record the message
(which publishes the MCP event), and prompts the conversation directly only
while it has no watch yet. A conversation Hub opens — a mention, a new iMessage
sender, a thread — gets its own project on that first message.

### Calls between objects

The objects talk over Workers RPC. Each one extends `RpcObject`
(`src/platform/object.ts`) and exposes plain async methods, and a caller gets
a typed client from `src/platform/clients.ts`: `fromWorker(env).server(id)`
in the Worker, `fromObject(env).hub(id)` inside an object. There are no route
tables or request schemas between them; input from outside is decoded at the
edge.

Every call goes through one entry point, `invoke`, so two things can ride
along. The Worker reports the current deploy, and an object that has fallen
behind restarts into the new code once it is idle. An object calling another
never reports one, because it may itself be stale. The Worker also reports the
origin it serves, so an object can build links. A refusal (`BotError`) is
marked on its way across, so the message reaches the person over any number
of hops; any other failure is logged where it happened and reaches the caller
as a generic error.

### Conversations

Hub's binding is the only record of a conversation: its surface, address, and
name. The Server keeps just the agent's side, the OpenCode session and the
message watch, under the same id, and joins the two when it needs both.

## Messaging providers

A surface implements `MessagingProvider` (`src/providers/types.ts`): `send`,
an optional `allows` for surfaces with their own permission model, and
optional operations such as `react`, `startThread`, or `list`. Hub serves
every agent action through one `/act` route that resolves the conversation,
asks the provider, and reports an operation the surface lacks as unavailable.
Nothing above the provider checks which surface a conversation is on. Buttons
are neutral `actions` on a message; Discord renders them, and iMessage relies
on the numbered text every approval carries anyway.

### Discord

One bot application serves the whole deployment. Each Eryn server binds to one
guild. The `Gateway` object holds the sharded socket, maps a guild to its Eryn
server, and forwards normalised messages to that server's `inbound` method.
The Discord provider is built for the bound guild, so a channel id from any
other guild the bot is in is refused.

A server binds a guild through Discord's own OAuth flow. **Connect Discord**
opens Discord's "add bot" screen, which lists only the servers you can manage.
Discord adds the bot and sends you back, and Eryn exchanges the code for the
guild Discord authorized and the Discord user who authorized it. That user
becomes the owner. The settings page never lists the guilds the shared bot is
in, and only ever shows channels and roles for the bound guild.

`/eryn setup` answers with a link to the web app. Everything else is configured
there.

### iMessage

iMessage uses [SendBlue](https://sendblue.com). There is no socket: each
connection gets its own webhook at
`/webhooks/sendblue/<serverId>/<connectionId>?token=...`; the Server checks
the token and the provider normalises the payload. Eryn sends through SendBlue's
REST API with that connection's keys. A server can have many SendBlue accounts
and numbers, and can be iMessage-only; no Discord token is required.

## MCP events, not a custom subscription system

The embedded OpenCode agent talks to messaging through Eryn's own MCP server at
`/mcp/<serverId>`. It exposes:

- **Tools** — `send_message`, `read_history`, `list_channels`,
  `current_channel`.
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

## Access and approvals

The Discord user who connected the guild, and the iMessage owner number, have
every permission. Everyone else starts blocked —
not even `invoke`. The web app's **Access** section maps Discord roles to
profiles (`Owner`, `Member`, `Guest`, `Blocked`) and lets a role override
individual permissions. A member's roles are combined, and a block wins. A conversation can also carry
a sparse JSON override, applied after the role merge. Discord cross-channel
actions are checked against the speaker's own Discord permissions as well.

The permission groups are:

- `invoke` — may start an agent turn
- `channels` — which conversations they may invoke in
- `tools` — built-in tools such as `read`, `write`, `bash`, and `send_message`
- `mcp` — external MCP servers, or individual server tools
- `crossChannel` — may read or send outside the current conversation
- `admin` — may configure the server

On iMessage, the owner number set in the settings has owner permissions;
every other sender is resolved through the default profile like any member.

When a tool needs approval, the question goes to the conversation as numbered
options with once/always/block buttons; Discord shows the buttons, and a
numbered reply works everywhere. `always` applies
only to the current session. Forms from MCP servers use the same chat surface. Every form accepts one
`key: value` line per field; on Discord a form with up to five text, number, or
boolean fields also opens a modal behind a **Fill form** button.

## Discord tools

Beyond messaging, the agent can list channels and threads, react, edit, delete,
pin, start/archive/join/leave threads, join/leave channels, read history and
attachments, and ask a question. Cross-channel reads, sends, joins, reactions,
edits, deletes, pins, and thread creation are checked against the speaker's own
Discord permissions as well as the server policy.

## Automations

The server settings page lists every OpenCode automation in the server, grouped
by conversation, with pause, resume, and delete. Creation stays with the agent:
ask it to do something later or on a recurring basis. A conversation's
automation runs as that conversation's latest principal, so the permission
policy still applies.

## Files and threads

`share_file` copies a workspace file to R2 and returns a signed, expiring
link. The agent passes that link to `send_message`. `save_attachment` pulls an
incoming chat attachment into the workspace, and `read_attachment` returns an
image or file to the model without storing it. Configure an R2 lifecycle rule
on the `eryn-artifacts` bucket so shared files expire.

On Discord, the agent can call `start_thread` to move a long request into a
thread. The thread is bound as another conversation, and its first message
starts its own session. iMessage reports threads as unsupported.

## Workspaces

Each server has one virtual filesystem:

```
/workspace                         server files, shared by every conversation
/workspace/.eryn/opencode.jsonc    server OpenCode config
/workspace/.opencode/skills/       shared skills
/workspace/channels/<channel>/     one OpenCode project per conversation
/workspace/channels/<channel>/AGENTS.md
/workspace/channels/<channel>/.opencode/
```

A channel session starts in its own project directory, so OpenCode groups the
session list by conversation. Server-wide files are readable from every
channel; the `bash` tool is sandboxed to the channel project so one channel
cannot read another's shell.

`read`, `write`, `edit`, `list`, and `bash` act on this store. Files survive
restarts, deploys, and eviction.

## The web app

Sign in with an email code; no password. A login creates a browser session in
`Control`, signed by `SESSION_SECRET` (or a key derived from
`ENCRYPTION_KEY`). Login codes are sent through Cloudflare Email Service by
default, with Resend as a fallback.

From `/console` you can:

- Create servers from **New server** and open their settings.
- Add many **Connections**: Discord guilds, SendBlue accounts and numbers, and
  MCP prompt URLs. Each connection has its own configuration page.
- Attach Discord channels to a guild connection; each channel becomes its own
  conversation and OpenCode project.
- Use **Connect with OpenCode Console** to load inference and remote MCP
  servers, or add a provider key and pick a model manually.
- Connect MCP servers from a curated catalogue or add any remote endpoint.
- Edit the OpenCode JSON config and list plugins under **Configuration**.
- Reset a server's files.

## Inference

Inference is configured per server, from the browser. The server stores the
credential sealed with `ENCRYPTION_KEY` and replays it into the embedded
OpenCode host.

**Connect with OpenCode Console** runs Console's device flow, then lets the
host load the providers, models, and remote MCP servers attached to that Console
account. Connecting another provider by key is still available under
**Connect another provider**. The model field is populated from the host's
catalogue once a provider is connected.

BYOK is the default. A deployment that wants to provide a free key can add one
to the server through the same form; nothing in the agent differs.

## MCP servers

External tools are ordinary remote MCP servers. **Connect** offers a catalogue of
well-known servers (Linear, Notion, Figma, Sentry, Cloudflare, and others) and a
custom server form with the same choices OpenCode Console exposes: automatic
discovery, no auth, an API key in a chosen header, or OAuth sign-in with
optional scopes. A server can be enabled, disabled, tested, reconnected, or
deleted, and its detail page shows the tools it last listed.

Eryn probes the server first; a Bearer challenge starts OAuth discovery, dynamic
client registration, PKCE, a browser callback, and token refresh. The API key
form supports a custom header name and either a bearer or a raw header value.

Connecting OpenCode Console also loads the remote MCP servers configured there.
They appear in the same list labelled **From OpenCode Console**, with their live
status, and the agent's permission policy applies to their tools like any other
MCP server. Console changes are picked up on the next **Refresh** or host
rebuild.

## Prompt triggers

A prompt trigger is an MCP server URL managed by one Eryn server. Another
agent, a script on your laptop, or a friend can connect to it and prompt a
chosen conversation.

Open **Connections**, name the URL, pick an attached conversation, and create
it. The URL is a bearer secret: anyone who has it can prompt that conversation.
Deleting the trigger revokes the URL.

The endpoint exposes two Effect AI-defined tools:

- `prompt` sends text into the conversation. By default it waits briefly for
  the turn and returns the agent's final text when it finishes. If the turn is
  still running, it returns `running`; call `read_reply` to fetch the answer.
  Pass `wait: false` to return immediately.
- `read_reply` returns the latest assistant reply for the trigger's conversation.

A trigger turn speaks as the owner who created the URL. Messaging tools such as
`send_message` are denied for that turn, so the reply comes back through the
MCP tool result rather than being posted into Discord or iMessage. The trigger
can still use the workspace and the server's other tools.

The endpoint is a Streamable HTTP MCP server at
`/mcp/trigger/<token>`. Views in the console never show the URL to anyone but
the signed-in owner.

## Configuration and plugins

**Configuration** edits the server OpenCode config directly. The document is
JSONC, checked against OpenCode's schema with Effect Schema on save, and then
written to `/workspace/.eryn/opencode.jsonc`. A successful save rebuilds the
embedded host, so the next turn sees the new settings; a turn already running
is interrupted. **Reload agent** does the same rebuild without changing the
file.

Plugins live in the config's `plugins` array, matching OpenCode's own format.
Each entry is an npm package name (optionally with `@version` or an options
object) or an HTTPS URL. The console lists them with add and remove controls,
but the array remains editable in the JSON document.

Fields Eryn owns — inference credentials, MCP links, permissions, and the
workspace files — stay in their own sections and are not read from this
document.

## Self-hosting

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/oscartbeaumont/eryn)

The deploy button forks the repository, creates the Worker and four Durable
Objects, and publishes the result.

These secrets are enough to start:

| Secret           | Value                                                   |
| ---------------- | ------------------------------------------------------- |
| `ENCRYPTION_KEY` | `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='` |
| `DISCORD_BOT_TOKEN` | The bot token from the Discord portal. Set a placeholder for iMessage-only. |
| `DISCORD_CLIENT_SECRET` | The OAuth2 client secret from the Discord portal, for **Connect Discord**. |

For login emails, onboard the `EMAIL_FROM` domain under **Compute & AI** >
**Email Service** > **Email Sending** and add its DNS records. The Worker uses
the `EMAIL` binding, so no API key is needed. A fork can instead set
`RESEND_API_KEY` to use Resend. Without either, no login email is sent.

### Discord

Create an application in the [Discord developer portal](https://discord.com/developers/applications),
copy its bot token and OAuth2 client secret, and enable **Message Content
Intent**. Under OAuth2, add `https://<your domain>/discord/callback` as a
redirect. Then open a server's **Connections** page and use **Add connection**
> **Discord**. Connect as many guilds as you need.

### iMessage

Create a SendBlue account, copy the API key id and secret, then add it as an
iMessage connection under **Connections**. Open the new connection and copy its
webhook URL into SendBlue's `receive` webhook. Each connection has its own URL
and secret.

### Without the button

```sh
pnpm install
pnpm run deploy
```

Set `ERYN_DOMAIN=eryn.example.com` to attach a custom domain.

## Configuration

| Variable             | Type   | Purpose                                                        |
| -------------------- | ------ | -------------------------------------------------------------- |
| `ENCRYPTION_KEY`     | secret | Required. Seals stored inference keys and MCP tokens |
| `DISCORD_BOT_TOKEN`  | secret | Required for Discord. An iMessage-only deployment can set a placeholder. |
| `DISCORD_CLIENT_SECRET` | secret | Required to connect a Discord server from the web app |
| `SESSION_SECRET`     | secret | Optional. Signs browser sessions and MCP bearers; derived from `ENCRYPTION_KEY` |
| `EMAIL`              | binding | Sends login codes through Cloudflare Email Service           |
| `RESEND_API_KEY`     | secret | Optional. Resend fallback when the `EMAIL` binding is absent  |
| `EMAIL_FROM`         | var    | From address for login emails; must be on an onboarded sending domain |
| `POSTHOG_KEY`        | secret | Optional. Coarse product analytics; unset disables them        |
| `PUBLIC_ORIGIN`      | var    | Origin for links and the MCP endpoint; learned from requests when unset |
| `ERYN_DOMAIN`        | build  | Custom domain attached by `cf deploy`                           |

## Development

```sh
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
pnpm run check
```

`pnpm run check` runs lint, typecheck, and the build.

## Upgrading from the Discord-only design

This branch replaces `BotGateway` and `BotSession` with `Gateway`, `Hub`,
`Server`, and `Control`. Existing Discord messages and files are not migrated:
the new `Server` object starts with a fresh workspace. The old objects can be
deleted after the new deployment is verified. Storage shapes on this branch
are not migrated between its own revisions either: reset the new objects when
rolling out a revision that changes them.

What is intentionally not carried over yet:

- The old per-channel policy patches are replaced by Discord roles mapped to
  profiles. Approvals are chat-native.
- The old Discord command UI. `/eryn setup` links to the web app; conversation
  happens in the channel or thread that was attached.
