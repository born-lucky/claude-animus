---
name: get-ready-for-it
description: Use when the user says "get ready for it" (or "get ready", "set up the studio here"): sets the current project up as an Anima Studio project with its own worker network and starts the Studio hub.
---

# Get ready for it

The user says "get ready for it" when they want the project they are in to join their **Anima Studio**:
one hub (http://127.0.0.1:8772) where they see every Claude worker across all their projects,
start and stop them, organize tasks on a board, and talk to them. Anima, their on-screen assistant,
is the voice front end for it ("Hey Anima, what are my workers doing?").

Each project keeps its own small network inside its folder, in `.anima/`:
`studio.json` (name, default model), `roles.json` (coder, art, tester, planner), `tasks/` (one JSON file per task),
`WORKER.md` (the rules every worker follows), plus runtime files that git ignores (`workers.json`, `status/`, `inbox/`, `log.jsonl`).
Workers are Claude Code background sessions (`claude --bg`), so they also show in `claude agents`.

## Steps (all safe to run again)

1. Find the Studio. It lives in `%USERPROFILE%\Apps\AnimaStudio\studio.mjs` (Windows) or `~/Apps/AnimaStudio/studio.mjs`.
   If it is missing, install it from https://github.com/born-lucky/vibe-coding-anime-vtuber-assistant (folder `anima-studio/`,
   run `install.ps1`), then continue.
2. Get the project ready. From the project's root folder (the git root, or the folder the user is working in), run:
   `node "<studio folder>\studio.mjs" init .`
   It only creates missing files, never overwrites, adds one line to the project's CLAUDE.md, and registers the project.
3. Make sure the Studio is running: if `http://127.0.0.1:8772/api/health` does not answer, run
   `powershell -NoProfile -ExecutionPolicy Bypass -File "<studio folder>\start-studio.ps1"` (starts hidden, returns at once).
4. If the user said more than "get ready for it" (for example "get ready for it, we need a save system and new grass"),
   turn each wish into a task: `POST http://127.0.0.1:8772/api/tasks` with header `x-anima: 1` and body
   `{"project":"<id from step 2>","title":"<short title>","role":"coder|art|tester|planner"}`.
   Start a worker only if the user asked for work to begin now ("and get going", "start on it"):
   `POST /api/workers` with `{"project":"<id>","role":"<role>","task":"<task id>"}`. Max 3 workers per project.
5. Reply with the three lines `init` printed and, if tasks were added or workers started, one more line naming them.
   Nothing else. Do not open windows; the user opens the Studio from the Start menu ("Anima Studio") or by asking Anima.

## Rules

- Never start workers the user did not ask for. Workers cost usage; the default model is sonnet.
- Never use bypass-permissions mode. Workers run in auto mode; if one needs the user, its card shows "needs you".
- Nothing may pop up or take focus. If a full-screen game is running, just do the file steps and say the Studio is ready.
- Keep the reply short. The user does not want explanations unless they ask.
