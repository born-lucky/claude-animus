# Self-repair kit

Makes every Claude Code chat on your PC use this assistant's tools on its own, check that they are healthy, and get better from its mistakes.

- **Skills** (copied to `~/.claude/skills`):
  - `pc-doctor`: one health check for every piece.
  - `animus-deploy`: backup, test gate, self-test, rollback.
  - `showcase-drop`: puts outputs in the feed.
- **Health check** `doctor.ps1`: checks the bridge, voice, stage, mic, hub, Studio, feed server, speech hooks, Claude Cursor, pointer and chat reader by port and process.
  - `-Fix` stops real duplicates (a venv launcher and its child count as one) and restarts what is down.
  - `-Json` gives one line for dashboards.
  - It never acts during a full-screen game or while `deploy.lock` exists.
- **Bring-upper safety net** `needscan.ps1`:
  - Reads the Claude app's sidebar for projects with threads waiting on you, and for cloud sessions awaiting input.
  - Shows the sit-rep card for the one that's waiting with `bringup.ps1`. **Open it** on the card goes there.
- Also finds approval prompts inside the Claude app that never mark a chat as waiting, such as folder or computer access, tool permissions and connects. Each gets the same card, and **Approve** presses "Allow once" for you, never "Always allow".
  - Each item comes up at most twice, never during a game or while you type. Off with `bringup.off`. Skip projects in `bringup-skip.txt`.
  - Dot-source it in your watchdog and call `Invoke-NeedScan` each pass, or run it by itself to test (`-Plan`).
- **Automatic use:**
  - A short "tools on this PC" note at the start of every session.
  - Keyword rules for an existing `skill_router.py` hook.
- **Lessons loop** (optional, `-Lessons`):
  - A hook notes when you correct Claude ("that's wrong", "still broken").
  - A nightly job turns those notes into a learnings file and proposed skill edits. Skills only change when you apply a proposal.

## Install
```powershell
powershell -ExecutionPolicy Bypass -File self-repair\install.ps1            # skills, doctor, session note
powershell -ExecutionPolicy Bypass -File self-repair\install.ps1 -Lessons   # plus the lessons loop
powershell -File doctor.ps1                                                  # check
```
Undo: delete the skill folders, restore `~/.claude/settings.json.before-selfrepair.bak`, and run `Unregister-ScheduledTask 'Animus lessons'`.
