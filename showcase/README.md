# Animus Showcase

**See what your Claude chats make.** Images, videos, audio, web pages, PDFs and links pop up in a soft glass card the moment a chat makes them, and every one lands in a gallery you can browse, zoom, play and open.

![Animus Showcase feed](media/feed.png)

![Animus feed](media/feed.png)

Chat apps show an output as a small attachment, and after enough chats the previews stop appearing at all. Showcase gives every good output a proper stage, so you actually take it in.

## Features

- **Find or do anything.** The box at the top of the sidebar (or the `?` key) lists who needs you right now, every place in the app with one line on what it is for, and things to do. Type a sentence and it becomes *Remind me…*, *Ask Anima…* or *Search notes for…*. Arrow keys and Enter, Esc to close. Hover any sidebar place to see what it is for.
- **Board.** A gridded workspace for several things at once. Drag anything onto it (an output, a note, a version, a Claude chat, a to-do) or add a sticky note, a web page or the Anima chat. Each one opens as a window; the windows tile themselves and get smaller as you add more. *Make big* puts one large with the rest beside it, and dragging a window's bar onto another swaps them. The board is kept as you left it.
- **Pop-up card that never steals focus.** A small card slides into the corner with the image, a muted looping video, or a page preview. It never takes the keyboard, so typing or gaming is never interrupted. Hover to keep it, click to open.
- **Quiet during games.** While a full-screen game is in front nothing pops up; after the game you get one "3 new outputs while you played" card. (Uses the Anima stage's game flag on `:8768/game` when it's running.)
- **A feed of everything.** One timeline where everything is tracked: every output, plus new versions (commits), notes you wrote or edited, talks with Anima, worker events and daily usage. Newest at the bottom like a chat, grouped by day. Scroll up for history; videos play muted while they're on screen. Nothing gets lost.
- **Notes, linked to Obsidian.** The **Notes** section reads your Obsidian vault (search, tags, backlinks, today's daily note) and keeps Animus's own notes as plain markdown files in one folder of that vault, so both apps show the same files.
- **Save for later.** A Save button on every post (and on the pop-up card) puts it in the **Saved** feed.
- **Big glass gallery.** Wheel-zoom and drag for images (light or dark backdrop), full video and audio players with a live visualizer, pages and PDFs rendered in place, code and text with full contents, a filmstrip of everything, filters and search.
- **Knows where it came from.** Each output shows the chat that made it, its note, and a "Go to the chat" button.
- **One-click actions.** Open in its app, show the file in Explorer, copy the image or path, pin, remove.
- **Works with every kind of chat.**
  - Claude Code on your PC: a hook shows images, videos, pages and PDFs that Claude writes or renders, by itself.
  - Cloud chats: drop the file (plus an optional `<file>.json` with title/from/note/link/say) into an inbox folder.
  - Anything else: `show.ps1 <file>` or `POST http://127.0.0.1:8774/api/show`.
- **Soft glass chimes**, no beeps (CC0, see `ui/sounds/CREDITS.md`).
- Small: one Node script with no dependencies and a tiny WebView2 window.

<img src="media/peek.png" width="420" alt="The pop-up card">

## Requirements

Windows 10 or 11, [Node.js](https://nodejs.org) 18+, the WebView2 runtime (comes with Edge). Claude Code is optional (only for the automatic hook).

## Quick start

```powershell
git clone <this repo>
cd <repo>\showcase
powershell -ExecutionPolicy Bypass -File install.ps1
.\show.ps1 C:\path\to\any-image.png -Title "Hello" -From "My chat" -Say "Here is the new picture."
```

`install.ps1` downloads the WebView2 SDK from nuget.org, builds `host\AnimaShowcase.exe` with the C# compiler that ships with Windows, adds the Claude Code hook (backs up `~/.claude/settings.json` first; skip with `-NoHook`), adds **Animus Showcase** to the Start menu and Startup, and starts it. Open the gallery from the Start menu.

## Set it up with Claude Code

Paste this into Claude Code:

```
Install Animus Showcase from the showcase/ folder of this repo on my Windows PC:
1. Check that Node.js 18+ is installed; install it with winget if it is not.
2. Run: powershell -ExecutionPolicy Bypass -File showcase\install.ps1
3. Confirm http://127.0.0.1:8774/api/ping answers, then show a test image with showcase\show.ps1 so I see the pop-up card.
4. Ask me which monitor I want the card and gallery on (left, right or primary) and set it in the Startup shortcut's --monitor argument (start.ps1).
5. If I use cloud Claude chats that can write to a folder on this PC, add that folder to "inboxes" in showcase\showcase.json and restart with stop.ps1 then start.ps1.
6. Notes: call GET http://127.0.0.1:8774/api/notes/status. If I use Obsidian, show me the vaults it found and ask which one to use and what the Animus folder inside it should be called (default "Animus"); set it with POST /api/notes/vault {"id": "<vault id>", "folder": "<name>"} (or {"path": "<vault folder>"} if Obsidian does not list it). If I do not use Obsidian, skip this step. Never create, move or edit files in my vault yourself.
7. Open the app on the feed (GET /api/ui?do=open&section=feed) and check GET /api/timeline answers with "ok": true.
8. Ask me whether I want the mint or the icy accent and set "ui": {"accent": "mint" | "icy"} in showcase\showcase.json.
Tell me what you did in two lines.
```

## Sending outputs to it

| From | How |
| --- | --- |
| Claude Code (local) | Automatic: the `PostToolUse` hook on `Write` and `Bash` (files the command names that changed in the last 2 minutes). Names like `shot`, `test`, `tmp`, `debug` are skipped. |
| A cloud chat | Copy the file into `showcase\inbox\` or any folder listed in `"inboxes"` in `showcase.json`. Optional sidecar `<file>.json`: `{"title": "...", "from": "chat name", "note": "...", "link": "https://...", "say": "one short line"}`. The file is moved into the gallery. |
| PowerShell | `.\show.ps1 <file> [-Title] [-From] [-Note] [-Link] [-Quiet]` or `.\show.ps1 -Url https://...` |
| HTTP | `POST /api/show` with `{"path"` or `"url"` or `"text"` (a note post), `"title", "from", "note", "link", "quiet"}` |
| Control | `GET /api/ui?do=open`, `do=hide`, `do=latest` (e.g. from a voice assistant: "show me my outputs"). `do=open&section=notes` opens on a section. |

To tell your Claude chats about it, add a line like this to your `CLAUDE.md`:

```
When you make an image, video, page or other visual output, also show it: run showcase\show.ps1 <file> -Title "<short title>" -From "<this chat's name>" -Note "<one line>".
```

## Finished results: a card plus one spoken line

Give a result a `say` line (`-Say` in show.ps1, `say` in the POST body or the sidecar) and the avatar says it out loud the moment its card pops up, so you hear what just finished without reading the chat. Lines go through `say.ps1`, so only one voice speaks at a time. During a full-screen game nothing pops or speaks; the lines are held and spoken as one once the game ends. While she says it, the avatar walks over to the card on the card's monitor and goes back to her spot about 30 seconds later (if you drag her meanwhile, she stays where you put her; off with `"animaToCard": false`). A finished result pops up as a big card (740 x 540) for 25 seconds, with the avatar standing beside it; size and time are `bigPeekW`, `bigPeekH`, `bigPeekSeconds`, and `"bigResults": false` keeps the small card. Text results show their words on the card. Turn the spoken lines off with `"speakResults": false` in `showcase.json`.

The card and the app window use the monitor named in `showcase.json` `"monitor"`: `primary` (default), `left`, `right` or a screen index.

## It keeps itself up to date
An open Animus window notices when a newer version of it is installed. If you are not in the middle of something it refreshes in place (same section, same scroll, no sound, no window move) and says so in one line. If you are typing, watching or clicking, a small bar offers **Refresh** instead.

## History: every change to Animus, and any older version
**Feed > History** lists every change by area (UI, Look, Sounds, Window, Feed, Mind ...), newest first, each with a name such as `UI v19`. **See it** opens that version full size to look at: it cannot change anything while you do. **Use this version** makes it yours after a confirm; your current one is copied to `ui-backups\` first, and a **Put mine back** button stays on screen until you do.

Versions come from the git repo this folder is in. If you run a copy outside the repo, name it in `showcase.json` (`fetch` asks the remote for new commits at most every 10 minutes):

```json
"history": { "repo": "D:\\Code\\claude-animus", "sub": "showcase", "fetch": true }
```

## Needs you, from every chat
The **Needs you** list at the top of the Feed holds the Claude Code agents on this PC and every chat Anima's hub watches, cloud ones too, each with what it asks. **Answer** opens the question card so you can reply right there. Chats older than `"needs": {"maxDays": 7}` and ones that only stopped at a usage limit are left out.

## Anima's settings
**Settings** starts with what people change most about Anima: tell me when a chat needs me or finishes, read every message aloud, listen for the wake word, send when I pause, the chime, and how long she stays. They are saved to Anima's own `settings.json` the moment you change them; everything else in that file is left as it is.

## Changes (version history)

The **Changes** section is a history of what was made, across all your git repos: every commit as a card, newest at the bottom like the feed, plus a "Working now" card for each repo with uncommitted work and the worker events from any project's `.anima/log.jsonl`.

- **Version names.** Every commit gets a stable name such as `v14 · Glass Pill`: its number in that repo's history and a short title taken from the commit subject. Rename any of them; your names are never overwritten.
- **Best versions.** Star the ones worth keeping and filter to the starred.
- **Who made it.** Commits with a `Claude-Session:` or `Co-Authored-By: Claude ...` trailer show the model and a link back to the chat. "Not pushed" marks commits that are not on the remote yet.
- **Send to Anima.** Send one version, or two to compare, to the Anima chat hub or straight to a chat.

Which repos are shown is set by `"changes"` in `showcase.json` (defaults ship in `showcase.defaults.json`, your `showcase.json` wins):

```json
"changes": { "roots": ["D:\\Code"], "repos": [], "perRepo": 120, "cacheSeconds": 30, "aiNames": false, "workerLog": true }
```

`roots` are folders whose sub-folders are checked for a git repo (one level deep, plus a sub-folder named `repo`); when empty, the `Projects` folder in your home folder is used. `repos` adds single repos, as a path or `{"name": "...", "path": "..."}`. `aiNames: true` lets the `claude` CLI (if installed) suggest titles in the background, one at a time. Names and stars are kept in `names.json` and `stars.json` next to your other data. Git is only read, never written.

| Endpoint | What |
| --- | --- |
| `GET /api/changes?repo=&n=&before=&starred=1&q=&types=commit,working,worker` | The merged feed, newest first. `next` is the `before` value for the next page. |
| `GET /api/changes/repos` | One row per repo: branch, uncommitted count, ahead/behind, last commit. |
| `GET /api/changes/commit?repo=&hash=` | The diff of one commit (`hash=WORKING` for uncommitted work), capped at 200 KB. |
| `POST /api/changes/name` `{repo, hash, name}` | Rename a version (empty name = back to automatic). |
| `POST /api/changes/star` `{repo, hash, on}` | Mark or unmark a best version. |
| `POST /api/changes/send` `{items: [{repo, hash}], ask, chat}` | Send versions to Anima, or to one chat. |
| `GET /api/ui?do=open&section=changes` | Open the window on a section: `feed`, `saved`, `gallery`, `changes`, `studio`, `anima`, `usage`, `notes`. |

## Notes (Obsidian)

The **Notes** section shows your Obsidian vault next to Animus's own notes. Left: the vault, today's daily note, scopes (Animus notes, Recent, All) and tags. Middle: the note list and search. Right: the note, rendered, with its linked feed items, versions and chats, and its backlinks. **New note** writes a note; a Note button on any feed post or version starts one with that item linked. **Open in Obsidian** opens the same file there.

### What is written where

| What | Where | Notes |
|---|---|---|
| Notes you write in Animus | `<vault>\<folder>\<Title>.md` (`folder` is `Animus` unless you change it) | Plain markdown with a small frontmatter block (`created`, `updated`, `tags`, `animus-id`, `animus-links`) that Obsidian shows as Properties. Keys Animus does not know are kept as they are. Saved through a temp file and a rename, so a half-written note never appears. |
| A note you delete in Animus | `<vault>\<folder>\.trash\` | Moved, not erased. |
| "Add a line" on the Today card | Today's daily note, under a `## Animus` heading, as `- HH:MM text` | Only when the daily note already exists. Animus never creates it; it offers "Create today's note in Obsidian" instead. |
| The search index | `notes-index.json` next to `showcase.json` | Titles, short excerpts, tags and links of your notes. Stays on your PC, ignored by git, never logged. |
| Everything else in your vault | Not written | Read only. |

**The rule: Animus never writes outside its own folder in your vault.** Every other note is only read. The one exception is the daily-note line above, and only into a note that is already there. The server checks each path it is given: it must be relative, end in `.md`, contain no `..`, no drive letter and no leading slash, and resolve (after following links) to a place inside the vault; for a write, inside `<vault>\<folder>`. Anything else is refused with `outside-folder` or `bad-path` and nothing is written. Dot-folders (`.obsidian`, `.trash`, ...) and the folders in `ignore` are never read. If a note changed in Obsidian while you were editing it in Animus, saving answers "Changed in Obsidian" and you choose which text to keep.

Opening Obsidian uses an `obsidian://` link that the server builds itself; the page never sends one.

### Settings

Under `"notes"` in `showcase.json` (defaults ship in `showcase.defaults.json`, your `showcase.json` wins):

```json
"notes": { "vault": "", "vaultPath": "", "folder": "Animus", "ignore": ["attachments"], "dailyFolder": "", "dailyFormat": "YYYY-MM-DD", "maxFileKB": 512, "rescanMinutes": 5 }
```

| Key | Meaning |
|---|---|
| `vaultPath` | Absolute path of the vault folder. Wins over `vault`. |
| `vault` | A vault id from Obsidian's own vault list (`%APPDATA%\obsidian\obsidian.json`). Empty: the vault Obsidian has open. No vault found: the Notes page shows a picker. |
| `folder` | The one folder inside the vault that Animus writes to. |
| `ignore` | Folder names that are never indexed (dot-folders are always skipped). |
| `dailyFolder`, `dailyFormat` | Where daily notes live and how they are named. Empty: taken from the vault's own daily-notes settings, else `daily` and `YYYY-MM-DD`. |
| `maxFileKB` | Bigger notes are listed by name only; their text is not read. |
| `rescanMinutes` | How often the vault is checked again for changes the file watcher missed. |

Picking a vault on the Notes page (or `POST /api/notes/vault`) sets `vault` or `vaultPath` and `folder` for you.

| Endpoint | What |
|---|---|
| `GET /api/notes/status` | Is a vault set, which vaults exist, the index state, today's daily note. |
| `POST /api/notes/vault` `{id? \| path?, folder?}` | Choose the vault and the Animus folder; restarts the index. |
| `GET /api/notes/home` | Counts, Animus notes, recent notes, the daily note, top tags. Answers from memory, never waits for a scan. |
| `GET /api/notes/list?scope=animus\|vault&tag=&folder=&before=&n=` | Notes, newest first. |
| `GET /api/notes/search?q=&n=&deep=0\|1` | Hits with `where` (`title`, `tag`, `path`, `text`) and a `snippet`; `deep=1` also searches note text for up to 1.5 s (`partial: true` if cut short). Snippets come from the note body, never its frontmatter. |
| `GET /api/notes/note?path=` | One note: markdown body, frontmatter, links, linked items, backlinks, `editable`. |
| `GET /api/notes/file?path=` | An image inside the vault (png, jpg, gif, webp, avif). |
| `POST /api/notes/save` `{path?, title, body, tags, links, baseMtime?}` | Create or update a note in the Animus folder. `409` with `error: "conflict"` if the file changed since `baseMtime`. |
| `POST /api/notes/delete` `{path}` | Move an Animus note to `.trash`. |
| `POST /api/notes/daily` `{text, link?}` | Add a line to today's daily note (`error: "no-daily"` if there is none). |
| `POST /api/notes/open` `{path? \| daily?, how: "obsidian" \| "reveal"}` | Open the note in Obsidian (a missing daily note opens as a new one there) or show the file in Explorer (no path: the vault folder). |
| `POST /api/notes/rescan` | Check the vault for changes now. |

Test with `node tools/test-notes.mjs` (it builds its own throwaway vault with `tools/make-fixture-vault.mjs`; your vault is never touched).

## The feed is one timeline

The **Feed** mixes your outputs with what happened around them, by time. Chips at the top pick a type: All, Outputs, Notes, Versions, Chats, Workers, Usage. Save works on every card; saved cards of any type show in **Saved** and on the Saved shelf at the top of the feed.

| Card | Shows | Comes from |
|---|---|---|
| Output | The image, video, page or file, as before | `show.ps1`, the hook, the inbox (`items.json`) |
| Note | Title, excerpt, tags; "Open note", "Open in Obsidian" | A note created or edited in your vault. Edits within half an hour are one card; more than 20 changed notes in one scan (a sync) are one "many notes changed" card. |
| Version | `v14 · Glass Pill`, repo and branch, lines added and removed, who made it; "See changes" | New commits in the repos from `"changes"` |
| Chat | "Talked with Anima", the first line, how many messages; "Open Anima" | The Anima hub's history. Messages less than 10 minutes apart are one talk. |
| Worker | A slim row: started, done, needs you, failed. Three or more in a row fold into one line; "needs you" and "failed" never fold. "Open Studio" opens that project in Studio. | Each project's `.anima/log.jsonl` |
| Usage | A slim row: one per finished day ("Usage", tokens, cost, sessions), and one when today passes a token milestone ("Passed 5M tokens today"); opens Usage on that day | The Usage section's numbers |

Outputs stay in `items.json`. Everything else is kept in `activity.jsonl` (one line per card) with `activity-state.json` (what has been seen already), next to `showcase.json`. Both stay on your PC and are ignored by git. Activity cards never pop up the corner card.

Under `"timeline"` in `showcase.json`:

```json
"timeline": { "keep": 3000, "backfillDays": 14, "commits": true, "chats": true, "workers": true, "usage": true, "vaultNotes": true, "usageMilestones": [1000000, 5000000, 10000000, 25000000, 50000000, 100000000] }
```

| Key | Meaning |
|---|---|
| `keep` | How many activity cards are kept; the oldest unsaved ones go first. |
| `backfillDays` | How far back the first run looks. |
| `commits`, `chats`, `workers`, `usage` | Turn a card type off with `false`. |
| `vaultNotes` | `false`: only notes in the Animus folder make cards, not every edit in the vault. |
| `usageMilestones` | Token totals in a day that get their own card. |

| Endpoint | What |
|---|---|
| `GET /api/timeline?types=note,commit,chat,worker,usage&before=&n=&q=&pinned=1` | Activity cards, newest first, with `more` and `counts` per type. |
| `POST /api/timeline/post` `{id, pinned? \| remove?}` | Save, unsave or remove one card. |
| `GET /api/events` | The live stream also sends `activity`, `activity-remove`, `notes-index` and `note` messages now; the old messages are unchanged. |

Test with `node tools/test-timeline.mjs`.

## The Anima page

The **Anima** section is her room. On the left is a live 3D portrait of her (the avatar's VRM file, drawn with three.js and three-vrm from `ui/vendor/`, nothing from a CDN): she breathes, blinks, sways a little and follows the pointer with her head and eyes. Under her name a short bar and a label show what she is doing, taken live from the hub: **Thinking**, **Speaking**, **Listening**, **Here with you**, or **Resting** when the hub is not running. Her latest line is shown as a quote. On the right is the hub chat, where you type to her.

- **Talk** brings her to the desktop listening, **Bring her to the desktop** summons her, **New conversation** starts a fresh one.
- Sending a card to Anima while her room is open makes her nod.
- **Change avatar** (or **Upload .vrm** in Settings, or dropping a `.vrm` anywhere on the window) gives her a new avatar, here and on the desktop at once. The file is checked by the avatar app's importer (`avatar-app/importer.js`), copied into `avatar\` of her home, and set in `anima.json` and in `anima.model` here. A bad file gets a plain reason and changes nothing. Every change has Undo, Settings has **Go back** to the one she wore before, and **Your avatars** lists the ones uploaded earlier.
- If there is no avatar file, or the PC has no WebGL, the Animus icon is shown in her place.
- The portrait only exists while this section is on screen. Leaving the section, closing the window or hiding it stops drawing, closes the live stream and frees the model and the GPU memory. At most 60 pictures a second, pixel ratio capped at 1.5.

Settings, under `"anima"` in `showcase.json` (read again every few seconds, no restart needed):

| Key | Meaning |
|---|---|
| `name` | Her name on the page. Empty: `assistant.name` from `settingsFile`, else "Anima". |
| `model` | Absolute path of her `.vrm` (or `.glb`). Empty or missing: `..\avatar\Kotone.vrm` next to the showcase folder, else the newest `.vrm` in `~/kotone/avatar`. |
| `settingsFile` | Absolute path of the avatar's `settings.json`. Empty: `..\settings.json` next to the showcase folder. |

| Endpoint | What it does |
|---|---|
| `GET /api/anima/profile` | `{name, model}`: her name and whether an avatar file was found. |
| `GET /api/anima/model` | The avatar file (`model/gltf-binary`, ETag and Last-Modified, answers 304). 404 JSON if there is none. |
| `GET /api/anima/events` | The hub's `/api/events` stream on this origin, passed through as is. Adds one line of its own, `{type:"anima-link", up}`, and reconnects to the hub quietly. |
| `GET /api/anima/state`, `GET /api/anima/history?n=` | The hub's `/api/state` and `/api/history`. |
| `POST /api/anima/new` | Starts a new conversation (hub `POST /api/new`). |
| `GET /api/anima/summon?talk=1` | Summons her with `?talk=1` passed on to the avatar. |
| `GET /api/avatar` | `{current, previous, avatars}`: who she wears, the one to go back to, the uploaded ones. |
| `POST /api/avatar/upload?name=<file.vrm>` | Body = the file (400 MB at most, same origin only). Checks, copies and sets it, then tells the desktop avatar to reload (`app`: `reloaded`, `restart` or `off`). |
| `POST /api/avatar/use` | `{previous:true}`, `{default:true}` or `{file}` (a name in `avatar\`). |

Libraries and licenses: `ui/vendor/CREDITS.md`.

The Anima hub, avatar and Studio addresses come from `ANIMA_HUB_URL`, `ANIMA_SUMMON_URL` and `ANIMA_STUDIO_URL` (defaults `http://127.0.0.1:8770`, `http://127.0.0.1:8768/summon`, `http://127.0.0.1:8772`). Test with `node tools/test-changes.mjs`.

## Mind

**Mind** (sidebar) keeps your goals, to-dos and the things you want to remember, in one place. Goals hold their to-dos; one **Review** button walks you through what is due, with plain keys (never while you are typing). It plans by itself from facts only (no model is called): a to-do that is due becomes one small nudge, a goal you have not touched for a while comes back in the feed, and once a day there is a short brief. Work counts by itself: a new version in a repo a goal follows, or a saved note with a tag it follows, moves that goal. A Claude session that has needed you for ten minutes becomes a to-do, and is ticked off when it stops needing you.

**Habits** are the things you want to do every day, like brushing your teeth or a morning reading. Type *"remind me to drink water every day at 3pm"* in the box (or say it to Anima). At that time she checks in: *"Did you drink water today?"* (a toast, or the small card while the app is closed, out loud if you leave the voice switch on). **Yes** gets a kind word. **Not yet** gets a gentle *"you should"*, an offer to talk it through, and she asks again a little later, a few times at most. Nothing pops up or speaks while you are in a game or a full-screen app.

**Calendar** (off until you turn it on: set `"calendar": {"enabled": true}` in showcase.json). If your Claude Code has the Google Calendar connector, Animus can use it: every two hours a short `claude -p` run (Haiku, calendar tools only, about a cent) reads the next week from your own calendars. There are no keys or OAuth apps to set up. Half an hour before an appointment Anima tells you, on a card and out loud: *"You have the dentist in 30 minutes, at 3 PM."* **OK** closes the card and **Snooze** asks again ten minutes later. In the morning she says what the day holds. If a game is running she waits, and tells you once it ends (up to 15 minutes after the start). Private events are never read out by name. Upcoming events show under *Coming up* in Mind and in the Feed's Today band. You can change the settings under `"calendar"` in showcase.json: `enabled`, `lead` (minutes), `voice`, `every` (minutes), `days`, `morning`.

| Endpoint | What it does |
|---|---|
| `GET /api/mind/today` | the day: brief, counts, goals, to-dos, what to recall, review, the day's pop-up budget, what was held back |
| `POST /api/mind/add` | `{kind:'todo'\|'goal'\|'recall'\|'learn', title, due?, goal?, src?}` |
| `POST /api/mind/act`, `/api/mind/grade` | done, later, tomorrow, snooze; a review grade |

## Studio › Now

**Studio** has four chips: **Now**, Board, Changes and Usage. **Now** is every Claude session on this PC, live: grouped as Needs you, Working, Resting and Finished today, each with what it is doing right now, its helpers nested under it, and a Live and a Report tab. Stopping one asks first. `GET /api/agents` is the roster, `GET /api/agents/brief` the short version other apps read (needs you, working, recent), and `/api/agents/stream` the live steps of one session (this window only).

Above the list, one quiet line says whether every part of Anima on this PC is running. It comes from `doctor.ps1 -Json` in the folder above the app and is at most a minute old. Click it to see each part. If something is down, the line names it and offers **Fix**, which runs `doctor.ps1 -Fix` once and only when you press it. Without a doctor script the line isn't shown (`GET /api/health`, `POST /api/health/fix`, path in showcase.json `"health": {"doctor": ...}`).

## Drag and drop

Everything is a card you can pick up: outputs in the feed and the gallery strip, versions in Changes, notes, to-dos, goals and sessions. Drag one onto a place in the sidebar:

- **Notes**: a new note linked to it.
- **Mind**: a to-do about it.
- **Gallery**: saved.
- **Anima** (or her tile at the bottom): sent to Anima.

The feed's Today band and its day groups, the Mind room, the Notes list and Anima's talk panel take cards too; what each place takes is one table in `DESIGN.md`. Esc while dragging puts the card back. Files dragged in from the desktop go to the inbox and show up in the feed.

## The quiet gate

Nothing pops up, speaks, plays a sound you did not cause, or opens the window by itself unless the quiet gate is clear. The window host reports what is in front (a full-screen game, a call, presenting) to `POST /api/quiet`; `GET /api/quiet` says `{clear, gate, held, ...}`, and the window hears `{type:'quiet', clear}` each time it changes. No report counts as busy. What was held back comes as one catch-up card after a short pause once it clears. Your own clicks and keys are never held back, and a window open asked for by anything other than you (`/api/ui?do=open&by=…`) is refused while busy.

Spoken lines go through one queue: at most one a minute, only while the gate is clear, sent to the Anima hub's `/api/say`. They are off until you turn them on in Settings (**Anima speaks about agents**, `agents.speak`; **Spoken morning brief**, `mind.spokenBrief`).

## Settings

Gear button in the header: pop-up on/off, video autoplay in the card, chime, watch Downloads, how long the card stays, **Winter bells** (sleigh bells on arrivals, saves and nudges; `ui.bells`, on by default in the Christmas season), the two spoken-line switches above, and the accent colour: **icy** (the default: white glass with icy blue) or **mint** (white glass with mint and teal). The accent is `"ui": {"accent": "mint" | "icy"}` and changes at once, no restart. Stored in `showcase.json` next to `showcase.mjs`. The monitor is the `--monitor=left|right|primary|<index>` argument in `start.ps1`. **Theme**: Light (the icy glass, default) or Dark, a copy of Claude's own dark look (`ui.theme`; `?theme=dark` in the URL also works).

## How it works

- `showcase.mjs`: Node HTTP server on `127.0.0.1:8774` (local only). `changes.mjs` adds the Changes history and the bridge to Anima, `notes.mjs` the vault index and Animus notes, `timeline.mjs` the activity cards of the feed, `usage.mjs` the Usage numbers. Keeps its own copy of each output in `media\` so the gallery survives chats cleaning up, streams video with range requests, pushes new items to the window over server-sent events.
- `host\AnimaShowcase.cs`: a borderless WebView2 window. The pop-up card uses `WS_EX_NOACTIVATE` and answers `WM_MOUSEACTIVATE` with `MA_NOACTIVATE`, so it can be clicked without ever taking focus. The gallery is a normal window, opened only by you.
- `ui\index.html`: the card and the gallery (no frameworks).
- `tools\claude-hook.mjs`: the Claude Code hook (async, never blocks Claude).

## Uninstall

`powershell -ExecutionPolicy Bypass -File uninstall.ps1` removes the shortcuts and the hook. Your saved outputs in `media\` are left alone, and so is your vault, including the Animus folder and its notes.
