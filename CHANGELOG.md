# Changelog

## 1.3.1 (2026-12-22)

- Animus: change Anima's avatar by uploading a .vrm (Change avatar in her room, Upload .vrm in Settings, or drop the file on the window). She changes on the desktop and in Animus at once; Undo and Go back put the old one back.
- Fix: Anima's app could stop with "A JavaScript error occurred in the main process" (EPIPE) when it had no console to write to. It now only writes its log file then.
- The installer now also sets up Claude Cursor (every Claude chat gets its own pointer; the watchdog keeps it running) and Anima's tools for Claude chats (speak, ask for you, show results, use the cursor). Skip both with -NoCursor. Uninstall removes them, and an update points them at the new folder.
- Anima opens your installed games by name on any PC (Steam with every library folder, and Epic), and Start-menu apps. "Connect Spotify" opens a short local setup page (Spotify needs Premium for this; free accounts play on YouTube Music).

## 1.3.0 (2026-12-22)

- The installer sets up and starts only Anima's own avatar app. It no longer looks for, downloads, starts or mentions the external VTuber app older versions used, and the bridge no longer needs its package.
- Fix: on a new PC Anima stayed in test mode and never said Claude's replies. The avatar app now reads its settings from the install folder, takes each reply from the bridge and speaks it with the local voice.
- Updating: running the new installer stops an older install (in this folder or another one), removes its old shortcuts and switches it over. It only stops programs that run from those folders.
- The installer installs Node.js and Python with winget when they are missing, instead of stopping.
- Start menu "Anima" starts everything again; one watchdog runs at a time. Reading every chat aloud stays off unless you turn it on.
- Fresh Windows installs now work end to end (tested in a clean Windows Sandbox, and updating from 1.2.0): the installer finds Python under Windows PowerShell, uses winget's own source, unpacks Electron itself when its npm step stops early, adds the Visual C++ runtime to the voice packages when Windows lacks it, and starts everything with `bin\AnimaStart.exe` instead of VBScript (which new Windows may not have).
- Anima is drawn even where 3D fails at first (virtual machines, remote desktop, old drivers): the avatar app tries the next drawing method and remembers the one that works (`avatar-graphics.json`). The Animus window opens in Edge when WebView2 is missing.
- The microphone is off until you turn listening on, the glass box reads its settings from the install folder, the avatar app's test hook only works in test mode, and calendar sync is off until you turn it on.
- Uninstall stops everything that runs from its folder and removes Animus too.
- New `native/AnimaSpot.cs` marks where the glass box stands; `avatar-app/glass-box/` is gone (the root files are the current ones).

## 1.2.0 (2026-12-22)

- Anima's chat brain (`hub/`): Talk in Animus, her chat panel, instant commands, "what needs me" digests of all your Claude chats, sending a message to another chat for you, and spoken updates when a chat needs you or finishes. It runs Claude Code on your own login (no API key). The watchdog starts it on port 8770.

## 1.1.1 (2026-12-22)

- Fix: typing on the question card could go nowhere when a second chat asked at the same moment. New questions now join as "2 of 2", an answer never waits behind a page that is still loading, and a press that doesn't go through says why and keeps your text.
- The card shows an open decision card with its choices even when Claude wrote more after it.
- Japanese README and contributing guide, and issue forms in English and Japanese. Voice, listening and the app itself are still English only.
- Fix: the Animus installer and uninstaller keep Japanese and other non-English text in Claude Code's `settings.json` intact.

## 1.1.0 (2026-12-22)

- Import your own avatar: any VRM 0.x or 1.0 file, from the tray menu, `avatar-app/import-avatar.js` or `POST /import`. She swaps without a restart; "Use the default avatar" goes back. The setup prompt can also walk you through making one in VRoid Studio.
- The Anima avatar app is now the latest build from the development PC: lip sync from the real voice (`voicefeed.js`, `ui/voice.js`), a wider glass box (at least 520 px, up to 5 lines before paging), and about 30 dance and gesture clips in `avatar-app/motions`.
- `install.ps1 -NoAiri` skips AIRI without asking, for setups that use the avatar app.
- Known limits: lip sync is English only and the worst 5% of sounds are still about 100 ms off (144 ms on unseen lines). A clean-PC install of this version has not been tested yet.

