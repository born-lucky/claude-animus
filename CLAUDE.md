# CLAUDE.md: Claude Animus

This repo is Claude Animus: the Animus app (`showcase/`, one window over all Claude chats) and Anima, an anime VTuber who speaks every Claude Code reply on Windows. She also listens: the user can answer by voice (tap Ctrl, hold a key, or a wake word) and the reply goes back to the chat that spoke. It runs on the AIRI desktop app, Kokoro TTS, local Whisper speech to text and Claude Code hooks. Everything is local and free. Never ask the user for an API key.

## Layout
Internal file names (KotoneStage, kotone-*.js, avatar/Kotone.vrm, the "Kotone AIRI" shortcut) keep the project's first name; everything users read says Animus (the app) and Anima (the companion, renamable, "Hey Anima" always works).
- `claude-hook.mjs`: one hook script for Stop (final reply), PostToolUse (text Claude wrote between steps, read from the transcript, each message once), PermissionRequest (same, then "Press Allow.") and UserPromptSubmit (marks where the transcript ends). It POSTs `{text, source:{sid,cwd,entry}}` to `http://127.0.0.1:8765/say`. It must always exit 0 quickly and it uses no tokens.
- `bridge.mjs` (port 8765): queues replies and connects to AIRI's plugin websocket `ws://127.0.0.1:6121/ws`. The auth token comes from `%APPDATA%\ai.moeru.airi\server-channel-config.json`. The bridge sends `input:text`, then answers AIRI's `/v1/chat/completions` with the queued reply word for word (model `claude-relay`). It runs `inject/*.js` inside AIRI through `cdp.mjs` (DevTools port 9229) and serves `/kotone-dances.js`, `/status`, `/source` (which chat spoke last: terminal pid, app chat name, cloud link) and the settings page `/settings` (`settings.mjs`, `settings.html`, saved to `settings.json`).
- `voice_server.py` (port 8766): OpenAI-compatible `/v1/audio/speech` using kokoro-onnx, with models in `models/` and the voice in `voice.json`. It calls `bin/Duck.exe` and POSTs `secs\ntext` to KotoneStage.
- `native/KotoneStage.cs` (port 8768, compiled to `bin/`): shows and hides AIRI's window always-on-top, draws the subtitle pill, the "SENT FROM" tag and the round reply icon, owns the tray icon, the reply hotkey, tap-Ctrl / hold-to-talk / wake-word handling, game mode (`/game` is `1` while a full-screen game is in front: nothing shows, no keys are owned, lines are counted and told afterwards) and sending a reply to the chat that spoke (console typing for terminals, `claude --cloud <session> -p` for cloud sessions, else open the Claude app chat and paste). It re-reads `settings.json` every 2 s and plays `sounds/popup.wav`. Compile needs the WPF UIAutomation references (see install.ps1).
- `listen_server.py` (port 8769, same `.venv`): faster-whisper speech to text. `/talk` (ends on a pause), `/talk/stop`, `/hold/start`, `/hold/stop`, `/wake` (long poll), `/cancel`, `/state`, `/mics`. The mic is open only while one of those needs it.
- `scripts/bringup.ps1` + `native/ClaudePointer.cs` (port 8767) + `native/NeedW.cs`: on a PermissionRequest hook the chat's window is brought to the front and maximized; a ring is drawn only when the real Allow button is found with UI Automation.
- `native/AskWindow.cs` + `native/AskCard.cs` (part of ClaudePointer.exe): `/need` with `ask=<chat or project>` shows the question card. AskWindow keeps one tucked-away Edge app window on claude.ai (disabled, click-through, one pixel on screen because a fully off-screen page stops updating), reads it with UI Automation and types the user's answer there. It hands back any focus Edge takes, closes when a game starts or after 10 idle minutes, and re-reads the chat right before sending. AskExplain (same file as AskWindow) has a tool-less, hook-less `claude -p` rewrite the message in plain words for the card (cached per message; `explain.off` turns it off; the raw message shows if it fails). It only writes card text, never an answer. `GET /ask?name=` is the read-only test (`&plain=1` adds the explanation). `KOTONE_POINTER_PORT` runs a second copy for tests. Never add a path that sends without a real press.
- `native/KotoneWatch.cs` (`bin\KotoneWatch.exe`, started by the watchdog): voices chats that have no hook on this PC (claude.ai, cloud sessions, project chats). Every 1.5 s it reads the Claude app window, and a claude.ai tab showing in Edge or Chrome, through UI Automation: feeds named "Chat messages" or "Thread messages", articles named "Message N", text starting "Claude responded:". A new message is posted to `/say` with the chat's title as its source. It only sets a baseline when a chat is first seen or switched, and it skips a message when `logs\origins.log` shows that chat spoke by itself in the last 3 minutes (one spoken line covers one message). Setting `reader.enabled`; log `logs\watch.log`; `KotoneWatch.exe --dump` (compile with `/target:exe` to see output) prints what it can see. It cannot hear a chat that is not on screen. A cloud chat that calls `say.ps1` itself must call it before it posts, with `-From` set to its exact title, or the reply is said twice.
- `native/Duck.cs`: `Duck.exe down <level>` / `Duck.exe up`. State is kept in `%TEMP%\kotone-duck-state.txt`.
- `scripts/watchdog.ps1`: started at login by `scripts/start-watchdog.vbs`. It keeps 8765, 8766, KotoneStage, KotoneWatch, ClaudePointer and (when installed) the listening server alive, and restarts the bridge when AIRI restarts.
- `tools/hook-setup.mjs install|uninstall|status`: safely merges the hooks into `~/.claude/settings.json` and backs the file up first. Chats that were already open need a restart to load them.
- `tools/fix-vrm-license.mjs`: rewrites or prints the license meta of a VRM 1.0 file.

