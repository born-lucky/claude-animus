# Anima's chat brain (hub)

The hub is Anima's own conversation, on port 8770. It powers **Talk** in Animus and the chat panel, her instant commands (play music, open apps, timers and more, answered in well under a second without the AI), "what needs me?" digests of all your Claude chats, sending a message to another chat for you, and the "a chat needs you / is done" updates she says by herself.

She thinks with **Claude Code on your own login**: the hub runs `claude` locally with `persona.md` as her instructions. There's no API key, and it uses a little of your Claude usage for each message you send her. Instant commands use none.

## Run it

The watchdog (`scripts\watchdog.ps1`, started at login by the installer) starts it by itself. To start it by hand:

```powershell
node hub\hub.mjs
```

Then open `http://127.0.0.1:8770`, or use Talk in Animus. Check it with `curl http://127.0.0.1:8770/api/ping`.

## Files

| File | What |
|---|---|
| `hub.mjs` | the server: her conversation (one `claude` session she keeps), the event stream, settings, voice |
| `persona.md` | who she is and how she answers. Edit it to change her. Her name comes from `settings.json` `assistant.name` |
| `chats.mjs` | reads your Claude chats (Claude app, terminals, cloud) and sends messages to them: `node chats.mjs brief` |
| `notify.mjs` | notices when a chat starts to need you or finishes |
| `commands.mjs`, `rescue.mjs` | the instant command lane (see `anima-commands/`) |
| `pc-tools.mjs` | her PC tools (music, videos, apps, volume, web, reminders) as an MCP server |
| `spotify.mjs` | optional Spotify connection: `node spotify.mjs login <client id>` |
| `cursor.mjs` | lets her use Claude Cursor (`claude-cursor/`) |
| `studio.mjs` | talks to Anima Studio if it is installed |
| `hub.html`, `hub.js`, `options.*` | the chat panel and its options |

Runtime files (`history.jsonl`, `hub.log`, `state.json` and others) stay in this folder and are ignored by git.

## Test without the AI

```powershell
$env:KOTONE_HUB_FAKE='1'; $env:KOTONE_HUB_PORT='18770'; node hub\hub.mjs
```

That gives canned replies and never starts `claude`. `GET /api/commands/test?text=open%20notepad` shows what an instant command would do without doing it.
