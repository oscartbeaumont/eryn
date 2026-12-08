# opencode-eryn

Lets your own computer run [OpenCode](https://opencode.ai) for Eryn. Eryn stays
the agent: this plugin keeps one WebSocket open from the OpenCode on your machine
to your Eryn account, so the Eryn agent can list the machine, prompt it (with
images and files), and call the OpenCode plugin API on it. When the machine is
offline, Eryn queues the work and delivers it when the machine comes back.

This package is the machine side. It is bundled into one `dist/index.js` and
served by Eryn at `/machines/plugin.js`; you normally do not install it from
npm.

## Pairing a machine

1. In Eryn, open **Console → Account → Machines** and choose **Add machine**.
   Eryn shows a one-time code like `WDJB-MJHT` and a plugin entry.
2. Put that entry in your OpenCode config (`opencode.json` or the global config):

   ```json
   {
     "plugin": [
       {
         "package": "https://your-eryn-origin/machines/plugin.js",
         "options": { "pair": "WDJB-MJHT", "name": "Studio Mac" }
       }
     ]
   }
   ```

   `name` is optional and defaults to the hostname. `url` is optional too: the
   bundle served by Eryn already knows the origin, so you only need it if you run
   the file locally.

3. Start OpenCode. The code is exchanged once for a credential stored on this
   machine, and the machine appears online in the console.

Without a `pair` code the plugin uses the device flow: it prints a banner with a
URL and a short code, tries to open your browser, and waits for you to approve
the machine in Eryn. That is also what happens after a code has been used.

## What Eryn can do on this machine

- Open a session in the directory OpenCode runs in, prompt it, and return the
  assistant's reply. Files and images ride along as `data:` URIs.
- Describe the machine: its directory, recent sessions, and the OpenCode plugin
  methods it exposes.
- Call any of those methods by name (`session.create`, `session.messages`, and so
  on). Registration hooks, model transforms and the credential API are never
  exposed.

Nothing runs while OpenCode is closed. The plugin does not add tools to your
agent and does not change how your sessions behave.

## Where things live

| What | Where |
| --- | --- |
| Credential and machine id | `~/.config/eryn/` (`%APPDATA%\eryn\` on Windows, `$XDG_CONFIG_HOME/eryn` when set) |
| Job results (for safe redelivery) | `~/.config/eryn/jobs.json` |
| Built plugin | `dist/index.js` |

The credential file is written with owner-only permissions. To disconnect a
machine, revoke it in the console; the next connection is refused and the local
credential is deleted. Deleting `machine.json` by hand also forgets it.

## Troubleshooting

- `Eryn rejected this machine's credential` or `this machine was revoked`:
  pair again from the console.
- `no Eryn origin is configured`: pass `url` in the plugin options, or serve the
  bundle from Eryn instead of loading a local copy.
- Nothing in the console: check that the machine can reach Eryn over HTTPS and
  WebSocket, then restart OpenCode.

## Development

```sh
pnpm --dir packages/opencode-eryn build       # writes dist/index.js
pnpm --dir packages/opencode-eryn typecheck
pnpm --dir packages/opencode-eryn test        # node --experimental-strip-types --test
```

The build is library mode Vite. The output is one ESM file whose only imports are
`@opencode/plugin` and `node:*`; everything else is inlined. The bundle refers
to a bare `__ERYN_ORIGIN__` token, which Eryn replaces with a JSON string
literal for the origin that serves the file.