## Install (what to do when the user asks you to set this up)
1. Check prerequisites: `node -v` (>= 20) and `py -3 --version` (3.10 to 3.13). Install any that are missing with `winget install OpenJS.NodeJS.LTS` / `winget install Python.Python.3.12`. A new terminal may be needed after that.
2. Run `powershell -ExecutionPolicy Bypass -File install.ps1 -InstallAiri` from the repo root. It's idempotent, so re-run it after fixing anything.
3. Guide the user through the AIRI settings the installer prints (README "AIRI settings"). These are GUI clicks the user does in AIRI. Give them one step at a time:
   - Chat provider "OpenAI Compatible": base URL `http://127.0.0.1:8765/v1/`, key `local`. Consciousness model `claude-relay`.
   - Speech provider "OpenAI Compatible": base URL `http://127.0.0.1:8766/v1/`, key `local`. Speech model `kotone`, voice `kotone`.
   - Models: import `avatar\Kotone.vrm`.
4. Test with `powershell -File say.ps1 "Hi! It's me, Anima!"` and ask the user whether they can hear and see her.

## Troubleshooting checklist
- `curl http://127.0.0.1:8765/status`. If it fails, the bridge is down: see `logs/bridge.log` and start `scripts/start-bridge.vbs`. If it returns `"airi":false`, AIRI isn't running or the bridge needs a restart after AIRI restarted. Kill the node process whose command line has `bridge.mjs`, and the watchdog restarts it.
- `curl http://127.0.0.1:8766/v1/models`. If it fails, the voice server is down. Run `.venv\Scripts\python voice_server.py` in a terminal to see the error. Usually the model files are missing from `models/`.
- `curl http://127.0.0.1:9229/json`. If it fails, AIRI wasn't started with `--remote-debugging-port=9229`. Use the "Kotone AIRI" Start Menu shortcut. Never start AIRI with PowerShell `Start-Process`, because that causes an EPIPE crash. `explorer.exe "<shortcut.lnk>"` is fine.
- `curl http://127.0.0.1:8768/state`. If it fails, KotoneStage isn't running. Run `bin\KotoneStage.exe`, or re-run install.ps1 to recompile it.
- Voice but no audio from AIRI: the speech provider isn't configured in AIRI.
- Hook: `node tools/hook-setup.mjs status`.
- Other apps stuck quiet: `bin\Duck.exe up`.
- Voice replies: `curl http://127.0.0.1:8769/state` should say `idle`. If it fails, the speech packages are missing (re-run install.ps1 without `-NoListen`) or see `logs/listen.log`. The microphone is picked on the settings page.
- Reply went nowhere: see `logs/reply.log`. Background sending to cloud sessions needs `claude auth login` on this PC; that sign-in is the user's to do.
- AIRI's own chat bar pops up on Ctrl+Shift+A: move `spotlightShortcutAccelerator` in `%APPDATA%\ai.moeru.airi\app-options.json` to an unused combination and restart AIRI.

## Conventions
- Keep it Windows-only, no admin rights, and no paid services or API keys.
- Paths: resolve everything relative to the repo (`import.meta.url`, `$PSScriptRoot`, `__file__`). Never hard-code user folders.
- `inject/kotone-dances.js` is generated by `dances/bundle.py`. Don't hand-edit it.
- User settings live in `settings.json` (edited by the settings page; `settings.mjs` `sanitize()` checks the keys it knows and keeps unknown ones as saved, so add new settings there when they need checking), `voice.json` and `style.json`. Prefer changing those over code.
- Nothing may open by itself, take focus or own common keys while a full-screen game is in front. Keep on-screen UI and spoken asks minimal.
