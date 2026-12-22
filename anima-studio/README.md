# Anima Studio

**One hub for every Claude worker in every project.** See who is working, who needs you and who is done; start, stop and talk to them; keep a small task board per project. Your anime assistant (Anima) is the voice front end: *"Hey Anima, what are my workers doing?"*

![Anima Studio](studio.png)

- **All projects in one place.** Every folder under your projects root shows up. Projects you have set up show their workers and board.
- **Workers are real Claude Code sessions.** Each one is a `claude --bg` background agent, so it also shows in Claude Code's own `claude agents` view.
- **Each project keeps its own network.** It all lives in the project's `.anima/` folder: roles, tasks, worker rules, status and messages. It is git friendly, and the runtime files are ignored.
- **Talk to any worker.** A message to an idle worker wakes it. A busy worker reads it at its next step. *Open* shows the worker's real Claude Code screen, so you can answer a permission prompt.
- **"Get ready for it."** A Claude Code skill that sets up the project you are in and adds the tasks you mention.
- **Part of the Animus app.** The same page is the **Studio** section of Animus (it is shown there with `?embed=1`), and it still opens by itself in a browser. It has the white Animus glass look in both, in two accents: mint (default) and icy white-blue.
- **Cheap and quiet.** One small Node process with no dependencies, and no AI calls of its own. Workers default to Sonnet, max 3 per project and 4 overall. It never pops up, steals focus or speaks while a full-screen game is running.

## Quick start

Needs Windows 10/11, [Node.js](https://nodejs.org) 20+ and [Claude Code](https://claude.com/claude-code) (signed in).

```powershell
powershell -ExecutionPolicy Bypass -File anima-studio\install.ps1 -Startup
```

Then open **Anima Studio** from the Start menu (http://127.0.0.1:8772), or open the **Studio** section in the Animus app. In any project, tell Claude Code **"get ready for it"**.

## Set it up with Claude Code

Paste this into Claude Code:

```
Install Anima Studio from https://github.com/born-lucky/vibe-coding-anime-vtuber-assistant (folder anima-studio).
Clone or download the repo, then run: powershell -ExecutionPolicy Bypass -File anima-studio\install.ps1 -Startup
If my projects are not in D:\Projects, ~/Projects or ~/source/repos, ask me where they are and set "roots" in
%USERPROFILE%\Apps\AnimaStudio\config.json, then run install.ps1 again. When it is done, run the get-ready-for-it
skill in this folder and tell me the Studio address. If I also run the Animus app, check that its Studio section shows
the same page (http://127.0.0.1:8772/?embed=1 answers), and tell me that ?accent=icy switches the standalone page to the icy accent.
```

## How it works

```
Anima (voice) ──► POST /api/voice ─┐
Studio window  ──► /api/*  ────────┤  studio.mjs (127.0.0.1:8772)
                                   ├─ claude --bg / agents --json / stop / logs / attach
                                   └─ <project>\.anima\  (tasks, roles, status, inbox, log)
```

| File in `.anima/` | What it is |
|---|---|
| `studio.json` | Project name and defaults: model, effort, permission mode (`auto`, never bypass), max workers |
| `roles.json` | Roles with colors: coder, art, tester and planner. Edit it freely |
| `tasks/t-0001.json` | One file per task, with status todo, doing, review or done |
| `WORKER.md` | The rules every worker follows: update its status line, read its inbox, ask when it needs you |
| `workers.json`, `status/`, `inbox/`, `log.jsonl` | Runtime state, gitignored |

**Talking to a worker.** Your message goes into `inbox/<worker>.jsonl`. If the worker is idle, the Studio wakes it with `claude --bg --resume <session>` and it keeps its id. If it is busy, it reads the inbox before its next step.

**Voice commands** (`POST /api/voice {"text": "..."}` with header `x-anima: 1`, returns `{say, action}`):
- "what are my workers doing"
- "start a coder worker on the save system"
- "stop the art worker" or "stop all workers"
- "tell the coder to use double jump"
- "switch to starfall"
- "open the studio"

### API

All write calls need the header `x-anima: 1`, and the Studio only listens on 127.0.0.1.

| Route | Does |
|---|---|
| `GET /api/health` | `{ok, game, workers}` |
| `GET /api/projects` | Every project, set up or not |
| `POST /api/projects {path}` | Sets a folder up, the same as "get ready for it" |
| `GET /api/projects/:id` | Workers, tasks, roles, log and a one-line summary |
| `POST /api/workers {project, role, task, model?}` | Starts a worker. `task` is a task id or a new title |
| `POST /api/workers/:project/:name/talk {text}` | Sends a worker a message (`name` can be `all`) |
| `POST /api/workers/:project/:name/stop` `resume` `remove` `attach` | Worker controls |
| `GET /api/workers/:project/:name/logs` | Its recent replies |
| `POST /api/tasks {project, title, role?}` / `PATCH /api/tasks/:project/:id` | The board |
| `GET /api/summary` / `POST /api/voice` | For Anima |
| `GET /api/events` | Live updates (SSE) |

`node studio.mjs init <folder>` and `node studio.mjs status [folder]` work from the command line too.

## Inside the Animus app

The Animus app shows the Studio in a frame: `http://127.0.0.1:8772/?embed=1`. With `?embed=1` the page drops its own title and background and sits see-through inside the app; every button and API call works the same. The Studio server (`studio.mjs`) keeps running by itself on port 8772, and the address without `?embed=1` is the full standalone page.

**Accent.** The page has two accents on the same white glass: **mint** (default) and **icy** white-blue. Add `?accent=icy` to the address to get the icy one (`http://127.0.0.1:8772/?accent=icy`, or `?embed=1&accent=icy` in the frame). The Animus app can pass its own accent setting along in the frame address, and can switch a loaded frame without a reload by posting `{ type: "animus:accent", accent: "mint" | "icy" }` to it (Animus uses icy by default). It can also open one project: `{ type: "animus:project", project: "<id or name>" }` (the Feed's worker rows do this). "Needs you" is a cool periwinkle in both; there is no amber or other warm colour.

**In the Animus feed.** Worker events from each project's `.anima/log.jsonl` (started, done, needs you, failed) also show as slim rows in the Animus feed, the one timeline of everything. Runs of three or more fold into one line; "needs you" and "failed" never fold. Turn them off there with `"timeline": {"workers": false}` in the Animus `showcase.json`.

Role colors come from each project's `roles.json`. Cool colors (teal, blue, purple) are shown as they are. Warm ones are shown in a cool Animus tint so the page keeps one look; the file itself is not changed.

## Settings

`%USERPROFILE%\Apps\AnimaStudio\config.json`:
- `roots`: where your projects live.
- `animaName`: your assistant's name.
- `maxWorkersGlobal`: the most workers running at once, across all projects.
- `gameProbe`: a URL that returns `1` while a game is running. Leave it empty if you have none.
- `sayUrl`: where to announce "needs you". The VTuber bridge is `http://127.0.0.1:8765/say`. Leave it empty to stay silent.
- `claudePath`: the path to `claude.exe`, if it can't be found on its own.

## Uninstall

`powershell -ExecutionPolicy Bypass -File %USERPROFILE%\Apps\AnimaStudio\uninstall.ps1`. Project `.anima` folders are kept.

## Credits

Built on Claude Code's background agents (`claude --bg`, `claude agents`). Ideas from Claude Code Agent View, CliDeck and similar dashboards. MIT, like the rest of this repo.
