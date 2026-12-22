# Anima instant commands

> The repo's own chat brain in [`hub/`](../hub/README.md) already includes these commands. The patch scripts below are only for an older, separately installed hub.

Say or type it, and it's done in well under a second. No waiting on the AI.

"Hey Anima, play Espresso on Spotify", "pause", "next song", "volume 30", "open Discord", "close Notepad",
"remind me to stretch in 20 minutes", "what time is it". Anything that isn't a command goes to Anima's AI as before.

## Features
- **Local command lane** in front of the AI: plain sentence patterns, no model call, no tokens (5 to 110 ms measured).
- **Media and volume** through Windows media keys: works with any player.
- **Apps** matched against the Start menu: "open VS Code" finds Visual Studio Code; an open app is brought forward instead of started twice.
- **Spotify**: with Spotify connected (Web API, PKCE, Premium) "play X" starts the song itself; without it, Spotify's search for X opens.
- **Timers and reminders** saved to disk, so they survive a restart, spoken through Anima's one-voice queue.
- **Safe by default**: shut down, restart, sleep and emptying the recycle bin ask "are you sure?" first; games, Steam, Discord and Claude are never closed by voice.
- **Stop words**: "stop", "shh", "never mind" hush her at once.
- **Talk to Anima** button in every Animus section (`talkbtn.js`).

## Quick start
```powershell
node test-commands.mjs                       # 31 matcher checks, nothing runs
node commands.mjs match "play espresso on spotify"
node commands.mjs dry "open discord"         # what it would do, without doing it
node patch-hub.mjs "$env:USERPROFILE\kotone\hub"          # wire it into Anima's hub (idempotent, makes backups)
node patch-animus.mjs "$env:USERPROFILE\kotone\showcase"  # Talk button + Anima's section under Feed
node spotify.mjs login <your Spotify app Client ID>       # optional: redirect URI http://127.0.0.1:8791/callback
```
Settings: `kotone\commands.json` → `{ "enabled": true, "music": "auto", "confirmRisky": true }`.

## Set it up with Claude Code
Copy this into Claude Code on the PC:

```
Set up Anima instant commands from the claude-animus repo's anima-commands folder. Run node test-commands.mjs and
make sure all checks pass. Back up my Anima hub folder, then run patch-hub.mjs and patch-animus.mjs against my live
hub and Animus folders, and restart only the hub and the Animus server. Check GET /api/commands/test?text=open%20notepad
answers with a match. Then ask me whether I want Spotify connected; if yes, walk me through creating a Spotify app
with redirect URI http://127.0.0.1:8791/callback and run node spotify.mjs login <client id>.
```

## Files
| File | What it is |
| --- | --- |
| `commands.mjs` | Matcher and actions; CLI for tests |
| `spotify.mjs` | Spotify Web API (PKCE login, search, play) |
| `pc-tools.mjs` | PC tools for her chat brain (MCP over stdio, no dependencies): music, video, apps, volume, web, reminders; pre-approved so she acts at once |
| `rescue.mjs` | Claude Haiku rewrites a near-miss command into one the lane knows |
| `patch-ears.mjs`, `patch-ears2.mjs`, `test-gpu-ears.py` | Speech-to-text on the GPU, with a CPU re-read and a GPU vs CPU replay test |
| `talkbtn.js` | "Talk to Anima" header button for Animus |
| `patch-hub.mjs`, `patch-animus.mjs` | Idempotent installers for a live Anima/Animus |
| `test-commands.mjs` | Matcher tests |
