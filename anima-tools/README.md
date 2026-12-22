# anima-tools

A tiny local [MCP](https://modelcontextprotocol.io) server that turns the Anima PC scripts into real tools for every Claude agent: Claude Code, the Claude desktop app, and anything else that speaks MCP over stdio.

Agents stop writing one-off scripts to speak, ask the person for help, check the PC or drive an app. They call one of the tools below. Each tool respects the house rules: one voice at a time, nothing during a full-screen game, background cursor actions first, and a backup before any file changes.

One file, zero npm dependencies, Node.js 18 or newer.

## Tools

| Tool | What it does | Wraps |
|---|---|---|
| `game_check` | Is a full-screen game running? Returns `{game: 0, 1 or "unknown"}` | stage `GET /game` |
| `anima_say` | Speaks a short plain message (under ~40 words). Refused during a game unless `force` | `say.ps1` |
| `need_you` | Asks the person to do one thing: brings the window up and says what is needed. Refused during a game | `need.ps1` |
| `need_you_done` | Clears the request once it is handled | `need.ps1 -Done` |
| `pc_doctor` | Health check of the PC setup; `fix: true` repairs what it safely can | `doctor.ps1 -Json [-Fix]` |
| `animus_show` | Shows a file, URL or text in the Animus viewer | Animus `POST /api/show` |
| `cursor` | Claude Cursor actions (`bg-find`, `bg-click`, `bg-type`, `bg-read`, `bg-key`, `bg-drag`, `bg-scroll`, `bg-open`, `bringup`, `windows`, `screens`, `state`, `shot`) | `cc.py` |
| `deploy_begin` | Backs up files in the Anima folder, writes `rollback.ps1`, takes `deploy.lock` | |
| `deploy_finish` | Releases the lock, records the rollback in `deploy.last`, runs the doctor | |
| `deploy_rollback` | Restores the backup (default: the last deploy) and runs the doctor | |

Every failure comes back as a tool error with a one-line reason; the server itself keeps running.

The `need_you` tools take their name from `ANIMA_OWNER`: set `ANIMA_OWNER=sam` and agents see `need_sam` and `need_sam_done`.

## Requirements

- Windows with Windows PowerShell 5.1 (or set `ANIMA_POWERSHELL` to `pwsh`)
- Node.js 18 or newer on `PATH`
- The Anima scripts (`say.ps1`, `need.ps1`, `doctor.ps1`) in `%USERPROFILE%\kotone`, or wherever `ANIMA_HOME` points
- Optional: Claude Cursor (for `cursor`), the Animus viewer (for `animus_show`), the stage server (for `game_check`)

## Install

```powershell
cd path\to\anima-tools
node test.mjs                 # self-test, touches nothing real
.\install.ps1                 # Claude Code, user scope
.\install.ps1 -DesktopApp     # also the Claude desktop app
```

`install.ps1` runs `claude mcp add --scope user anima-tools -- node <path>\anima-tools.mjs` (skipped if already registered). With `-DesktopApp` it adds `mcpServers.anima-tools` to `%APPDATA%\Claude\claude_desktop_config.json`, after saving a timestamped backup next to it; all other settings are kept. Restart the desktop app yourself to load it.

`.\uninstall.ps1` removes both registrations.

## Set it up with Claude Code

Paste this into Claude Code on the Windows PC:

```text
Set up the anima-tools MCP server on this PC.
1. Get the anima-tools folder (clone the repository that contains it, or use the copy I point you to) into a folder of your choice.
2. Check that Node.js 18+ is on PATH (`node --version`) and that %USERPROFILE%\kotone holds say.ps1, need.ps1 and doctor.ps1. If the scripts live elsewhere, tell me and set ANIMA_HOME.
3. In that folder run `node test.mjs` and show me the output. Stop if any check fails.
4. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -DesktopApp`.
5. Verify with `claude mcp list` that anima-tools is connected, and that %APPDATA%\Claude\claude_desktop_config.json is still valid JSON.
6. Call the game_check tool. Do not restart any running app; tell me to restart the Claude desktop app myself.
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `ANIMA_HOME` | `%USERPROFILE%\kotone` | Folder with `say.ps1`, `need.ps1`, `doctor.ps1`; deploys happen here |
| `CLAUDE_CURSOR_HOME` | `%USERPROFILE%\Apps\ClaudeCursor` | Claude Cursor folder (`cc.py`, `.venv`) |
| `ANIMUS_URL` | `http://127.0.0.1:8774` | Animus viewer |
| `STAGE_URL` | `http://127.0.0.1:8768` | Stage server; `GET /game` returns `0` or `1` |
| `ANIMA_OWNER` | `you` | Name used in the `need_<name>` tools |
| `ANIMA_POWERSHELL` | `powershell.exe` | PowerShell to run scripts with |

Timeouts: say 15 s, need 20 s, doctor 90 s, cursor 60 s, rollback 60 s.

## Safety notes

- Scripts run with `execFile` and argument arrays; no shell strings are built from tool input.
- `anima_say`, `need_you` and `deploy_begin` check the stage first and refuse during a full-screen game.
- `cursor` tells agents to prefer background (`bg-`) actions and never to approve permission prompts, UAC dialogs or payments.
- `deploy_begin` accepts only absolute paths inside `ANIMA_HOME`, refuses while `deploy.lock` exists, and backs up every file before you change it. Files that did not exist yet are removed again on rollback.
- The server only listens on stdio. It opens no ports and needs no keys.