- Lip sync for a voice played by another program (`anima-lipsync/`): the mouth follows the sound that is really heard, phoneme by phoneme. Any voice program can connect with five small messages; a Python sender, a terminal demo, tests and measured results are included.
- Anima acts from conversation: her chat brain (now Sonnet 5.6) has pre-approved PC tools for music, videos, apps, volume, web and reminders. "Find me a cute cat video" opens one in about a second.
- Animus updates itself while its window is open: it refreshes in place when you are idle, or shows a small Refresh bar when you are busy. Before, an open window kept showing the old version.
- Animus History (Feed > History): every change by area, any older version to look at safely, use, and put back.
- Animus "Needs you" now covers every chat, cloud ones too, with the question on the card and an Answer button.
- Anima's most used settings are inside Animus's Settings.
- Fixes: see-through overlays no longer hold back result cards; the health line answers at once; the close button is back on the header row; Dark is solid in the app window, so its text stays readable.
- Habits: after a missed day she asks a little earlier and takes the blame herself. Test copies never read the real calendar.
- Anima music: "play my X playlist" finds and starts the playlist, "what's playing" names the song from the browser tab, and a new song replaces the old music tab instead of stacking tabs. Repeated requests skip the search.
- Answer waiting chats on the pop-up card: it shows the whole question, which chat and project it is from and any choices, with a box to type your answer. It never opens the chat, only your own press or Enter sends, and nothing is sent if the chat has moved on. Several waiting chats become "1 of 5". Needs Edge signed in to claude.ai.
- Fix: the card now shows the exact question as its headline. In a fresh chat it could show the list of edited files instead. Suggested answers in the chat become buttons, and a chat that asked nothing says so.
- The card explains itself like a person would: what the chat is, what it needs and why, and what happens after you answer, in a few plain sentences, with the chat's own question under them and the full message one press away. Claude Code on your PC writes it, which uses a little of your usage once per message; put a file named `explain.off` beside `ClaudePointer.exe` to turn that off.
- "Sign here" on the card (`scripts/sign.ps1`) for PDFs and images.
- Fix: the installer compiles ClaudePointer with the UI Automation references it needs.
- Avatar: grab single fingers; a towed arm or leg stays the pull point (her body follows it on a rope from the shoulder or hip); sparkle appear and vanish; she gets upset when clicked or towed a lot and dizzy when you circle her; lower memory use; offline lip sync (`avatar-app/ui/lipsync`).
- Glass box: a Copy button with its own label, "Part 2 of 2" with arrows for long lines; the typing box closes with the history or a click elsewhere and keeps unsent words as a draft; the box stays with her and leaves with her; it fades with her own effect. The Talk page in Animus can copy too.
- Anima avatar app (`avatar-app/`): she stands on the glass box, can be grabbed and pulled, looks at you while she talks, dances, and leaves with the box when it is quiet. The new box has a full history, chat names and direct reply.
- Fixed: a message typed or spoken to a chat that has ended no longer gets lost; it goes to Anima and the box says so.
- Fixed: background jobs are not read aloud and are never the reply target. Test copies of Animus never start calendar jobs.
- Instant commands run only from this PC's own programs and local pages, and never from lines another program sends. Added dance, wave and bow.
- Anima instant commands (`anima-commands/`): play, pause, next, volume, open or close apps, Spotify, timers, reminders, web search and more run in well under a second without the AI; risky ones ask first. Animus gets a Talk to Anima button and Anima's section moves up under Feed.
- Animus: agent profiles. Every agent gets a picture, name and role from your own profile sets, plus per-agent Customize (name, profile, picture, colour, note) and a Profiles library that shows who is wearing each profile right now. Agent pictures are rounded tiles now, not circles.

## v1.0.0 (Dec 19, 2026): first release as Claude Animus

- The project is now **Claude Animus**: the Animus app plus Anima, the companion who speaks your Claude replies.
- One installer for both: `install.ps1` (or double-click `Install Claude Animus.cmd`) now also installs the Animus app. `-NoAnimus` skips it.
- The default wake word is now "Hey Anima".
- Animus: Feed of every output, version and note; Find or do anything box; Mind with goals, to-dos, reminders and habits; Notes linked to Obsidian; Studio for every worker; Light and Dark themes.
- Anima: speaks every Claude Code reply with lip sync, listens when you answer (tap Ctrl, hold a key, wake word), sends your reply back to the chat that spoke, brings up chats that need you, stays quiet in full-screen games.
- Claude Cursor, anima-tools (MCP) and self-repair (doctor) ship in the same repo.
