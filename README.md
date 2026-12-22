<div align="center">

**English** · [日本語](README.ja.md)

<img src="media/animus-icon.png" width="96" alt="Claude Animus icon">

# Claude Animus

**One calm glass window over all your Claude chats, and Anima, an anime companion who reads every reply out loud and listens when you talk back.**

![Claude Animus: the feed](media/animus-hero.png)

[Download the latest release](https://github.com/born-lucky/claude-animus/releases/latest)

![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6)
![Claude Code](https://img.shields.io/badge/works%20with-Claude%20Code-D97757)
![100% local](https://img.shields.io/badge/100%25-local%20%26%20free-8BFF4A)
![MIT](https://img.shields.io/badge/code-MIT-blue)

</div>


> **Heads up (Dec 22):** the current download (v1.2.0) does not install correctly on a new PC: it can't find Python, and Anima stays silent. A fixed installer is coming soon. Please wait for it before installing.

> Claude Animus is a community project. It is not made by, endorsed by or affiliated with Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

---

Claude Animus has two parts that work together:

- **Animus**, the app. One white glass window that shows what every Claude chat and agent is doing, what needs you right now, what they made (images, pages, files), every new version in your projects, your reminders and habits, and your notes.
- **Anima**, the companion. When Claude Code finishes a reply, she pops up on the side of your screen and reads it to you with lip sync, with a subtitle pill under her. Tap Ctrl and answer out loud, and your words go straight back to the chat that spoke. Say "Hey Anima" any time. You can rename her.

It's **100% free and local.** There are no API keys and no cloud TTS. Claude Code sends replies through a hook, a small open-source voice model (Kokoro) runs on your CPU, and the 3D avatar is rendered by [AIRI](https://github.com/moeru-ai/airi).

## Features

- **Speaks every Claude Code reply.** Markdown, code blocks and links are cleaned up so they sound natural. She also says what Claude writes between its steps, not only the last message.
- **Talk back by voice.** While she is on screen, tap Ctrl and just talk. Tap Ctrl again and it is sent. You can also hold a key to talk, or say a wake word ("Hey Anima", plus her new name if you rename her). Speech to text runs locally with Whisper on your CPU.
- **Or type.** Click the small reply icon under her (or press Ctrl+Alt+R) and type. Enter sends.
- **Replies go to the right chat.** A "SENT FROM" tag shows which chat is talking. Terminal chats get your answer typed into their own console in the background. Claude app chats are opened and answered for you.
- **Hears chats that have no hook.** Chats on claude.ai, cloud sessions and project chats run off your PC, so no hook fires for them. A tiny reader watches the Claude app (and a claude.ai tab showing in Edge or Chrome) and has her say each new reply. It only reads what is already on screen: no AI, no tokens.
- **A sit-rep card for what needs you.** When a chat asks for permission, an icy glass card shows at the top of your main monitor. It says what the chat wants, gives the steps, and lists what else is waiting. Click **Approve** and the cursor presses Allow for you, once. You can also pick **Deny**, **Open it** or **Later**. Nothing moves your windows. Only a real click from your own mouse counts, and an agent's click is refused. It is a local hook, so it uses no AI and no tokens.
- **Know who each agent is.** Every agent in Animus wears a profile picture, a name and a role. Make sets of the people or characters your agents are named after; an agent named "Captain Nova: research" picks up Nova's picture and role by itself, and Customize lets you rename any agent, pick its profile, upload a picture, give it a colour and a note. Changes show live everywhere.
- **Claude Cursor: Claude's own pointers.** Every Claude chat and agent gets its own colored, named cursor to see the screen, click, type and scroll while you keep yours. Game safe, never types into the wrong window. See [claude-cursor/](claude-cursor/README.md).
- **Animus: one app for all of it.** Outputs feed, a git **Changes** feed with auto-named versions and who made them (drag any version to Anima to ask about it), Studio and the Anima chat in one white glass window. See [showcase/](showcase/README.md).
- **Anima Studio: every worker, every project.** One hub to see, start, stop and talk to the Claude workers in all your projects, with a task board per project. Say "get ready for it" in a project to set it up. See [anima-studio/](anima-studio/README.md).
- **Real tools for every agent.** One small MCP server turns speaking, asking for you, the health check, showing outputs, safe installs and Claude Cursor into tools that show up in every Claude chat's tool list, so agents use them without being told. See [anima-tools/](anima-tools/README.md).
- **Fixes itself and learns.** Skills make every Claude chat use these tools on its own. `doctor.ps1` checks every piece and repairs what it can. An optional nightly job turns your corrections into proposed skill fixes. See [self-repair/](self-repair/README.md).
- **Lip sync that follows the real voice.** `anima-lipsync/` moves an avatar's mouth with the sound another program plays, phoneme by phoneme, all on your PC. Any voice program can connect to it ([how it works](anima-lipsync/README.md)).
- **Game mode.** While a full-screen game is in front she stays hidden and silent, owns no keys, and counts what came in. When you leave the game she catches you up.
- **Settings page.** Voice, monitor, size, talk keys, wake word, game mode and more at `http://127.0.0.1:8765/settings`, or from the tray icon.
- **Answer waiting chats on the pop-up card.** When a chat needs you, the card shows its exact question, which chat and project it is from, a plain explanation of what it needs, and a box to type your answer. Nothing is sent until you press Send, and nothing is sent if the chat moved on. "Sign here" works for PDFs and images too.
- **Your own avatar.** Import any VRM avatar from the tray menu or one command, or let Claude Code walk you through making one in VRoid Studio. See [Your own Anima](#your-own-anima).
- **New avatar app (preview).** She stands on the glass chat box, can be grabbed and pulled, dances, and leaves by herself when it is quiet. See [avatar-app/](avatar-app/).
- **Pops up only while talking.** A full-body avatar appears always-on-top on the side of your monitor with a sparkle "materialize" effect, then dissolves away.
- **Subtitle pill.** A rounded, dark, glassy subtitle box sits under her, and the words pop in as she speaks.
- **Lip sync and life.** She sways, nods, gestures with her free hand and keeps a happy face.
- **Moods.** If a reply thanks you or is happy, she dances one of 13 motion-captured dances (CMU mocap: salsa, lindy hop, charleston, macarena...). If a reply apologizes, she shows a sad pose.
- **"Meow Energy" can.** She holds an original, procedurally drawn energy-drink can prop. You can turn it off.
- **Cute pop-up chime** when she appears.
- **Audio ducking.** Other apps (music, videos) get quieter while she talks and come back afterwards.
- **Casual speech style.** "gonna", "lemme" and fewer "I"s, all configurable.
- **Stream-ready.** Capture her window in OBS or Streamlabs.

## Requirements

| | |
|---|---|
| OS | Windows 10 or 11 (no admin rights needed) |
| [Claude Code](https://claude.com/claude-code) | installed and logged in (Claude Animus uses your existing login, no API key) |
| Node.js | 20 or newer (`winget install OpenJS.NodeJS.LTS`) |
| Python | 3.10 to 3.13 (`winget install Python.Python.3.12`) |
| [AIRI](https://github.com/moeru-ai/airi/releases) | the free desktop VTuber app (the installer can download it for you) |
| Disk | about 2.5 GB (AIRI + voice model + speech-to-text model + Python packages) |
| Microphone | only for voice replies. Skip them with `install.ps1 -NoListen`. |
| GPU | any GPU that can run a 3D window. The voice runs on the CPU. |

## Quick start

**Easiest:** download `ClaudeAnimus-*-windows.zip` from the [latest release](https://github.com/born-lucky/claude-animus/releases/latest), unzip it to a folder you keep (for example `%USERPROFILE%\claude-animus`), and double-click **Install Claude Animus.cmd**.

**Or with git:**

```powershell
git clone https://github.com/born-lucky/claude-animus "$env:USERPROFILE\claude-animus"
cd "$env:USERPROFILE\claude-animus"
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoAiri
```

The installer sets up Anima (voice, avatar, hooks) and then the Animus app (Start menu: **Animus**). Add `-NoAnimus` to skip the app.

The double-click installer uses Anima's own avatar app (Start menu: **Anima**), so there is nothing else to set up: just use Claude Code. If you prefer the older AIRI setup, run `install.ps1 -InstallAiri` instead and do the one-time [AIRI settings](#airi-settings).

## What works on a new PC

This release is what runs on the developer's PC, packaged for everyone. Some parts still lean on things that only that PC has:

- **Works out of the box:** reading Claude Code replies aloud (Kokoro voice), talking back by voice or keyboard, the glass chat box, the avatar app with your own VRM avatar, dances, Claude Cursor, the sit-rep and question cards, Animus (feed, changes, history, settings), game mode, the self-repair doctor.
- **Needs extra setup:** lip sync from the real voice needs a voice program that sends its audio to Anima (see `anima-lipsync/`); without one she mimes from the text. Answering cloud chats from the card needs Microsoft Edge signed in to claude.ai.
- **Anima's chat brain** (`hub/`, port 8770) is included, so Talk in Animus and her instant commands work. She thinks with Claude Code on your own login, so each message to her uses a little of your Claude usage (instant commands use none). Voice and hearing are English only.
- **Not tested yet:** a full install on a fresh PC, and the chat brain on a PC other than the developer's. If something fails, paste the error into Claude Code; [`CLAUDE.md`](CLAUDE.md) tells it how to fix the common problems.

## Your own Anima

Anima can wear any **VRM** avatar, the standard format for VTuber models.

- **Import one you have:** right-click Anima's tray icon > **Import avatar (.vrm)…**, or run
  `node avatar-app\import-avatar.js "C:\path\to\you.vrm"`. She swaps to it at once, and
  **Use the default avatar** in the same menu brings the original back. The file is checked first and copied
  into `%USERPROFILE%\kotone\avatar`, so the original can move.
- **Make your own:** [VRoid Studio](https://vroid.com/en/studio) is free and exports VRM directly
  (File > Export > VRM 1.0). Claude Code can walk you through it step by step (see the prompt below).
  Models from Blender or Unity become VRM with the VRM add-on for Blender or UniVRM.
- Avatars from VRoid Hub or Booth carry their own licence. Check that it lets you use the model this way.

## Set it up with Claude Code

Let Claude Code do the whole install for you. Open a terminal, run `claude`, and paste this:

```text
Please install Claude Animus (the Animus app and Anima, my desktop companion) on this Windows PC.
1. Clone https://github.com/born-lucky/claude-animus into %USERPROFILE%\claude-animus (git pull if it is already there).
   Read CLAUDE.md and avatar-app/README.md before you start.
2. Check that Node.js 20+ and Python 3.10-3.13 are installed. If not, install them with winget
   (OpenJS.NodeJS.LTS, Python.Python.3.12) and tell me if I need to open a new terminal.
3. Run: powershell -ExecutionPolicy Bypass -File install.ps1 -NoAiri
   Wait for it to finish and fix any errors it reports.
4. Set up Anima's avatar app: run npm install in avatar-app, then node avatar-app\test\test-unit.mjs,
   then build the glass box with powershell -ExecutionPolicy Bypass -File avatar-app\glass-box\build.ps1.
   Back up any bridge.mjs, settings.mjs, listen_server.py or KotoneStage.exe I already have before replacing them.
5. My avatar. Ask me which one I want, then do it:
   a) Keep the default Anima (avatar\Kotone.vrm). Nothing to do.
   b) Import my own: ask me for the path of my .vrm file, then run
      node avatar-app\import-avatar.js "<path>"  and show me what it prints. If my file is .fbx, .glb or
      .pmx, explain how to turn it into a .vrm (Blender + the VRM add-on, or Unity + UniVRM), step by step.
   c) Make a new one with me: walk me through VRoid Studio (free, from vroid.com) one small step at a time:
      face, hair, outfit, then File > Export > VRM 1.0. Wait for me after each step. Then import it as in b).
   Remind me to check the avatar's licence if I didn't make it myself.
6. Start Anima: cd avatar-app and npm start. Ask me whether I can see her standing on the glass box.
7. Test her voice with: powershell -File say.ps1 "Hi! It's me, Anima!" and ask me whether I can hear her.
   Open Animus from the Start menu and check that its window shows up.
   If anything fails, follow the Troubleshooting section in CLAUDE.md.
8. Run: powershell -ExecutionPolicy Bypass -File self-repair\install.ps1 (skills + health check),
   then powershell -File doctor.ps1 and show me the result.
```

The repo's [`CLAUDE.md`](CLAUDE.md) explains the project to Claude Code: how it fits together, how to install it, and how to fix each common problem. So you can also ask Claude Code things like *"Anima isn't talking, fix it"* or *"put Anima on my left monitor"*.

## How it works

```
Claude Code ──hooks──▶ claude-hook.mjs ──POST /say──▶ bridge.mjs (:8765)
                                                            │  nudges AIRI over its plugin websocket (:6121)
                                                            ▼
                     AIRI asks its "LLM" (= the bridge, OpenAI-compatible /v1) ◀── returns Claude's reply verbatim
                                                            │
                     AIRI asks its "TTS" (= voice_server.py :8766, Kokoro) ──▶ audio + lip sync
                                                            │
                     voice_server ──▶ KotoneStage.exe (:8768): show AIRI's window + subtitle pill
                                  ──▶ Duck.exe: lower other apps' volume while she speaks
bridge.mjs ──CDP (:9229)──▶ inject/*.js inside AIRI: talk motion, can prop, dances, sparkle effects

You ──Ctrl / wake word / reply icon──▶ KotoneStage ──▶ listen_server.py (:8769, Whisper) ──▶ text
                     KotoneStage ──▶ the chat that spoke (terminal console, Claude app, or `claude --cloud`)
Claude Code ──PermissionRequest hook──▶ scripts/bringup.ps1: bring that chat's window up
```

| File | What it does |
|---|---|
| `claude-hook.mjs` | Claude Code hook (Stop, PostToolUse, PermissionRequest, UserPromptSubmit). It sends replies and in-between messages to the bridge and never blocks Claude. |
| `bridge.mjs` | Queues replies, poses as AIRI's LLM, picks moods, injects scripts via CDP |
| `voice_server.py` + `voice.json` | OpenAI-compatible `/v1/audio/speech` using Kokoro with a voice blend |
| `native/KotoneStage.cs` | Shows and hides AIRI's window (always on top), draws the subtitle pill, the reply icon and the tray menu, handles talk keys, game mode and sending replies |
| `listen_server.py` | Local speech to text (faster-whisper): tap to talk, hold to talk, wake word. The mic is open only while one of those needs it. |
| `settings.mjs`, `settings.html` | The settings page served by the bridge. Saves `settings.json`. |
| `native/KotoneWatch.cs` | Reads new Claude replies from the Claude app or a claude.ai tab (Windows UI Automation) for chats that have no hook, and posts them to the bridge |
| `native/AskWindow.cs`, `native/AskCard.cs` | When a chat waits on your answer, the card shows the question itself, the chat and project it is from, and a box to type in. Enter or Send sends it to that chat without opening it. It reads the chat through a background page that uses your Edge sign-in to claude.ai |
| `scripts/sign.ps1`, `scripts/sign.py` | "Sign here" on the card: draw your signature once, and it goes onto a copy of that one PDF or image, then the drawing is deleted (needs `pip install pypdfium2 pillow`) |
| `scripts/bringup.ps1`, `native/ClaudePointer.cs` | Sit-rep card with Approve / Deny / Open it / Later when a chat needs you; Approve presses the real Allow button only on your own click (logged to `approvals.log`) |
| `native/Duck.cs` | Per-app volume ducking (Windows Core Audio) |
| `inject/kotone-*.js` | Runs inside AIRI: life/talk layers, the can prop, mood dances, the dance clips |
| `scripts/watchdog.ps1` | Keeps the bridge, voice, stage, pointer and listening server running. It restarts the bridge when AIRI restarts. |
| `say.ps1` | Makes her say anything: `.\say.ps1 "Build passed!"` |
| `settings.json`, `voice.json`, `style.json` | Your settings (see Customization). `settings.json` is created when you first save the settings page. |

## Manual setup

If you'd rather not run `install.ps1`, here is what it does:

1. Install **AIRI** from https://github.com/moeru-ai/airi/releases (the Windows setup `.exe`).
2. In the repo folder: `npm install`
3. Set up the voice server:
   ```powershell
   py -3.12 -m venv .venv
   .venv\Scripts\python -m pip install -r requirements.txt
   ```
   Then download `kokoro-v1.0.onnx` and `voices-v1.0.bin` into `models\` (links in [`models/README.md`](models/README.md)).
4. Compile the helpers with the C# compiler that ships with Windows:
   ```powershell
   $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
   mkdir bin
   $wpf = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF"
   & $csc /target:winexe /out:bin\KotoneStage.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Management.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" native\KotoneStage.cs
   & $csc /target:winexe /out:bin\ClaudePointer.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" native\ClaudePointer.cs native\AskWindow.cs native\AskCard.cs
   & $csc /target:winexe /out:bin\Duck.exe native\Duck.cs
   ```
5. Make a shortcut to `airi.exe` with the argument `--remote-debugging-port=9229`. Always start AIRI from this shortcut.
6. Start `scripts\start-watchdog.vbs`. To start it at login, put a shortcut to it in `shell:startup`.
7. Add the hooks with `node tools\hook-setup.mjs install`. It backs up `%USERPROFILE%\.claude\settings.json` first and adds `claude-hook.mjs` on Stop, PostToolUse, PermissionRequest and UserPromptSubmit, and `scripts\bringup.ps1` on PermissionRequest and Notification. Open chats need a restart to load them.
8. Do the AIRI settings below.

## AIRI settings

You only do this once. Open AIRI's **Settings** (the gear icon). Menu names can differ slightly between AIRI versions.

| Where | Setting | Value |
|---|---|---|
| Providers → Chat → **OpenAI Compatible** | Base URL | `http://127.0.0.1:8765/v1/` |
| | API key | `local` (anything non-empty) |
| Modules → **Consciousness** | Provider / Model | OpenAI Compatible / `claude-relay` |
| Providers → Speech → **OpenAI Compatible** | Base URL | `http://127.0.0.1:8766/v1/` |
| | API key | `local` |
| Modules → **Speech** | Provider / Model / Voice | OpenAI Compatible / `kotone` / `kotone` |
| **Models** | VRM model | import `avatar\Kotone.vrm` and select it |

AIRI doesn't need a real LLM because the bridge hands it Claude's reply word for word.

## Customization

All of these are plain files in the repo folder. Most changes apply to the next reply.

- **Voice: `voice.json`**
  ```json
  {"mix": {"af_heart": 0.5, "af_bella": 0.3, "af_nicole": 0.2}, "pitch": 1.06, "speed": 1.05, "duck": true, "duck_level": 0.08}
  ```
  `mix` blends [Kokoro voices](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) by weight. `pitch` and `speed` are multipliers. `duck_level` is how loud other apps stay (0.08 = 8%). To hear a few blends side by side, run `.venv\Scripts\python tools\voice_samples.py`.
- **Speech style: `style.json`.** `simplify` turns on casual contractions. `extra_chance` (0 to 1) sometimes adds one of the `open_lines` or `close_lines`, and never twice in a row.
- **Almost everything else: the settings page.** Open `http://127.0.0.1:8765/settings` (or the tray icon). Monitor, side and size, subtitles, the reply hotkey, tap Ctrl to talk, hold-to-talk key, wake word and her wake name, microphone, game mode, chime, ducking, dances and the can prop. It saves `settings.json` and most changes apply within two seconds.
- **Bring-up: `settings.json` → `"bringup": { "enabled": true, "mode": "card", "monitor": "same", "highlight": true }`.** `"mode": "force"` brings back the old behaviour, which pulls the chat window to the front. `"monitor": "left"` always brings the window to your leftmost monitor. `"highlight": false` turns off the ring on the Allow button.
- **Moods and dances.** To change what triggers them, edit `mood()` in `bridge.mjs`. The dance clips are in `inject/kotone-dances.js` (charleston, charleston2, chicken-dance, dancing-bear, expressive, lambada, lindy-hop, macarena, peekaboo, salsa, salsa2, wave, whirl). To add more from the CMU database, see `dances/`.
- **Pop-up chime: `sounds/popup.wav`.** Drop in any WAV you like, or run `python tools/make_popup.py` to regenerate the default one. Mute it on the settings page.
- **Your own avatar.** Import any VRM into AIRI. The dances and can prop target standard VRM humanoid bones. The can prop attaches to the `J_Bip_R_Hand` bone, which VRoid models have.
- **Say anything:** `.\say.ps1 "Deploy finished!"`. This is handy in scripts and CI notifications. Add `-From "chat name" -Link "claude://claude.ai/code/session_<id>"` and your reply goes back to that chat.

## Talking back

| How | What happens |
|---|---|
| Tap **Ctrl** while she is on screen | She listens. Stop talking and she shows what she heard for 3 seconds, then sends. Tap Ctrl again to send at once. Ctrl+C, Ctrl+click and so on never trigger it. |
| Hold **Right Ctrl** (changeable) | The mic is open only while the key is down. Let go to send. |
| Say **"Hey Anima, ..."** | Wake word, off by default. The mic stays open on your PC and everything that does not start with the wake word is thrown away unread. |
| Click the reply icon, or **Ctrl+Alt+R** | Type instead. Enter sends, Esc cancels. |

Where the reply goes: terminal chats get it typed straight into their console, in the background. Chats with a cloud session are sent with `claude --cloud <session> -p` when Claude Code on this PC is signed in to claude.ai (`claude auth login`), also in the background. Otherwise the Claude app is opened on that chat, the reply is pasted and sent, and the window you were in comes back to the front. If the chat can't be found, the reply is only copied to the clipboard and never pasted into the wrong place.

Nothing leaves your PC for speech to text. During a full-screen game all of this is off.

## Streaming with OBS / Streamlabs

1. Add a **Window Capture** source and pick `[airi.exe]: AIRI`. Set capture method to *Windows 10 (1903 and up)* and turn on *Allow transparency* or *Capture with alpha*, so only Anima shows over your scene.
2. Anima only appears while she talks. If you want her on screen all the time, keep AIRI's window open yourself and pick a monitor you don't capture on the settings page.
3. To show the subtitles on stream, add a **Window Capture** of `KotoneStage`, or a Display Capture cropped to the subtitle area.
4. The bridge can also feed a browser-source overlay. Start it with `KOTONE_OVERLAY=1`, and `GET http://127.0.0.1:8765/next` returns each new line as JSON.

## Troubleshooting

| Problem | Fix |
|---|---|
| AIRI crashes right away with **EPIPE** | Don't start `airi.exe` from PowerShell `Start-Process` or a terminal. Use the **Kotone AIRI** Start Menu shortcut, which also adds `--remote-debugging-port=9229`. |
| She shows up but **no voice** | AIRI's speech provider isn't set up. Redo steps 3-4 of [AIRI settings](#airi-settings). Check the voice server: open `http://127.0.0.1:8766/v1/models` in a browser. |
| Nothing happens after a Claude reply | Run `node tools\hook-setup.mjs status`. Check `http://127.0.0.1:8765/status`: `"airi": true` means the bridge is connected. Look in `logs\bridge.log`. |
| It worked, then stopped after **AIRI restarted** | The bridge must reconnect to the new AIRI. The watchdog does this within about a minute. To do it right away, end the `node` process running `bridge.mjs` and the watchdog restarts it. |
| She talks but **never appears**, or no dances or can | AIRI wasn't started with `--remote-debugging-port=9229`. Close it and reopen it from the Kotone AIRI shortcut. |
| Wrong monitor or side | Change it on the settings page (`http://127.0.0.1:8765/settings`). |
| Ctrl or the wake word does nothing | Check `http://127.0.0.1:8769/state` (should say `idle`). If it does not answer, the speech packages are missing: re-run `install.ps1` without `-NoListen`. Pick your microphone on the settings page. Look in `logs\listen.log`. |
| A pop-up of AIRI's own chat bar appears on Ctrl+Shift+A | That is AIRI's built-in Spotlight shortcut. Change `spotlightShortcutAccelerator` in `%APPDATA%\ai.moeru.airi\app-options.json` to a combination you never press, then restart AIRI. |
| No bring-up, or no in-between messages | Hooks load when a chat starts. Run `node tools\hook-setup.mjs status`, then restart the chat. |
| Other apps stay quiet | Run `bin\Duck.exe up`. The watchdog also does this automatically after 90 s. |
| `install.ps1` can't find Python | Install Python 3.12 from python.org or winget, not the Microsoft Store stub, then open a new terminal. |
| Voice is slow the first time | Kokoro loads its model when the voice server starts (around 5-10 s). After that it's fast. |

Logs are in `logs\`: `bridge.log`, `watchdog.log`, `listen.log`, `reply.log`, `bringup.log` and `origins.log`.

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1          # hook, shortcuts, processes
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -Purge   # also delete node_modules, .venv, models, bin
```

## Contributing

Ideas, fixes and avatars are welcome, in English or Japanese. See [CONTRIBUTING.md](CONTRIBUTING.md) ([日本語](CONTRIBUTING.ja.md)). Japanese voice and listening are the biggest gap.

## Credits & licenses

- **Code:** MIT. See [LICENSE](LICENSE).
- **Avatar** (`avatar/Kotone.vrm`): an original character made in VRoid Studio. Its embedded VRM 1.0 license metadata was set with [`tools/fix-vrm-license.mjs`](tools/fix-vrm-license.mjs) to the [VRM Public License 1.0](https://vrm.dev/licenses/1.0/) with these terms:
  - avatar use by **everyone**
  - **personal non-profit** use
  - **credit required**
  - redistribution **allowed**
  - modification and redistribution of modifications **allowed**
  - author: "Kotone project contributors"
- **Dances:** CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), created with funding from NSF EIA-0196217. BVH conversion by Bruce Hahne (cgspeed.com).
- **AIRI** by Moeru AI (MIT). It isn't bundled; you install it yourself.
- **Kokoro-82M** (Apache-2.0) and **kokoro-onnx** (MIT).
- "Meow Energy" is an original design made for this project and isn't affiliated with any brand.

Full details are in [THIRD_PARTY.md](THIRD_PARTY.md).
