---
name: pc-doctor
description: Use when Anima, Animus, the voice, Claude Cursor, bring-up or Studio seem broken, silent, slow or doubled, before and after any install, and at the start of any work on those tools. One health check that says what is wrong and can fix it.
---
# PC doctor

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File <anima folder>\doctor.ps1          # report only
powershell -NoProfile -ExecutionPolicy Bypass -File <anima folder>\doctor.ps1 -Fix     # also repairs
powershell -NoProfile -ExecutionPolicy Bypass -File <anima folder>\doctor.ps1 -Json    # one JSON line for tools
```

It checks every service by port and process, finds duplicates and memory hogs, and reads the newest errors in the logs. With `-Fix` it keeps the newest copy of a doubled service and stops the older ones, and starts anything that is down through the same start scripts the watchdog uses. It does nothing while a full-screen game runs or `deploy.lock` exists.

| Piece | Port | Process |
|---|---|---|
| Bridge (replies to Anima) | 8765 | node bridge.mjs |
| Voice | 8766 | pythonw voice_server.py |
| Stage (avatar window) | 8768 | KotoneStage.exe |
| Listen (mic, wake word) | 8769 | pythonw listen_server.py |
| Chat hub | 8770 | node hub\hub.mjs |
| Studio | 8772 | node AnimaStudio\studio.mjs |
| Animus server | 8774 | node showcase\showcase.mjs |
| Heard (speech hooks) | 47821 | Heard daemon |
| Claude Cursor app | | pythonw ClaudeCursor\claude_cursor.py |
| Chat reader | | KotoneWatch.exe (restart above 800 MB) |

## How to use the result
- All green: carry on.
- Red you caused (after your install): roll back with the newest `deploy-backup-*\rollback.ps1`.
- Red you didn't cause: run `-Fix` once. If it is still red, tell the user in one line what is down and what you tried. Never loop restarts.
- Write any new failure and its fix as one line in the lessons inbox (`<anima folder>\lessons\inbox.md`) so it becomes a skill fix.
