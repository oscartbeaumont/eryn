# Self-hosting Eryn

Eryn is one Cloudflare Worker with its Durable Objects, a D1 database, an R2 bucket, and a Worker Loader. You can run your own copy on your Cloudflare account; nothing is shared with the hosted deployment except the code.

The [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/oscartbeaumont/eryn) button forks this repository, creates the Worker and its storage, and publishes it.

## What you need

- A Cloudflare account.
- A GitHub account, for the fork the button creates.
- An inference provider: sign in with OpenCode Go, or use a key for OpenRouter, OpenAI, Anthropic, Google, or any other provider OpenCode supports.
- Optionally, a Discord application and a SendBlue account. You can run with only one of them.

## 1. Deploy

Use the button above, or build it yourself:

```sh
pnpm install
pnpm run deploy
```

Set `ERYN_DOMAIN=eryn.example.com` before deploying to attach a custom domain. Without it, the deployment publishes on `workers.dev`.

The first deploy needs these secrets:

| Secret | Value |
| --- | --- |
| `ENCRYPTION_KEY` | `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='` |
| `DISCORD_BOT_TOKEN` | The bot token from the Discord developer portal. Set a placeholder for an iMessage-only deployment. |
| `DISCORD_CLIENT_SECRET` | The OAuth2 client secret from the Discord developer portal, for **Connect Discord** and account linking. |

`SESSION_SECRET` is optional; it is derived from `ENCRYPTION_KEY` when unset.

## 2. Turn on login email

Login codes are sent through Cloudflare Email Service. Onboard your `EMAIL_FROM` domain under **Compute & AI** > **Email Service** > **Email Sending** and add its DNS records. The Worker uses the `EMAIL` binding, so there is no API key.

A fork can set `RESEND_API_KEY` to use Resend instead. Without either, no login email is sent.

## 3. Connect Discord

Create an application in the [Discord developer portal](https://discord.com/developers/applications), copy its bot token and OAuth2 client secret, and enable **Message Content Intent**. Under OAuth2, add `https://<your domain>/discord/callback` as a redirect.

Then open a server's **Connections** page in the console and use **Add connection** > **Discord**. One bot application serves the whole deployment; connect as many guilds as you need.

## 4. Connect iMessage

Create a SendBlue account, copy the API key id and secret, then add an iMessage connection under **Connections**. Open the new connection, copy its webhook URL, and paste it into SendBlue's `receive` webhook. Each connection has its own URL and secret.

## 5. Send the first message

Sign in with an email code, create a server, add a connector, and connect an inference provider. Then message the bot. It answers in the chat, and asks before doing anything outside the conversation.

The machine plugin is served automatically at `/machines/plugin.js` with the deployment's origin filled in. The bundle is built from `packages/opencode-eryn` before the Worker, so a deploy always includes it.

## Updating

Pull the latest changes and deploy again:

```sh
git pull
pnpm install
pnpm run deploy
```

Data stays in D1, R2, and the Durable Objects across deploys. An object restarts into the new code once it is idle, so a turn in flight finishes first.

## Full configuration

See the [configuration table](README.md#configuration) in the README for every binding, secret, and optional variable, including `EMAIL_FROM`, `PUBLIC_ORIGIN`, `POSTHOG_KEY`, and the experiment allowlist.

For local development, copy `.dev.vars.example` to `.dev.vars` and run `pnpm dev`. `pnpm run check` runs lint, typecheck, and the build.
